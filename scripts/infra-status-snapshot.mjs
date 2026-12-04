import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import ts from 'typescript'

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

export function extractInfraUrls(source) {
  const urls = []
  const seen = new Set()

  const sourceFile = ts.createSourceFile(
    'infra.ts',
    String(source),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )

  function visit(node) {
    if (ts.isPropertyAssignment(node)) {
      const propertyName = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
        ? node.name.text
        : ''
      const initializer = node.initializer
      if (
        propertyName === 'url' &&
        (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer))
      ) {
        const url = initializer.text.trim()
        try {
          const parsed = new URL(url)
          if (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            !parsed.username &&
            !parsed.password &&
            !seen.has(url)
          ) {
            seen.add(url)
            urls.push(url)
          }
        } catch {
          // Ignore malformed or unsupported URL values.
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return urls
}

export function readInfraUrls(filePath) {
  return extractInfraUrls(fs.readFileSync(filePath, 'utf8'))
}

function isPublicProbeHost(rawHostname) {
  const hostname = rawHostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'instance-data.ec2.internal'
  ) return false

  const ipVersion = net.isIP(hostname)
  if (ipVersion === 4) {
    const octets = hostname.split('.').map(Number)
    const [first, second] = octets
    if (
      first === 0 ||
      first === 10 ||
      first === 127 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 198 && (second === 18 || second === 19)) ||
      first >= 224
    ) return false
  }
  if (ipVersion === 6 && /^(::|::1|fc|fd|fe80:)/i.test(hostname)) return false
  return true
}

function isReachableStatus(status) {
  return (status >= 200 && status < 300) || status === 401 || status === 403 || status === 429
}

export async function probeInfraUrl(url, { fetchImpl = fetch, timeoutMs = 5000, allowLocal = false } = {}) {
  const controller = new AbortController()
  let timer
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve('unknown')
    }, timeoutMs)
  })

  async function followRedirects() {
    let target = url
    let redirectsRemaining = MAX_REDIRECTS
    while (!controller.signal.aborted) {
      const parsed = new URL(target)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return 'unknown'
      if (!allowLocal && !isPublicProbeHost(parsed.hostname)) return 'unknown'

      const response = await fetchImpl(target, {
        cache: 'no-store',
        redirect: 'manual',
        signal: controller.signal,
      })
      try {
        void Promise.resolve(response.body?.cancel?.()).catch(() => {})
      } catch {
        // Probe results use response headers even if body cleanup fails.
      }
      if (controller.signal.aborted) return 'unknown'

      const { status } = response
      if (!REDIRECT_STATUSES.has(status)) {
        if (!Number.isInteger(status) || status < 200 || status >= 600 || (status >= 300 && status < 400)) {
          return 'unknown'
        }
        return isReachableStatus(status) ? 'online' : 'offline'
      }

      const location = response.headers?.get('location')?.trim()
      if (!location || redirectsRemaining === 0) return 'unknown'
      target = new URL(location, parsed).href
      redirectsRemaining -= 1
    }
    return 'unknown'
  }

  try {
    return await Promise.race([followRedirects(), expired])
  } catch {
    return 'unknown'
  } finally {
    clearTimeout(timer)
  }
}

export async function createInfraStatusSnapshot(urls, options = {}) {
  const {
    fetchImpl = fetch,
    timeoutMs = 12_000,
    generatedAt = new Date(),
    concurrency = 6,
  } = options
  const uniqueUrls = [...new Set(urls.filter((url) => /^https?:\/\//i.test(url)))]
  const entries = new Array(uniqueUrls.length)
  let nextIndex = 0
  const workerCount = Math.min(
    uniqueUrls.length,
    Math.max(1, Number.isFinite(concurrency) ? Math.floor(concurrency) : 6),
  )

  async function probeNext() {
    while (nextIndex < uniqueUrls.length) {
      const index = nextIndex
      nextIndex += 1
      const url = uniqueUrls[index]
      const status = await probeInfraUrl(url, { fetchImpl, timeoutMs })
      if (status !== 'unknown') entries[index] = [url, status]
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => probeNext()))
  const statuses = Object.fromEntries(entries.filter(Boolean))
  return {
    version: 1,
    generatedAt: new Date(generatedAt).toISOString(),
    statuses,
  }
}

export function writeInfraStatusSnapshot(filePath, snapshot) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
}
