// 内容：读写、算尺寸、自动找空位、编辑、校验。命令行、页面和 Agent 工具共用这一份。
// 每个场景自成一体：content/scenes/<id>/ 里有布置 scene.json、自己的模型 objects/ 和图片 images/。
// content/library/ 是物件库，只当模板：加单词时复制一份进场景，之后互不影响。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fit, readGlb } from './glb.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHAPES = ['box', 'rbox', 'cyl', 'sphere', 'torus', 'lathe', 'tube', 'image', 'extrude', 'loft', 'mesh', 'model']
const SURFACES = ['counter', 'table', 'shelf', 'floor', 'wall']
export const LESSONS = ['time', 'days', 'colors', 'positions', 'quantity', 'body', 'numbers']
const ACTIONS = ['toggle', 'open', 'pick', 'do', 'sit']
const GAP = 0.04
const round = (n) => Math.round(n * 1000) / 1000

/* ---------- 读写 ---------- */
export const toId = (word) => word.trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/[’']/g, '').replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '')

function readDir(dir) {
  const full = path.join(dir)
  if (!fs.existsSync(full)) return {}
  return Object.fromEntries(fs.readdirSync(full).filter((f) => f.endsWith('.json')).sort().map((f) => {
    try { return [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(full, f), 'utf8'))] } catch (e) { throw new Error(`${f} 不是有效的 JSON：${e.message}`) }
  }))
}
export const sceneDir = (root, id) => path.join(root, 'content/scenes', id)
export const libraryDir = (root) => path.join(root, 'content/library')
export function readScene(root, id) { const dir = sceneDir(root, id); return { ...JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8')), objects: readDir(path.join(dir, 'objects')) } }
export const sceneIds = (root) => { const d = path.join(root, 'content/scenes'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => fs.existsSync(path.join(d, f, 'scene.json'))).sort() : [] }
export function load(root = ROOT) {
  const todo = path.join(root, 'content/todo.json')
  return { root, library: readDir(path.join(libraryDir(root), 'objects')), scenes: Object.fromEntries(sceneIds(root).map((id) => [id, readScene(root, id)])), todo: fs.existsSync(todo) ? JSON.parse(fs.readFileSync(todo, 'utf8')) : [] }
}
// 数字数组写成一行，文件更好读
export const pretty = (v) => JSON.stringify(v, null, 2).replace(/\[\s+((?:-?[\d.]+,?\s*)+)\]/g, (_, s) => `[${s.trim().split(/,\s*/).join(', ')}]`) + '\n'
export function saveScene(db, id) { const { objects, ...def } = db.scenes[id], dir = sceneDir(db.root, id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'scene.json'), pretty(def)) }
export function saveObject(dir, id, def) { fs.mkdirSync(path.join(dir, 'objects'), { recursive: true }); fs.writeFileSync(path.join(dir, 'objects', `${id}.json`), pretty(def)) }
/** 把物件库里的一件复制进场景，连同图片和网格 */
function adopt(db, sceneId, id) {
  const from = libraryDir(db.root), to = sceneDir(db.root, sceneId), def = structuredClone(db.library[id])
  for (const f of [...def.parts.filter((p) => p.src).map((p) => p.src), ...(def.mesh ? [`objects/${id}.bin`] : [])]) if (!fs.existsSync(path.join(to, f))) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(from, f), path.join(to, f)) }
  db.scenes[sceneId].objects[id] = def; saveObject(to, id, def)
}
const saveTodo = (db) => fs.writeFileSync(path.join(db.root, 'content/todo.json'), pretty(db.todo))

/* ---------- 尺寸 ---------- */
// at 是部件底面中心；旋转绕部件中心，角度制，顺序 XYZ（与 Three.js 一致）
function rotate([x, y, z], [a, b, c]) {
  const r = Math.PI / 180; let t
  t = [x * Math.cos(c * r) - y * Math.sin(c * r), x * Math.sin(c * r) + y * Math.cos(c * r), z]; [x, y, z] = t
  t = [x * Math.cos(b * r) + z * Math.sin(b * r), y, -x * Math.sin(b * r) + z * Math.cos(b * r)]; [x, y, z] = t
  return [x, y * Math.cos(a * r) - z * Math.sin(a * r), y * Math.sin(a * r) + z * Math.cos(a * r)]
}
export function bounds(def) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  const add = (p) => p.forEach((v, i) => { min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v) })
  for (const p of def.parts) {
    const at = p.at ?? [0, 0, 0], rot = p.rot ?? [0, 0, 0]; let box, lift = 0
    // 前几种的原点在自己的坐标里，绕原点转；其他的原点在底面中心，绕中心转
    if (p.shape === 'tube') { const h = Math.max(...[p.thick ?? 0.01].flat()) / 2; box = [0, 1, 2].map((i) => [Math.min(...p.points.map((q) => q[i])) - h, Math.max(...p.points.map((q) => q[i])) + h]) }
    else if (p.shape === 'lathe') { const r = Math.max(...p.profile.map((q) => q[0])), ys = p.profile.map((q) => q[1]); box = [[-r, r], [Math.min(...ys), Math.max(...ys)], [-r, r]] }
    else if (p.shape === 'extrude') box = [...[0, 1].map((i) => [Math.min(...p.outline.map((q) => q[i])), Math.max(...p.outline.map((q) => q[i]))]), [-(p.depth ?? 0.02) / 2, (p.depth ?? 0.02) / 2]]
    else if (p.shape === 'loft') { const f = (o, w) => [Math.min(...p.rings.map((r) => (r[o] ?? 0) - r[w] / 2)), Math.max(...p.rings.map((r) => (r[o] ?? 0) + r[w] / 2))], ys = p.rings.map((r) => r[0]); box = [f(3, 1), [Math.min(...ys), Math.max(...ys)], f(4, 2)] }
    else { box = p.size.map((v) => [-(v ?? 0) / 2, (v ?? 0) / 2]); lift = (p.size[1] ?? 0) / 2 }
    const { n = 1, step = [0, 0, 0], turn = 0 } = p.repeat ?? {}
    for (let c = 0; c < 8; c++) { const v = rotate(box.map((b, i) => b[c >> i & 1]), rot).map((x, i) => x + at[i] + (i === 1 ? lift : 0)); for (let i = 0; i < n; i++) for (const f of p.mirror ? [1, -1] : [1]) { const q = [...v]; if (p.mirror === 'x') q[0] *= f; if (p.mirror === 'z') q[2] *= f; add(rotate(q, [0, turn * i, 0]).map((x, k) => x + step[k] * i)) } }
  }
  return { min: min.map(round), max: max.map(round) }
}
// 摆放角度后的占地（世界坐标）
function footprint(def, at, ry = 0) {
  const b = bounds(def), r = ry * Math.PI / 180, xs = [], zs = []
  for (const x of [b.min[0], b.max[0]]) for (const z of [b.min[2], b.max[2]]) { xs.push(x * Math.cos(r) + z * Math.sin(r)); zs.push(-x * Math.sin(r) + z * Math.cos(r)) }
  return { x0: at[0] + Math.min(...xs), x1: at[0] + Math.max(...xs), z0: at[2] + Math.min(...zs), z1: at[2] + Math.max(...zs), y0: at[1] + b.min[1], y1: at[1] + b.max[1] }
}
// 地毯、门垫这类贴地的薄东西不挡别的
const flat = (f) => f.y1 < 0.04
const hit = (a, b, g = 0) => !flat(a) && !flat(b) && a.x0 < b.x1 + g && a.x1 > b.x0 - g && a.z0 < b.z1 + g && a.z1 > b.z0 - g && a.y0 < b.y1 - 0.002 && a.y1 > b.y0 + 0.002

/* ---------- 自动找空位 ---------- */
function surfacesOf(scene, kind) {
  const out = []
  for (const it of scene.items) if (!it.hidden) for (const s of scene.objects[it.object]?.surfaces ?? []) {
    if (kind && s.kind !== kind) continue
    const f = footprint({ parts: [{ shape: 'box', size: [s.x[1] - s.x[0], 0, s.z[1] - s.z[0]], at: [(s.x[0] + s.x[1]) / 2, 0, (s.z[0] + s.z[1]) / 2] }] }, it.at, it.ry)
    out.push({ ...f, y: round(it.at[1] + s.y), clear: s.clear ?? 9, ry: it.ry ?? 0 })
  }
  return out
}
/** 墙段：[起点 x, z, 终点 x, z, 朝向角度]，站在屋里看从左到右 */
const wallsOf = (room) => room.walls ?? [[0, 0, room.w, 0, 0], [0, room.d, 0, 0, 90]]
export function findSpot(scene, def) {
  const solid = scene.items.filter((it) => scene.objects[it.object] && !scene.objects[it.object].fixed && !scene.objects[it.object].far)
  // 原来的位置还空着，就放回原处
  if (def.home && (!def.home.on || solid.some((i) => i.object === def.home.on && !i.hidden)) && !solid.some((o) => !o.pin && hit(footprint(def, def.home.at, def.home.ry), footprint(scene.objects[o.object], o.at, o.ry), -0.01))) return { at: def.home.at, ry: def.home.ry ?? 0, pin: true, on: 'back' }
  const others = solid.map((it) => ({ it, f: footprint(scene.objects[it.object], it.at, it.ry), def: scene.objects[it.object] })), b = bounds(def), H = b.max[1] - b.min[1], room = scene.room
  const free = (f, gap) => !others.some((o) => hit(f, o.f, gap))
  for (const kind of def.place.on) {
    let best = null
    const offer = (score, spot) => { if (!best || score > best.score) best = { score, spot } }
    if (kind === 'wall') {
      const mid = def.place.height ?? 1.6, y = round(mid - H / 2 - b.min[1]), doors = room.windows ?? [], half = (b.max[0] - b.min[0]) / 2
      wallsOf(room).forEach(([x0, z0, x1, z1, ry], n) => {
        const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = Math.round(Math.sin(ry * Math.PI / 180)), nz = Math.round(Math.cos(ry * Math.PI / 180)), off = -b.min[2] + 0.005
        for (let u = half + 0.15; u <= len - half - 0.15; u += 0.05) {
          const at = [round(x0 + ux * u + nx * off), y, round(z0 + uz * u + nz * off)], f = footprint(def, at, ry), ahead = (d) => ({ ...f, x0: f.x0 + Math.min(0, nx * d), x1: f.x1 + Math.max(0, nx * d), z0: f.z0 + Math.min(0, nz * d), z1: f.z1 + Math.max(0, nz * d) })
          if (!room.walls && doors.some((w) => w.wall === (n ? 'left' : 'back') && Math.abs((n ? at[2] : at[0]) - w.at) < half + w.w / 2 + 0.12 && f.y0 < w.y + w.h + 0.1 && f.y1 > w.y - 0.1)) continue
          if (!free(ahead(0.05), 0.1)) continue
          // 前面有柜台、冰箱挡着就看不见，尽量避开
          offer(-Math.abs(u - len / 2) - n * 0.6 - (free(ahead(1.3), 0) ? 0 : 20), { at, ry })
        }
      })
    } else if (kind === 'floor') {
      const zones = room.zones?.map(([x0, z0, x1, z1]) => ({ x0, z0, x1, z1 })) ?? [{ x0: 0.02, z0: 0.02, x1: room.w - 0.05, z1: room.d - 0.05 }]
      const big = (def.surfaces?.length ?? 0) > 0 || H > 0.9
      // 家具可以靠左墙转过来；人和其他东西一律正面朝外
      for (const ry of def.surfaces?.length ? [0, 90] : [0]) for (let x = 0.05; x < room.w; x += 0.1) for (let z = 0.05; z < room.d; z += 0.1) {
        const at = [round(x), round(-b.min[1]), round(z)], f = footprint(def, at, ry)
        if (!zones.some((q) => f.x0 >= q.x0 && f.z0 >= q.z0 && f.x1 <= q.x1 && f.z1 <= q.z1) || !free({ ...f, y0: Math.max(f.y0, 0.03), y1: Math.max(f.y1, 0.3) }, big ? 0.35 : 0.1)) continue
        const wall = ry ? f.x0 : f.z0
        offer(-wall * (big ? 4 : 1.6) - Math.hypot(x - room.w * 0.55, z - room.d * 0.45) * 0.25, { at, ry })
      }
    } else {
      for (const s of surfacesOf(scene, kind)) {
        if (H > s.clear) continue
        const ry = s.ry + (def.place.turn ?? 0)
        for (let x = s.x0; x <= s.x1; x += 0.04) for (let z = s.z0; z <= s.z1; z += 0.04) {
          const at = [round(x), round(s.y - b.min[1]), round(z)], f = footprint(def, at, ry)
          if (f.x0 < s.x0 || f.x1 > s.x1 || f.z0 < s.z0 || f.z1 > s.z1 || !free(f, GAP)) continue
          const near = others.filter((o) => Math.abs(o.f.y0 - s.y) < 0.02).map((o) => Math.hypot(Math.max(o.f.x0 - f.x1, f.x0 - o.f.x1, 0), Math.max(o.f.z0 - f.z1, f.z0 - o.f.z1, 0)))
          // 离邻居有点空隙即可；高的靠后，矮的靠前
          const front = s.ry % 180 ? (f.x0 - s.x0) / (s.x1 - s.x0) : (f.z0 - s.z0) / (s.z1 - s.z0)
          offer(Math.min(0.16, ...near) * 5 + (H > 0.22 ? -front : front * 0.4) * 0.5, { at, ry })
        }
      }
    }
    if (best) return { ...best.spot, on: kind }
  }
  return null
}

/* ---------- 加单词 ---------- */
export function findObject(objects, word) {
  const id = toId(word); if (objects[id]) return id
  return Object.keys(objects).find((k) => { const o = objects[k]; return o.zh === word.trim() || toId(o.word) === id || (o.aliases ?? []).some((a) => toId(a) === id) })
}
/** 场景里有这个词的模型就用场景的，没有再用物件库的 */
export const findModel = (db, sceneId, word) => findObject(db.scenes[sceneId].objects, word) ?? findObject(db.library, word)
export function addWords(db, words, sceneId) {
  const result = { placed: [], exists: [], missing: [], failed: [] }, touched = new Set()
  if (sceneId && !db.scenes[sceneId]) throw new Error(`没有场景 ${sceneId}，现有：${Object.keys(db.scenes).join('、')}`)
  for (const word of words.map((w) => w.trim()).filter(Boolean)) {
    const lib = findObject(db.library, word), target = sceneId ?? db.library[lib]?.scenes?.find((s) => db.scenes[s]) ?? Object.keys(db.scenes).find((s) => findObject(db.scenes[s].objects, word)) ?? Object.keys(db.scenes)[0]
    const scene = db.scenes[target], id = findObject(scene.objects, word) ?? lib
    if (!id) { if (!db.todo.some((t) => toId(t.word) === toId(word))) db.todo.push({ word, scene: sceneId ?? null }); result.missing.push(word); continue }
    db.todo = db.todo.filter((t) => toId(t.word) !== toId(word) && toId(t.word) !== id)
    const def = scene.objects[id] ?? db.library[id], old = scene.items.filter((i) => toId(scene.objects[i.object]?.word ?? '') === toId(def.word))
    if (old.length && old.every((i) => i.hidden)) { show(scene, old[0]); touched.add(target); result.placed.push({ word: def.word, scene: target, on: 'back' }); continue }
    if (old.length) { result.exists.push({ word: def.word, scene: target }); continue }
    const spot = findSpot(scene, def)
    if (!spot) { result.failed.push({ word: def.word, scene: target, why: `${def.place.on.join(' / ')} 上没有放得下的空位，可以先加一件家具（如 table、shelf）` }); continue }
    if (!scene.objects[id]) adopt(db, target, id)
    scene.items.push({ object: id, at: spot.at, ry: spot.ry, ...(spot.pin ? { pin: true } : {}) }); touched.add(target); result.placed.push({ word: def.word, scene: target, on: spot.on })
  }
  touched.forEach((s) => saveScene(db, s)); saveTodo(db)
  return result
}
// 重新摆放没有 pin 的物件（移动家具后使用）
export function relayout(db, sceneId) {
  const scene = db.scenes[sceneId], loose = scene.items.filter((i) => !i.pin); scene.items = scene.items.filter((i) => i.pin); const lost = []
  for (const it of loose) { const s = findSpot(scene, scene.objects[it.object]); s ? scene.items.push({ object: it.object, at: s.at, ry: s.ry }) : lost.push(it.object) }
  if (lost.length) return { lost }
  saveScene(db, sceneId); return { lost, count: loose.length }
}

/* ---------- 编辑场景：隐藏、删除、复制 ---------- */
const same = (a, b) => a.object === b.object && a.at.every((v, i) => Math.abs(v - b.at[i]) < 0.002)
const within = (f, s) => { const x = (f.x0 + f.x1) / 2, z = (f.z0 + f.z1) / 2; return x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && Math.abs(f.y0 - s.y) < 0.03 }
const boxed = (a, b) => { if (a.y0 < b.y0 + 0.02) return false; const c = [(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2]; return c[0] > b.x0 && c[0] < b.x1 && c[1] > b.y0 && c[1] < b.y1 && c[2] > b.z0 && c[2] < b.z1 }
/** 放在 base 上面，或者装在里面（holds：冰箱、柜子、架子） */
export function rests(objects, it, base) {
  if (it === base || objects[it.object].fixed || objects[base.object].fixed) return false
  const home = objects[it.object].home; if (home?.on === base.object && home.at.every((v, i) => Math.abs(v - it.at[i]) < 0.002)) return true
  const f = footprint(objects[it.object], it.at, it.ry); return surfacesOf({ objects, items: [{ ...base, hidden: false }] }, null).some((s) => within(f, s)) || (!!objects[base.object].holds && boxed(f, footprint(objects[base.object], base.at, base.ry)))
}
/** 放在这件家具上的东西：家具拿走时要一起处理，不然会悬在半空 */
const onTop = (scene, base) => scene.items.filter((it) => scene.objects[it.object] && rests(scene.objects, it, base))
function show(scene, it) { delete it.hidden; for (const b of scene.items) if (b.hidden && scene.objects[b.object] && rests(scene.objects, it, b)) show(scene, b) }
const sceneOf = (db, id) => { if (!Object.hasOwn(db.scenes, id ?? '')) throw new Error(`没有场景 ${id}`); return db.scenes[id] }
/** what：hide 隐藏（内容保留）| show 恢复 | remove 从场景里删掉（模型留在物件库）。返回受影响的物件 */
export function editItem(db, sceneId, ref, what) {
  const scene = sceneOf(db, sceneId), it = scene.items.find((i) => (ref.at ? same(i, ref) : i.object === ref.object)); if (!it) throw new Error(`场景里没有 ${ref.object}`)
  if (scene.objects[it.object].fixed) throw new Error('墙和地板不能动')
  if (what === 'show') { show(scene, it); saveScene(db, sceneId); return [it] }
  const all = [it, ...onTop(scene, it).filter((i) => what === 'remove' || !i.hidden)]
  if (what === 'hide') all.forEach((i) => { i.hidden = true }); else if (what === 'remove') scene.items = scene.items.filter((i) => !all.includes(i)); else throw new Error(`不支持 ${what}`)
  saveScene(db, sceneId); return all
}
/** 撤销删除 */
export function restoreItems(db, sceneId, items) { const scene = sceneOf(db, sceneId); for (const i of items) if (scene.objects[i.object] && !scene.items.some((x) => same(x, i))) scene.items.push({ object: i.object, at: i.at.map(Number), ...(i.ry ? { ry: Number(i.ry) } : {}), ...(i.pin ? { pin: true } : {}), ...(i.hidden ? { hidden: true } : {}) }); saveScene(db, sceneId) }
export function moveItem(db, sceneId, object, at, ry) {
  const scene = sceneOf(db, sceneId), it = scene.items.find((i) => i.object === object); if (!it) throw new Error(`场景里没有 ${object}`)
  const ride = onTop(scene, it), next = { ...it, at: at.map(round), ry: ry ?? it.ry ?? 0 }, f = footprint(scene.objects[object], next.at, next.ry), { w, d } = scene.room
  if (f.x0 < -0.02 || f.z0 < -0.02 || f.x1 > w + 0.02 || f.z1 > d + 0.02) throw new Error('会超出房间')
  const bump = scene.items.find((o) => o !== it && !ride.includes(o) && !scene.objects[o.object].fixed && !scene.objects[o.object].far && !(it.pin && o.pin) && hit(f, footprint(scene.objects[o.object], o.at, o.ry), -0.012)); if (bump) throw new Error(`会和 ${bump.object} 撞在一起`)
  const [dx, dy, dz] = next.at.map((v, i) => v - it.at[i]); if (ride.length && next.ry !== (it.ry ?? 0)) throw new Error('上面还放着东西，只能平移，不能转')
  for (const o of [...ride, it]) { const was = o.at; o.at = o === it ? next.at : [o.at[0] + dx, o.at[1] + dy, o.at[2] + dz].map(round); const h = scene.objects[o.object].home; if (h && was.every((v, i) => Math.abs(v - h.at[i]) < 0.002)) { h.at = o.at; saveObject(sceneDir(db.root, sceneId), o.object, scene.objects[o.object]) } } Object.assign(it, next); saveScene(db, sceneId)
}
const freeId = (db, title) => { const base = toId(title.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) || 'scene'; let id = base; for (let n = 2; db.scenes[id]; n++) id = `${base}-${n}`; return id }
export function addScene(db, def) { const id = freeId(db, def.title), { items, objects: _, ...head } = def; db.scenes[id] = { ...head, created: Date.now(), items, objects: {} }; saveScene(db, id); return id }
export function copyScene(db, from) {
  const src = sceneOf(db, from), taken = (k, v) => Object.values(db.scenes).some((s) => s[k] === v); let n = 2; const zh = src.zh.replace(/ \d+$/, ''), title = src.title.replace(/ \d+$/, ''); while (taken('zh', `${zh} ${n}`) || taken('title', `${title} ${n}`)) n++
  // 整个文件夹复制一份，模型和图片都是自己的
  const { hidden, objects, ...def } = structuredClone(src), id = freeId(db, `${title} ${n}`); fs.cpSync(sceneDir(db.root, from), sceneDir(db.root, id), { recursive: true })
  db.scenes[id] = { ...def, title: `${title} ${n}`, zh: `${zh} ${n}`, created: Date.now(), objects }; saveScene(db, id); return id
}
export function setScene(db, id, patch, last = false) { Object.assign(sceneOf(db, id), patch); if (!db.scenes[id].hidden) delete db.scenes[id].hidden; if (!last && Object.values(db.scenes).every((s) => s.hidden)) throw new Error('至少要留一个显示的场景'); saveScene(db, id) }
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
/** 改一个单词的中文、音标、例句。只改这个场景里的，同一个单词有几件就一起改 */
export function editWord(db, sceneId, object, { zh, ipa, en, enZh }) {
  const s = sceneOf(db, sceneId), o = Object.hasOwn(s.objects, object) && s.objects[object]; if (!o || o.fixed) throw new Error(`场景里没有 ${object}`)
  const next = { zh: zh === undefined ? o.zh : oneLine(zh, 40), ipa: ipa === undefined ? o.ipa : oneLine(ipa, 60), example: { en: en === undefined ? o.example.en : oneLine(en, 200), zh: enZh === undefined ? o.example.zh : oneLine(enZh, 200) } }
  if (!next.zh || !next.example.en || !next.example.zh) throw new Error('中文、例句和例句的中文都要写')
  for (const [id, d] of Object.entries(s.objects)) if (d.word === o.word) { Object.assign(d, next); saveObject(sceneDir(db.root, sceneId), id, d) }
}
/** 情景任务整份写回去；空的就不留文件 */
export function saveMissions(db, id, list) {
  const file = path.join(sceneDir(db.root, id), 'missions.json'), errs = missionErrors(list, sceneOf(db, id).objects); if (errs.length) throw new Error(errs.slice(0, 8).join('\n'))
  if (list.length) fs.writeFileSync(file, pretty(list)); else fs.rmSync(file, { force: true })
}
export const readMissions = (root, id) => { const f = path.join(sceneDir(root, id), 'missions.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [] }
/** 整个文件夹先移到 .agent/trash，能撤销 */
export function removeScene(db, id, last = false) {
  sceneOf(db, id); if (!last && Object.entries(db.scenes).every(([k, s]) => k === id || s.hidden)) throw new Error('至少要留一个显示的场景')
  const dir = path.join(db.root, '.agent/trash'), name = `${id}.${Date.now()}`; fs.mkdirSync(dir, { recursive: true }); fs.renameSync(sceneDir(db.root, id), path.join(dir, name)); delete db.scenes[id]; return name
}
export function restoreScene(db, name) {
  if (!/^[a-z0-9\u4e00-\u9fff-]+\.\d+$/.test(name ?? '')) throw new Error('找不到删除的场景'); const id = name.split('.')[0], file = path.join(db.root, '.agent/trash', name)
  if (db.scenes[id] || !fs.existsSync(file)) throw new Error('找不到删除的场景'); fs.renameSync(file, sceneDir(db.root, id)); return id
}

/* ---------- 换模型：导入文件或重新建模，旧的留着能换回来 ---------- */
const historyDir = (root, sceneId, id) => path.join(root, '.agent/history', sceneId, id)
const filesOf = (dir, id) => ['json', 'bin', 'glb'].map((x) => path.join(dir, 'objects', `${id}.${x}`)).filter((f) => fs.existsSync(f))
export const versions = (root, sceneId, id) => { const d = historyDir(root, sceneId, id); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /^\d+$/.test(f)).sort() : [] }
export const changed = (root, sceneId) => { const d = path.join(root, '.agent/history', sceneId); return fs.existsSync(d) ? fs.readdirSync(d).filter((id) => versions(root, sceneId, id).length) : [] }
function keep(db, sceneId, id) {
  const all = versions(db.root, sceneId, id), to = path.join(historyDir(db.root, sceneId, id), String(Math.max(Date.now(), +(all.at(-1) ?? 0) + 1))), s = db.scenes[sceneId]; fs.mkdirSync(to, { recursive: true })
  for (const f of filesOf(sceneDir(db.root, sceneId), id)) fs.copyFileSync(f, path.join(to, path.basename(f))); fs.writeFileSync(path.join(to, 'items.json'), JSON.stringify(s.items.filter((i) => i.object === id)))
}
function place(db, sceneId, id, from) { const dir = path.join(sceneDir(db.root, sceneId), 'objects'); for (const x of ['bin', 'glb']) { const f = path.join(dir, `${id}.${x}`), n = path.join(from, `${id}.${x}`); if (fs.existsSync(n)) fs.copyFileSync(n, f) } }
/** 换回上一版；再换一次又回来 */
export function revertObject(db, sceneId, id) {
  const s = sceneOf(db, sceneId), last = versions(db.root, sceneId, id).at(-1); if (!last) throw new Error('没有以前的模型'); const from = path.join(historyDir(db.root, sceneId, id), last)
  keep(db, sceneId, id); s.objects[id] = JSON.parse(fs.readFileSync(path.join(from, `${id}.json`), 'utf8')); place(db, sceneId, id, from); saveObject(sceneDir(db.root, sceneId), id, s.objects[id])
  const old = JSON.parse(fs.readFileSync(path.join(from, 'items.json'), 'utf8')), now = s.items.filter((i) => i.object === id); now.forEach((it, i) => { const o = old[i]; if (o) { it.at = o.at; o.ry ? it.ry = o.ry : delete it.ry } }); saveScene(db, sceneId)
  fs.mkdirSync(path.join(db.root, '.agent/trash'), { recursive: true }); fs.renameSync(from, path.join(db.root, '.agent/trash', `${sceneId}-${id}-${last}`))
}
/** 正面朝哪（角度）：贴墙的背对墙，放在家具上的跟着家具；看不出来就当朝前，并标上 guess */
export function facing(scene, it, depth = 0) {
  const def = scene.objects[it.object], f = def.face ?? def.parts.find((p) => p.face)?.face; if (!def.mesh) return { ry: it.ry ?? 0 }; if (f) return { ry: Math.round(Math.atan2(f[2], f[3]) * 180 / Math.PI), wall: true }
  const b = footprint(def, it.at, it.ry), zones = (scene.rooms?.find((r) => r.id === it.room)?.zones ?? []).filter((z) => (b.x0 + b.x1) / 2 > z[0] - 0.4 && (b.x0 + b.x1) / 2 < z[2] + 0.4 && (b.z0 + b.z1) / 2 > z[1] - 0.4 && (b.z0 + b.z1) / 2 < z[3] + 0.4).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]))[0]
  const near = zones ? [[b.x0 - zones[0], 90], [zones[2] - b.x1, -90], [b.z0 - zones[1], 0], [zones[3] - b.z1, 180]].sort((p, q) => p[0] - q[0])[0] : null; if (near && near[0] < 0.2) return { ry: near[1], wall: true }
  const on = def.home?.on && scene.items.find((i) => i.object === def.home.on); if (on && depth < 4) { const { ry, guess } = facing(scene, on, depth + 1); return guess ? { ry, guess } : { ry } } return { ry: 0, guess: true }
}
const turned = ([x, z], ry) => { const r = ry * Math.PI / 180; return [x * Math.cos(r) + z * Math.sin(r), -x * Math.sin(r) + z * Math.cos(r)] }
/** 一件东西现在的样子，以它自己的正面为准：[宽, 高, 深] */
export function sizeOf(scene, it, ry = facing(scene, it).ry) { const f = footprint(scene.objects[it.object], it.at, it.ry), w = [f.x1 - f.x0, f.z1 - f.z0], side = Math.abs(ry) % 180 === 90; return [side ? w[1] : w[0], f.y1 - f.y0, side ? w[0] : w[1]].map(round) }
/** 换掉模型，单词、例句、动作、位置都保留。next：parts，可带 action、surfaces、credit；front 是正面朝向，不给就自己判断 */
export function replaceObject(db, sceneId, id, next, { front } = {}) {
  const s = sceneOf(db, sceneId), old = s.objects[id], its = s.items.filter((i) => i.object === id), dir = sceneDir(db.root, sceneId); if (!old || !its.length) throw new Error(`场景里没有 ${id}`); if (old.fixed) throw new Error('墙和地板不能换')
  const { mesh, moves, parts: _p, action: was, surfaces: tops, credit: _c, ...rest } = structuredClone(old), def = { ...rest, parts: next.parts }, face = old.face ?? old.parts.find((p) => p.face)?.face; if (face) def.face = face; if (next.credit) def.credit = next.credit
  let action = was && { ...was }; if (action?.type === 'toggle') delete action.move
  if (next.action) action = { ...action, ...next.action }; if (action?.type === 'open' && next.doors?.length) action = { ...action, move: next.doors }; else if (action?.type === 'open' && !next.action?.move?.length) { if (!next.rigid) throw new Error(`「${old.word}」原来能打开，新模型也要能：给会动的部件起 name，并在 action.move 里写怎么动`); action = { type: 'do', label: [was.label[0]], say: [was.say[0]] } }
  if (action) def.action = action
  const b = bounds(def), c = [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2], plan = its.map((it) => {
    const auto = facing(s, it), ry = front ?? auto.ry, f = footprint(old, it.at, it.ry), size = sizeOf(s, it, ry), mid = [(f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2]
    // 贴墙的让背面对齐原来的背面，其他的对齐中心；挂着的对齐上沿，放着的对齐底
    const back = auto.wall ? size[2] / 2 - (b.max[2] - b.min[2]) / 2 : 0, [ox, oz] = turned([c[0], c[1] + back], ry), y = face ? f.y1 - b.max[1] : f.y0 - b.min[1] - (next.below ?? 0)
    return { it, ry, f, size, at: [mid[0] - ox, y, mid[1] - oz].map(round) }
  }), { size, ry, at, it, f } = plan[0], now = [0, 1, 2].map((i) => round(b.max[i] - b.min[i]))
  const off = [0, 1, 2].filter((i) => size[i] > 0.06 && (now[i] > size[i] * 1.6 + 0.02 || now[i] < size[i] * 0.5)); if (off.length && !next.rigid) throw new Error(`尺寸差太多：原来宽 ${size[0]}、高 ${size[1]}、深 ${size[2]} 米，新的宽 ${now[0]}、高 ${now[1]}、深 ${now[2]} 米。正面朝 +z，照原来的大小做`)
  // 能放东西的面、坐下的位置，换算到新的朝向里
  const local = ([x, z]) => turned([x + (it.at[0] - at[0]), z + (it.at[2] - at[2])], -ry); if (next.surfaces) def.surfaces = next.surfaces; else if (tops && old.mesh) def.surfaces = tops.map((q) => { const l = [local([q.x[0], q.z[0]]), local([q.x[1], q.z[1]])]; return { ...q, y: round(q.y + it.at[1] - at[1]), x: l.map((v) => round(v[0])).sort((m, n) => m - n), z: l.map((v) => round(v[1])).sort((m, n) => m - n) } }); else if (tops) def.surfaces = tops
  if (def.action?.type === 'sit' && was.eye && old.mesh && !next.action?.eye) { const e = local([was.eye[0], was.eye[2]]); def.action.eye = [e[0], was.eye[1] + it.at[1] - at[1], e[1]].map(round); def.action.yaw = was.yaw + ry * Math.PI / 180 }
  if (next.moves) def.moves = next.moves; if (next.holds) def.holds = true
  if (def.home) def.home = { ...def.home, at, ...(ry ? { ry } : {}), ...(next.part ? { part: next.part } : {}), ...(next.on ? { on: next.on } : {}) }
  const errs = checkObject(id, def, next.dir ?? dir); if (errs.length) throw new Error(`没通过校验：\n${errs.slice(0, 8).join('\n')}`)
  keep(db, sceneId, id); if (next.glb) fs.writeFileSync(path.join(dir, 'objects', `${id}.glb`), next.glb)
  s.objects[id] = def; saveObject(dir, id, def); for (const q of plan) { q.it.at = q.at; q.ry ? q.it.ry = q.ry : delete q.it.ry } saveScene(db, sceneId); return { size: now, ry }
}
/** 导入 .glb。object：换掉场景里这件；word：当成新单词放进来 */
export function importModel(db, sceneId, buf, { object, word, zh, ipa = '', example, credit = '' }) {
  const info = readGlb(buf), s = sceneOf(db, sceneId), part = (id, target) => { const f = fit(info.size, target); return { shape: 'model', src: `objects/${id}.glb`, size: f.size.map(round), at: [0, 0, 0], ...(f.turn ? { turn: f.turn } : {}) } }
  const heavy = [info.triangles > 80000 && `有 ${Math.round(info.triangles / 10000)} 万个面`, info.bytes > 8e6 && `文件 ${(info.bytes / 1e6).toFixed(0)} MB`].filter(Boolean).join('、'), tips = heavy ? [`${heavy}，手机上可能会卡，有低面数的版本更好`] : []
  if (object) {
    const it = s.items.find((i) => i.object === object); if (!it) throw new Error(`场景里没有 ${object}`); const file = path.join(sceneDir(db.root, sceneId), 'objects', `${object}.glb`), had = fs.existsSync(file) ? fs.readFileSync(file) : null, was = s.objects[object].action?.type
    // 校验要看到文件，所以先写；没成功就还原
    const p = part(object, sizeOf(s, it)); keep(db, sceneId, object); const mark = versions(db.root, sceneId, object).at(-1); fs.writeFileSync(file, buf)
    try { replaceObject(db, sceneId, object, { parts: [p], credit, rigid: true, doors: info.doors }) } catch (e) { had ? fs.writeFileSync(file, had) : fs.renameSync(file, path.join(historyDir(db.root, sceneId, object), mark, 'failed.glb')); throw e }
    // 上面两次留底，只留第一次（那时文件还是旧的）
    const extra = versions(db.root, sceneId, object).at(-1); fs.mkdirSync(path.join(db.root, '.agent/trash'), { recursive: true }); fs.renameSync(path.join(historyDir(db.root, sceneId, object), extra), path.join(db.root, '.agent/trash', `${sceneId}-${object}-${extra}`))
    if (was === 'open' && !info.doors.length) tips.push('导入的模型是一整块，不能再打开了'); return { id: object, ...info, tips }
  }
  const id = toId(word ?? ''); if (!id || !/[a-z]/.test(id)) throw new Error('要写英文单词'); if (!zh?.trim()) throw new Error('要写中文意思'); if (findModel(db, sceneId, word)) throw new Error(`已经有「${word}」了，点那件东西再换模型`)
  const max = Math.max(...info.size), k = max > 3 ? 1 / max : max < 0.05 ? 0.3 / max : 1, def = { word: word.trim().toLowerCase(), zh: zh.trim(), ipa, example: example ?? { en: `This is ${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word.trim().toLowerCase()}.`, zh: `这是${zh.trim()}。` }, scenes: [sceneId], place: { on: max * k > 0.7 ? ['floor'] : ['table', 'counter', 'shelf', 'floor'] }, action: max * k > 0.7 ? undefined : { type: 'pick' }, credit, parts: [part(id, info.size.map((v) => v * k))] }
  if (!def.action) delete def.action; const lib = libraryDir(db.root); fs.mkdirSync(path.join(lib, 'objects'), { recursive: true }); fs.writeFileSync(path.join(lib, 'objects', `${id}.glb`), buf); db.library[id] = def; saveObject(lib, id, def)
  const r = addWords(db, [def.word], sceneId); if (r.failed.length) throw new Error(r.failed[0].why); return { id, ...info, tips }
}
/** 导入的模型转 90°，或者放大缩小 */
export function adjustModel(db, sceneId, id, { turn = 0, scale = 1 }) {
  const s = sceneOf(db, sceneId), def = s.objects[id], p = def?.parts.find((x) => x.shape === 'model'); if (!p) throw new Error('只有导入的模型能这样调'); if (![0, 90].includes(turn) || !(scale > 0.2 && scale < 5)) throw new Error('调整的幅度不对')
  if (turn) { p.turn = ((p.turn ?? 0) + turn) % 360; p.size = [p.size[2], p.size[1], p.size[0]] } p.size = p.size.map((v) => round(v * scale)); if (Math.max(...p.size) > 4 || Math.max(...p.size) < 0.02) throw new Error('不能再调了')
  saveObject(sceneDir(db.root, sceneId), id, def)
}

/* ---------- 校验：AI 写完物件后必须通过 ---------- */
const num = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v))
/** 检查一个物件，返回问题列表。dir 是它所在的场景或物件库目录 */
export function checkObject(id, o, dir) {
  const errs = [], e = (m) => errs.push(m)
  {
    if (id !== toId(id)) e('文件名要用小写加连字符')
    for (const k of ['word', 'zh']) if (!o[k]) e(`缺少 ${k}`); if (o.ipa === undefined) e('缺少 ipa')
    if (!o.example?.en || !o.example?.zh) e('缺少例句 example.en / example.zh')
    if (!o.place?.on?.length || o.place.on.some((s) => !SURFACES.includes(s))) e(`place.on 只能是 ${SURFACES.join('、')}`)
    if (o.lesson && !LESSONS.includes(o.lesson)) e(`lesson 只能是 ${LESSONS.join('、')}`)
    if (!o.parts?.length) { e('缺少 parts'); return errs }
    if (o.mesh && !fs.existsSync(path.join(dir, 'objects', `${id}.bin`))) e(`缺少 objects/${id}.bin`)
    let ok = true; const names = new Set(o.parts.map((p) => p.name).filter(Boolean))
    o.parts.forEach((p, i) => {
      const bad = (m) => { ok = false; e(`第 ${i + 1} 个部件${m}`) }
      if (!SHAPES.includes(p.shape)) return bad(`的 shape 只能是 ${SHAPES.join('、')}`)
      if (p.tex && !['wood', 'brushed', 'fabric', 'leaf'].includes(p.tex)) bad('的 tex 只能是 wood、brushed、fabric、leaf'); if (p.mirror && !['x', 'z'].includes(p.mirror)) bad('的 mirror 只能是 x、z'); if (p.repeat && !(Number.isInteger(p.repeat.n) && p.repeat.n > 0 && p.repeat.n <= 60 && (!p.repeat.step || num(p.repeat.step, 3)))) bad('的 repeat 要是 { n, step: [x, y, z], turn }'); if (p.at && !num(p.at, 3)) bad('的 at 要是 3 个数字'); if (p.rot && !num(p.rot, 3)) bad('的 rot 要是 3 个数字')
      if (p.shape === 'lathe') { if (!p.profile?.length || !p.profile.every((q) => num(q, 2))) bad('缺少 profile [[半径, 高度], …]') } else if (p.shape === 'extrude') { const o = (l) => Array.isArray(l) && l.length > 2 && l.every((q) => Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite)); if (!o(p.outline)) bad('缺少 outline [[x, y], …]，至少 3 个点'); else if (!(p.depth > 0)) bad('缺少 depth'); else if (p.holes && !(Array.isArray(p.holes) && p.holes.every(o))) bad('的 holes 要是轮廓的数组') } else if (p.shape === 'loft') { if (!(p.rings?.length > 1) || !p.rings.every((q) => Array.isArray(q) && q.length >= 3 && q.length <= 6 && q.every(Number.isFinite) && q[1] >= 0 && q[2] >= 0 && (q[5] === undefined || (q[5] > 0 && q[5] <= 1)))) bad('的 rings 要是 [高度, 宽, 深, 偏x, 偏z, 圆度 0.1~1]，至少两圈') } else if (p.shape === 'tube') { if (!(p.points?.length > 1) || !p.points.every((q) => num(q, 3))) bad('缺少 points') } else if (!num(p.size, 3)) bad('的 size 要是 [宽, 高, 深]')
      if (p.shape === 'image') { if (!p.src || !fs.existsSync(path.join(dir, p.src))) bad(`的图片 ${p.src} 不存在`) } else if (p.shape === 'model') { if (!/^(objects|models)\/[^/]+\.glb$/.test(p.src ?? '') || !fs.existsSync(path.join(dir, p.src))) bad(`的模型文件 ${p.src} 不存在`); else if (o.action?.move) for (const n of readGlb(fs.readFileSync(path.join(dir, p.src))).nodes) names.add(n) } else if (p.shape === 'mesh') { if (!o.mesh || !num(p.v, 2) || !num(p.i, 2)) bad('的网格信息不全') } else if (!/^#[0-9a-f]{6}$/i.test(p.color ?? '')) bad('的 color 要是 #rrggbb')
    })
    if (o.action) {
      const a = o.action
      if (!ACTIONS.includes(a.type)) e(`action.type 只能是 ${ACTIONS.join('、')}`)
      const n = { toggle: 2, open: 2, do: 1 }[a.type]
      if (n && (a.label?.length !== n || a.say?.length !== n)) e(`action 需要 ${n} 个 label 和 ${n} 句 say`)
      if (a.type === 'sit' && (!num(a.eye, 3) || !Number.isFinite(a.yaw))) e('sit 需要 eye 和 yaw')
      if (a.type === 'sit' && a.pitch !== undefined && (!Number.isFinite(a.pitch) || Math.abs(a.pitch) > 1.3)) e('sit 的 pitch 应在 -1.3 到 1.3 弧度之间')
      if (a.type === 'open' && !(a.move?.length && a.move.every((m) => names.has(m.part)))) e('action.move 里的 part 要对应部件的 name')
    }
    if (ok && !o.mesh && !o.home) { const b = bounds(o); if (Math.abs(b.min[1]) > 0.03 && !o.place?.on?.includes('wall')) e(`底部应贴着 y=0，现在是 ${b.min[1]}`); const m = Math.max(...b.max.map((v, i) => v - b.min[i])); if (m > 4 || m < 0.02) e(`尺寸 ${m} 米不合理，单位是米`) }
  }
  return errs
}
/** 场景的任务（可以没有）：单词要在场景的模型里，要做动作的得真有动作 */
function checkMissions(file, objects) {
  if (!fs.existsSync(file)) return []; let list; try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return [`不是有效的 JSON：${e.message}`] } return missionErrors(list, objects)
}
function missionErrors(list, objects) {
  if (!Array.isArray(list)) return ['要是任务数组']
  const errs = [], ids = new Set(), all = Object.values(objects)
  for (const m of list) {
    const e = (t) => errs.push(`「${m.title ?? m.id}」${t}`); if (!m.id || !m.title || !m.zh) e('缺少 id / title / zh'); if (ids.has(m.id)) e('id 重复'); ids.add(m.id); if (!(m.steps?.length > 1)) { e('至少两步'); continue }
    m.steps.forEach((s, i) => { const at = `第 ${i + 1} 步`, l = all.filter((o) => o.word === s.word); if (['say', 'zh', 'done', 'doneZh'].some((k) => !s[k])) e(`${at}缺少 say / zh / done / doneZh`); if (!l.length) e(`${at}：场景里没有「${s.word}」`); else if (s.do && !(s.do === 'off' ? ['open', 'toggle', 'do'] : ACTIONS).some((k) => l.some((o) => o.action?.type === k))) e(`${at}：「${s.word}」不能${s.do === 'off' ? '关' : '做动作'}`); if (s.do && !['on', 'off'].includes(s.do)) e(`${at}：do 只能是 on、off`) })
  }
  return errs
}
export function check(db) {
  const errs = [], objects = (list, dir, name) => { for (const [id, o] of Object.entries(list)) for (const m of checkObject(id, o, dir)) errs.push(`${name}/objects/${id}.json：${m}`) }
  objects(db.library, libraryDir(db.root), 'library')
  for (const [id, s] of Object.entries(db.scenes)) {
    objects(s.objects, sceneDir(db.root, id), `scenes/${id}`); for (const m of checkMissions(path.join(sceneDir(db.root, id), 'missions.json'), s.objects)) errs.push(`scenes/${id}/missions.json：${m}`)
    const e = (m) => errs.push(`scenes/${id}/scene.json：${m}`), seen = new Set(), fs2 = []
    if (!s.title || !s.zh || !s.room?.w || !s.room?.d) { e('缺少 title / zh / room'); continue }
    const m = s.room, own = !m.shell; if (own && !(m.w >= 2.5 && m.w <= 9 && m.d >= 2.5 && m.d <= 9 && m.h >= 2.2 && m.h <= 4)) e('房间的 w、d 要在 2.5 到 9 米，h 在 2.2 到 4 米'); if (own && !['wood', 'tile'].includes(m.floor)) e('room.floor 只能是 wood、tile'); for (const k of ['wall', 'wainscot']) if (own && !/^#[0-9a-f]{6}$/i.test(m[k] ?? '')) e(`room.${k} 要是 #rrggbb`)
    for (const n of m.windows ?? []) if (!['left', 'back'].includes(n.wall) || ![n.at, n.w, n.h, n.y].every((v) => v > 0) || n.at - n.w / 2 < 0 || n.at + n.w / 2 > (n.wall === 'back' ? m.w : m.d) || n.y + n.h > m.h) e('窗户要在墙的范围内（wall、at、w、h、y）')
    for (const it of s.items) {
      const d = s.objects[it.object]; if (!d) { e(`物件 ${it.object} 不存在`); continue }
      if (seen.has(it.object) && !it.pin) e(`${it.object} 重复了`); seen.add(it.object); if (d.fixed || d.far) continue
      const f = footprint(d, it.at, it.ry); if (own) if (f.x0 < -0.02 || f.z0 < -0.02 || f.x1 > s.room.w + 0.02 || f.z1 > s.room.d + 0.02) e(`${it.object} 超出房间`)
      for (const o of fs2) if (!(it.pin && o.it.pin) && hit(f, o.f, -0.012) && !o.d.surfaces && !d.surfaces) e(`${it.object} 和 ${o.it.object} 重叠`); fs2.push({ f, d, it })
    }
  }
  return errs
}
