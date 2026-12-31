// 把每个场景打成独立的一份：scenes/<id>.json（布置 + 用到的模型）、scenes/<id>.bin（网格）、scenes/<id>/images/*。
// 页面只取目录 scenes/index.json 和正在看的那个场景。开发时现打现发，打包时写进 dist。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { changed, facing, readScene, sceneDir, sceneIds } from './lib.mjs'
import { listLines } from './lines.mjs'

/** dev：开发时多带一份「有旧模型可以换回」的名单 */
export function packScene(root, id, dev = false) {
  const { objects, ...scene } = readScene(root, id), used = {}, bins = []; let at = 0
  for (const { object } of scene.items) {
    if (used[object] || !objects[object]) continue; const def = used[object] = { ...objects[object] }
    if (def.mesh) { const b = fs.readFileSync(path.join(sceneDir(root, id), 'objects', `${object}.bin`)); def.mesh = { ...def.mesh, at }; bins.push(b); at += b.length; const pad = (4 - at % 4) % 4; if (pad) { bins.push(Buffer.alloc(pad)); at += pad } }
  }
  // 从原型搬来的网格物件没写朝向，在这里判断好，拉近看时用
  scene.items = scene.items.map((i) => { const d = objects[i.object]; if (!d?.mesh || d.fixed) return i; const f = facing({ ...scene, objects }, i); return f.guess ? i : { ...i, front: f.ry } })
  const tasks = path.join(sceneDir(root, id), 'missions.json'), missions = fs.existsSync(tasks) ? JSON.parse(fs.readFileSync(tasks, 'utf8')) : undefined
  return { json: JSON.stringify({ ...scene, objects: used, missions, old: dev ? changed(root, id) : undefined }), bin: bins.length ? Buffer.concat(bins) : null }
}
const head = (root, id) => JSON.parse(fs.readFileSync(path.join(sceneDir(root, id), 'scene.json'), 'utf8'))
export const catalog = (root, version = () => undefined) => Object.fromEntries(sceneIds(root).map((id) => { const s = head(root, id); return [id, { title: s.title, zh: s.zh, hidden: s.hidden, created: s.created, count: new Set(s.items.filter((i) => !i.hidden && !i.plain).map((i) => i.object.replace(/-\d+$/, ''))).size, v: version(id) }] }).sort(([, a], [, b]) => (a.created ?? 0) - (b.created ?? 0)))
/** 要单独下载的文件：图片和导入的模型 */
const files = (root, id) => ['images', 'objects', 'models'].flatMap((k) => { const d = path.join(sceneDir(root, id), k); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith('.') && (k !== 'objects' || f.endsWith('.glb'))).map((f) => `${k}/${f}`) : [] })
const TYPES = { '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' }

/** 所有要配音的句子，隐藏的场景不算 */
export const sceneLines = (root) => listLines(Object.entries(catalog(root)).filter(([, s]) => !s.hidden).map(([id]) => [id, JSON.parse(packScene(root, id).json)]))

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
    this.emitFile({ type: 'asset', fileName: 'scenes/lines.json', source: JSON.stringify(sceneLines(root)) })
    this.emitFile({ type: 'asset', fileName: 'scenes/index.json', source: JSON.stringify(Object.fromEntries(Object.entries(catalog(root, (id) => v[id])).filter(([id]) => v[id]))) })
  },
})
