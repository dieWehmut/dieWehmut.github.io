import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { createRenderer } from 'vue'
import {
  findForbiddenIntegrationReferences,
  listProjectFiles,
} from './infra-integration-scan.mjs'

const rootFlag = process.argv.indexOf('--root')
const requestedRoot = rootFlag === -1 ? process.env.INFRA_STATUS_ROOT : process.argv[rootFlag + 1]
const root = requestedRoot
  ? path.resolve(requestedRoot)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const checks = []
const reachableStatuses = [200, 201, 204, 206, 401, 403, 429]
const offlineStatuses = [400, 404, 500, 502, 503]
const indeterminateStatuses = [0, 101, 301, 304, 600]
const minute = 60_000
const snapshotPath = '/test-base/infra-status.json'

function check(label, condition) {
  checks.push([label, Boolean(condition)])
}

function http(status) {
  return { status }
}

function failTransport() {
  throw new TypeError('Network request failed')
}

function snapshotResponse(generatedAt, statuses, version = 1) {
  return Response.json({ version, generatedAt: new Date(generatedAt).toISOString(), statuses })
}

const { createInfraStatusSnapshot, probeInfraUrl, readInfraUrls } = await import(
  pathToFileURL(path.join(root, 'scripts/infra-status-snapshot.mjs')).href,
)

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'infra-status-test-'))
try {
  const infraPath = path.join(tempRoot, 'infra.ts')
  fs.writeFileSync(infraPath, `
    const initialInfra = [
      { name: 'Online', url: 'https://online.example' },
      { name: 'Duplicate', url: 'https://online.example' },
      { name: 'Local' },
      { name: 'Created', url: \`https://created.example\` },
    ]
  `, 'utf8')
  check(
    'snapshot reader extracts unique literal URLs from the Infra source file',
    isDeepStrictEqual(readInfraUrls(infraPath), ['https://online.example', 'https://created.example']),
  )
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true })
}

const probeResponses = new Map(
  [...reachableStatuses, ...offlineStatuses, ...indeterminateStatuses].map((status) => [
    'https://status.example/' + status,
    status,
  ]),
)
const generatedAt = '2026-08-21T00:00:00.000Z'
const serverSnapshot = await createInfraStatusSnapshot(
  [...probeResponses.keys(), 'https://timeout.example', 'https://network-failure.example'],
  {
    generatedAt,
    timeoutMs: 40,
    fetchImpl: async (url) => {
      if (url === 'https://network-failure.example') return failTransport()
      if (url === 'https://timeout.example') return new Promise(() => {})
      return http(probeResponses.get(url))
    },
  },
)
check(
  'server snapshot writes only known online and offline results as version 1',
  isDeepStrictEqual(serverSnapshot, {
    version: 1,
    generatedAt,
    statuses: Object.fromEntries([
      ...reachableStatuses.map((status) => ['https://status.example/' + status, 'online']),
      ...offlineStatuses.map((status) => ['https://status.example/' + status, 'offline']),
    ]),
  }),
)

const publicUrl = 'https://public.example/check'
const localUrl = 'http://127.0.0.1:8080/check'
const redirectCalls = []
const checkedRedirects = await createInfraStatusSnapshot([publicUrl, localUrl], {
  fetchImpl: async (url, { redirect }) => {
    redirectCalls.push([url, redirect])
    return new Response(null, { status: 302, headers: { location: localUrl } })
  },
})
check(
  'snapshot checks each redirect target before making another request',
  isDeepStrictEqual(checkedRedirects.statuses, {}) &&
    isDeepStrictEqual(redirectCalls, [[publicUrl, 'manual']]),
)

const sameHostCalls = []
const followedRedirect = await probeInfraUrl(publicUrl, {
  fetchImpl: async (url, { redirect }) => {
    sameHostCalls.push([url, redirect])
    return url === publicUrl
      ? new Response(null, { status: 302, headers: { location: '/new/check' } })
      : http(403)
  },
})
check(
  'server probe follows relative redirects and classifies the final response',
  followedRedirect === 'online' &&
    isDeepStrictEqual(sameHostCalls, [[publicUrl, 'manual'], ['https://public.example/new/check', 'manual']]),
)

let redirectCount = 0
const exhaustedRedirects = await probeInfraUrl(publicUrl, {
  fetchImpl: async () => {
    redirectCount += 1
    return new Response(null, { status: 308, headers: { location: '/redirect/' + redirectCount } })
  },
})
check('server probe stops after five redirects', exhaustedRedirects === 'unknown' && redirectCount === 6)

const allowedLocal = await probeInfraUrl(localUrl, { allowLocal: true, fetchImpl: async () => http(204) })
const malformedRedirect = await probeInfraUrl(publicUrl, {
  fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://[' } }),
})
check(
  'explicit development probes allow a local target and reject a malformed redirect',
  allowedLocal === 'online' && malformedRedirect === 'unknown',
)

function moduleUrl(relativePath, environment = {}, imports = {}) {
  const filePath = path.join(root, relativePath)
  const { outputText } = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    fileName: filePath,
  })
  let moduleSource = outputText.replace(/\bimport\.meta\.env\b/g, JSON.stringify(environment))
  for (const [specifier, url] of Object.entries(imports)) {
    moduleSource = moduleSource.replaceAll("from '" + specifier + "'", 'from ' + JSON.stringify(url))
    moduleSource = moduleSource.replaceAll('from "' + specifier + '"', 'from ' + JSON.stringify(url))
  }
  return 'data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64')
}

const environment = { BASE_URL: '/test-base/', DEV: false }
const probeModuleUrl = moduleUrl('src/composables/urlProbe.ts', environment)
const snapshotModuleUrl = moduleUrl('src/composables/infraStatusSnapshot.ts', environment)
const [probe, snapshotLoader] = await Promise.all([import(probeModuleUrl), import(snapshotModuleUrl)])
const { fetchInfraStatusSnapshot } = snapshotLoader

const freshTime = Date.now() - minute
const oldTime = Date.now() - 26 * 60 * minute
const onlineUrl = 'https://online.example'
const offlineUrl = 'https://offline.example'
const missingUrl = 'https://missing.example'
const statuses = { [onlineUrl]: 'online', [offlineUrl]: 'offline' }
let snapshotRequest
const freshSnapshot = await fetchInfraStatusSnapshot(async (input, options) => {
  snapshotRequest = [input, options]
  return snapshotResponse(freshTime, { ...statuses, [missingUrl]: 'unknown' })
})
check(
  'browser loads the same-origin version 1 snapshot and filters invalid statuses',
  freshSnapshot?.generatedAt === freshTime &&
    freshSnapshot?.stale === false &&
    isDeepStrictEqual(freshSnapshot?.statuses, statuses) &&
    new URL(snapshotRequest[0], 'https://pages.example').pathname === snapshotPath &&
    snapshotRequest[1].cache === 'no-store',
)

for (const [label, age] of [['46 minutes', Date.now() - 46 * minute], ['26 hours', oldTime]]) {
  const staleSnapshot = await fetchInfraStatusSnapshot(async () => snapshotResponse(age, statuses))
  check(
    'browser retains a stale snapshot after ' + label,
    staleSnapshot?.stale === true &&
      staleSnapshot?.generatedAt === age &&
      isDeepStrictEqual(staleSnapshot?.statuses, statuses),
  )
}

const invalidSnapshots = [
  async () => http(304),
  async () => snapshotResponse(freshTime + 12 * minute, statuses),
  async () => snapshotResponse(freshTime, statuses, 2),
  async () => Response.json({ version: 1, generatedAt: 'invalid', statuses }),
]
check(
  'browser rejects unsuccessful responses, unknown schemas and invalid timestamps',
  (await Promise.all(invalidSnapshots.map((fetchImpl) => fetchInfraStatusSnapshot(fetchImpl))))
    .every((snapshot) => snapshot === null),
)

const directCalls = []
const directOnline = await probe.probeDirectUrl(publicUrl, async (input, options) => {
  directCalls.push([input, options.cache, options.redirect, options.mode])
  return http(200)
})
check(
  'browser direct probe uses readable, uncached, redirect-following requests',
  directOnline === 'online' && isDeepStrictEqual(directCalls, [[publicUrl, 'no-store', 'follow', undefined]]),
)

for (const [expected, candidates] of [
  ['online', reachableStatuses],
  ['offline', offlineStatuses],
  ['unknown', indeterminateStatuses],
]) {
  const results = await Promise.all(
    candidates.map((status) => probe.probeDirectUrl(publicUrl, async () => http(status))),
  )
  check('browser direct probes classify HTTP ' + candidates.join('/') + ' as ' + expected,
    results.every((status) => status === expected))
}
check(
  'browser direct probe returns unknown after a transport failure',
  (await probe.probeDirectUrl(publicUrl, failTransport)) === 'unknown',
)

const proxyBase = 'https://probe.example'
const encodedUrl = encodeURIComponent(publicUrl)
const proxyUrl = proxyBase + '/api/ping?url=' + encodedUrl
for (const [verdict, expected] of [[true, 'online'], [false, 'offline']]) {
  const proxyCalls = []
  const result = await probe.probeUrl(publicUrl, {
    isDev: false,
    proxyBase: '  ' + proxyBase + '/// ',
    fetchImpl: async (input) => {
      proxyCalls.push(input)
      return Response.json({ online: verdict })
    },
  })
  check(
    'remote HTTP 200 boolean verdict is authoritative for ' + expected,
    result === expected && isDeepStrictEqual(proxyCalls, [proxyUrl]),
  )
}

const proxyFailures = [
  ['non-200 response', () => Response.json({ online: true }, { status: 201 })],
  ['non-boolean verdict', () => Response.json({ online: 'false' })],
  ['missing verdict', () => Response.json({})],
  ['malformed body', () => new Response('invalid JSON')],
  ['transport failure', failTransport],
]
for (const [failure, getResponse] of proxyFailures) {
  const attempts = []
  const verdict = await probe.probeUrl(publicUrl, {
    isDev: false,
    proxyBase,
    fetchImpl: async (input) => {
      attempts.push(input)
      return input === proxyUrl ? getResponse() : http(204)
    },
  })
  check(
    'remote proxy falls back to a direct request after a ' + failure,
    verdict === 'online' && isDeepStrictEqual(attempts, [proxyUrl, publicUrl]),
  )
}

const probeSignals = []
const parentController = new AbortController()
const afterProxyTimeout = await probe.probeUrl(publicUrl, {
  isDev: false,
  proxyBase,
  remoteTimeoutMs: 5,
  signal: parentController.signal,
  fetchImpl: async (input, { signal }) => {
    probeSignals.push(signal)
    return input === proxyUrl ? new Promise(() => {}) : http(200)
  },
})
check(
  'proxy timeout preserves time for a direct request',
  afterProxyTimeout === 'online' && probeSignals.length === 2 &&
    probeSignals[0].aborted && probeSignals[1] === parentController.signal && !parentController.signal.aborted,
)

const localProxyCalls = []
const devVerdict = await probe.probeUrl(publicUrl, {
  isDev: true,
  proxyBase,
  fetchImpl: async (input) => {
    localProxyCalls.push(input)
    return Response.json({ online: true })
  },
})
check(
  'development dispatcher selects the same-origin proxy',
  devVerdict === 'online' && isDeepStrictEqual(localProxyCalls, ['/api/ping?url=' + encodedUrl]),
)
check(
  'local proxy returns unknown for non-200 responses and failed requests',
  (await probe.probeProxyUrl(publicUrl, async () => Response.json({ online: false }, { status: 502 }))) === 'unknown' &&
    (await probe.probeProxyUrl(publicUrl, failTransport)) === 'unknown',
)

const { createApp } = createRenderer({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null,
})
const composableUrl = moduleUrl('src/composables/useUrlStatus.ts', environment, {
  vue: import.meta.resolve('vue'),
  './urlProbe': probeModuleUrl,
  './infraStatusSnapshot': snapshotModuleUrl,
})
let scenarioId = 0

async function usingStatusComposable(fetchImpl, run) {
  // Each graph isolates the composable's shared snapshot cache. Vue still
  // invokes the real setup and onBeforeUnmount lifecycle.
  const { useUrlStatus } = await import(composableUrl + '#' + ++scenarioId)
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetchImpl
  let api
  let mounted = false
  const app = createApp({
    setup() {
      api = useUrlStatus()
      return () => null
    },
  })
  function unmount() {
    if (!mounted) return
    app.unmount()
    mounted = false
  }
  try {
    app.mount({})
    mounted = true
    await run(api, unmount)
  } finally {
    unmount()
    globalThis.fetch = originalFetch
  }
}

function isSnapshotRequest(input) {
  return new URL(String(input), 'https://pages.example').pathname === snapshotPath
}

let liveStatus = 503
let liveRequests = 0
await usingStatusComposable(async (input) => {
  if (isSnapshotRequest(input)) return snapshotResponse(freshTime, statuses)
  liveRequests += 1
  return liveStatus ? http(liveStatus) : failTransport()
}, async ({ statusMap, snapshotMeta, checkUrl }) => {
  const initialCheck = checkUrl(onlineUrl)
  check('composable reports checking before the first result', statusMap[onlineUrl]?.status === 'checking')
  await initialCheck
  check(
    'initial check uses a fresh online snapshot without a live request',
    liveRequests === 0 && statusMap[onlineUrl]?.status === 'online' && snapshotMeta.generatedAt === freshTime,
  )

  await checkUrl(onlineUrl, { force: true })
  check(
    'force performs a live check and allows a definite offline result to replace the fresh snapshot',
    liveRequests === 1 && statusMap[onlineUrl]?.status === 'offline',
  )

  liveStatus = 0
  await checkUrl(onlineUrl, { force: true })
  check(
    'an unknown live result can use a fresh online snapshot',
    liveRequests === 2 && statusMap[onlineUrl]?.status === 'online' &&
      isDeepStrictEqual(statusMap[onlineUrl]?.snapshot, { status: 'online', generatedAt: freshTime }),
  )

  await checkUrl(offlineUrl)
  check(
    'a fresh offline snapshot can supply the verdict after an unknown live check',
    liveRequests === 3 && statusMap[offlineUrl]?.status === 'offline' &&
      isDeepStrictEqual(statusMap[offlineUrl]?.snapshot, { status: 'offline', generatedAt: freshTime }),
  )
})

await usingStatusComposable(async (input) => {
  if (isSnapshotRequest(input)) return snapshotResponse(oldTime, statuses)
  if (input === missingUrl) return http(204)
  return failTransport()
}, async ({ checkUrls, statusMap }) => {
  await checkUrls([onlineUrl, offlineUrl, missingUrl])
  check(
    'stale online and offline snapshots remain historical when the live result is unknown',
    [onlineUrl, offlineUrl].every((url) =>
      statusMap[url]?.status === 'unknown' &&
      isDeepStrictEqual(statusMap[url]?.snapshot, { status: statuses[url], generatedAt: oldTime }),
    ),
  )
  check('a valid live probe works without a snapshot entry', statusMap[missingUrl]?.status === 'online')
})

function waitForRequests() {
  return new Promise(setImmediate)
}

function controlledFetch() {
  const started = []
  const inFlight = new Set()
  let peak = 0
  const fetchImpl = async (input, { signal }) => {
    if (isSnapshotRequest(input)) return http(404)
    let resolve
    const response = new Promise((done) => { resolve = done })
    const request = { input, signal, finish: (status = 204) => resolve(http(status)) }
    started.push(request)
    inFlight.add(request)
    peak = Math.max(peak, inFlight.size)
    return response.finally(() => inFlight.delete(request))
  }
  return { fetchImpl, started, inFlight, peak: () => peak }
}

const overlapping = controlledFetch()
await usingStatusComposable(overlapping.fetchImpl, async ({ checkUrls, checkUrl, statusMap }) => {
  const urls = Array.from({ length: 7 }, (_, index) => 'https://queued.example/' + index)
  const pending = [
    checkUrls(urls.slice(0, 4)),
    checkUrls([urls[0], ...urls.slice(4, 6)]),
    checkUrl(urls[6]),
  ]
  await waitForRequests()
  check('overlapping URL batches and direct checks share three live slots', overlapping.inFlight.size === 3)
  for (let round = 0; round < urls.length; round += 1) {
    for (const request of overlapping.inFlight) request.finish()
    await waitForRequests()
  }
  await Promise.all(pending)
  check(
    'queue deduplicates overlapping requests and finishes all URLs within the shared cap',
    overlapping.peak() === 3 && overlapping.started.length === urls.length &&
      urls.every((url) => statusMap[url]?.status === 'online'),
  )
})

const superseded = controlledFetch()
await usingStatusComposable(superseded.fetchImpl, async ({ checkUrl, statusMap }) => {
  const earlier = checkUrl(onlineUrl)
  await waitForRequests()
  const latest = checkUrl(onlineUrl, { force: true })
  await waitForRequests()
  check(
    'force aborts an older request and starts a new one',
    superseded.started.length === 2 && superseded.started[0].signal.aborted === true,
  )
  superseded.started[1]?.finish(200)
  await waitForRequests()
  superseded.started[0]?.finish(503)
  await waitForRequests()
  for (const request of superseded.inFlight) request.finish(503)
  await Promise.all([earlier, latest])
  check('a late superseded response cannot overwrite the forced result', statusMap[onlineUrl]?.status === 'online')
})

const disposed = controlledFetch()
await usingStatusComposable(disposed.fetchImpl, async ({ checkUrls, statusMap }, unmount) => {
  const batch = checkUrls([onlineUrl, offlineUrl, missingUrl, 'https://queued-after-unmount.example'])
  await waitForRequests()
  const before = JSON.stringify(statusMap)
  unmount()
  for (const request of disposed.inFlight) request.finish()
  await waitForRequests()
  for (const request of disposed.inFlight) request.finish()
  await batch
  check(
    'unmount aborts active probes and discards queued work and late writes',
    disposed.started.length === 3 && disposed.started.every(({ signal }) => signal.aborted) &&
      JSON.stringify(statusMap) === before,
  )
})

const envSource = fs.readFileSync(path.join(root, 'src/vite-env.d.ts'), 'utf8')
check('Vite env declares the Infra proxy setting', /VITE_INFRA_PROBE_URL\?:\s*string/.test(envSource))

const removedComposable = path.join(root, 'src/composables', `use${'Ku' + 'ma'}Status.ts`)
check('status-page integration composable is removed', !fs.existsSync(removedComposable))

const trackedPaths = listProjectFiles(root)
const forbiddenReferences = findForbiddenIntegrationReferences(root, trackedPaths)
check(
  'tracked application and starter files contain no status-page product integration',
  forbiddenReferences.pathMatches.length === 0 && forbiddenReferences.contentMatches.length === 0,
)

const deploySource = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
check(
  'GitHub Pages deployment enforces the Infra status regression',
  /pnpm (?:run )?test:infra-status/.test(deploySource),
)
check(
  'GitHub Pages deployment injects the Infra proxy setting',
  /VITE_INFRA_PROBE_URL:\s*\$\{\{ vars\.VITE_INFRA_PROBE_URL \|\| secrets\.API_PROXY_BASE \}\}/.test(deploySource),
)
check(
  'production build generates the Infra snapshot',
  packageJson.scripts?.['infra:status:sync'] === 'node scripts/generate-infra-status.mjs' &&
    /infra:status:sync/.test(packageJson.scripts?.build || ''),
)
check(
  'GitHub Pages refreshes the Infra snapshot on a schedule',
  /schedule:\s*\r?\n\s*- cron:\s*['"]?[^'"\r\n]+/.test(deploySource),
)

const sourceStarterReadmePath = 'src/data/site/starter-readme.md'
const infraReadmePaths = fs.existsSync(path.join(root, sourceStarterReadmePath))
  ? [
      'README.md',
      sourceStarterReadmePath,
      'src/data/site/starter-readme.en.md',
      'src/data/site/starter-readme.ja.md',
      'src/data/site/starter-readme.zh-TW.md',
    ]
  : [
      'README.md',
      'docs/README.en.md',
      'docs/README.ja.md',
      'docs/README.zh-TW.md',
    ]
check(
  'source and template READMEs document the Infra probe contract',
  infraReadmePaths.every((relative) => {
    const readmePath = path.join(root, relative)
    if (!fs.existsSync(readmePath)) return false
    const source = fs.readFileSync(readmePath, 'utf8')
    return source.includes('VITE_INFRA_PROBE_URL') &&
      source.includes('HTTP') &&
      source.includes('`200`') &&
      source.includes('`2xx`') &&
      source.includes('`Unavailable`') &&
      source.includes('CORS') &&
      source.includes('SSRF')
  }),
)

const pingProxySource = fs
  .readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
  .match(/function pingProxy\(\): Plugin \{[\s\S]*?\r?\n\}\r?\n\r?\nexport default/)?.[0] ?? ''
check(
  'local ping proxy uses the shared collector and exposes indeterminate results',
  /probeInfraUrl\(url,\s*\{\s*allowLocal:\s*true/.test(pingProxySource) &&
    /if \(status === 'unknown'\) \{\s*writeJson\(res, \{ error: [^}]+\}, 502\)/.test(pingProxySource) &&
    /writeJson\(res, \{ online: status === 'online' \}\)/.test(pingProxySource),
)

const failures = checks.filter(([, ok]) => !ok)
for (const [label, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`)
if (failures.length) process.exitCode = 1
