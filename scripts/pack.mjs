// 把每个场景打成独立的一份：scenes/<id>.json（布置 + 用到的模型）、scenes/<id>.bin（网格）、scenes/<id>/images/*。
// 页面只取目录 scenes/index.json 和正在看的那个场景。开发时现打现发，打包时写进 dist。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { join } from '../server/bin.mjs'
import { sendAudio } from '../server/common.mjs'
import { changed, readScene, sceneDir, sceneIds } from './lib.mjs'
import { earList, earPack, LICENSE } from './ear.mjs'
import { listLines } from './lines.mjs'
import { LICENSE as MOUTH_LICENSE, mouthList, mouthPack } from './mouth.mjs'
import { createPacks } from './packs.mjs'
import { plazaFiles } from './plaza.mjs'
import { sfxList, sound } from './sfx.mjs'
import { assemble } from './share.mjs'

/** dev：开发时多带一份「有旧模型可以换回」的名单 */
export function packScene(root, id, dev = false) {
  const tasks = path.join(sceneDir(root, id), 'missions.json'), missions = fs.existsSync(tasks) ? JSON.parse(fs.readFileSync(tasks, 'utf8')) : undefined
  const { scene, bin } = assemble(readScene(root, id), missions, (k) => fs.readFileSync(path.join(sceneDir(root, id), 'objects', `${k}.bin`)))
  return { json: JSON.stringify({ ...scene, old: dev ? changed(root, id) : undefined }), bin: bin && Buffer.from(bin.buffer) }
}
const head = (root, id) => JSON.parse(fs.readFileSync(path.join(sceneDir(root, id), 'scene.json'), 'utf8'))
export const catalog = (root, version = () => undefined) => Object.fromEntries(sceneIds(root).map((id) => { const s = head(root, id); return [id, { title: s.title, zh: s.zh, lang: s.lang, hidden: s.hidden, created: s.created, count: new Set(s.items.filter((i) => !i.hidden && !i.plain).map((i) => i.object.replace(/-\d+$/, ''))).size, v: version(id) }] }).sort(([, a], [, b]) => (a.created ?? 0) - (b.created ?? 0)))
/** 要单独下载的文件：图片和导入的模型 */
const files = (root, id) => ['images', 'objects', 'models'].flatMap((k) => { const d = path.join(sceneDir(root, id), k); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith('.') && (k !== 'objects' || f.endsWith('.glb'))).map((f) => `${k}/${f}`) : [] })
const TYPES = { '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' }

/** 所有要配音的句子，隐藏的场景不算 */
export const sceneLines = (root) => listLines(Object.entries(catalog(root)).filter(([, s]) => !s.hidden).map(([id]) => [id, JSON.parse(packScene(root, id).json)]))

/* ---------- 自带的配音 ---------- */
const voicesDir = (root) => path.join(root, 'content/voices')
const readVoice = (root, id) => JSON.parse(fs.readFileSync(path.join(voicesDir(root), id, 'voice.json'), 'utf8'))
export const voiceIds = (root) => (fs.existsSync(voicesDir(root)) ? fs.readdirSync(voicesDir(root)) : []).filter((id) => fs.existsSync(path.join(voicesDir(root), id, 'voice.json'))).sort((a, b) => readVoice(root, a).order - readVoice(root, b).order)
/** 有哪几套、各配了哪些句子。have 是文件名的前 8 位连在一起，页面用它判断有没有，不用一个个去试 */
export function voices(root) {
  const dir = voicesDir(root)
  return voiceIds(root).map((id) => {
    const keys = fs.readdirSync(path.join(dir, id)).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)).sort(), v = createHash('sha1'); for (const k of keys) v.update(k).update(fs.readFileSync(path.join(dir, id, `${k}.mp3`)))
    return { id, ...readVoice(root, id), v: v.digest('hex').slice(0, 8), bytes: keys.reduce((n, k) => n + fs.statSync(path.join(dir, id, `${k}.mp3`)).size, 0), have: keys.map((k) => k.slice(0, 8)).join('') }
  })
}
/** 一套自带的配音打成一个包，给模型中心下载到设备上 */
function voicePack(root, { id, zh, about, v }) { const dir = path.join(voicesDir(root), id), files = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).map((f) => [f.slice(0, -4), fs.readFileSync(path.join(dir, f))]); return join({ kind: 'voice', id, name: zh, voice: about, count: files.length, v }, files) }

export const scenesPlugin = (root) => ({
  name: 'ts-scene-scenes',
  configureServer(server) {
    server.middlewares.use('/scenes', (req, res, next) => {
      const url = decodeURIComponent(req.url.split('?')[0]), send = (body, ext) => { res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(body) }
      try {
        if (url === '/index.json') return send(JSON.stringify(catalog(root)), '.json')
        if (url === '/lines.json') return send(JSON.stringify(sceneLines(root)), '.json')
        const m = url.match(/^\/([^/.]+)\.(json|bin)$/), g = url.match(/^\/([^/.]+)\/((?:images|objects|models)\/[^/]+)$/), id = (m ?? g)?.[1]; if (!id || !sceneIds(root).includes(id)) { res.statusCode = 404; return res.end() }
        if (m) { const p = packScene(root, id, true); return send(m[2] === 'json' ? p.json : p.bin ?? '', `.${m[2]}`) }
        if (!files(root, id).includes(g[2])) { res.statusCode = 404; return res.end() } send(fs.readFileSync(path.join(sceneDir(root, id), g[2])), path.extname(g[2]))
      } catch (e) { next(e) }
    })
    let kept; const list = () => kept ??= JSON.stringify(voices(root))
    server.watcher.on('all', (_, f) => { if (path.resolve(root, f).startsWith(voicesDir(root))) kept = undefined })
    server.middlewares.use('/voices', (req, res) => {
      const url = req.url.split('?')[0], m = /^\/([a-z0-9-]+)\/([0-9a-f]{16})\.mp3$/.exec(url), f = m && path.join(voicesDir(root), m[1], `${m[2]}.mp3`)
      if (url === '/index.json') { res.setHeader('Content-Type', 'application/json'); return res.end(list()) }
      const whole = JSON.parse(list()).find((x) => url === `/${x.id}.pack`); if (whole) return res.end(voicePack(root, whole))
      if (!f || !fs.existsSync(f)) { res.statusCode = 404; return res.end() }
      sendAudio(req, res, fs.readFileSync(f))
    })
    // 模型中心的模型包和封面
    const packs = createPacks(root)
    server.middlewares.use('/packs', (req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]), b = url === '/index.json' ? JSON.stringify(packs.list()) : url.endsWith('.pack') ? packs.data(url.slice(1, -5)) : url.endsWith('.png') ? packs.cover(url.slice(1, -4)) : null
      if (!b) { res.statusCode = 404; return res.end() } res.setHeader('Content-Type', TYPES[path.extname(url)] ?? 'application/octet-stream'); res.setHeader('Content-Length', Buffer.byteLength(b)); res.end(b)
    })
    // 语音识别
    server.middlewares.use('/ear', (req, res) => {
      const url = req.url.split('?')[0], b = url === '/index.json' ? JSON.stringify(earList(root)) : url === '/en.pack' ? earPack(root) : url === '/LICENSE.txt' ? LICENSE(root) : null
      if (!b) { res.statusCode = 404; return res.end() } res.setHeader('Content-Type', TYPES[path.extname(url)] ?? 'application/octet-stream'); res.setHeader('Content-Length', Buffer.byteLength(b)); res.end(b)
    })
    // 场景广场的仓库。connect 会把 /plaza.html 也交过来，那是页面，不归这里管
    server.middlewares.use('/plaza', (req, res, next) => {
      if (!req.originalUrl.startsWith('/plaza/')) return next(); const url = decodeURIComponent(req.url.split('?')[0]).slice(1), f = plazaFiles(root).find(([n]) => n === url); if (!f) { res.statusCode = 404; return res.end() }
      res.setHeader('Content-Type', TYPES[path.extname(url)] ?? 'application/octet-stream'); res.end(f[1])
    })
    // 自己放的音效
    server.middlewares.use('/sfx', (req, res) => {
      const url = req.url.split('?')[0], b = url === '/index.json' ? JSON.stringify(sfxList(root)) : url.endsWith('.mp3') ? sound(root, url.slice(1, -4)) : null
      if (!b) { res.statusCode = 404; return res.end() } res.setHeader('Content-Type', url.endsWith('.mp3') ? 'audio/mpeg' : 'application/json'); res.end(b)
    })
    // 离线发音
    server.middlewares.use('/mouth', (req, res) => {
      const url = req.url.split('?')[0], b = url === '/index.json' ? JSON.stringify(mouthList(root)) : url === '/en.pack' ? mouthPack(root) : url === '/LICENSE.txt' ? MOUTH_LICENSE(root) : null
      if (!b) { res.statusCode = 404; return res.end() } res.setHeader('Content-Type', TYPES[path.extname(url)] ?? 'application/octet-stream'); res.setHeader('Content-Length', Buffer.byteLength(b)); res.end(b)
    })
    // 本地模型库：模型和缩略图
    server.middlewares.use('/models', (req, res) => {
      const m = decodeURIComponent(req.url.split('?')[0]).match(/^\/(lib|thumbs)\/([a-z0-9-]+)\/([a-z0-9\u4e00-\u9fff-]+)\.(glb|png)$/), f = m && path.join(root, '.models', m[1], m[2], `${m[3]}.${m[4]}`); if (!f || !fs.existsSync(f)) { res.statusCode = 404; return res.end() }
      res.setHeader('Content-Type', TYPES[`.${m[4]}`]); res.end(fs.readFileSync(f))
    })
    // 哪个场景的文件变了，就只通知那个场景
    const dir = path.join(root, 'content/scenes') + path.sep, dirty = new Set(); let timer
    server.watcher.on('all', (_, f) => { const p = path.resolve(root, f); if (!p.startsWith(dir)) return; dirty.add(p.slice(dir.length).split(path.sep)[0]); clearTimeout(timer); timer = setTimeout(() => { server.ws.send('ts-scene:content', { scenes: [...dirty] }); dirty.clear() }, 80) })
  },
  generateBundle() {
    const v = {}
    for (const id of sceneIds(root)) {
      if (head(root, id).hidden) continue
      const p = packScene(root, id), put = (fileName, source) => this.emitFile({ type: 'asset', fileName, source }); v[id] = createHash('sha1').update(p.json).update(p.bin ?? '').digest('hex').slice(0, 8)
      put(`scenes/${id}.json`, p.json); if (p.bin) put(`scenes/${id}.bin`, p.bin); const used = new Set(Object.values(JSON.parse(p.json).objects).flatMap((o) => o.parts.map((q) => q.src))); for (const f of files(root, id)) if (used.has(f)) put(`scenes/${id}/${f}`, fs.readFileSync(path.join(sceneDir(root, id), f)))
    }
    const list = voices(root); this.emitFile({ type: 'asset', fileName: 'voices/index.json', source: JSON.stringify(list) })
    for (const x of list) this.emitFile({ type: 'asset', fileName: `voices/${x.id}.pack`, source: voicePack(root, x) })
    for (const [fileName, source] of createPacks(root).files()) this.emitFile({ type: 'asset', fileName, source })
    for (const [f, source] of plazaFiles(root)) this.emitFile({ type: 'asset', fileName: `plaza/${f}`, source })
    this.emitFile({ type: 'asset', fileName: 'ear/index.json', source: JSON.stringify(earList(root)) }); if (earList(root).length) { this.emitFile({ type: 'asset', fileName: 'ear/en.pack', source: earPack(root) }); this.emitFile({ type: 'asset', fileName: 'ear/LICENSE.txt', source: LICENSE(root) }) }
    this.emitFile({ type: 'asset', fileName: 'mouth/index.json', source: JSON.stringify(mouthList(root)) }); if (mouthList(root).length) { this.emitFile({ type: 'asset', fileName: 'mouth/en.pack', source: mouthPack(root) }); this.emitFile({ type: 'asset', fileName: 'mouth/LICENSE.txt', source: MOUTH_LICENSE(root) }) }
    this.emitFile({ type: 'asset', fileName: 'sfx/index.json', source: JSON.stringify(sfxList(root)) }); for (const c of Object.keys(sfxList(root))) this.emitFile({ type: 'asset', fileName: `sfx/${c}.mp3`, source: sound(root, c) })
    for (const { id } of list) for (const f of fs.readdirSync(path.join(voicesDir(root), id))) if (f.endsWith('.mp3')) this.emitFile({ type: 'asset', fileName: `voices/${id}/${f}`, source: fs.readFileSync(path.join(voicesDir(root), id, f)) })
    this.emitFile({ type: 'asset', fileName: 'scenes/lines.json', source: JSON.stringify(sceneLines(root)) })
    this.emitFile({ type: 'asset', fileName: 'scenes/index.json', source: JSON.stringify(Object.fromEntries(Object.entries(catalog(root, (id) => v[id])).filter(([id]) => v[id]))) })
  },
})
