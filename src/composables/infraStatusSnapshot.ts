export type SnapshotStatus = 'online' | 'offline'

export interface InfraStatusSnapshot {
  statuses: Record<string, SnapshotStatus>
  generatedAt: number
  stale: boolean
}

interface SnapshotDocument {
  version?: unknown
  generatedAt?: unknown
  statuses?: Record<string, unknown>
}

// Scheduled Pages builds are configured for 15 minutes, but GitHub Actions can
// delay them for more than a day. Retain the last known result and expose its
// age so a delayed run never turns every endpoint into an unverified result.
const SNAPSHOT_MAX_AGE_MS = 45 * 60_000
const SNAPSHOT_FUTURE_TOLERANCE_MS = 5 * 60_000

export async function fetchInfraStatusSnapshot(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  timeoutMs = 10_000,
): Promise<InfraStatusSnapshot | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const abortSnapshot = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', abortSnapshot, { once: true })
  }

  try {
    const baseUrl = import.meta.env?.BASE_URL ?? '/'
    // GitHub Pages caches JSON for ten minutes at the edge. A changing query
    // makes each refresh read the latest scheduled-build artifact instead.
    const response = await fetchImpl(`${baseUrl}infra-status.json?ts=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
    if (response.status !== 200) return null
    const document = (await response.json()) as SnapshotDocument
    const generatedAt = typeof document.generatedAt === 'string'
      ? Date.parse(document.generatedAt)
      : Number.NaN
    const age = Date.now() - generatedAt
    if (
      document.version !== 1 ||
      !Number.isFinite(generatedAt) ||
      age < -SNAPSHOT_FUTURE_TOLERANCE_MS ||
      !document.statuses ||
      typeof document.statuses !== 'object' ||
      Array.isArray(document.statuses)
    ) return null
    const statuses = Object.fromEntries(
      Object.entries(document.statuses).filter(([, status]) => status === 'online' || status === 'offline'),
    ) as Record<string, SnapshotStatus>
    return {
      statuses,
      generatedAt,
      get stale() {
        return Date.now() - generatedAt > SNAPSHOT_MAX_AGE_MS
      },
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abortSnapshot)
  }
}
