import siteConfig from '../data/site/config'

export type RunStatus = 'success' | 'compile_error' | 'runtime_error' | 'timeout' | 'unsupported' | 'rate_limited' | 'canceled'
export type RunProgressStatus = 'queued' | 'validating' | 'compiling' | 'running'

export type RunResult = {
  status: RunStatus
  stdout: string
  stderr: string
  durationMs: number
  message: string
}

export type RunCodeRequest = {
  language: string
  source: string
  stdin?: string
  files?: RunCodeFile[]
  onProgress?: (progress: RunProgress) => void
}

export type RunCodeFile = {
  name: string
  content: string
}

export type RunProgress = {
  status: RunProgressStatus
  jobId?: string
  elapsedMs: number
}

const GO_SOURCE_LIMIT_BYTES = 32 * 1024
const GO_OUTPUT_LIMIT_BYTES = 64 * 1024
const DEFAULT_TIMEOUT_MS = 180000
const BACKEND_EXECUTABLE_PATH_PATTERN = /\/(?:var\/lib\/sandkasten\/laeufer|tmp\/sandkasten-laeufer[^/\s"']*)\/[0-9a-fA-F-]{36}\/src\/\.laeufer-bin\/main(?:\.exe)?/g
const BACKEND_SOURCE_PATH_PATTERN = /\/(?:var\/lib\/sandkasten\/laeufer|tmp\/sandkasten-laeufer[^/\s"']*)\/[0-9a-fA-F-]{36}\/src/g
const RUNNER_INTERNAL_FILE_PATTERN = /(^|[\s"'`(=:])(?:(?:\.\/|\/workspace\/)?\.laeufer-(?:bin|cache|tmp)\/[^\s"'`<>),]+|\/workspace\/\.laeufer-(?:bin|cache|tmp)\b)(?:\s+\d+(?:\.\d+)?\s*(?:b|kb|kib|mb|mib|gb|gib))?/gi
const encoder = new TextEncoder()

function emptyResult(status: RunStatus, message: string, durationMs = 0): RunResult {
  return {
    status,
    stdout: '',
    stderr: '',
    durationMs,
    message: redactBackendDetails(message),
  }
}

const LANGUAGE_ALIASES: Record<string, string> = {
  'golang': 'go',
  'rscript': 'r',
  'c++': 'cpp', 'cc': 'cpp', 'cxx': 'cpp', 'hpp': 'cpp',
  'c#': 'csharp', 'cs': 'csharp',
  'f#': 'fsharp', 'fs': 'fsharp', 'fsx': 'fsharp',
  'js': 'javascript', 'node': 'javascript',
  'ts': 'typescript',
  'py': 'python', 'python3': 'python',
  'rb': 'ruby',
  'sh': 'bash', 'shell': 'bash',
  'asm': 'assembly', 'gas': 'assembly',
  'md': 'markdown',
  'dot': 'graphviz',
  'typ': 'typst',
  'vue': 'vue3', 'vuejs': 'vue3',
  'next': 'nextjs', 'next.js': 'nextjs',
  'kt': 'kotlin', 'kts': 'kotlin',
  'jl': 'julia',
  'ex': 'elixir', 'exs': 'elixir',
  'erl': 'erlang',
  'rkt': 'racket',
  'pl': 'prolog',
  'perl5': 'perl',
  'clj': 'clojure', 'cljs': 'clojure',
  'ml': 'ocaml',
  'sqlite': 'sql', 'sqlite3': 'sql',
  'v': 'vlang',
  'tailwind': 'tailwindcss', 'tailwind-css': 'tailwindcss',
  'gd': 'gdscript', 'godot': 'gdscript',
}

function normalizeLanguage(language: string): string {
  const normalized = language.trim().toLowerCase()
  return Object.hasOwn(LANGUAGE_ALIASES, normalized) ? LANGUAGE_ALIASES[normalized] : normalized
}

function byteLength(value: string): number {
  return encoder.encode(value).byteLength
}

function stripGoComments(source: string): string {
  let output = ''
  let index = 0
  let mode: 'code' | 'line-comment' | 'block-comment' | 'string' | 'raw-string' | 'rune' = 'code'
  let escaped = false

  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]

    if (mode === 'line-comment') {
      if (char === '\n') {
        output += char
        mode = 'code'
      } else {
        output += ' '
      }
      index += 1
      continue
    }

    if (mode === 'block-comment') {
      if (char === '*' && next === '/') {
        output += '  '
        index += 2
        mode = 'code'
      } else {
        output += char === '\n' ? '\n' : ' '
        index += 1
      }
      continue
    }

    if (mode === 'string') {
      output += char
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        mode = 'code'
      }
      index += 1
      continue
    }

    if (mode === 'raw-string') {
      output += char
      if (char === '`') mode = 'code'
      index += 1
      continue
    }

    if (mode === 'rune') {
      output += char
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === "'") {
        mode = 'code'
      }
      index += 1
      continue
    }

    if (char === '/' && next === '/') {
      output += '  '
      index += 2
      mode = 'line-comment'
      continue
    }

    if (char === '/' && next === '*') {
      output += '  '
      index += 2
      mode = 'block-comment'
      continue
    }

    output += char
    if (char === '"') mode = 'string'
    else if (char === '`') mode = 'raw-string'
    else if (char === "'") mode = 'rune'
    index += 1
  }

  return output
}

function validateGoSource(source: string): RunResult | null {
  if (byteLength(source) > GO_SOURCE_LIMIT_BYTES) {
    return emptyResult('unsupported', '源码超过 32 KB，已取消运行。')
  }

  const cleanSource = stripGoComments(source)
  if (!/(^|\n)\s*package\s+main\b/.test(cleanSource) || !/\bfunc\s+main\s*\(\s*\)/.test(cleanSource)) {
    return emptyResult('unsupported', '该代码块不是完整 Go 程序，请补全 package main 和 func main()。')
  }

  return null
}

function truncateOutput(value: string): string {
  if (byteLength(value) <= GO_OUTPUT_LIMIT_BYTES) return value

  let end = value.length
  while (end > 0 && byteLength(value.slice(0, end)) > GO_OUTPUT_LIMIT_BYTES) {
    end = Math.floor(end * 0.9)
  }

  return `${value.slice(0, end)}\n[output truncated at 64 KB]`
}

function redactBackendDetails(value: string): string {
  if (!value) return ''
  return value
    .replace(BACKEND_EXECUTABLE_PATH_PATTERN, './main')
    .replace(BACKEND_SOURCE_PATH_PATTERN, '/workspace')
    .replace(RUNNER_INTERNAL_FILE_PATTERN, '$1[runner internal file]')
    .replace(/(?:\s*\[runner internal file\]){2,}/g, ' [runner internal files]')
}

function normalizeRunResult(result: Omit<RunResult, 'durationMs'> & { durationMs?: number }, durationMs: number): RunResult {
  const stdout = redactBackendDetails(result.stdout || '')
  const stderr = redactBackendDetails(result.stderr || '')
  const message = redactBackendDetails(result.message || '')

  return {
    status: result.status,
    stdout: truncateOutput(stdout),
    stderr: truncateOutput(stderr),
    durationMs: result.durationMs ?? durationMs,
    message,
  }
}

type BackendJobResponse = {
  jobId?: string
  status?: string
  stdout?: string
  stderr?: string
  compileStdout?: string
  compileStderr?: string
  durationMs?: number | string
  errorMessage?: string
  error?: string | { code?: string; message?: string }
  code?: string
  message?: string
}

function backendStatusToProgressStatus(status: string | undefined): RunProgressStatus | null {
  switch (status) {
    case 'JOB_STATUS_QUEUED':
      return 'queued'
    case 'JOB_STATUS_VALIDATING':
      return 'validating'
    case 'JOB_STATUS_COMPILING':
      return 'compiling'
    case 'JOB_STATUS_RUNNING':
      return 'running'
    default:
      return null
  }
}

function normalizeBackendApiUrl(value: string): string {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return ''
    return url.href.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const timeoutId = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timeoutId)
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function isUnsupported(body: BackendJobResponse | null): boolean {
  const error = body?.error
  const details = [
    body?.code, body?.message, body?.errorMessage, error,
    typeof error === 'object' ? error?.code : null,
    typeof error === 'object' ? error?.message : null,
  ].filter((field) => typeof field === 'string').join(' ').replace(/[_-]/g, ' ')
  return /(?:unsupported|unknown|disabled|unavailable) (?:language|runtime)|(?:language|runtime).{0,80}(?:not (?:found|supported|enabled|installed|available|allowed)|unsupported|disabled|unavailable)/i.test(details)
}

function unsupportedLanguage(language: string, durationMs: number): RunResult {
  return emptyResult('unsupported', `当前服务暂不支持 ${language}，请换用其他语言或在本地运行。`, durationMs)
}

// All runnable blocks on a page share a single service. Do not resubmit a job after a 429.
let retryAt = 0

function retryAfterMs(header: string | null): number {
  if (header) {
    if (/^\d+$/.test(header)) return Number(header) * 1000
    const timestamp = Date.parse(header)
    if (Number.isFinite(timestamp)) return Math.max(0, timestamp - Date.now())
  }
  return 5000
}

function rateLimited(polling: boolean, durationMs: number): RunResult {
  const seconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))
  const reason = polling ? '查询结果过于频繁，任务可能仍在运行。' : '运行请求过于频繁。'
  return emptyResult('rate_limited', `${reason}请在 ${seconds} 秒后重试。`, durationMs)
}

function httpError(
  response: Response,
  body: BackendJobResponse | null,
  language: string,
  polling: boolean,
  durationMs: number,
): RunResult {
  if (response.status === 429) {
    retryAt = Math.max(retryAt, Date.now() + retryAfterMs(response.headers.get('Retry-After')))
    return rateLimited(polling, durationMs)
  }
  if (polling && (response.status === 404 || response.status === 410)) {
    return emptyResult('runtime_error', '找不到任务或结果已过期，请重新运行。', durationMs)
  }
  if (response.status === 408 || response.status === 504) {
    return emptyResult('timeout', '运行服务响应超时，请稍后重试。', durationMs)
  }
  if (response.status === 413) {
    return emptyResult('unsupported', '源码或附属文件过大，请精简后重试。', durationMs)
  }
  if (isUnsupported(body) || (!polling && [404, 501].includes(response.status))) {
    return unsupportedLanguage(language, durationMs)
  }
  if (response.status === 400 || response.status === 422) {
    return emptyResult('runtime_error', '运行请求无效，请检查源码、输入及附属文件。', durationMs)
  }
  return emptyResult('runtime_error', `暂时无法访问运行服务（HTTP ${response.status}），请稍后重试。`, durationMs)
}

function finishJob(job: BackendJobResponse, language: string, elapsedMs: number): RunResult {
  const duration = Number(job.durationMs)
  const durationMs = Number.isFinite(duration) && duration >= 0 ? duration : elapsedMs
  let status: RunStatus = 'runtime_error'
  let message = ''
  switch (job.status) {
    case 'JOB_STATUS_SUCCEEDED':
      status = 'success'
      break
    case 'JOB_STATUS_COMPILE_FAILED':
      status = 'compile_error'
      message = '编译失败，请检查代码。'
      break
    case 'JOB_STATUS_RUNTIME_FAILED':
      message = '程序执行失败，请检查代码和输入。'
      break
    case 'JOB_STATUS_TIME_LIMIT_EXCEEDED':
      status = 'timeout'
      message = '程序超过运行时间限制。'
      break
    case 'JOB_STATUS_MEMORY_LIMIT_EXCEEDED':
      message = '程序超过内存限制。'
      break
    case 'JOB_STATUS_OUTPUT_LIMIT_EXCEEDED':
      message = '程序超过输出限制，请减少输出。'
      break
    case 'JOB_STATUS_CANCELED':
      return emptyResult('canceled', '任务已取消，可重新运行。', durationMs)
    case 'JOB_STATUS_SYSTEM_ERROR':
      if (isUnsupported(job)) return unsupportedLanguage(language, durationMs)
      return emptyResult('runtime_error', '运行服务暂时不可用，请稍后重试。', durationMs)
    default:
      return emptyResult('runtime_error', '运行服务返回了无效的任务状态。', elapsedMs)
  }
  const stderr = [status === 'compile_error' && job.compileStdout, job.compileStderr, job.stderr]
    .filter((text) => typeof text === 'string' && text).join('\n')
  return normalizeRunResult({
    status,
    stdout: typeof job.stdout === 'string' ? job.stdout : '',
    stderr,
    durationMs,
    message,
  }, elapsedMs)
}

async function runInBackend(
  language: string,
  source: string,
  stdin: string,
  timeoutMs: number,
  files: RunCodeFile[] = [],
  onProgress?: (progress: RunProgress) => void
): Promise<RunResult> {
  const apiUrl = normalizeBackendApiUrl(siteConfig.codeRunner.backendApiUrl)
  if (!apiUrl) return emptyResult('unsupported', '运行服务地址未配置或格式不正确。')
  if (Date.now() < retryAt) return rateLimited(false, 0)

  const controller = new AbortController()
  const startedAt = performance.now()
  const elapsed = () => Math.round(performance.now() - startedAt)
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  const request: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
    signal: controller.signal,
  }

  try {
    let response = await fetch(`${apiUrl}/v1/${encodeURIComponent(language)}/run`, {
      ...request,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source, stdin, ...(files.length ? { files } : {}), wait: false }),
    })

    let jobId = ''
    let pollDelayMs = 500
    while (true) {
      const job: BackendJobResponse | null = await response.json().catch(() => null)
      controller.signal.throwIfAborted()
      if (!response.ok) return httpError(response, job, language, Boolean(jobId), elapsed())
      if (!job || (jobId && job.jobId != null && job.jobId !== jobId)) {
        return emptyResult('runtime_error', '运行服务返回的任务无效或不匹配。', elapsed())
      }

      const status = backendStatusToProgressStatus(job.status)
      if (!status) return finishJob(job, language, elapsed())
      if (!jobId) {
        if (typeof job.jobId !== 'string' || !job.jobId.trim() || /^\.\.?$/.test(job.jobId)) {
          return emptyResult('runtime_error', '运行服务未返回有效的任务编号。', elapsed())
        }
        jobId = job.jobId
      }
      onProgress?.({ status, jobId, elapsedMs: elapsed() })
      await sleep(pollDelayMs, controller.signal)
      if (Date.now() < retryAt) return rateLimited(true, elapsed())
      response = await fetch(`${apiUrl}/v1/jobs/${encodeURIComponent(jobId)}`, request)
      pollDelayMs = Math.min(pollDelayMs * 2, 2000)
    }
  } catch {
    if (controller.signal.aborted) {
      return emptyResult('timeout', '等待结果超时，任务可能仍在运行。', elapsed())
    }
    return emptyResult('runtime_error', '无法连接运行服务，请检查网络或稍后重试。', elapsed())
  } finally {
    clearTimeout(timeoutId)
  }
}

export function runCode(request: RunCodeRequest, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<RunResult> {
  const language = normalizeLanguage(request.language)

  if (language === 'go') {
    const validationResult = validateGoSource(request.source)
    if (validationResult) return Promise.resolve(validationResult)
  }

  return runInBackend(
    language,
    request.source,
    request.stdin || '',
    timeoutMs,
    request.files || [],
    request.onProgress,
  )
}
