// 模型中心的后台：设备上的东西在这里另存一份，清了浏览器、换了手机都能拿回来。
//   <数据目录>/models/mine/<编号>.pack   自己导入的模型，全家共用
//   <数据目录>/models/gone.json          删掉的自己导入的模型，别的设备看到就跟着删
//   <数据目录>/models/edits/<账号>.json  换过的模型、加的单词，每个账号各自的
// 页面先改自己的，再和这里对一遍，每一条都是后改的算数，见 src/store/sync.ts。
import fs from 'node:fs'
import path from 'node:path'
import { readGlb } from '../scripts/glb.mjs'
import { body, json, line, Missing, own, parse, write } from './common.mjs'
import { join, split } from './bin.mjs'

const LIMIT = { file: 60_000_000, mine: 500, edits: 3000 }, ID = /^[0-9a-f]{12}$/, MODEL = /^(mine\/[0-9a-f]{12}|[a-z0-9-]+\/[a-z0-9\u4e00-\u9fff-]+)$/
const read = (f, none) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { if (e.code !== 'ENOENT') console.error('[models]', f, e); return none } }
const number = (v, min, max) => typeof v === 'number' && v >= min && v <= max
const vec = (v, min, max) => Array.isArray(v) && v.length === 3 && v.every((n) => number(n, min, max))
const doors = (v) => Array.isArray(v) ? v.slice(0, 20).filter((d) => typeof d?.part === 'string').map((d) => ({ part: d.part.slice(0, 80), ...(vec(d.rot, -360, 360) ? { rot: d.rot } : {}), ...(vec(d.slide, -10, 10) ? { slide: d.slide } : {}) })) : []

/** 只留认识的字段。看不懂的返回 null */
export function cleanEdit(key, e) {
  if (!/^[^/]{1,80}\/[^/]{1,80}$/.test(key) || !number(e?.at, 1, 1e14)) return null
  const at = Math.min(e.at, Date.now() + 60_000); if (e.gone) return { at, gone: true }
  const m = e.model; if (!['swap', 'add'].includes(e.kind) || !MODEL.test(m?.id ?? '') || !vec(m.size, 0, 1e6)) return null
  const out = { at, kind: e.kind, model: { id: m.id, name: line(m.name, 80), size: m.size, credit: line(m.credit, 200), ...(doors(m.doors).length ? { doors: doors(m.doors) } : {}) }, ...(number(e.turn, 0, 359) ? { turn: e.turn } : {}), ...(number(e.scale, 0.05, 20) ? { scale: e.scale } : {}) }
  if (e.kind === 'swap') return out
  const i = e.item, word = line(e.word, 40), zh = line(e.zh, 40); if (!word || !zh || !vec(i?.at, -100, 100)) return null
  return { ...out, word, zh, ipa: line(e.ipa, 60), item: { at: i.at, ry: number(i.ry, -360, 360) ? i.ry : 0, ...(i.room ? { room: line(i.room, 40) } : {}) } }
}

/** pack：按编号取一个自带的模型包（.pack 的内容），没有返回 null */
export function createModels(dir, { pack = () => null } = {}) {
  const root = path.join(dir, 'models'), file = (id) => path.join(root, 'mine', `${id}.pack`), editsFile = (account) => path.join(root, 'edits', `${encodeURIComponent(account).replace(/\./g, '%2E').slice(0, 200)}.json`)
  const mine = new Map(), gone = read(path.join(root, 'gone.json'), {})
  if (fs.existsSync(path.join(root, 'mine'))) for (const f of fs.readdirSync(path.join(root, 'mine'))) { const id = f.slice(0, -5); if (!f.endsWith('.pack') || !ID.test(id)) continue; try { mine.set(id, split(fs.readFileSync(file(id))).info.model) } catch (e) { console.error('[models]', f, e.message) } }
  let last = null
  const opened = (id) => { if (last?.id !== id) { const b = pack(id); if (!b) throw new Missing('没有这个模型包'); last = { id, pack: split(b) } } return last.pack }

  /** 收下一个自己导入的模型：重新读一遍文件，尺寸不信页面报的 */
  function put(id, buf) {
    if (gone[id]) throw new Missing('这个模型已经在别的设备上删掉了')
    const { info, get } = split(buf, LIMIT.file * 1.1), glb = get('model.glb'), png = get('thumb.png'); if (!glb) throw new Error('没有收到模型文件')
    if (!mine.has(id) && mine.size >= LIMIT.mine) throw new Error(`最多存 ${LIMIT.mine} 个自己的模型，先删掉不用的`)
    const g = readGlb(glb), model = { id: `mine/${id}`, name: line(info.model?.name, 80) || 'model', credit: line(info.model?.credit, 200), triangles: g.triangles, bytes: glb.length, size: g.size.map((v) => +v.toFixed(4)), ...(g.doors.length ? { doors: g.doors } : {}), at: number(info.model?.at, 1, 1e14) ? info.model.at : Date.now() }
    write(file(id), join({ kind: 'mine', model }, [['model.glb', glb], ...(png?.length < 500_000 && png?.readUInt32BE(0) === 0x89504e47 ? [['thumb.png', png]] : [])], true)); mine.set(id, model); return model
  }
  function merge(account, theirs) {
    const f = editsFile(account), all = read(f, {}); let dirty = false
    for (const [key, e] of Object.entries(theirs ?? {}).slice(0, LIMIT.edits)) { const c = cleanEdit(key, e); if (c && !(all[key]?.at >= c.at)) { all[key] = c; dirty = true } }
    const keys = Object.keys(all); if (keys.length > LIMIT.edits) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - LIMIT.edits)) delete all[k]
    if (dirty) write(f, all); return all
  }
  const blob = (res, b, type) => res.writeHead(200, { 'Content-Type': type, 'Content-Length': b.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).end(b)
  async function route(req, res, account) {
    const [, , , what = '', id = '', name = ''] = new URL(req.url, 'http://x').pathname.split('/').map(decodeURIComponent)
    if (req.method !== 'GET' && !own(req)) return json(res, { error: '不允许' }, 403)
    if (what === 'mine' && !ID.test(id)) throw new Missing('没有这个模型')
    switch (`${req.method} ${what}`) {
      case 'GET ': return json(res, { mine: [...mine.values()], gone: Object.keys(gone) })
      case 'POST edits': return json(res, { edits: merge(account, (await parse(req, 3_000_000)).edits) })
      case 'GET mine': if (!mine.has(id)) throw new Missing('没有这个模型'); return blob(res, fs.readFileSync(file(id)), 'application/octet-stream')
      case 'PUT mine': return json(res, put(id, await body(req, LIMIT.file)))
      case 'DELETE mine': mine.delete(id); gone[id] = Date.now(); write(path.join(root, 'gone.json'), gone); fs.rmSync(file(id), { force: true }); return json(res, {})
      // 换过的模型在这台设备上还没下载：只取这一个，不用下整包
      case 'GET pack': { const b = opened(id).get(`${name}.glb`); if (!b) throw new Missing('没有这个模型'); return blob(res, b, 'model/gltf-binary') }
      default: return json(res, { error: '没有这个接口' }, 404)
    }
  }
  return {
    async handle(req, res, account) {
      try { await route(req, res, account) } catch (e) { if (!(e instanceof Missing)) console.error('[models]', req.method, req.url.slice(0, 120), e.message); if (res.headersSent) return res.destroy(); json(res, { error: e.message || '没有成功' }, e instanceof URIError ? 400 : e.status ?? 400) }
    },
  }
}
