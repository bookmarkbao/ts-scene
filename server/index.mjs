// 打包后的服务（npm start）：发页面和场景文件，加上配音接口。开发时由 vite 直接挂上 server/dub.mjs，不用起这个。
import fs from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { sendAudio } from './common.mjs'
import { createChat } from './chat.mjs'
import { createDiary } from './diary.mjs'
import { createDub } from './dub.mjs'
import { createModels } from './models.mjs'
import { platform } from './platform.mjs'
import { createPlaza } from './plaza.mjs'
import { createScenes } from './scenes.mjs'

const here = import.meta.dirname, web = path.resolve(process.env.WEB_DIR ?? path.join(here, '../dist')), data = process.env.DATA_DIR ?? path.join(here, '../.data'), port = Number(process.env.PORT ?? 8791)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.zip': 'application/zip' }
// 自带的场景和这个文件放在一起；在项目里直接运行时用项目里的
const builtin = [here, path.join(here, '..')].find((d) => fs.existsSync(path.join(d, 'content/scenes')))
const scenes = createScenes({ builtin, data: path.join(data, 'scenes'), dub: () => dub }), dub = createDub(data, scenes.lines, { builtin: () => voices })
const models = createModels(data, { pack: (id) => { const f = path.join(web, 'packs', `${id}.pack`); return /^[a-z0-9-]+$/.test(id) && fs.existsSync(f) ? fs.readFileSync(f) : null } })
const diary = createDiary(data), plaza = createPlaza(data), chat = createChat(dub)
/** 自带的配音，跟着页面一起打包的 */
const voices = (() => { try { return JSON.parse(fs.readFileSync(path.join(web, 'voices/index.json'), 'utf8')).map((v) => v.id) } catch { return [] } })()
/** 在外面用手机流量打开时，压缩过的能快好几倍。文件变了才重新压 */
const zipped = new Map()
function small(f, etag) { if (zipped.get(f)?.etag !== etag) zipped.set(f, { etag, data: gzipSync(fs.readFileSync(f)) }); return zipped.get(f).data }
const { account } = platform

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  if (url.pathname === '/health') return res.end('ok')
  if (url.pathname === '/api/dub' || url.pathname.startsWith('/api/dub/')) return dub.handle(req, res, account(req))
  if (url.pathname === '/api/scenes' || url.pathname.startsWith('/api/scenes/')) return scenes.handle(req, res, account(req))
  if (url.pathname === '/api/models' || url.pathname.startsWith('/api/models/')) return models.handle(req, res, account(req))
  if (url.pathname === '/api/plaza' || url.pathname.startsWith('/api/plaza/')) return plaza.handle(req, res, account(req))
  if (url.pathname === '/api/chat') return chat.handle(req, res, account(req))
  if (url.pathname === '/api/diary') return diary.handle(req, res, account(req))
  if (scenes.serve(req, res, url)) return
  let f; try { f = path.join(web, path.normalize(decodeURIComponent(url.pathname))) } catch { return res.writeHead(400).end() }
  if (f.endsWith(path.sep)) f = path.join(f, 'index.html')
  const s = f.startsWith(web + path.sep) && fs.statSync(f, { throwIfNoEntry: false })
  if (!s || !s.isFile() || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('没有这个页面')
  if (f.endsWith('.mp3')) return sendAudio(req, res, fs.readFileSync(f), `${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}`)
  // assets 的文件名跟着内容变，模型包的封面带着 ?v=，能一直留着；其他每次问一下有没有变
  const keep = url.pathname.startsWith('/assets/') || (/^\/(packs|plaza)\//.test(url.pathname) && url.searchParams.has('v')), etag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`
  const head = { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'Cache-Control': keep ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: etag, Vary: 'Accept-Encoding' }
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, head).end()
  if (/\.(html|js|css|json|svg|bin)$/.test(f) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) { const d = small(f, etag); res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': d.length }); return res.end(req.method === 'HEAD' ? undefined : d) }
  res.writeHead(200, { ...head, 'Content-Length': s.size }); if (req.method === 'HEAD') return res.end()
  fs.createReadStream(f).on('error', () => res.destroy()).pipe(res)
})
// 配音包大，网慢时要传很久
server.requestTimeout = 3600_000
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { dub.flush(); process.exit(0) })
server.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`图舌场景 http://127.0.0.1:${port}`))
