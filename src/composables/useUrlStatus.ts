import { onBeforeUnmount, reactive } from 'vue'
import { probeUrl, type BinaryUrlStatus, type ProbeStatus } from './urlProbe'
import { fetchInfraStatusSnapshot, type InfraStatusSnapshot } from './infraStatusSnapshot'

interface SnapshotResult {
  status: BinaryUrlStatus
  generatedAt: number
}

interface UrlStatus {
  status: ProbeStatus | 'checking'
  snapshot?: SnapshotResult
}

interface SnapshotMeta {
  loaded: boolean
  generatedAt?: number
  stale?: boolean
}

interface CheckOptions {
  force?: boolean
}

const SNAPSHOT_TTL_MS = 60_000
const SNAPSHOT_FAILURE_TTL_MS = 15_000
const SNAPSHOT_TIMEOUT_MS = 3_000
const MAX_PARALLEL_PROBES = 3

let sharedSnapshotPromise: Promise<InfraStatusSnapshot | null> | undefined
let sharedSnapshotExpiresAt = 0
let lastSnapshot: InfraStatusSnapshot | null = null

function loadSharedSnapshot() {
  if (import.meta.env.DEV) return Promise.resolve(null)
  if (sharedSnapshotPromise && Date.now() < sharedSnapshotExpiresAt) return sharedSnapshotPromise

  sharedSnapshotExpiresAt = Infinity
  sharedSnapshotPromise = fetchInfraStatusSnapshot(fetch, undefined, SNAPSHOT_TIMEOUT_MS).then((snapshot) => {
    sharedSnapshotExpiresAt = Date.now() + (snapshot ? SNAPSHOT_TTL_MS : SNAPSHOT_FAILURE_TTL_MS)
    if (snapshot) lastSnapshot = snapshot
    return lastSnapshot
  })
  return sharedSnapshotPromise
}

export function isProbeableUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

export function useUrlStatus() {
  const statusMap = reactive<Record<string, UrlStatus>>({})
  const snapshotMeta = reactive<SnapshotMeta>({ loaded: false })
  const pending = new Map<string, AbortController>()
  const queuedProbes: Array<() => void> = []
  let activeProbes = 0
  let disposed = false

  async function probeWithLimit(url: string, controller: AbortController): Promise<ProbeStatus> {
    if (activeProbes < MAX_PARALLEL_PROBES) activeProbes += 1
    else await new Promise<void>((resolve) => queuedProbes.push(resolve))

    const { signal } = controller
    try {
      if (signal.aborted) return 'unknown'
      const timeoutId = setTimeout(() => controller.abort(), import.meta.env.DEV ? 10_000 : 8_000)
      try {
        return await probeUrl(url, {
          isDev: import.meta.env.DEV,
          proxyBase: import.meta.env.VITE_INFRA_PROBE_URL,
          signal,
        })
      } finally {
        clearTimeout(timeoutId)
      }
    } finally {
      // Hand the slot to the next waiter before allowing a new probe to use it.
      const next = queuedProbes.shift()
      if (next) next()
      else activeProbes -= 1
    }
  }

  async function checkUrl(url: string, { force = false }: CheckOptions = {}) {
    if (disposed || !isProbeableUrl(url) || (!force && statusMap[url])) return

    const previousSnapshot = statusMap[url]?.snapshot
    pending.get(url)?.abort()
    const controller = new AbortController()
    pending.set(url, controller)
    if (!statusMap[url]) statusMap[url] = { status: 'checking' }

    try {
      const snapshot = await loadSharedSnapshot()
      if (pending.get(url) !== controller) return

      snapshotMeta.loaded = true
      snapshotMeta.generatedAt = snapshot?.generatedAt
      snapshotMeta.stale = snapshot?.stale

      const snapshotStatus = snapshot?.statuses[url]
      const snapshotResult = snapshot && snapshotStatus
        ? { status: snapshotStatus, generatedAt: snapshot.generatedAt }
        : previousSnapshot
      const freshStatus = snapshot?.stale === false ? snapshotStatus : undefined
      const useSnapshotFirst = freshStatus === 'online' && !force
      const status = useSnapshotFirst ? 'online' : await probeWithLimit(url, controller)

      if (pending.get(url) !== controller) return
      if (status === 'unknown' || useSnapshotFirst) {
        statusMap[url] = { status: freshStatus ?? 'unknown', snapshot: snapshotResult }
      } else {
        statusMap[url] = { status }
      }
    } finally {
      if (pending.get(url) === controller) pending.delete(url)
    }
  }

  async function checkUrls(urls: string[], options: CheckOptions = {}) {
    await Promise.all([...new Set(urls)].map((url) => checkUrl(url, options)))
  }

  onBeforeUnmount(() => {
    disposed = true
    pending.forEach((controller) => controller.abort())
    pending.clear()
  })

  return { statusMap, snapshotMeta, checkUrls, checkUrl }
}
