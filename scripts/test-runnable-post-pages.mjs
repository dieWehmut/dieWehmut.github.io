import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build, preview } from 'vite'
import { runnablePostIds } from './runnable-post-pages.mjs'

const configFile = path.resolve(import.meta.dirname, '../vite.config.ts')
const generator = path.resolve(import.meta.dirname, 'generate-docs-data.mjs')
const example = '~~~python\nprint(42)\n~~~'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-post-pages-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const docs = path.join(root, 'src/data/docs')
  function add(relative, meta, body = example) {
    const file = path.join(docs, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '---\n' + meta + '\n---\n\n' + body + '\n')
  }
  return { root, docs, add }
}

test('unsafe, hidden, ambiguous or unpublished posts cannot create directories', (t) => {
  const { docs, add } = fixture(t)
  add('posts/sample.md', 'codeRunner: true')
  const sample = { type: 'post', id: 'safe', path: './posts/sample.md', codeRunner: true }
  assert.deepEqual(runnablePostIds(docs, [sample]), ['safe'])
  for (const id of ['..', '.', '/root', '../outside', '%2e%2e', 'a/b', 'a\\b', 'a#b', 'a?b', 'x y', '"x"', '<p>', '_draft']) {
    assert.deepEqual(runnablePostIds(docs, [{ ...sample, id }]), [], id)
  }
  assert.deepEqual(runnablePostIds(docs, [sample, { ...sample, id: 'SAFE' }]), [])
  for (const field of ['draft: true', 'private: 1', 'hidden: yes', 'unlisted: on', 'published: false',
    'public: no', 'visibility: "private"', 'status: draft', 'Draft: true # later']) {
    add('posts/sample.md', 'codeRunner: true\n' + field)
    assert.deepEqual(runnablePostIds(docs, [sample]), [], field)
  }
  add('posts/private/example.md', 'codeRunner: true')
  add('posts/drafts/example.md', 'codeRunner: true')
  add('notes/other.md', 'codeRunner: true')
  for (const source of ['private/example', 'drafts/example', '../notes/other', '%2e%2e/notes/other']) {
    assert.deepEqual(runnablePostIds(docs, [{ ...sample, path: './posts/' + source + '.md' }]), [])
  }
})

for (const base of ['/', '/project/']) {
  test('build and direct navigation without SPA fallback at ' + base, async (t) => {
    const { root, docs, add } = fixture(t)
    add('posts/first.md', 'id: FirstArticle\ncodeRunner: true\ndraft: false')
    add('posts/nested/second.md', 'title: Second', '> ~~~js run\n> console.log(42)\n> ~~~')
    add('posts/disabled.md', 'codeRunner: true', '~~~python no-run\nprint(1)\n~~~')
    add('posts/unsupported.md', 'codeRunner: true', '~~~unknown\ntext\n~~~')
    add('posts/attachment.md', 'codeRunner: true', '~~~python file=data.py\nprint(42)\n~~~')
    add('posts/comment.md', 'codeRunner: true', '<!--\n' + example + '\n-->')
    add('posts/ordinary.md', 'title: Ordinary')
    add('posts/restricted.md', 'private: true\ncodeRunner: true')
    add('posts/danger.md', 'id: ../../unsafe\ncodeRunner: true')
    add('notes/note.md', 'codeRunner: true')
    fs.writeFileSync(path.join(root, '.template-source.json'), '{"sourceUpdated":"2026/01/01 00:00"}')
    execFileSync(process.execPath, [generator], { cwd: root, env: { PROJECT_ROOT: root, DOCS_ROOT: docs } })
    fs.writeFileSync(path.join(root, 'index.html'), '<html><head></head><body><script type="module" src="/app.js"></script></body></html>')
    fs.writeFileSync(path.join(root, 'app.js'), 'document.title = "fixture"')
    const config = { root, base, publicDir: false, logLevel: 'error', envDir: false }
    await build({ ...config, configFile })
    const dist = path.join(root, 'dist')
    const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
    assert.ok(index.includes('src="' + base + 'assets/'))
    assert.doesNotMatch(index, /print\(42\)|console\.log|private: true/)
    assert.equal(fs.readFileSync(path.join(dist, '404.html'), 'utf8'), index)
    assert.deepEqual(fs.readdirSync(path.join(dist, 'post')).sort(), ['FirstArticle', 'second'])
    assert.ok(!fs.existsSync(path.join(dist, 'note')))
    assert.ok(!fs.existsSync(path.join(root, 'unsafe')))

    // An MPA preview only serves files that actually exist, so a fallback
    // to the root document cannot turn a missing post into a passing test.
    const server = await preview({ ...config, configFile: false, appType: 'mpa', preview: { host: '127.0.0.1', port: 0 } })
    t.after(() => server.close())
    const url = 'http://127.0.0.1:' + server.httpServer.address().port + base
    for (const id of ['FirstArticle', 'second']) {
      const response = await fetch(url + 'post/' + id + '/?from=link', { headers: { accept: 'text/html' } })
      assert.equal(response.status, 200)
      assert.equal(await response.text(), index)
    }
    assert.equal((await fetch(url + 'post/unknown/')).status, 404)
  })
}
