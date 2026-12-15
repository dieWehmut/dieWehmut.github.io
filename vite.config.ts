import fs from 'fs'
import path from 'path'
import type { IncomingMessage, ServerResponse } from 'http'
import { execFile, execFileSync } from 'child_process'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { siteConfig } from './src/data/site/config'
import { runnablePostIds } from './scripts/runnable-post-pages.mjs'
import { probeInfraUrl } from './scripts/infra-status-snapshot.mjs'
import {
  collectMarkdownImageReferences,
  flattenDocumentAssetPath,
  isSupportedImage,
  isWithin,
  migrateCaptureAssetImage,
  organizeDocImage,
} from './scripts/organize-doc-images.mjs'

function normalizeBasePath(value?: string): string {
  const trimmed = value?.trim()
  if (!trimmed || trimmed === '/') return '/'
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`
}

const base = normalizeBasePath(process.env.BASE_PATH || process.env.VITE_BASE_PATH)
const githubUser = siteConfig.githubUser
const captureUrlPrefix = '/capture-assets/'
const generatedCapturePath = path.resolve(__dirname, 'src', 'data', 'capture', 'generated.ts')
const generateCaptureScript = path.resolve(__dirname, 'scripts', 'generate-capture.mjs')
const syncDocImageScript = path.resolve(__dirname, 'scripts', 'sync-doc-image.mjs')
const publicCaptureDir = path.resolve(__dirname, 'public', 'capture-assets')
const distCaptureDir = path.resolve(__dirname, 'dist', 'capture-assets')

function toWatchPattern(filePath: string): string {
  return filePath.replace(/\\/g, '/')
}

function pagesEntryPlugin(): Plugin {
  let docsRoot: string
  return {
    name: 'pages-html-entries',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      docsRoot = path.resolve(config.root, 'src/data/docs')
    },
    generateBundle(_, bundle) {
      const index = bundle['index.html']
      if (index?.type !== 'asset') return

      // Read the same generated index as the router without making it a
      // config dependency that restarts the dev server on every article edit.
      const source = fs.readFileSync(path.join(docsRoot, 'generated.ts'), 'utf8')
      const json = source.match(/^export const generatedDocMeta: GeneratedDocMeta\[\] = (\[[\s\S]*\]) as GeneratedDocMeta\[\]$/m)
      if (!json) throw new Error('Unable to parse generated document metadata.')
      const posts = runnablePostIds(docsRoot, JSON.parse(json[1]))

      // Reuse Vite's final HTML, including base-aware asset URLs. The article
      // itself stays in its lazy-loaded chunk.
      const entries = ['404.html', ...posts.map((id) => `post/${id}/index.html`)]
      for (const fileName of entries) {
        this.emitFile({ type: 'asset', fileName, source: index.source })
      }
    },
  }
}

function writeJson(res: ServerResponse, body: unknown, statusCode = 200): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function readGeneratedCaptureAssets(): any[] {
  const raw = fs.readFileSync(generatedCapturePath, 'utf8')
  const match = raw.match(/export const generatedCaptureAssets: CaptureAsset\[\] = ([\s\S]*?) as CaptureAsset\[\]/)
  if (!match) throw new Error('Unable to parse generated capture assets.')
  const assets = JSON.parse(match[1])
  if (!Array.isArray(assets)) throw new Error('Generated capture assets must be an array.')
  return assets
}

function writeGeneratedCaptureAssets(assets: any[]): void {
  const serialized = JSON.stringify(assets, null, 2)
  const moduleText = `import type { CaptureAsset } from '../../types/content'\n\nexport const generatedCaptureAssets: CaptureAsset[] = ${serialized} as CaptureAsset[]\n\nexport default generatedCaptureAssets\n`
  fs.writeFileSync(generatedCapturePath, moduleText, 'utf8')
}

function captureDocAssetUrls(docsRoot: string, filePath: string): string[] {
  const relativePath = path.relative(docsRoot, filePath)
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) return []

  const paths = [flattenDocumentAssetPath(docsRoot, filePath), relativePath]
    .filter(Boolean)
    .map((value) => String(value).replace(/\\/g, '/'))
    .filter((value, index, values) => values.indexOf(value) === index)
  return paths.flatMap((posixPath) => {
    const rawUrl = `${captureUrlPrefix}docs/${posixPath}`
    const encodedUrl = `${captureUrlPrefix}docs/${posixPath
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/')}`
    return rawUrl === encodedUrl ? [rawUrl] : [rawUrl, encodedUrl]
  })
}

function sanitizeFilePart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'capture'
}

function extensionFromMime(mime: string): string {
  if (mime === 'image/jpeg') return '.jpg'
  if (mime === 'image/png') return '.png'
  if (mime === 'image/gif') return '.gif'
  if (mime === 'image/avif') return '.avif'
  if (mime === 'image/webp') return '.webp'
  return ''
}

function parseJsonBody(buffer: Buffer): any {
  if (!buffer.length) return {}
  return JSON.parse(buffer.toString('utf8'))
}

function currentGithubUser(): string {
  try {
    return execFileSync('gh', ['api', 'user', '--jq', '.login'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

function getCaptureEditorAuth() {
  const login = currentGithubUser()
  const owner = siteConfig.owner || siteConfig.githubUser
  const ownerAuthorized = Boolean(login) && login.toLowerCase() === owner.toLowerCase()
  return {
    ok: true,
    enabled: true,
    authenticated: Boolean(login),
    authorized: true,
    localDev: true,
    ownerAuthorized,
    login,
    owner,
  }
}

function assertCaptureEditor(res: ServerResponse): boolean {
  const auth = getCaptureEditorAuth()
  if (auth.authorized) return true

  writeJson(res, {
    ...auth,
    ok: false,
    error: auth.authenticated ? 'GitHub user is not the site owner.' : 'Local capture editor is unavailable.',
  }, 401)
  return false
}

function captureAssetFilePath(asset: any, captureDir: string): string {
  const image = String(asset?.image || '')
  if (!image.startsWith(captureUrlPrefix)) return ''
  const relative = image.slice(captureUrlPrefix.length).replace(/\//g, path.sep)
  const filePath = path.resolve(captureDir, relative)
  const captureRoot = path.resolve(captureDir)
  if (!filePath.startsWith(captureRoot + path.sep)) return ''
  return filePath
}

function readAvailableCaptureAssets(captureDir: string): any[] {
  return readGeneratedCaptureAssets().filter((asset) => {
    const image = String(asset?.image || '')
    if (!image.startsWith(captureUrlPrefix)) return true
    const filePath = captureAssetFilePath(asset, captureDir)
    return Boolean(filePath && fs.existsSync(filePath))
  })
}

function registerCaptureAssetListApi(
  middlewares: ViteDevServer['middlewares'],
  captureDir: string
): void {
  middlewares.use('/api/capture/assets', (_req: IncomingMessage, res: ServerResponse) => {
    try {
      writeJson(res, {
        ok: true,
        assets: readAvailableCaptureAssets(captureDir),
        checkedAt: Date.now(),
      })
    } catch (error) {
      writeJson(res, { ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
    }
  })
}

function captureEditPlugin(): Plugin {
  return {
    name: 'vite-capture-edit-api',
    configureServer(server: ViteDevServer) {
      registerCaptureAssetListApi(server.middlewares, publicCaptureDir)

      server.middlewares.use('/api/capture/auth', (_req: IncomingMessage, res: ServerResponse) => {
        writeJson(res, getCaptureEditorAuth())
      })

      server.middlewares.use('/api/capture/upload', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'POST') {
          writeJson(res, { ok: false, error: 'Method not allowed' }, 405)
          return
        }
        if (!assertCaptureEditor(res)) return

        try {
          const body = parseJsonBody(await readRequestBody(req))
          const imageData = String(body.imageData || '')
          const dataUrlMatch = imageData.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i)
          if (!dataUrlMatch) {
            writeJson(res, { ok: false, error: 'imageData must be a base64 image data URL.' }, 400)
            return
          }

          const mime = dataUrlMatch[1].toLowerCase()
          const ext = extensionFromMime(mime)
          if (!ext) {
            writeJson(res, { ok: false, error: `Unsupported image type: ${mime}` }, 400)
            return
          }

          const now = new Date()
          const date = String(body.date || now.toISOString().slice(0, 10)).trim()
          const id = `local-${now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`
          const fileName = `${sanitizeFilePart(id)}${ext}`
          const month = date.match(/^(\d{4}-\d{2})/)?.[1] || 'undated'
          const relativePath = `local/${month}/${fileName}`
          const destinationPath = path.join(publicCaptureDir, relativePath)

          fs.mkdirSync(path.dirname(destinationPath), { recursive: true })
          fs.writeFileSync(destinationPath, Buffer.from(dataUrlMatch[2], 'base64'))

          const tags = Array.isArray(body.tags)
            ? body.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean)
            : String(body.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean)
          const asset = {
            id,
            image: `${captureUrlPrefix}${relativePath.replace(/\\/g, '/')}`,
            title: String(body.title || '').trim(),
            date,
            tags,
            summary: String(body.summary || '').trim(),
            sourceRefs: [],
            standalone: true,
          }

          const assets = readGeneratedCaptureAssets()
          assets.unshift(asset)
          writeGeneratedCaptureAssets(assets)
          writeJson(res, { ok: true, asset })
        } catch (error) {
          writeJson(res, { ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
        }
      })

      server.middlewares.use('/api/capture/delete', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'POST' && req.method !== 'DELETE') {
          writeJson(res, { ok: false, error: 'Method not allowed' }, 405)
          return
        }
        if (!assertCaptureEditor(res)) return

        try {
          const body = parseJsonBody(await readRequestBody(req))
          const id = String(body.id || '').trim()
          if (!id) {
            writeJson(res, { ok: false, error: 'Missing capture id.' }, 400)
            return
          }

          const assets = readGeneratedCaptureAssets()
          const target = assets.find((asset) => asset.id === id)
          if (!target) {
            writeJson(res, { ok: false, error: 'Capture asset not found.' }, 404)
            return
          }

          const image = String(target.image || '')
          if (image.startsWith(captureUrlPrefix)) {
            const relative = image.slice(captureUrlPrefix.length).replace(/\//g, path.sep)
            const filePath = path.resolve(publicCaptureDir, relative)
            const publicRoot = path.resolve(publicCaptureDir)
            if (filePath.startsWith(publicRoot + path.sep) && fs.existsSync(filePath)) {
              fs.rmSync(filePath, { force: true })
            }
          }

          writeJson(res, { ok: true, id })
        } catch (error) {
          writeJson(res, { ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
        }
      })
    },
    configurePreviewServer(server: PreviewServer) {
      registerCaptureAssetListApi(server.middlewares, distCaptureDir)
    },
  }
}

function markdownHotReloadPlugin(): Plugin {
  const docsRoot = path.resolve(__dirname, 'src', 'data', 'docs')
  const siteRoot = path.resolve(__dirname, 'src', 'data', 'site')
  const generateDocsScript = path.resolve(__dirname, 'scripts', 'generate-docs-data.mjs')
  let pending: NodeJS.Timeout | null = null
  let pendingPath: string | null = null
  let pendingShouldGenerate = false
  let pendingGenerationPath: string | null = null
  let pendingFullReload = false
  const pendingImages = new Map<string, NodeJS.Timeout>()
  const organizingImages = new Set<string>()
  const suppressGenerationUntil = new Map<string, number>()
  let remoteImageSyncQueue = Promise.resolve()

  function watchPathKey(filePath: string): string {
    const normalized = path.resolve(filePath)
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized
  }

  function isWatchedMarkdown(filePath: string): boolean {
    if (!filePath.toLowerCase().endsWith('.md')) return false
    const normalized = path.resolve(filePath)
    return isWithin(docsRoot, normalized) || isWithin(siteRoot, normalized)
  }

  function isWatchedImage(filePath: string): boolean {
    const normalized = path.resolve(filePath)
    return isSupportedImage(normalized) && isWithin(docsRoot, normalized)
  }

  return {
    name: 'vite-markdown-hot-reload',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      const queueRemoteImageSync = (sourcePath: string, markdownPath: string): void => {
        remoteImageSyncQueue = remoteImageSyncQueue
          .catch(() => undefined)
          .then(() => new Promise<void>((resolve) => {
            execFile(
              process.execPath,
              [
                syncDocImageScript,
                `--source=${sourcePath}`,
                `--markdown=${markdownPath}`,
                `--docs-root=${docsRoot}`,
              ],
              { cwd: __dirname, windowsHide: true },
              (error, stdout, stderr) => {
                if (stdout.trim()) server.config.logger.info(`[doc-images] ${stdout.trim()}`)
                if (error) {
                  server.config.logger.warn(
                    `[doc-images] remote sync skipped: ${(stderr || error.message).trim()}`,
                  )
                } else if (stderr.trim()) {
                  server.config.logger.warn(`[doc-images] ${stderr.trim()}`)
                }
                resolve()
              },
            )
          }))
      }

      const copyMovedImageToPublic = (destinationPath: string): boolean => {
        const url = captureDocAssetUrls(docsRoot, destinationPath)[0]
        if (!url) return false
        const relativePath = url.slice(`${captureUrlPrefix}docs/`.length)
        const publicPath = path.join(publicCaptureDir, 'docs', relativePath.replace(/\//g, path.sep))
        if (fs.existsSync(publicPath)) {
          const sourceStat = fs.statSync(destinationPath)
          const publicStat = fs.statSync(publicPath)
          if (
            sourceStat.size === publicStat.size
            && fs.readFileSync(destinationPath).equals(fs.readFileSync(publicPath))
          ) return false
        }
        fs.mkdirSync(path.dirname(publicPath), { recursive: true })
        fs.copyFileSync(destinationPath, publicPath)
        return true
      }

      const removeMovedImageFromPublic = (sourcePath: string): void => {
        for (const url of captureDocAssetUrls(docsRoot, sourcePath)) {
          const relativePath = url.slice(`${captureUrlPrefix}docs/`.length)
          const publicPath = path.join(publicCaptureDir, 'docs', relativePath.replace(/\//g, path.sep))
          if (fs.existsSync(publicPath)) fs.rmSync(publicPath, { force: true })
        }
      }

      const removeLegacyDestinationFromPublic = (destinationPath: string): boolean => {
        let removed = false
        const urls = captureDocAssetUrls(docsRoot, destinationPath)
        for (const url of urls.slice(1)) {
          const relativePath = url.slice(`${captureUrlPrefix}docs/`.length)
          const publicPath = path.join(publicCaptureDir, 'docs', relativePath.replace(/\//g, path.sep))
          if (fs.existsSync(publicPath)) {
            fs.rmSync(publicPath, { force: true })
            removed = true
          }
        }
        return removed
      }

      const reportImageResult = (result: ReturnType<typeof organizeDocImage>): void => {
        if (result.status === 'moved') {
          server.config.logger.info(
            `[doc-images] moved ${path.relative(__dirname, result.sourcePath)} -> ${path.relative(__dirname, result.destinationPath || '')}; updated ${path.relative(__dirname, result.markdownPath || '')}`,
          )
          try {
            // The renderer resolves local Markdown images through public capture assets.
            // Copy only this file; the matching generated metadata entry is migrated below.
            removeMovedImageFromPublic(result.sourcePath)
            if (result.destinationPath) {
              removeLegacyDestinationFromPublic(result.destinationPath)
              copyMovedImageToPublic(result.destinationPath)
            }

            // Keep the capture gallery's generated metadata aligned with the
            // Markdown URL while the dev server is running. The generated file
            // is intentionally ignored by Vite's watcher, so this update must
            // happen in the same move transaction.
            if (result.destinationPath) {
              const sourceImages = captureDocAssetUrls(docsRoot, result.sourcePath)
              const destinationImages = captureDocAssetUrls(docsRoot, result.destinationPath)
              if (sourceImages.length && destinationImages.length) {
                const assets = readGeneratedCaptureAssets()
                let migrated = assets
                let migratedSource = ''
                let migratedDestination = ''

                // Match the representation emitted by the generator (raw or
                // percent-encoded) and keep that representation for the move.
                for (let index = 0; index < sourceImages.length; index += 1) {
                  const sourceImage = sourceImages[index]
                  if (!migrated.some((asset) => String(asset?.image || '').trim() === sourceImage)) continue
                  // Always migrate to the flattened URL. A stale legacy entry
                  // must not keep the old category path alive.
                  const destinationImage = destinationImages[0] || destinationImages[index]
                  const next = migrateCaptureAssetImage(migrated, sourceImage, destinationImage)
                  if (next !== migrated) {
                    migrated = next
                    migratedSource = sourceImage
                    migratedDestination = destinationImage
                  }
                }

                if (migrated !== assets) {
                  writeGeneratedCaptureAssets(migrated)
                  server.config.logger.info(
                    `[doc-images] updated generated capture metadata ${migratedSource} -> ${migratedDestination}`,
                  )
                }
              }
            }
          } catch (error) {
            server.config.logger.error(
              `[doc-images] public image/metadata sync failed: ${error instanceof Error ? error.message : String(error)}`,
            )
          }
          if (result.markdownPath) {
            if (result.destinationPath) {
              queueRemoteImageSync(result.destinationPath, result.markdownPath)
            }
            // The organizer already wrote this Markdown file. Suppress the duplicate
            // watcher event, but force a complete rebuild/reload for the new asset URL.
            suppressGenerationUntil.set(watchPathKey(result.markdownPath), Date.now() + 1500)
            triggerReload(result.markdownPath, {
              generate: true,
              fullReload: true,
              forceGenerate: true,
            })
          }
          return
        }
        if (result.status === 'already-organized') {
          let contentChanged = false
          if (result.destinationPath) {
            if (removeLegacyDestinationFromPublic(result.destinationPath)) contentChanged = true
            if (copyMovedImageToPublic(result.destinationPath)) contentChanged = true
          }
          if (result.destinationPath && result.markdownPath) {
            const destinationImages = captureDocAssetUrls(docsRoot, result.destinationPath)
            const destinationImage = destinationImages[0]
            if (destinationImage) {
              const assets = readGeneratedCaptureAssets()
              let migrated = assets
              for (const sourceImage of destinationImages.slice(1)) {
                migrated = migrateCaptureAssetImage(migrated, sourceImage, destinationImage)
              }
              if (migrated !== assets) {
                writeGeneratedCaptureAssets(migrated)
                contentChanged = true
              }
            }
            queueRemoteImageSync(result.destinationPath, result.markdownPath)
            if (contentChanged) {
              triggerReload(result.markdownPath, {
                generate: true,
                fullReload: true,
                forceGenerate: true,
              })
            }
          }
          return
        }
        if (result.status === 'ambiguous' || result.status === 'unreferenced') {
          server.config.logger.warn(
            `[doc-images] ${result.status === 'ambiguous' ? 'multiple references' : 'no Markdown reference'}; left ${path.relative(__dirname, result.sourcePath)} in place`,
          )
        }
      }

      const organizeImage = (filePath: string): void => {
        const normalized = path.resolve(filePath)
        const imageKey = watchPathKey(normalized)
        if (!isWatchedImage(normalized) || organizingImages.has(imageKey)) return
        if (!fs.existsSync(normalized)) return

        organizingImages.add(imageKey)
        try {
          const result = organizeDocImage(normalized, { docsRoot })
          reportImageResult(result)
          if (result.status === 'changed-during-scan') scheduleImageOrganization(normalized)
        } catch (error) {
          server.config.logger.error(
            `[doc-images] failed for ${path.relative(__dirname, normalized)}: ${error instanceof Error ? error.message : String(error)}`,
          )
        } finally {
          organizingImages.delete(imageKey)
        }
      }

      const scheduleImageOrganization = (filePath: string): void => {
        const normalized = path.resolve(filePath)
        if (!isWatchedImage(normalized)) return
        const imageKey = watchPathKey(normalized)
        const previous = pendingImages.get(imageKey)
        if (previous) clearTimeout(previous)
        let initialSnapshot: fs.Stats
        try {
          initialSnapshot = fs.statSync(normalized)
        } catch {
          return
        }
        const timer = setTimeout(() => {
          pendingImages.delete(imageKey)
          try {
            const latestSnapshot = fs.statSync(normalized)
            if (
              latestSnapshot.size !== initialSnapshot.size ||
              latestSnapshot.mtimeMs !== initialSnapshot.mtimeMs
            ) {
              scheduleImageOrganization(normalized)
              return
            }
          } catch {
            return
          }
          organizeImage(normalized)
        }, 250)
        pendingImages.set(imageKey, timer)
      }

      const organizeImagesReferencedByMarkdown = (markdownPath: string): void => {
        if (!markdownPath.toLowerCase().endsWith('.md') || !isWithin(docsRoot, markdownPath)) return
        let content: string
        try {
          content = fs.readFileSync(markdownPath, 'utf8')
        } catch {
          return
        }
        for (const reference of collectMarkdownImageReferences(markdownPath, content)) {
          if (!reference.resolvedPath || !isWatchedImage(reference.resolvedPath)) continue
          scheduleImageOrganization(reference.resolvedPath)
        }
      }

      const queueExistingReferencedImages = (): void => {
        const pendingDirectories = [docsRoot]
        while (pendingDirectories.length) {
          const directoryPath = pendingDirectories.pop()
          if (!directoryPath) continue
          let entries: fs.Dirent[]
          try {
            entries = fs.readdirSync(directoryPath, { withFileTypes: true })
          } catch {
            continue
          }
          for (const entry of entries) {
            const filePath = path.join(directoryPath, entry.name)
            if (entry.isDirectory()) {
              pendingDirectories.push(filePath)
            } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
              organizeImagesReferencedByMarkdown(filePath)
            }
          }
        }
      }

      const triggerReload = (
        filePath: string,
        options: { generate?: boolean; fullReload?: boolean; forceGenerate?: boolean } = {},
      ): void => {
        if (!isWatchedMarkdown(filePath)) return
        const normalizedPath = path.resolve(filePath)
        const suppressionKey = watchPathKey(normalizedPath)
        const suppressionExpiry = suppressGenerationUntil.get(suppressionKey) || 0
        const suppressionActive = suppressionExpiry > Date.now()
        const suppressed = suppressionActive && !options.forceGenerate
        if (suppressionExpiry && !suppressionActive) suppressGenerationUntil.delete(suppressionKey)
        if (options.generate !== false && !suppressed) {
          pendingShouldGenerate = true
          pendingGenerationPath = normalizedPath
        }
        if (options.fullReload) pendingFullReload = true
        pendingPath = normalizedPath
        if (pending) clearTimeout(pending)
        pending = setTimeout(() => {
          pending = null
          const changedPath = pendingPath
          pendingPath = null
          const shouldGenerate = pendingShouldGenerate && pendingGenerationPath === changedPath
          const shouldFullReload = pendingFullReload
          pendingShouldGenerate = false
          pendingGenerationPath = null
          pendingFullReload = false
          const isDocsMd = changedPath ? isWithin(docsRoot, changedPath) : false
          if (isDocsMd && shouldGenerate) {
            if (changedPath) organizeImagesReferencedByMarkdown(changedPath)
            try {
              execFileSync(process.execPath, [generateDocsScript], {
                stdio: 'inherit',
                cwd: __dirname,
              })
              execFileSync(process.execPath, [generateCaptureScript], {
                stdio: 'inherit',
                cwd: __dirname,
              })
            } catch (error) {
              server.config.logger.error(
                `[md-hmr] content generation failed: ${error instanceof Error ? error.message : String(error)}`
              )
            }
          }
          const relative = changedPath ? path.relative(__dirname, changedPath).replace(/\\/g, '/') : ''
          if (shouldFullReload) {
            server.ws.send({ type: 'full-reload' })
          } else {
            server.ws.send({
              type: 'custom',
              event: 'md-content-update',
              data: { path: relative },
            })
          }
        }, 200)
      }

      const handleWatcherEvent = (filePath: string): void => {
        if (isWatchedImage(filePath)) {
          scheduleImageOrganization(filePath)
          return
        }
        triggerReload(filePath)
      }

      server.watcher.on('add', handleWatcherEvent)
      server.watcher.on('change', handleWatcherEvent)
      server.watcher.on('unlink', handleWatcherEvent)
      server.httpServer?.once('close', () => {
        for (const timer of pendingImages.values()) clearTimeout(timer)
        pendingImages.clear()
      })
      // Chokidar may finish its initial scan before plugin listeners are attached.
      // Queue existing local references once so a pasted image is handled after restart too.
      setTimeout(queueExistingReferencedImages, 0)
    },
  }
}

function pingProxy(): Plugin {
  return {
    name: 'vite-ping-proxy',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api/ping', async (req: IncomingMessage, res: ServerResponse) => {
        const host = req.headers.host || '127.0.0.1'
        const requestUrl = req.url || '/'
        const url = new URL(requestUrl, `http://${host}`).searchParams.get('url')

        if (!url) {
          writeJson(res, { online: false, error: 'Missing ?url=' }, 400)
          return
        }

        const status = await probeInfraUrl(url, { allowLocal: true, timeoutMs: 9_000 })
        if (status === 'unknown') {
          writeJson(res, { error: 'Unable to determine upstream status' }, 502)
          return
        }
        writeJson(res, { online: status === 'online' })
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), pingProxy(), captureEditPlugin(), markdownHotReloadPlugin(), pagesEntryPlugin()],
  resolve: {
    alias: {
      '@assets': path.resolve(__dirname, 'src/assets'),
    },
  },
  server: {
    cors: true,
    watch: {
      ignored: [
        toWatchPattern(generatedCapturePath),
        `${toWatchPattern(publicCaptureDir)}/**`,
        `${toWatchPattern(distCaptureDir)}/**`,
      ],
    },
    headers: {
      'Access-Control-Allow-Origin': '*',
    },
    proxy: {
      '/api/contributions': {
        target: 'https://github.com',
        changeOrigin: true,
        secure: true,
        rewrite: (proxyPath) =>
          proxyPath.replace(/^\/api\/contributions/, `/users/${githubUser}/contributions`),
        proxyTimeout: 5000,
        timeout: 5000,
      },
      '/api/trophy': {
        target: 'https://github-profile-trophy.vercel.app',
        changeOrigin: true,
        secure: true,
        rewrite: (proxyPath) =>
          proxyPath.replace(
            /^\/api\/trophy/,
            `/?username=${githubUser}&theme=tokyonight&no-frame=true&margin-w=10&margin-h=10`
          ),
        proxyTimeout: 5000,
        timeout: 5000,
      },
    },
  },
  preview: {
    headers: {
      'Access-Control-Allow-Origin': '*',
    },
  },
  base,
  build: {
    sourcemap: false,
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        assetFileNames: 'assets/[name].[ext]',
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          // Only hoist the small, universally-loaded core into stable vendor
          // chunks (better long-term caching). Everything else is left to
          // Vite's automatic per-route splitting so heavy libs (editor, math
          // rendering, etc.) stay lazy-loaded with the routes that use them.
          if (id.includes('/@vue/') || id.includes('/vue/') || id.includes('vue-router')) return 'vendor-vue'
          if (id.includes('@element-plus/icons-vue')) return 'vendor-icons'
        },
      },
    },
  },
})
