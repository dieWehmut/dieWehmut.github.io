import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { bundleMarkdownRenderer } from './markdown-test-bundle.mjs'

const root = path.resolve(import.meta.dirname, '..')
const { isSafeUrl, renderMarkdown } = await bundleMarkdownRenderer(root)

const allowedUrls = [
  'https://example.com/path?q=1#frag',
  'http://example.com',
  'HTTP://EXAMPLE.COM/Path',
  'mailto:someone@example.com',
  'mailto:someone@example.com?subject=Hello%20World',
  '/root/path',
  './relative/path.md',
  '../up/path.png',
  'relative/path',
  '#anchor',
  '#',
  '?query=1',
  '//cdn.example.com/asset.js',
  'foo%3Abar.html',
  './docs/foo%3Abar.html',
]

const rejectedUrls = [
  '',
  '   ',
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  '  javascript:alert(1)',
  'java\tscript:alert(1)',
  'java\nscript:alert(1)',
  'java\rscript:alert(1)',
  'java script:alert(1)',
  'java\u00a0script:alert(1)',
  '\u0000javascript:alert(1)',
  'java\u0000script:alert(1)',
  '\u0001javascript:alert(1)',
  'javascript\u0007:alert(1)',
  '\u007fjavascript:alert(1)',
  '\tjavascript:alert(1)',
  'vbscript:msgbox(1)',
  'VBSCRIPT:msgbox(1)',
  'vb\tscript:msgbox(1)',
  'vb\nscript:msgbox(1)',
  'vb script:msgbox(1)',
  'data:text/html,<script>alert(1)</script>',
  'data:text/html;base64,PHNjcmlwdD4=',
  'DATA:text/html,<b>x</b>',
  'da\nta:text/html,<b>x</b>',
  'data:image/svg+xml,<svg onload=alert(1)>',
  'data:text/plain,hello',
  '\u0000data:text/html,<b>x</b>',
  'java%09script:alert(1)',
  'java%20script:alert(1)',
  'vb%09script:msgbox(1)',
  '%6aavascript:alert(1)',
  'data%3atext/html,<b>x</b>',
  'javascript%3Aalert(1)',
  'vbscript%3Amsgbox(1)',
  'data:image/png;base64,AAAA',
  'file:///etc/passwd',
]

test('isSafeUrl allows http, https, mailto, relative and anchor URLs', () => {
  for (const url of allowedUrls) {
    assert.equal(isSafeUrl(url), true, JSON.stringify(url))
  }
})

test('isSafeUrl rejects javascript, vbscript and data URLs including control-character and whitespace obfuscation', () => {
  for (const url of rejectedUrls) {
    assert.equal(isSafeUrl(url), false, JSON.stringify(url))
  }
})

test('raw HTML anchors and images drop unsafe schemes after entity decoding', () => {
  const vectors = [
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="java&#9;script:alert(1)">x</a>',
    '<a href="java&#10;script:alert(1)">x</a>',
    '<a href="java&#13;script:alert(1)">x</a>',
    '<a href="&#0;javascript:alert(1)">x</a>',
    '<a href="&#x6a;avascript&#58;alert(1)">x</a>',
    '<a href="java script:alert(1)">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>',
    '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
  ]
  for (const source of vectors) {
    const html = renderMarkdown(source)
    assert.doesNotMatch(html, /\b(?:href|src)=/, source)
    assert.doesNotMatch(html, /javascript:|vbscript:|data:/i, source)
  }
})

test('isSafeUrl allows raster image data URLs only when image sources opt in', () => {
  for (const mime of ['png', 'jpeg', 'jpg', 'gif', 'webp', 'avif', 'bmp']) {
    const url = `data:image/${mime};base64,AAAA`
    assert.equal(isSafeUrl(url), false, `${url} must stay invalid for href`)
    assert.equal(isSafeUrl(url, { allowImageData: true }), true, url)
  }
  assert.equal(isSafeUrl('data:image/png,raw-bytes', { allowImageData: true }), true)

  for (const url of [
    'data:image/svg+xml,<svg/>',
    'data:text/html,<b>x</b>',
    'data:image/png',
    'data:image/pngX;base64,AAAA',
    'javascript:alert(1)',
    'data%3Atext/html,<b>x</b>',
  ]) {
    assert.equal(isSafeUrl(url, { allowImageData: true }), false, url)
  }
})

test('percent-encoded colons stay relative while encoded dangerous schemes are rejected', () => {
  assert.equal(isSafeUrl('foo%3Abar.html'), true)
  assert.equal(isSafeUrl('./foo%3Abar.html'), true)
  const relative = renderMarkdown('[doc](foo%3Abar.html)')
  assert.match(relative, /href="foo%3Abar\.html"/)
  for (const url of ['javascript%3Aalert(1)', 'vbscript%3Amsgbox(1)', 'data%3Atext/html,<b>x</b>']) {
    assert.equal(isSafeUrl(url), false, url)
  }
})

test('markdown and raw HTML images keep raster data URLs while links and unsafe payloads drop them', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
  const markdownImage = renderMarkdown(`![pixel](${png})`)
  assert.match(markdownImage, /<img\b[^>]*\bsrc="data:image\/png;base64,iVBORw0KGgoAAAANSUhEUg=="/)
  const rawImage = renderMarkdown(`<img src="${png}" alt="pixel">`)
  assert.match(rawImage, /<img\b[^>]*\bsrc="data:image\/png;base64,iVBORw0KGgoAAAANSUhEUg=="/)

  for (const mime of ['jpeg', 'jpg', 'gif', 'webp', 'avif', 'bmp']) {
    const url = `data:image/${mime};base64,AAAA`
    const html = renderMarkdown(`<img src="${url}">`)
    assert.ok(html.includes(`src="${url}"`), mime)
  }

  const link = renderMarkdown(`[click](${png})`)
  assert.doesNotMatch(link, /href=/)
  for (const url of ['data:image/svg+xml,<svg/>', 'data:text/html,<b>x</b>']) {
    const html = renderMarkdown(`<img src="${url}">`)
    assert.doesNotMatch(html, /\bsrc=/, url)
    assert.doesNotMatch(html, /svg|text\/html/i, url)
  }
})

test('markdown links keep safe destinations and strip unsafe ones', () => {
  const safe = renderMarkdown('[ok](https://example.com/a?b=1&c=2)')
  assert.match(safe, /href="https:\/\/example\.com\/a\?b=1&amp;c=2"/)
  const mail = renderMarkdown('[mail](mailto:a@b.c)')
  assert.match(mail, /href="mailto:a@b\.c"/)
  const relative = renderMarkdown('[doc](./docs/a.md)')
  assert.match(relative, /href="\.\/docs\/a\.md"/)
  const anchor = renderMarkdown('[part](#section)')
  assert.match(anchor, /href="#section"/)
  const spaced = renderMarkdown('[x](<java script:alert(1)>)')
  assert.doesNotMatch(spaced, /href=/, 'encoded whitespace in a scheme must not survive')

  for (const destination of ['vbscript:msgbox(1)', 'java&#9;script:alert(1)', 'data:text/html,<b>x</b>']) {
    const html = renderMarkdown('[click](' + destination + ')')
    assert.doesNotMatch(html, /href=/, destination)
  }
})
