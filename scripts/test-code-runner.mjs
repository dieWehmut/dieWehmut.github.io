import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { createSmokeRunner } from './sandkasten-smoke.mjs'
import { parseCodeFenceInfo, runnerForFence } from '../src/utils/codeFence.mjs'

const read = (file) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const compiled = ts.transpileModule(read('src/utils/codeRunner.ts'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText
const base = 'https://runner.example/api'
const request = { language: 'python', source: 'print(42)' }
const queued = { jobId: 'job #1', status: 'JOB_STATUS_QUEUED' }
const success = { status: 'JOB_STATUS_SUCCEEDED', stdout: '42\n', durationMs: 0 }
const error = (status, body = {}, headers = {}) => Response.json(body, { status, headers })

function runner(replies = [], backendApiUrl = base + '/') {
  const exports = {}
  const calls = []
  const delays = []
  let now = Date.parse('2030-01-01T00:00:00Z')
  const start = now
  runInNewContext(compiled, {
    exports,
    require(id) {
      assert.equal(id, '../data/site/config')
      return { default: { codeRunner: { backendApiUrl } } }
    },
    URL, TextEncoder, AbortController, clearTimeout,
    Date: { now: () => now, parse: Date.parse },
    performance: { now: () => now - start },
    setTimeout(fn, delay) {
      if (delay > 2000) return setTimeout(fn, delay)
      delays.push(delay)
      now += delay
      return setTimeout(fn, 0)
    },
    async fetch(url, options) {
      calls.push({ url, options })
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      if (!reply) throw new Error('Unexpected request')
      return reply instanceof Response ? reply : Response.json(reply)
    },
  })
  return {
    run: (input = request, timeoutMs) => exports.runCode(input, timeoutMs),
    advance(ms) { now += ms },
    calls, delays,
  }
}

test('Markdown code fences opt in per article or per block and exclude attachments', () => {
  const resolve = (info, article = false) => runnerForFence(parseCodeFenceInfo(info), article)
  assert.equal(resolve('py'), '')
  assert.equal(resolve('py', true), 'python')
  assert.equal(resolve('C++ runnable'), 'cpp')
  assert.equal(resolve('js run=true'), 'javascript')
  assert.equal(resolve('dot render'), 'graphviz')
  for (const info of ['go no-run', 'python runner=off', 'file input.py lang=python', 'ts file="index.ts"', 'mermaid', 'unknown']) {
    assert.equal(resolve(info, true), '', info)
  }
})

test('anonymous JSON submit carries files and stdin, then polls only the submitted job with backoff', async () => {
  const { run, calls, delays } = runner([
    queued, { status: 'JOB_STATUS_VALIDATING' }, { ...queued, status: 'JOB_STATUS_COMPILING' },
    { status: 'JOB_STATUS_RUNNING' }, success,
  ])
  const files = [{ name: 'input.txt', content: 'hello' }]
  const progress = []
  const result = await run({
    language: 'golang', source: 'package main\nfunc main(){}', stdin: 'data', files,
    onProgress: (event) => progress.push(event.status),
  })
  assert.equal(result.status, 'success')
  assert.equal(result.stdout, '42\n')
  assert.equal(result.durationMs, 0)
  assert.deepEqual(progress, ['queued', 'validating', 'compiling', 'running'])
  assert.deepEqual(delays, [500, 1000, 2000, 2000])
  assert.equal(calls.length, 5)
  const submit = calls[0]
  assert.equal(submit.url, base + '/v1/go/run')
  assert.equal(submit.options.method, 'POST')
  assert.deepEqual(Object.entries(submit.options.headers), [['content-type', 'application/json']])
  assert.deepEqual(JSON.parse(submit.options.body), {
    source: 'package main\nfunc main(){}', stdin: 'data', files, wait: false,
  })
  for (const { options } of calls) {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
  }
  for (const { url, options } of calls.slice(1)) {
    assert.equal(url, base + '/v1/jobs/job%20%231')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.headers, undefined)
    assert.equal(options.body, undefined)
  }
})

test('429 on submission shares Retry-After across blocks and permits a fresh run after expiry', async () => {
  const { run, advance, calls } = runner([error(429, { message: 'private' }, { 'Retry-After': '12' }), success])
  const limited = await run()
  assert.equal(limited.status, 'rate_limited')
  assert.match(limited.message, /12 秒/)
  assert.doesNotMatch(limited.message, /private/)
  advance(3100)
  assert.match((await run({ language: 'r', source: '1' })).message, /9 秒/)
  assert.equal(calls.length, 1)
  advance(8900)
  assert.equal((await run()).status, 'success')
  assert.equal(calls.length, 2)
})

test('429 while polling honors HTTP dates and does not retry a submitted job', async () => {
  const { run, calls } = runner([queued, error(429, {}, { 'Retry-After': 'Tue, 01 Jan 2030 00:00:10 GMT' })])
  const result = await run()
  assert.equal(result.status, 'rate_limited')
  assert.match(result.message, /仍在运行.*10 秒/)
  assert.equal(calls.length, 2)
  const fallback = await runner([new Response('slow down', { status: 429 })]).run()
  assert.match(fallback.message, /5 秒/)
})

test('unsupported languages are distinct from expired jobs or service failures', async () => {
  for (const reply of [
    error(400, { message: 'unsupported language python' }),
    error(422, { error: { code: 'RUNTIME_NOT_ENABLED' } }),
    error(404),
    { status: 'JOB_STATUS_SYSTEM_ERROR', errorMessage: 'runtime python is not installed' },
  ]) {
    const result = await runner([reply]).run()
    assert.equal(result.status, 'unsupported')
    assert.match(result.message, /python/)
  }
  const gone = await runner([queued, error(404)]).run()
  assert.equal(gone.status, 'runtime_error')
  assert.match(gone.message, /过期/)
  for (const reply of [
    error(500, { message: 'private details' }), new Error('private details'),
    { status: 'JOB_STATUS_SYSTEM_ERROR', errorMessage: 'private details', stderr: 'private details' },
  ]) {
    const result = await runner([reply]).run()
    assert.equal(result.status, 'runtime_error')
    assert.doesNotMatch(JSON.stringify(result), /private/)
  }
})

test('terminal results distinguish cancellations, resource limits, and compilation diagnostics', async () => {
  for (const [status, expected, message] of [
    ['CANCELED', 'canceled', /已取消/],
    ['TIME_LIMIT_EXCEEDED', 'timeout', /时间/],
    ['MEMORY_LIMIT_EXCEEDED', 'runtime_error', /内存/],
    ['OUTPUT_LIMIT_EXCEEDED', 'runtime_error', /输出/],
    ['RUNTIME_FAILED', 'runtime_error', /执行失败/],
  ]) {
    const { run, calls } = runner([{ status: 'JOB_STATUS_' + status }])
    const result = await run()
    assert.equal(result.status, expected)
    assert.match(result.message, message)
    assert.equal(calls.length, 1)
  }
  const result = await runner([{
    status: 'JOB_STATUS_COMPILE_FAILED', compileStdout: 'warning',
    compileStderr: 'syntax error', stderr: 'failed: /workspace/.laeufer-bin/main',
  }]).run()
  assert.equal(result.status, 'compile_error')
  assert.match(result.stderr, /warning\nsyntax error\nfailed/)
  assert.doesNotMatch(result.stderr, /laeufer-bin/)
})

test('invalid job IDs, malformed responses and unknown states do not start extra requests', async () => {
  for (const replies of [
    [new Response('not JSON')], [{ ...queued, jobId: '' }], [{ ...queued, jobId: '..' }],
    [{ ...queued, status: 'unknown' }], [queued, { ...success, jobId: 'wrong' }],
  ]) {
    const count = replies.length
    const { run, calls } = runner(replies)
    assert.equal((await run()).status, 'runtime_error')
    assert.equal(calls.length, count)
  }
  const { run, calls } = runner([queued])
  const result = await run(request, 1)
  assert.equal(result.status, 'timeout')
  assert.match(result.message, /仍在运行/)
  assert.equal(calls.length, 1)
})

test('missing or credential-bearing URLs and incomplete Go examples never leave the page', async () => {
  for (const url of ['', 'not a url', 'https://user:example@runner.example', base + '?key=example', 'file:///tmp']) {
    const { run, calls } = runner([], url)
    assert.equal((await run()).status, 'unsupported')
    assert.equal(calls.length, 0)
  }
  const { run, calls } = runner()
  assert.equal((await run({ language: 'go', source: 'package main' })).status, 'unsupported')
  assert.equal(calls.length, 0)
})

async function localApi(t, respond) {
  const server = createServer(respond)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  return 'http://127.0.0.1:' + server.address().port
}

test('smoke command verifies browser-origin CORS, JSON submissions and GET polls against a local API', async (t) => {
  const origin = new URL(read('src/data/site/config.ts').match(/siteUrl:\s*['"]([^'"]+)/)[1]).origin
  const requests = []
  const apiUrl = await localApi(t, async (req, res) => {
    let payload = ''
    for await (const chunk of req) payload += chunk
    requests.push({ method: req.method, path: req.url, headers: req.headers, payload })
    res.setHeader('Access-Control-Allow-Origin', origin)
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.writeHead(204).end()
      return
    }
    const jobId = req.url.startsWith('/v1/go/') || req.url.endsWith('/go') ? 'go' : 'python'
    const stdout = jobId === 'go' ? 'sandkasten-smoke {"runner":"sandkasten"}\n' : 'sandkasten-smoke 42\n'
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(req.method === 'POST' ? { ...queued, jobId } : { ...success, jobId, stdout }))
  })
  const cli = fileURLToPath(new URL('./smoke-code-runner.mjs', import.meta.url))
  const { stdout } = await promisify(execFile)(process.execPath, [cli], {
    env: { VITE_CODE_RUNNER_API_URL: apiUrl }, timeout: 15000,
  })
  assert.ok(stdout.includes(origin))
  assert.deepEqual(requests.map((req) => req.method + ' ' + req.path), [
    'OPTIONS /v1/go/run', 'POST /v1/go/run', 'GET /v1/jobs/go',
    'OPTIONS /v1/python/run', 'POST /v1/python/run', 'GET /v1/jobs/python',
  ])
  for (const { method, headers, payload } of requests) {
    assert.equal(headers.origin, origin)
    assert.equal(headers.authorization, undefined)
    assert.equal(headers.cookie, undefined)
    if (method === 'OPTIONS') {
      assert.equal(headers['access-control-request-method'], 'POST')
      assert.equal(headers['access-control-request-headers'], 'content-type')
    }
    if (method === 'POST') {
      assert.equal(headers['content-type'], 'application/json')
      const body = JSON.parse(payload)
      assert.equal(body.stdin, '')
      assert.equal(body.wait, false)
      assert.ok(body.source.includes('sandkasten-smoke'))
    } else {
      assert.equal(headers['content-type'], undefined)
    }
  }
})

test('smoke stops before sending code on a failed preflight and suppresses HTTP error bodies', async (t) => {
  const origin = 'https://site.example'
  const methods = []
  let allowPost = false
  const apiUrl = await localApi(t, (req, res) => {
    methods.push(req.method)
    res.setHeader('Access-Control-Allow-Origin', origin)
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', 'content-type')
      if (allowPost) res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.writeHead(204).end()
      return
    }
    res.writeHead(429).end('private error details')
  })
  const { run } = createSmokeRunner({ apiUrl, origin })
  await assert.rejects(run(request), /preflight/)
  assert.deepEqual(methods, ['OPTIONS'])
  allowPost = true
  await assert.rejects(run(request), { message: 'POST HTTP 429 (Retry-After not exposed)' })
  assert.deepEqual(methods, ['OPTIONS', 'OPTIONS', 'POST'])
})
