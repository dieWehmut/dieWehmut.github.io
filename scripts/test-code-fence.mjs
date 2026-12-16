import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  isCodeFenceClose,
  matchCodeFenceOpen,
  parseCodeFenceInfo,
  runnerForFence,
  splitCodeFenceSegments,
} from '../src/utils/codeFence.mjs'
import { bundleMarkdownRenderer } from './markdown-test-bundle.mjs'

const root = path.resolve(import.meta.dirname, '..')
const { renderMarkdown, splitMarkdownForProgressiveRender, excerptFromMarkdown } = await bundleMarkdownRenderer(root)
const countCodeBlocks = (html) => (html.match(/class="md-editable-block md-code-block/g) || []).length

test('info strings with language and extra attributes parse and resolve runners', () => {
  const resolve = (info, enabled = false) => runnerForFence(parseCodeFenceInfo(info), enabled)

  assert.deepEqual(parseCodeFenceInfo(''), { lang: '', fileName: '', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('python'), { lang: 'python', fileName: '', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('python title="demo.py" run'), { lang: 'python', fileName: '', runnable: true })
  assert.deepEqual(parseCodeFenceInfo('js run=true extra=1'), { lang: 'js', fileName: '', runnable: true })
  assert.equal(resolve('python title="demo.py" run'), 'python')
  assert.equal(resolve('js run=true extra=1'), 'javascript')
  assert.equal(resolve('js run=off', true), '')
  assert.equal(resolve('python', true), 'python')
  assert.equal(resolve('golang', true), 'go')
  assert.equal(resolve('unknown', true), '')

  assert.deepEqual(parseCodeFenceInfo('file="my file.py" lang=python'), { lang: 'python', fileName: 'my file.py', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('file "my file.py" lang=python run'), { lang: 'python', fileName: 'my file.py', runnable: true })
  assert.equal(resolve('file="my file.py" lang=python run'), '')
  assert.deepEqual(parseCodeFenceInfo('file input.py lang=python'), { lang: 'python', fileName: 'input.py', runnable: null })
  assert.equal(resolve('file input.py lang=python', true), '')
  assert.deepEqual(parseCodeFenceInfo('ts file="index.ts"'), { lang: 'ts', fileName: 'index.ts', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('lang=python file=demo.py'), { lang: 'python', fileName: 'demo.py', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('file=demo.py'), { lang: 'python', fileName: 'demo.py', runnable: null })
  assert.deepEqual(parseCodeFenceInfo('file'), { lang: '', fileName: '', runnable: null })
})

test('fence matcher follows CommonMark rules for indentation, info strings and closing fences', () => {
  assert.deepEqual(matchCodeFenceOpen('```python'), { char: '`', length: 3, info: 'python' })
  assert.deepEqual(matchCodeFenceOpen('   ~~~js run'), { char: '~', length: 3, info: 'js run' })
  assert.deepEqual(matchCodeFenceOpen('````md title="demo"'), { char: '`', length: 4, info: 'md title="demo"' })
  assert.equal(matchCodeFenceOpen('    ```python'), null, 'four spaces is indented code, not a fence')
  assert.equal(matchCodeFenceOpen('```foo`bar'), null, 'backtick info strings cannot contain backticks')
  assert.deepEqual(matchCodeFenceOpen('~~~foo`bar'), { char: '~', length: 3, info: 'foo`bar' })
})

test('closing fences need the same character, at least the opening length and no info string', () => {
  const backticks = { char: '`', length: 3 }
  assert.equal(isCodeFenceClose('```', backticks), true)
  assert.equal(isCodeFenceClose('````', backticks), true)
  assert.equal(isCodeFenceClose('   ```   ', backticks), true)
  assert.equal(isCodeFenceClose('```', { char: '`', length: 4 }), false)
  assert.equal(isCodeFenceClose('~~~', backticks), false)
  assert.equal(isCodeFenceClose('```js', backticks), false)
  assert.equal(isCodeFenceClose('    ```', backticks), false)
})

test('fence segmentation preserves source while covering tilde, longer, indented and unclosed fences', () => {
  const cases = [
    'before\n~~~python\nprint(1)\n~~~\nafter\n',
    '````md\n```js\nlet a = 1\n```\n````\nafter\n',
    'a\n   ```python\n   x = 1\n   ```\nb\n',
    '```python\nprint(1)\n# still code\n',
    'text\n~~~\nunclosed\n',
    'a\r\n~~~js\r\nx\r\n~~~\r\nb\r\n',
    '    ```python\n    not a fence\n    ```\n',
    '```\ncode\n    ```\nstill code\n',
  ]
  for (const source of cases) {
    assert.equal(splitCodeFenceSegments(source).map((segment) => segment.value).join(''), source)
  }

  const tilde = splitCodeFenceSegments('before\n~~~python\nprint(1)\n~~~\nafter\n')
  assert.deepEqual(tilde.map((segment) => segment.fenced), [false, true, false])
  assert.equal(tilde[1].value, '~~~python\nprint(1)\n~~~\n')

  const longer = splitCodeFenceSegments('````md\n```js\nlet a = 1\n```\n````\nafter\n')
  assert.deepEqual(longer.map((segment) => segment.fenced), [true, false])
  assert.ok(longer[0].value.includes('```js'))
  assert.ok(longer[0].value.endsWith('````\n'))

  assert.deepEqual(splitCodeFenceSegments('````md\n```\nstill code\n````\n').map((segment) => segment.fenced), [true])
  assert.deepEqual(splitCodeFenceSegments('    ```python\n    not a fence\n    ```\n').map((segment) => segment.fenced), [false])
  assert.deepEqual(splitCodeFenceSegments('```\ncode\n    ```\nstill code\n').map((segment) => segment.fenced), [true])
  assert.deepEqual(splitCodeFenceSegments('```python\nprint(1)\n# still code\n').map((segment) => segment.fenced), [true])
  assert.deepEqual(splitCodeFenceSegments('text\n~~~\nunclosed').map((segment) => segment.fenced), [false, true])
})

test('renderer handles tilde fences, longer closing fences, indented fences and unclosed fences', () => {
  const tilde = renderMarkdown('before\n\n~~~python\nprint(1)\n~~~\n\nafter\n')
  assert.equal(countCodeBlocks(tilde), 1)
  assert.match(tilde, /data-md-lang="python"/)
  assert.match(tilde, /data-md-original="print\(1\)"/)
  assert.match(tilde, /<p>before<\/p>/)
  assert.match(tilde, /<p>after<\/p>/)

  const longer = renderMarkdown('````md\n```js\nlet a = 1\n```\n````\n')
  assert.equal(countCodeBlocks(longer), 1)
  assert.match(longer, /data-md-lang="md"/)
  assert.match(longer, /%60%60%60js/)
  assert.match(longer, /let/)
  assert.doesNotMatch(longer, /data-md-lang="js"/)

  const indented = renderMarkdown('   ```python\n   x = 1\n   ```\n')
  assert.equal(countCodeBlocks(indented), 1)
  assert.match(indented, /data-md-lang="python"/)
  assert.match(indented, /data-md-original="x%20%3D%201"/)

  const unclosed = renderMarkdown('```python\nprint(1)\n# not a heading\n')
  assert.equal(countCodeBlocks(unclosed), 1)
  assert.match(unclosed, /data-md-original="print\(1\)%0A%23%20not%20a%20heading"/)
  assert.doesNotMatch(unclosed, /<h1\b/)
})

test('info strings with language and extra attributes render without leaking metadata', () => {
  const runnable = renderMarkdown('```python title="demo.py" run\nprint(1)\n```\n')
  assert.equal(countCodeBlocks(runnable), 1)
  assert.match(runnable, /data-md-lang="python"/)
  assert.match(runnable, /data-md-runner="python"/)
  assert.match(runnable, /data-md-action="run"/)
  assert.match(runnable, />python<\/span>/)

  const attachment = renderMarkdown('```file="my file.py" lang=python run\nprint(1)\n```\n')
  assert.equal(countCodeBlocks(attachment), 1)
  assert.match(attachment, /md-file-block/)
  assert.match(attachment, /data-md-file-name="my file\.py"/)
  assert.match(attachment, /data-md-lang="python"/)
  assert.doesNotMatch(attachment, /data-md-runner=/)
})

test('code blocks escape HTML and keep line breaks and whitespace', () => {
  const html = renderMarkdown('```html\n<script>alert("x")</script>\n<img src=x onerror=alert(1)>\n```\n')
  assert.equal(countCodeBlocks(html), 1)
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /<img[^>]*onerror/i)
  assert.match(html, /&lt;/)
  assert.equal((html.match(/class="md-code-preview__row"/g) || []).length, 2)

  const whitespace = renderMarkdown('```text\n  two spaces\n\tindented\n\nlast\n```\n')
  assert.equal(countCodeBlocks(whitespace), 1)
  assert.match(whitespace, /data-md-original="%20%20two%20spaces%0A%09indented%0A%0Alast"/)
  assert.equal((whitespace.match(/class="md-code-preview__row"/g) || []).length, 4)
})

test('metadata normalization and math protection skip code inside longer and tilde fences', () => {
  const longMeta = renderMarkdown('````md\n```\n**原文标题** x\n**作者** y\n**发布日期** z\n```\n````\n')
  assert.equal(countCodeBlocks(longMeta), 1)
  assert.doesNotMatch(longMeta, /%3Cbr%3E/i)
  assert.match(renderMarkdown('**原文标题** x\n**作者** y\n**发布日期** z\n'), /<br>/)

  const mathFence = renderMarkdown('~~~text\n$$x^2$$\n~~~\n')
  assert.equal(countCodeBlocks(mathFence), 1)
  assert.doesNotMatch(mathFence, /class="katex/)
  assert.match(mathFence, /%24%24x%5E2%24%24/)

  const longMathFence = renderMarkdown('````text\n```\n$$y^2$$\n```\n````\n')
  assert.equal(countCodeBlocks(longMathFence), 1)
  assert.doesNotMatch(longMathFence, /class="katex/)
  assert.match(longMathFence, /%24%24y%5E2%24%24/)
})

test('progressive chunking never splits inside longer or unclosed fences', () => {
  const longFence = '````md\n```python\n' + '# not a heading inside fence\n'.repeat(700) + '```\n````\n'
  assert.ok(longFence.length > 12000)
  const chunks = splitMarkdownForProgressiveRender(longFence)
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0], longFence.trim())

  const tildeFence = '~~~md\n```\n# not a heading inside tilde fence\n'.repeat(500) + '~~~\n'
  assert.ok(tildeFence.length > 12000)
  assert.equal(splitMarkdownForProgressiveRender(tildeFence).length, 1)

  const unclosed = '```python\n' + 'print("still code")\n'.repeat(700)
  assert.ok(unclosed.length > 12000)
  assert.equal(splitMarkdownForProgressiveRender(unclosed).length, 1)
})

test('preview excerpts strip fenced code with the same fence rules', () => {
  const excerpt = excerptFromMarkdown('````md\n```\nsecret code\n```\n````\nvisible prose\n', 500)
  assert.equal(excerpt, 'visible prose')
})

test('code-runner output is rendered as escaped text inside a whitespace-preserving pre', () => {
  const markdown = fs.readFileSync(path.join(root, 'src/utils/markdown.ts'), 'utf8')
  const styles = fs.readFileSync(path.join(root, 'src/styles/markdown/index.scss'), 'utf8')

  assert.match(markdown, /const pre = document\.createElement\('pre'\)/)
  assert.match(markdown, /pre\.className = 'md-run-output__pre'/)
  assert.match(markdown, /stdoutPre\.textContent = result\.stdout/)
  assert.match(markdown, /stderrPre\.textContent = result\.stderr/)
  assert.match(markdown, /message\.textContent = result\.message/)
  assert.doesNotMatch(
    markdown,
    /(?:innerHTML|outerHTML|insertAdjacentHTML)[^\n]*(?:result\.(?:stdout|stderr|message)|stdoutPre|stderrPre)/,
  )

  const preRule = styles.match(/\.md-run-output__pre\s*\{[^}]*\}/)?.[0] || ''
  assert.match(preRule, /white-space:\s*pre-wrap/)
  assert.match(preRule, /overflow-wrap:\s*anywhere/)
})
