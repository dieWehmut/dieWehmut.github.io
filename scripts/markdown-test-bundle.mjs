import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function findEsbuild(root) {
  const direct = path.join(root, 'node_modules', 'esbuild', 'lib', 'main.js')
  if (fs.existsSync(direct)) return direct

  const pnpmDir = path.join(root, 'node_modules', '.pnpm')
  if (!fs.existsSync(pnpmDir)) return null
  const entry = fs.readdirSync(pnpmDir)
    .filter((name) => /^esbuild@/.test(name))
    .sort()
    .pop()
  if (!entry) return null
  const candidate = path.join(pnpmDir, entry, 'node_modules', 'esbuild', 'lib', 'main.js')
  return fs.existsSync(candidate) ? candidate : null
}

/**
 * `src/utils/markdown.ts` imports browser-only modules (workers and styles),
 * so node tests bundle it with esbuild first and exercise the real renderer
 * instead of a copy of its rules.
 */
export async function bundleMarkdownRenderer(root) {
  const esbuildPath = findEsbuild(root)
  if (!esbuildPath) throw new Error('esbuild is not installed; run pnpm install first')
  const { build } = await import(pathToFileURL(esbuildPath).href)

  const outfile = path.join(root, 'node_modules', `.markdown-test-${process.pid}-${Date.now()}.cjs`)
  try {
    await build({
      entryPoints: [path.join(root, 'src', 'utils', 'markdown.ts')],
      bundle: true,
      format: 'cjs',
      platform: 'node',
      outfile,
      loader: { '.ttf': 'empty', '.woff': 'empty', '.woff2': 'empty', '.css': 'empty', '.svg': 'empty' },
      external: ['vue', 'katex', 'marked', 'marked-katex-extension', 'mermaid', 'dompurify', 'highlight.js'],
      plugins: [{
        name: 'stub-browser-only',
        setup(build) {
          build.onResolve({ filter: /\?worker$/ }, (args) => ({ path: args.path, namespace: 'worker-stub' }))
          build.onLoad({ filter: /.*/, namespace: 'worker-stub' }, () => ({
            contents: 'module.exports = function WorkerStub() {}',
            loader: 'js',
          }))
          build.onResolve({ filter: /monacoMarkdownEditor/ }, (args) => ({ path: args.path, namespace: 'editor-stub' }))
          build.onLoad({ filter: /.*/, namespace: 'editor-stub' }, () => ({
            contents: 'module.exports = {}',
            loader: 'js',
          }))
        },
      }],
      logLevel: 'silent',
    })

    return await import(pathToFileURL(outfile).href)
  } finally {
    fs.rmSync(outfile, { force: true })
  }
}
