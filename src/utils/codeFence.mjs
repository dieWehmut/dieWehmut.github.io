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

export function parseCodeFenceInfo(info) {
  const tokens = (info || '').trim().split(/\s+/).filter(Boolean)
  if (!tokens.length) return { lang: '', fileName: '', runnable: null }
  const runnable = parseFenceRunnable(tokens)

  const firstToken = tokens[0]
  const firstLower = firstToken.toLowerCase()
  if (firstLower === 'file') {
    const fileName = stripFenceMetaQuotes(tokens[1] || '')
    const explicitLang = tokens
      .slice(2)
      .map((token) => token.match(/^(?:lang|language)=(.+)$/i)?.[1] || '')
      .find(Boolean)
    return {
      lang: explicitLang ? stripFenceMetaQuotes(explicitLang) : languageFromFileName(fileName),
      fileName,
      runnable,
    }
  }

  const fileToken = tokens
    .slice(1)
    .map((token) => token.match(/^(?:file|filename|path)=(.+)$/i)?.[1] || '')
    .find(Boolean)

  return {
    lang: firstToken,
    fileName: fileToken ? stripFenceMetaQuotes(fileToken) : '',
    runnable,
  }
}

export function runnerForFence(fence, enabled = false) {
  if (fence.fileName || !(fence.runnable ?? enabled)) return ''
  return resolveCodeRunner(fence.lang)
}
