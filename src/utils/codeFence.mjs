// Markdown rendering and the static Pages build must agree on which blocks can run.
const RUNNER_ALIASES = {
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

const KNOWN_RUNNERS = new Set([
  'go', 'assembly', 'c', 'cpp', 'rust', 'zig', 'vlang', 'nim', 'pascal', 'fortran',
  'python', 'javascript', 'typescript', 'ruby', 'perl', 'php', 'lua', 'r', 'julia', 'dart', 'crystal', 'bash',
  'java', 'kotlin', 'scala', 'clojure', 'gleam',
  'csharp', 'fsharp',
  'haskell', 'ocaml', 'elixir', 'erlang', 'racket', 'lean4', 'coq', 'prolog',
  'html', 'css', 'scss', 'tsx', 'vue3', 'qml', 'nextjs',
  'tailwindcss',
  'markdown', 'mdx', 'latex', 'typst', 'graphviz',
  'octave',
  'sql',
  'gdscript', 'nextflow', 'wdl',
  'mojo', 'cangjie', 'swift',
])

function resolveCodeRunner(lang) {
  const requestedLang = (lang || '').trim().split(/\s+/)[0].toLowerCase()
  const canonical = RUNNER_ALIASES[requestedLang] || requestedLang
  return KNOWN_RUNNERS.has(canonical) ? canonical : ''
}

function stripFenceMetaQuotes(value) {
  return value.trim().replace(/^['"]|['"]$/g, '')
}

function languageFromFileName(fileName) {
  const basename = fileName.trim().split('/').pop() || ''
  const extension = basename.includes('.') ? basename.split('.').pop()?.toLowerCase() || '' : ''
  switch (extension) {
    case 'c':
      return 'c'
    case 'cc':
    case 'cpp':
    case 'cxx':
    case 'h':
    case 'hpp':
      return 'cpp'
    case 'go':
      return 'go'
    case 'js':
      return 'javascript'
    case 'json':
      return 'json'
    case 'md':
      return 'markdown'
    case 'ps1':
      return 'powershell'
    case 'r':
      return 'r'
    case 'ts':
      return 'typescript'
    case 'xml':
    case 'html':
      return 'html'
    case 'yaml':
    case 'yml':
      return 'yaml'
    case 'css':
    case 'scss':
    case 'vue':
    case 'tsx':
    case 'mdx':
    case 'sql':
    case 'rs':
    case 'py':
    case 'rb':
    case 'php':
    case 'lua':
    case 'dart':
    case 'kt':
    case 'swift':
      return extension === 'rs' ? 'rust'
        : extension === 'py' ? 'python'
          : extension === 'rb' ? 'ruby'
            : extension === 'kt' ? 'kotlin'
              : extension
    default:
      return extension || ''
  }
}

function isTruthyFenceOption(value) {
  const normalized = stripFenceMetaQuotes(value).trim().toLowerCase()
  return normalized === '' || normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on'
}

function isFalsyFenceOption(value) {
  const normalized = stripFenceMetaQuotes(value).trim().toLowerCase()
  return normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off'
}

function parseFenceRunnable(tokens) {
  for (const token of tokens) {
    const normalized = token.trim().toLowerCase()
    if (normalized === 'run' || normalized === 'render' || normalized === 'runnable') return true
    if (normalized === 'norun' || normalized === 'no-run' || normalized === 'no-render') return false

    const match = token.match(/^(?:run|render|runnable|runner|executable)=(.+)$/i)
    if (!match) continue
    if (isFalsyFenceOption(match[1])) return false
    if (isTruthyFenceOption(match[1])) return true
  }

  return null
}

function tokenizeFenceInfo(info) {
  const source = info || ''
  const tokens = []
  let current = ''
  let quote = ''

  for (const character of source) {
    if (quote) {
      current += character
      if (character === quote) quote = ''
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      current += character
      continue
    }
    if (/\s/.test(character)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += character
  }

  if (current) tokens.push(current)
  return tokens
}

export function parseCodeFenceInfo(info) {
  const tokens = tokenizeFenceInfo(info)
  if (!tokens.length) return { lang: '', fileName: '', runnable: null }
  const runnable = parseFenceRunnable(tokens)

  let fileName = ''
  let explicitLang = ''
  let firstToken = ''
  let firstTokenIsLang = false

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (index === 0) firstToken = token

    const fileMatch = token.match(/^(?:file|filename|path)=(.+)$/i)
    if (fileMatch) {
      if (!fileName) fileName = stripFenceMetaQuotes(fileMatch[1])
      continue
    }

    const langMatch = token.match(/^(?:lang|language)=(.+)$/i)
    if (langMatch) {
      if (!explicitLang) explicitLang = stripFenceMetaQuotes(langMatch[1])
      continue
    }

    const lower = token.toLowerCase()
    if (lower === 'file') {
      if (!fileName && tokens[index + 1]) fileName = stripFenceMetaQuotes(tokens[index + 1])
      index += 1
      continue
    }

    if (index === 0 && !/^[\w-]+=/.test(token)) firstTokenIsLang = true
  }

  let lang = explicitLang
  if (!lang && firstTokenIsLang) lang = stripFenceMetaQuotes(firstToken)
  if (!lang && fileName) lang = languageFromFileName(fileName)

  return { lang, fileName, runnable }
}

export function runnerForFence(fence, enabled = false) {
  if (fence.fileName || !(fence.runnable ?? enabled)) return ''
  return resolveCodeRunner(fence.lang)
}

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/

/**
 * Match a CommonMark opening code fence: up to three spaces of indentation,
 * then at least three backticks or tildes. A backtick fence may not carry a
 * backtick in its info string, while tilde fences accept any info string.
 */
export function matchCodeFenceOpen(line) {
  const match = FENCE_OPEN.exec(line || '')
  if (!match) return null
  const marker = match[2]
  const info = match[3]
  if (marker[0] === '`' && info.includes('`')) return null
  return { char: marker[0], length: marker.length, info: info.trim() }
}

/**
 * A closing fence uses the same character as the opening fence, is at least as
 * long, may be indented up to three spaces and carries no info string.
 */
export function isCodeFenceClose(line, fence) {
  if (!fence) return false
  const match = FENCE_CLOSE.exec(line || '')
  if (!match) return false
  const marker = match[1]
  return marker[0] === fence.char && marker.length >= fence.length
}

/**
 * Split Markdown into alternating prose and fenced code segments. Joining the
 * segment values reproduces the input exactly so callers can rewrite prose
 * without touching code. Unclosed fences extend to the end of the document.
 */
export function splitCodeFenceSegments(source) {
  const text = source || ''
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || []
  const segments = []
  let fence = null
  let buffer = ''
  let fenced = false

  const flush = () => {
    if (!buffer) return
    segments.push({ fenced, value: buffer })
    buffer = ''
  }

  for (const line of lines) {
    const content = line.replace(/\n$/, '').replace(/\r$/, '')
    if (!fence) {
      const opening = matchCodeFenceOpen(content)
      if (opening) {
        flush()
        fence = opening
        fenced = true
        buffer = line
      } else {
        buffer += line
      }
      continue
    }

    buffer += line
    if (isCodeFenceClose(content, fence)) {
      flush()
      fence = null
      fenced = false
    }
  }

  flush()
  return segments
}
