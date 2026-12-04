import type { ProbeStatus } from '../src/composables/urlProbe'

export function probeInfraUrl(url: string, options?: {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  allowLocal?: boolean
}): Promise<ProbeStatus>
