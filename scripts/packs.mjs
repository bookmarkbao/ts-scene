// 模型中心的 3D 模型包：把 .models/ 里整理好的模型按来源打成一个个 .pack，开发时现打现发，打包时写进 dist/packs/。
// 没下载过模型库（npm run models）就一个包都没有，页面会说明。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { join } from '../server/bin.mjs'
import { library, SOURCES } from './models.mjs'

const COVERS = 4
const short = (id) => id.slice(id.indexOf('/') + 1)
/** 封面挑大小适中、面数多的：看着像样，也不会全是同一种 */
const covers = (list) => { const step = Math.max(1, Math.floor(list.length / COVERS)); return Array.from({ length: COVERS }, (_, i) => list.slice(i * step, (i + 1) * step).sort((a, b) => b.triangles - a.triangles)[0]).filter(Boolean).map((m) => short(m.id)) }

export function createPacks(root) {
  const dir = path.join(root, '.models'), thumb = (id) => path.join(dir, 'thumbs', `${id}.png`), file = (id) => path.join(dir, 'lib', `${id}.glb`), stamp = () => { try { return fs.statSync(path.join(dir, 'index.json')).mtimeMs } catch { return 0 } }
  let kept = { at: -1, list: [], data: new Map() }
  function open() {
    if (kept.at === stamp()) return kept
    const all = library(root), data = new Map(), list = []
    for (const s of SOURCES) {
      const mine = all.filter((m) => m.id.startsWith(`${s.id}/`) && fs.existsSync(file(m.id))); if (!mine.length) continue
      const models = mine.map(({ id, name, credit, triangles, bytes, size, doors }) => ({ id, name, credit, triangles, bytes, size, ...(doors ? { doors } : {}) }))
      const files = mine.flatMap((m) => [[`${short(m.id)}.glb`, fs.readFileSync(file(m.id))], ...(fs.existsSync(thumb(m.id)) ? [[`${short(m.id)}.png`, fs.readFileSync(thumb(m.id))]] : [])])
      const info = { kind: 'model', id: s.id, zh: s.zh, name: s.name, author: s.author, page: s.page, models }, b = join(info, files, true); data.set(s.id, b)
      list.push({ id: s.id, zh: s.zh, name: s.name, author: s.author, page: s.page, count: mine.length, bytes: b.length, v: createHash('sha1').update(JSON.stringify(models)).update(String(files.reduce((n, [, f]) => n + f.length, 0))).digest('hex').slice(0, 8), covers: covers(mine.filter((m) => fs.existsSync(thumb(m.id)))), names: mine.map((m) => m.name) })
    }
    return kept = { at: stamp(), list, data }
  }
  return {
    list: () => open().list,
    data: (id) => open().data.get(id) ?? null,
    cover: (id) => { const f = thumb(id); return /^[a-z0-9-]+\/[a-z0-9\u4e00-\u9fff-]+$/.test(id) && fs.existsSync(f) ? fs.readFileSync(f) : null },
    /** 打包时要写出去的全部文件：[名字, 内容] */
    * files() { const { list, data } = open(); yield ['packs/index.json', JSON.stringify(list)]; for (const p of list) { yield [`packs/${p.id}.pack`, data.get(p.id)]; for (const c of p.covers) yield [`packs/${p.id}/${c}.png`, this.cover(`${p.id}/${c}`)] } },
  }
}
