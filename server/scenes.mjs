// 场景服务：发场景文件，管理场景（后台 admin.html 用），导入导出场景包。
// 自带的场景跟着应用走，只能看；导入和复制出来的放在自己的目录里，随便改。开发时两个是同一个目录，都能改。
//
// 场景包是普通 zip，一个文件夹里装着全部内容，换台机器导入就能用：
//   pack.json 清单 · scene.json 布置 · objects/ 单词、例句、动作和模型 · images/ models/ 图片和模型 · missions.json 情景任务 · dub/ 配音（可选）· 说明.txt
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { readGlb } from '../scripts/glb.mjs'
import { check, copyScene, editItem, editWord, load, pretty, readMissions, readScene, removeScene, restoreItems, restoreScene, saveMissions, sceneDir, sceneIds, setScene, toId } from '../scripts/lib.mjs'
import { listLines } from '../scripts/lines.mjs'
import { catalog, packScene } from '../scripts/pack.mjs'
import { body, json, line, Missing, own, parse, safe, sendZip } from './common.mjs'
import { platform } from './platform.mjs'
import { MISSIONS, OBJECT, read, SCENE } from './schema.mjs'
import { keyOf } from './text.mjs'
import { unzip, zip } from './zip.mjs'

const LIMIT = { pack: 300_000_000, file: 60_000_000, all: 600_000_000, objects: 1500 }, FOLDER = '场景包'
const TYPES = { json: 'application/json; charset=utf-8', bin: 'application/octet-stream', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', glb: 'model/gltf-binary' }
const FILE = { image: /^images\/[a-z0-9\u4e00-\u9fff_][a-z0-9\u4e00-\u9fff_ -]*\.(svg|png|jpe?g|webp)$/i, model: /^(objects|models)\/[a-z0-9\u4e00-\u9fff_][a-z0-9\u4e00-\u9fff_ -]*\.glb$/i }
/** 物件用到的图片和模型文件 */
const used = (o) => [...new Set(o.parts.filter((p) => p.src).map((p) => p.src))]

/** builtin：自带的场景在哪；data：自己的放哪，不写就和自带的是同一处。dub：配音服务 */
export function createScenes({ builtin, data = builtin, dub = () => null, save = platform.save }) {
  const one = path.resolve(builtin) === path.resolve(data)
  const shipped = one ? new Set() : new Set(sceneIds(builtin).filter((id) => !JSON.parse(fs.readFileSync(path.join(sceneDir(builtin, id), 'scene.json'), 'utf8')).hidden))
  const mine = (id) => !shipped.has(id) && sceneIds(data).includes(id)
  const rootOf = (id) => { if (shipped.has(id)) return builtin; if (mine(id)) return data; throw new Missing('这个场景不在了') }
  const all = () => [...shipped, ...sceneIds(data).filter((id) => !shipped.has(id))]
  const editable = (id) => { rootOf(id); if (!mine(id)) throw new Error('自带的场景不能改，先复制一份'); return load(data) }

  /* ---------- 发文件 ---------- */
  const kept = new Map()
  /** 打好的一份留在内存里；开发时文件随时会变，每次现打 */
  function ready(id) {
    let p = kept.get(id); if (p) return p
    const { json: text, bin } = packScene(rootOf(id), id); p = { text, bin, v: createHash('sha1').update(text).update(bin ?? '').digest('hex').slice(0, 8), files: new Set(Object.values(JSON.parse(text).objects).flatMap(used)), gz: {} }
    if (!one) kept.set(id, p); return p
  }
  let book = null
  const changed = (id) => { kept.delete(id); book = null }
  const index = () => { const list = Object.assign({}, one ? null : catalog(builtin), catalog(data)); return Object.fromEntries(all().map((id) => [id, { ...list[id], v: ready(id).v, ...(mine(id) ? { mine: true } : {}) }]).sort(([, a], [, b]) => (a.created ?? 0) - (b.created ?? 0))) }
  /** 所有要配音的句子，隐藏的场景不算 */
  const lines = () => book ??= listLines(Object.entries(index()).filter(([, s]) => !s.hidden).map(([id]) => [id, JSON.parse(ready(id).text)]))
  const linesOf = (id) => listLines([[id, JSON.parse(ready(id).text)]]).lines
  /** /scenes/…；不归这里管的返回 false */
  function serve(req, res, url) {
    const m = /^\/scenes\/([^/]+)$/.exec(url.pathname), g = /^\/scenes\/([^/]+)\/((?:images|objects|models)\/[^/]+)$/.exec(url.pathname); if (!m && !g) return false
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    // 图片可能是别人画的 SVG：单独打开时不准跑脚本
    const send = (data, ext, keep, gz) => { const zipped = gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '') ? gz() : null, b = zipped ?? data; res.writeHead(200, { 'Content-Type': TYPES[ext] ?? TYPES.bin, 'Content-Length': b.length, 'Cache-Control': keep ? 'public, max-age=31536000, immutable' : 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:", Vary: 'Accept-Encoding', ...(zipped ? { 'Content-Encoding': 'gzip' } : {}) }).end(req.method === 'HEAD' ? undefined : b) }
    try {
      const name = decodeURIComponent((m ?? g)[1]), keep = !one && url.searchParams.has('v')
      if (name === 'index.json' || name === 'lines.json') { const b = Buffer.from(JSON.stringify(name === 'index.json' ? index() : lines())); send(b, 'json', false, () => gzipSync(b)) }
      else if (m) { const [, id, ext] = /^(.+)\.(json|bin)$/.exec(name) ?? []; if (!id) throw new Missing('没有这个文件'); const p = ready(id), b = ext === 'json' ? Buffer.from(p.text) : p.bin; if (!b) throw new Missing('没有这个文件'); send(b, ext, keep, () => p.gz[ext] ??= gzipSync(b)) }
      else { const f = decodeURIComponent(g[2]); if (!ready(name).files.has(f)) throw new Missing('没有这个文件'); send(fs.readFileSync(path.join(sceneDir(rootOf(name), name), f)), path.extname(f).slice(1).toLowerCase(), keep) }
    } catch (e) { if (!(e instanceof Missing) && e.code !== 'ENOENT') console.error('[scenes]', url.pathname, e); if (!res.headersSent) res.writeHead(e instanceof URIError ? 400 : 404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('没有这个文件') }
    return true
  }

  /* ---------- 给后台看的 ---------- */
  function detail(id, account) {
    const s = readScene(rootOf(id), id), by = new Map()
    for (const i of s.items) { const o = s.objects[i.object]; if (!o || o.fixed) continue; const w = by.get(o.word) ?? { object: i.object, word: o.word, zh: o.zh, ipa: o.ipa, en: o.example.en, enZh: o.example.zh, act: o.action?.type, credit: o.credit, items: [] }; w.items.push({ object: i.object, at: i.at, hidden: !!i.hidden }); by.set(o.word, w) }
    const list = linesOf(id), d = dub()?.chosen(account)
    // 正在用的那套里，单词和例句各自配好了没有，列表里据此显示试听
    for (const w of by.values()) w.voiced = d ? [w.word, w.en].map((s) => dub().have(d, [keyOf(s)]) > 0) : [false, false]
    return { id, title: s.title, zh: s.zh, hidden: !!s.hidden, mine: mine(id), rooms: (s.rooms ?? []).map((r) => r.zh), words: [...by.values()], missions: readMissions(rootOf(id), id), lines: list, dub: d ? { id: d.id, name: d.name, have: dub().have(d, list.map((l) => l.key)) } : null }
  }

  /* ---------- 场景包 ---------- */
  function pack(id, account, withDub) {
    const root = rootOf(id), dir = sceneDir(root, id), { objects, hidden, created, ...s } = readScene(root, id), top = safe(s.zh, 60, '场景'), files = [], put = (name, v) => files.push([`${top}/${name}`, Buffer.isBuffer(v) ? v : Buffer.from(typeof v === 'string' ? v : pretty(v))])
    const mine = [...new Set(s.items.map((i) => i.object))].filter((k) => objects[k]), missions = readMissions(root, id), words = new Set(mine.filter((k) => !objects[k].fixed).map((k) => objects[k].word)), credits = [...new Set(mine.map((k) => objects[k].credit).filter(Boolean))]
    const d = withDub ? dub()?.chosen(account) : null, keys = d && new Set(linesOf(id).map((l) => l.key)), sound = d && dub().have(d, [...keys]) ? dub().bundle(d, `${top}/dub`, keys) : null
    put('pack.json', { format: 'ts-scene', version: 1, title: s.title, zh: s.zh, words: words.size, missions: missions.length, ...(sound ? { dub: { name: d.name, lines: sound.count } } : {}), credits })
    put('说明.txt', `${s.zh} ${s.title}\n图舌场景的场景包：${words.size} 个单词${missions.length ? `，${missions.length} 个情景任务` : ''}${sound ? `，带「${d.name}」的配音 ${sound.count} 条` : ''}。\n\n怎么用：打开图舌场景，在右上角「…」里进「场景后台」，点「导入」，选这个 zip（不用解压）。\n${credits.length ? `\n用到的 3D 模型，转发时请保留署名：\n${credits.map((c) => `- ${c}`).join('\n')}\n` : ''}`)
    put('scene.json', s); if (missions.length) put('missions.json', missions)
    const extra = new Set()
    for (const k of mine) { put(`objects/${k}.json`, objects[k]); if (objects[k].mesh) extra.add(`objects/${k}.bin`); for (const f of used(objects[k])) extra.add(f) }
    for (const f of extra) put(f, fs.readFileSync(path.join(dir, f)))
    return { name: `${top}.zip`, data: zip([...files, ...(sound?.files ?? [])], true), words: words.size, dub: sound?.count ?? 0 }
  }
  /** 拆开、逐个查过、全都没问题才放进来 */
  function unpack(buf) {
    const files = unzip(buf, LIMIT.file), at = [...files.keys()].find((n) => /(^|\/)pack\.json$/.test(n) && !n.startsWith('__MACOSX'))
    if (!at) throw new Error([...files.keys()].some((n) => /(^|\/)dub\.json$/.test(n)) ? '这是配音包，请到「配音」里导入' : '这不是图舌场景的场景包')
    const base = at.slice(0, -'pack.json'.length); let sum = 0
    const take = (n, must = true) => { const f = files.get((base + n).normalize('NFC')); if (!f) { if (must) throw new Error(`场景包里少了 ${n}`); return null } const b = f(); sum += b.length; if (sum > LIMIT.all) throw new Error('场景包太大了'); return b }
    let info; try { info = JSON.parse(take('pack.json').toString('utf8')) } catch { throw new Error('场景包里的清单读不出来') }
    if (info?.format !== 'ts-scene') throw new Error('这不是图舌场景的场景包'); if (info.version !== 1) throw new Error('这个场景包是新版本导出的，请先更新图舌场景')
    const s = read(SCENE, take('scene.json'), 'scene.json'), names = [...new Set(s.items.map((i) => i.object))]; if (!names.length) throw new Error('场景包是空的'); if (names.length > LIMIT.objects) throw new Error('场景里的物件太多了')
    // 名字和现有的重了就加序号
    const heads = Object.values(index()), plain = (v) => v.replace(/ \d+$/, ''); if (heads.some((h) => h.zh === s.zh || h.title === s.title)) { let n = 2; while (heads.some((h) => h.zh === `${plain(s.zh)} ${n}` || h.title === `${plain(s.title)} ${n}`)) n++; s.zh = `${plain(s.zh)} ${n}`; s.title = `${plain(s.title)} ${n}` }
    const stem = toId(s.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).slice(0, 40) || 'scene', taken = new Set(all()); let id = one ? stem : `${stem}-${randomBytes(2).toString('hex')}`; for (let n = 2; taken.has(id) || id === 'index' || id === 'lines'; n++) id = `${stem}-${n}`
    const temp = path.join(data, '.agent/incoming', randomBytes(6).toString('hex')), dir = sceneDir(temp, id), put = (f, b) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), b) }
    try {
      put('scene.json', pretty({ ...s, created: Date.now() })); const extra = new Map()
      for (const k of names) {
        const o = read(OBJECT, take(`objects/${k}.json`), `objects/${k}.json`), bad = (m) => { throw new Error(`场景包里的「${o.word}」${m}`) }; put(`objects/${k}.json`, pretty(o))
        if (o.mesh) { const b = take(`objects/${k}.bin`), { v, i } = o.mesh; if (b.length < v * 13 + i * 2 || o.parts.some((p) => p.shape === 'mesh' && (!p.v || !p.i || p.v[0] + p.v[1] > v || p.i[0] + p.i[1] > i))) bad('网格不完整'); extra.set(`objects/${k}.bin`, b) }
        for (const p of o.parts) if (p.src !== undefined || p.shape === 'model' || p.shape === 'image') { if (!FILE[p.shape]?.test(p.src ?? '')) bad('用到的文件不对'); if (extra.has(p.src)) continue; const b = take(p.src); if (p.shape === 'model') try { readGlb(b) } catch (e) { bad(`的模型打不开：${e.message}`) } extra.set(p.src, b) }
      }
      for (const [f, b] of extra) put(f, b)
      const m = take('missions.json', false); if (m) put('missions.json', pretty(read(MISSIONS, m, 'missions.json')))
      let errs; try { errs = check({ root: temp, library: {}, scenes: { [id]: readScene(temp, id) } }); if (!errs.length) listLines([[id, JSON.parse(packScene(temp, id).json)]]) } catch (e) { console.error('[scenes] 导入', e); throw new Error('场景包里的内容不完整') }
      if (errs.length) throw new Error(`场景包没通过检查：${errs.slice(0, 3).map((e) => e.replace(/^scenes\/[^/]+\//, '')).join('；')}${errs.length > 3 ? `，还有 ${errs.length - 3} 处` : ''}`)
      fs.mkdirSync(path.dirname(sceneDir(data, id)), { recursive: true }); fs.renameSync(dir, sceneDir(data, id)); changed(id)
    } finally { fs.rmSync(temp, { recursive: true, force: true }) }
    // 场景已经进来了，配音没带进来只提醒
    let sound = null, warn = ''; if (files.has(`${base}dub/dub.json`.normalize('NFC')) && dub()) try { const r = dub().unfold(files, `${base}dub/`, true); sound = { name: r.set.name, added: r.added } } catch (e) { warn = `配音没带进来：${e.message}` }
    return { id, title: s.title, zh: s.zh, dub: sound, warn }
  }

  /* ---------- 接口 ---------- */
  async function route(req, res, account) {
    const url = new URL(req.url, 'http://x'), [, , , a = '', b = ''] = url.pathname.split('/').map(decodeURIComponent), withDub = url.searchParams.get('dub') === '1'
    if (req.method !== 'GET' && !own(req)) return json(res, { error: '不允许' }, 403)
    if (req.method === 'POST' && a === 'import' && !b) return json(res, unpack(await body(req, LIMIT.pack)))
    if (req.method === 'POST' && a === 'restore' && !b) { const id = restoreScene(load(data), (await parse(req)).undo); changed(id); return json(res, { id }) }
    if (!a) return req.method === 'GET' ? json(res, { scenes: index() }) : json(res, { error: '没有这个接口' }, 404)
    const id = a; rootOf(id)
    switch (`${req.method} ${b}`) {
      case 'GET ': return json(res, detail(id, account))
      case 'GET export': { const p = pack(id, account, withDub); return sendZip(res, p.name, p.data) }
      case 'POST save': { if (!save) throw new Error('这里没有网盘，请下载到这台设备'); const p = pack(id, account, withDub); return json(res, { ...save({ account, folder: FOLDER, name: p.name, data: p.data }), words: p.words, dub: p.dub }) }
      case 'POST copy': {
        // 自带的也能复制：先整份拿到自己的目录，再改名
        if (mine(id)) { const n = copyScene(load(data), id); changed(n); return json(res, { id: n }) }
        const p = unpack(pack(id, account, false).data); return json(res, { id: p.id })
      }
      case 'PUT ': {
        const v = await parse(req), db = editable(id), patch = {}
        for (const k of ['title', 'zh']) if (v[k] !== undefined) { patch[k] = line(v[k], 40); if (!patch[k]) throw new Error('英文名和中文名都要写') }
        if (v.hidden !== undefined) patch.hidden = !!v.hidden; setScene(db, id, patch, !one); changed(id); return json(res, {})
      }
      case 'DELETE ': { const undo = removeScene(editable(id), id, !one); changed(id); return json(res, { undo }) }
      case 'PUT word': { const v = await parse(req); editWord(editable(id), id, String(v.object), v); changed(id); return json(res, {}) }
      case 'POST item': { 
        const v = await parse(req), db = editable(id), items = []
        // 给 word 就是同一个单词的每一件；连带动过的不重复动
        if (v.word) { const s = db.scenes[id], left = () => s.items.find((i) => s.objects[i.object]?.word === v.word && !s.objects[i.object].fixed && (v.what === 'remove' || !!i.hidden === (v.what === 'show'))); for (let i = left(); i; i = left()) items.push(...editItem(db, id, { object: i.object, at: i.at }, v.what)); if (!items.length) throw new Error(`场景里没有 ${v.word}`) }
        else items.push(...editItem(db, id, { object: String(v.object), at: v.at }, v.what))
        changed(id); return json(res, { items }) }
      case 'POST items': { restoreItems(editable(id), id, (await parse(req)).items); changed(id); return json(res, {}) }
      case 'PUT missions': { const db = editable(id); saveMissions(db, id, read(MISSIONS, Buffer.from(JSON.stringify((await parse(req, 2_000_000)).missions ?? null)), '任务')); changed(id); return json(res, {}) }
      default: return json(res, { error: '没有这个接口' }, 404)
    }
  }
  return {
    serve, lines, pack, unpack, detail,
    async handle(req, res, account) {
      try { await route(req, res, account) } catch (e) { if (!(e instanceof Missing)) console.error('[scenes]', req.method, req.url.slice(0, 120), e.message); if (res.headersSent) return res.destroy(); json(res, { error: e.message || '没有成功' }, e.status ?? 400) }
    },
  }
}
