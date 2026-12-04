export type BinaryUrlStatus = 'online' | 'offline'
export type ProbeStatus = BinaryUrlStatus | 'unknown'

interface ProbeUrlOptions {
  isDev: boolean
  proxyBase?: string
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  remoteTimeoutMs?: number
}

const REMOTE_PROXY_TIMEOUT_MS = 3_000

/**
 * A service is reachable when the final response proves that an HTTP server
 * handled the request. Auth and rate-limit responses still prove reachability;
 * gateway/server failures and transport errors do not.
 */
export function isReachableStatus(status: number): boolean {
  return (status >= 200 && status < 300) || status === 401 || status === 403 || status === 429
}

export async function probeUrl(
  url: string,
  { isDev, proxyBase, fetchImpl = fetch, signal, remoteTimeoutMs = REMOTE_PROXY_TIMEOUT_MS }: ProbeUrlOptions,
): Promise<ProbeStatus> {
  if (signal?.aborted) return 'unknown'
  if (isDev) return probeProxyUrl(url, fetchImpl, signal)
  if (proxyBase?.trim()) {
    // The proxy gets part of the available time so direct fetch can still run.
    const controller = new AbortController()
    const abortProxy = () => controller.abort()
    const cancelled = new Promise<'unknown'>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve('unknown'), { once: true })
    })
    const timeout = setTimeout(abortProxy, remoteTimeoutMs)
    signal?.addEventListener('abort', abortProxy, { once: true })
    try {
      const proxyStatus = await Promise.race([
        probeRemoteProxyUrl(url, proxyBase, fetchImpl, controller.signal),
        cancelled,
      ])
      if (signal?.aborted) return 'unknown'
      if (proxyStatus !== 'unknown') return proxyStatus
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abortProxy)
    }
  }
  return probeDirectUrl(url, fetchImpl, signal)
}

export async function probeDirectUrl(
  url: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ProbeStatus> {
  try {
    const response = await fetchImpl(url, {
      cache: 'no-store',
      redirect: 'follow',
      signal,
    })
    try {
      void response.body?.cancel().catch(() => {})
    } catch {
      // The HTTP status is authoritative even if body cleanup fails.
    }
    if (isReachableStatus(response.status)) return 'online'
    return response.status >= 400 && response.status < 600 ? 'offline' : 'unknown'
  } catch {
    return 'unknown'
  }
}

export async function probeProxyUrl(
  url: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ProbeStatus> {
  return probeProxyEndpoint('/api/ping?url=' + encodeURIComponent(url), fetchImpl, signal)
}

export async function probeRemoteProxyUrl(
  url: string,
  proxyBase: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ProbeStatus> {
  const base = proxyBase.trim().replace(/\/+$/, '')
  if (!base) return 'unknown'
  return probeProxyEndpoint(
    base + '/api/ping?url=' + encodeURIComponent(url),
    fetchImpl,
    signal,
  )
}

async function probeProxyEndpoint(
  endpoint: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<ProbeStatus> {
  try {
    const response = await fetchImpl(endpoint, {
      cache: 'no-store',
      redirect: 'follow',
      signal,
    })
    if (response.status !== 200) return 'unknown'

    const data = (await response.json()) as { online?: unknown }
    if (data.online === true) return 'online'
    if (data.online === false) return 'offline'
    return 'unknown'
  } catch {
    return 'unknown'
  }
}
