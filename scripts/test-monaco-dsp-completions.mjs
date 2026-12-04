import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { DSP_COMPLETIONS } from '../src/utils/monacoDspCompletions.mjs'

const editorSource = await readFile(new URL('../src/utils/monacoMarkdownEditor.ts', import.meta.url), 'utf8')
const markdownSource = await readFile(new URL('../src/utils/markdown.ts', import.meta.url), 'utf8')

test('dsp fences use the registered Octave editor and syntax highlighter', () => {
  assert.match(editorSource, /dsp:\s*'octave'/)
  assert.match(markdownSource, /hljs\.registerLanguage\('dsp', matlab\)/)
})

test('DSP completions provide useful functions as parameter snippets', () => {
  assert.equal(new Set(DSP_COMPLETIONS.map((item) => item.label)).size, DSP_COMPLETIONS.length)
  for (const label of ['fft', 'ifft', 'filter', 'fir1', 'butter', 'pwelch']) {
    assert.ok(DSP_COMPLETIONS.some((item) => item.label === label && item.insertText.includes('${1:')), label)
  }
})

test('Octave completion provider includes the DSP function table', () => {
  const octaveBlock = editorSource.match(/octave:\s*\[([\s\S]*?)\n\s*\],/)?.[1] || ''
  assert.match(octaveBlock, /DSP_COMPLETIONS\.map/)
  assert.match(octaveBlock, /snippet\('disp'/)
})

test('the lazy Monaco loader loads the suggestion controller', () => {
  assert.match(editorSource, /import\('monaco-editor\/esm\/vs\/editor\/contrib\/suggest\/browser\/suggestController\.js'\)/)
})
