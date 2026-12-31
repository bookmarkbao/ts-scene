// 摆放和换模型的计算：尺寸、占地、找空位、对齐。不读写文件，命令行（lib.mjs）和页面（src/store/edits.ts）共用这一份。
import { fit } from './glb.mjs'

const GAP = 0.04
export const round = (n) => Math.round(n * 1000) / 1000
export const toId = (word) => word.trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/[’']/g, '').replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '')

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
export function footprint(def, at, ry = 0) {
  const b = bounds(def), r = ry * Math.PI / 180, xs = [], zs = []
  for (const x of [b.min[0], b.max[0]]) for (const z of [b.min[2], b.max[2]]) { xs.push(x * Math.cos(r) + z * Math.sin(r)); zs.push(-x * Math.sin(r) + z * Math.cos(r)) }
  return { x0: at[0] + Math.min(...xs), x1: at[0] + Math.max(...xs), z0: at[2] + Math.min(...zs), z1: at[2] + Math.max(...zs), y0: at[1] + b.min[1], y1: at[1] + b.max[1] }
}
// 地毯、门垫这类贴地的薄东西不挡别的
const flat = (f) => f.y1 < 0.04
export const hit = (a, b, g = 0) => !flat(a) && !flat(b) && a.x0 < b.x1 + g && a.x1 > b.x0 - g && a.z0 < b.z1 + g && a.z1 > b.z0 - g && a.y0 < b.y1 - 0.002 && a.y1 > b.y0 + 0.002

/* ---------- 自动找空位 ---------- */
export function surfacesOf(scene, kind) {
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

/* ---------- 换模型 ---------- */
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
/** 换掉模型后，物件和它的位置变成什么样。只算不改；next、front 见 lib.mjs 的 replaceObject */
export function reshape(s, id, next, front) {
  const old = s.objects[id], its = s.items.filter((i) => i.object === id); if (!old || !its.length) throw new Error(`场景里没有 ${id}`); if (old.fixed) throw new Error('墙和地板不能换')
  const { mesh, moves, parts: _p, action: was, surfaces: tops, credit: _c, ...rest } = JSON.parse(JSON.stringify(old)), def = { ...rest, parts: next.parts }, face = old.face ?? old.parts.find((p) => p.face)?.face; if (face) def.face = face; if (next.credit) def.credit = next.credit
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
  return { def, plan, size: now, ry }
}
/** 模型放进 target 这么大的地方 */
export const modelPart = (src, size, target) => { const f = fit(size, target); return { shape: 'model', src, size: f.size.map(round), at: [0, 0, 0], ...(f.turn ? { turn: f.turn } : {}) } }
/** 前面用 an 的：看读音，unicorn、euro 用 a，hour 用 an */
const AN = /^(?!uni[^n]|us[eu]|ut[ei]|eu|one\b)[aeiou]|^(hour|honest|heir)/
/** 用一个模型当新单词。大的放地上，小的放桌上、能拿起来 */
export function newWord({ word, zh, ipa = '', example, credit = '', scenes, size }, src) {
  const max = Math.max(...size), k = max > 3 ? 1 / max : max < 0.05 ? 0.3 / max : 1, big = max * k > 0.7, w = word.trim().toLowerCase()
  return { word: w, zh: zh.trim(), ipa, example: example ?? { en: `This is ${AN.test(w) ? 'an' : 'a'} ${w}.`, zh: `这是${zh.trim()}。` }, ...(scenes ? { scenes } : {}), place: { on: big ? ['floor'] : ['table', 'counter', 'shelf', 'floor'] }, ...(big ? {} : { action: { type: 'pick' } }), credit, parts: [modelPart(src, size, size.map((v) => v * k))] }
}
