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
    // Quotes only delimit a token or an option value (`title="demo.py"`).
    // Apostrophes inside prose-like metadata (`js it's demo run`,
    // `python don't file=a.py`) are literal characters, not quote openers.
    if ((character === '"' || character === "'") && (!current || current.endsWith('='))) {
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

const QUOTE_CONTAINER = /^( {0,3}>)([ \t]?)/
const LIST_CONTAINER = /^( {0,3})([*+-]|\d{1,9}[.)])(?:([ \t]+)|$)/
const HORIZONTAL_RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/
const BLANK_LINE = /^[ \t]*$/

function whitespaceWidth(value) {
  let width = 0
  for (const character of value) width += character === '\t' ? 4 : 1
  return width
}

/**
 * Consume at least `columns` columns of leading spaces (tabs count as four).
 * Returns the character count consumed, or -1 when the line has no such
 * indentation.
 */
function consumeIndentColumns(text, columns) {
  let consumedColumns = 0
  let consumedCharacters = 0

  while (consumedColumns < columns) {
    const character = text[consumedCharacters]
    if (character === ' ') {
      consumedColumns += 1
    } else if (character === '\t') {
      consumedColumns += 4
    } else {
      return -1
    }
    consumedCharacters += 1
  }

  return consumedCharacters
}

/**
 * Strip the prefixes of containers that are already open on this line. Missing
 * markers close the container (and anything nested inside it), matching how
 * Markdown blockquotes and list items end.
 */
function stripActiveContainers(line, containers) {
  let position = 0

  for (let index = 0; index < containers.length; index += 1) {
    const container = containers[index]
    const rest = line.slice(position)

    if (container.type === 'quote') {
      const match = QUOTE_CONTAINER.exec(rest)
      if (!match) {
        containers.length = index
        break
      }
      position += match[0].length
      continue
    }

    // Blank lines do not close a list item; they only make it loose.
    if (BLANK_LINE.test(rest)) continue
    const consumed = consumeIndentColumns(rest, container.indent)
    if (consumed === -1) {
      containers.length = index
      break
    }
    position += consumed
  }

  return position
}

/**
 * Open blockquote and list item containers that start on this line. List
 * markers record the content indentation so following lines can be stripped
 * down to the item's own block structure before fence matching.
 */
function openContainers(line, startPosition, containers) {
  let position = startPosition

  while (position < line.length) {
    const rest = line.slice(position)
    if (BLANK_LINE.test(rest)) break

    const quote = QUOTE_CONTAINER.exec(rest)
    if (quote) {
      position += quote[0].length
      containers.push({ type: 'quote' })
      continue
    }

    if (!HORIZONTAL_RULE.test(rest)) {
      const list = LIST_CONTAINER.exec(rest)
      if (list) {
        const leading = list[1].length
        const marker = list[2]
        const whitespace = list[3] || ''
        const measured = whitespaceWidth(whitespace)
        let consumedWhitespace = whitespace.length
        let indentWhitespace = measured
        if (!whitespace) {
          consumedWhitespace = 0
          indentWhitespace = 1
        } else if (measured > 4) {
          consumedWhitespace = 1
          indentWhitespace = 1
        }
        position += leading + marker.length + consumedWhitespace
        containers.push({ type: 'list', indent: leading + marker.length + indentWhitespace })
        continue
      }
    }

    break
  }

  return position
}

function scanProseFenceLine(line, state) {
  let position = stripActiveContainers(line, state.containers)
  position = openContainers(line, position, state.containers)
  const opening = matchCodeFenceOpen(line.slice(position))

  if (opening) {
    state.fence = { char: opening.char, length: opening.length }
    return {
      fenced: true,
      opened: true,
      closed: false,
      containerDepth: state.containers.length,
    }
  }

  return {
    fenced: false,
    opened: false,
    closed: false,
    containerDepth: state.containers.length,
  }
}

/**
 * Stateful fence scanner shared by segment splitting, progressive chunking and
 * math protection. It understands blockquote prefixes and list item content
 * indentation, so a fence nested inside those containers is recognised the
 * same way Marked parses it.
 */
export function createCodeFenceScanner() {
  const state = { containers: [], fence: null }

  return {
    scan(line) {
      const content = line || ''
      if (state.fence) {
        const containerCount = state.containers.length
        const position = stripActiveContainers(content, state.containers)
        if (state.containers.length === containerCount) {
          if (isCodeFenceClose(content.slice(position), state.fence)) {
            state.fence = null
            return {
              fenced: true,
              opened: false,
              closed: true,
              containerDepth: state.containers.length,
            }
          }
          return {
            fenced: true,
            opened: false,
            closed: false,
            containerDepth: state.containers.length,
          }
        }

        // The container that owned the fence ended before this line, so the
        // fenced block ends too and the line is parsed in its new context.
        state.fence = null
        return { ...scanProseFenceLine(content, state), closed: true }
      }

      return scanProseFenceLine(content, state)
    },
    get containerDepth() {
      return state.containers.length
    },
    get inFence() {
      return Boolean(state.fence)
    },
  }
}

/**
 * Split Markdown into alternating prose and fenced code segments. Joining the
 * segment values reproduces the input exactly so callers can rewrite prose
 * without touching code. Unclosed fences extend to the end of the document.
 */
export function splitCodeFenceSegments(source) {
  const text = source || ''
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || []
  const scanner = createCodeFenceScanner()
  const segments = []
  let buffer = ''
  let fenced = false

  const flush = () => {
    if (!buffer) return
    segments.push({ fenced, value: buffer })
    buffer = ''
  }

  for (const line of lines) {
    const content = line.replace(/\n$/, '').replace(/\r$/, '')
    const event = scanner.scan(content)

    if (event.fenced) {
      if (!fenced || event.opened) {
        // Either prose ends at this opening fence, or a container break closed
        // the previous fence just before a new one starts on this line.
        flush()
        fenced = true
        buffer = line
        continue
      }

      buffer += line
      if (event.closed) {
        flush()
        fenced = false
      }
      continue
    }

    if (fenced) {
      // An implicit container break closed the fence before this line.
      flush()
      fenced = false
    }
    buffer += line
  }

  flush()
  return segments
}
