import fs from 'node:fs'
import path from 'node:path'
import { Marked } from 'marked'
import { parseCodeFenceInfo, runnerForFence } from '../src/utils/codeFence.mjs'

const markdown = new Marked({ gfm: true })

// Only literal route segments are allowed. Never turn a URL, encoded slash,
// relative path or hidden directory into an output file name.
function publicSegment(value) {
  return typeof value === 'string' &&
    /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(value) &&
    !/^(?:drafts?|private|hidden|unpublished)(?:[-_]|$)/i.test(value)
}

function publicBody(raw) {
  const source = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const header = source.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)
  if (!header) return source.startsWith('---') ? '' : source

  // These flags are absent from generated metadata. Reject ambiguous values
  // instead of exposing an entry point for an unpublished document.
  for (const line of header[1].split('\n')) {
    const field = line.match(/^\s*['"]?(draft|private|hidden|unlisted|published|public|status|visibility)['"]?\s*:\s*(.*)$/i)
    if (!field) continue
    const key = field[1].toLowerCase()
    const value = field[2].split('#')[0].trim().replace(/^['"]|['"]$/g, '').toLowerCase()
    if (['draft', 'private', 'hidden', 'unlisted'].includes(key)) {
      if (!['false', 'no', '0', 'off'].includes(value)) return ''
    } else if (key === 'status' || key === 'visibility') {
      if (!['public', 'published'].includes(value)) return ''
    } else if (!['true', 'yes', '1', 'on'].includes(value)) return ''
  }
  return source.slice(header[0].length)
}

function hasRunnableBlock(body, enabled) {
  if (!body.includes('```') && !body.includes('~~~')) return false
  let found = false
  markdown.walkTokens(markdown.lexer(body), (token) => {
    if (token.type === 'code' && token.text.trim() && runnerForFence(parseCodeFenceInfo(token.lang), enabled)) {
      found = true
    }
  })
  return found
}

export function runnablePostIds(docsRoot, metadata) {
  const root = fs.realpathSync(docsRoot)
  const posts = metadata.filter((doc) => doc.type === 'post' && publicSegment(doc.id))
  const ids = []
  for (const post of posts) {
    if (posts.some((other) => other !== post && other.id.toLowerCase() === post.id.toLowerCase())) continue
    const source = post.path?.match(/^\.\/posts\/(.+)\.md$/i)?.[1]
    if (!source || !source.split('/').every(publicSegment)) continue
    const file = path.resolve(root, post.path)
    if (!fs.existsSync(file) || fs.realpathSync(file) !== file || !fs.statSync(file).isFile()) continue
    const body = publicBody(fs.readFileSync(file, 'utf8'))
    if (hasRunnableBlock(body, post.codeRunner === true)) ids.push(post.id)
  }
  return ids
}
