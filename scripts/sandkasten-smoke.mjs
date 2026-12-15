import fs from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

function defaultOrigin() {
  const config = fs.readFileSync(new URL('../src/data/site/config.ts', import.meta.url), 'utf8')
  const siteUrl = config.match(/^\s*siteUrl:\s*['"]([^'"]+)['"]/m)?.[1]
  if (!siteUrl) throw new Error('Set SANDKASTEN_SMOKE_ORIGIN to your site origin.')
  return new URL(siteUrl).origin
}

function allows(response, header, value) {
  const entries = (response.headers.get(header) || '').toLowerCase().split(',').map((entry) => entry.trim())
  return entries.includes(value.toLowerCase()) || entries.includes('*')
}

const pending = new Set(['JOB_STATUS_QUEUED', 'JOB_STATUS_VALIDATING', 'JOB_STATUS_COMPILING', 'JOB_STATUS_RUNNING'])

export function createSmokeRunner({
  apiUrl = process.env.VITE_CODE_RUNNER_API_URL || 'http://127.0.0.1:8080',
  origin = process.env.SANDKASTEN_SMOKE_ORIGIN || defaultOrigin(),
  timeoutMs = 180000,
} = {}) {
  const api = new URL(apiUrl)
  if (!['http:', 'https:'].includes(api.protocol) || api.username || api.password || api.search || api.hash) {
    throw new Error('Expected a public HTTP(S) API base without credentials or query parameters.')
  }
  const base = api.href.replace(/\/+$/, '')
  const site = new URL(origin).origin
  const crossOrigin = site !== api.origin

  async function run({ language, source, files = [] }) {
    const signal = AbortSignal.timeout(timeoutMs)
    async function request(path, method, headers = {}, body) {
      const response = await fetch(base + path, {
        method, signal, redirect: 'error', credentials: 'omit',
        headers: { origin: site, ...headers }, body,
      })
      if (crossOrigin && !['*', site].includes(response.headers.get('access-control-allow-origin'))) {
        throw new Error(method + ' HTTP ' + response.status + ' did not allow the site origin')
      }
      if (!response.ok) {
        const missingCooldown = response.status === 429 && crossOrigin &&
          !allows(response, 'access-control-expose-headers', 'retry-after')
        throw new Error(method + ' HTTP ' + response.status + (missingCooldown ? ' (Retry-After not exposed)' : ''))
      }
      return response
    }

    const path = '/v1/' + encodeURIComponent(language) + '/run'
    if (crossOrigin) {
      const preflight = await request(path, 'OPTIONS', {
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      })
      if (!allows(preflight, 'access-control-allow-methods', 'POST') ||
          !allows(preflight, 'access-control-allow-headers', 'content-type')) {
        throw new Error('CORS preflight did not allow POST with Content-Type')
      }
    }
    const response = await request(path, 'POST', { 'content-type': 'application/json' },
      JSON.stringify({ source, stdin: '', ...(files.length ? { files } : {}), wait: false }))
    let job = await response.json().catch(() => null)
    const id = job?.jobId
    let wait = 500
    while (pending.has(job?.status)) {
      if (typeof id !== 'string' || !id.trim() || /^\.\.?$/.test(id)) throw new Error('Missing job ID')
      await delay(wait, undefined, { signal })
      const poll = await request('/v1/jobs/' + encodeURIComponent(id), 'GET')
      job = await poll.json().catch(() => null)
      if (job?.jobId != null && job.jobId !== id) throw new Error('Incorrect job ID')
      wait = Math.min(wait * 2, 2000)
    }
    if (!/^JOB_STATUS_[A-Z_]+$/.test(job?.status)) throw new Error('Invalid job response')
    return job
  }

  return { run, site, base }
}
