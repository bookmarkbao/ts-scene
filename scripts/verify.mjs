// 检查物件、场景布置和情景任务对不对。不读写文件：命令行、后台和浏览器用的是同一份，别人做的场景包也按它查。
import { readGlb } from './glb.mjs'
import { bounds, footprint, hit, toId } from './place.mjs'

const SHAPES = ['box', 'rbox', 'cyl', 'sphere', 'torus', 'lathe', 'tube', 'image', 'extrude', 'loft', 'mesh', 'model']
const SURFACES = ['counter', 'table', 'shelf', 'floor', 'wall']
export const LESSONS = ['time', 'days', 'colors', 'positions', 'quantity', 'body', 'numbers']
const ACTIONS = ['toggle', 'open', 'pick', 'do', 'sit']

const num = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v))
/** 检查一个物件，返回问题列表。take 取它旁边的文件，没有就返回 null */
export function checkObject(id, o, take) {
  const errs = [], e = (m) => errs.push(m)
  {
    if (id !== toId(id)) e('文件名要用小写加连字符')
    for (const k of ['word', 'zh']) if (!o[k]) e(`缺少 ${k}`); if (o.ipa === undefined) e('缺少 ipa')
    if (!o.example?.en || !o.example?.zh) e('缺少例句 example.en / example.zh')
    if (!o.place?.on?.length || o.place.on.some((s) => !SURFACES.includes(s))) e(`place.on 只能是 ${SURFACES.join('、')}`)
    if (o.lesson && !LESSONS.includes(o.lesson)) e(`lesson 只能是 ${LESSONS.join('、')}`)
    if (!o.parts?.length) { e('缺少 parts'); return errs }
    if (o.mesh && !take(`objects/${id}.bin`)) e(`缺少 objects/${id}.bin`)
    let ok = true; const names = new Set(o.parts.map((p) => p.name).filter(Boolean))
    o.parts.forEach((p, i) => {
      const bad = (m) => { ok = false; e(`第 ${i + 1} 个部件${m}`) }
      if (!SHAPES.includes(p.shape)) return bad(`的 shape 只能是 ${SHAPES.join('、')}`)
      if (p.tex && !['wood', 'brushed', 'fabric', 'leaf'].includes(p.tex)) bad('的 tex 只能是 wood、brushed、fabric、leaf'); if (p.mirror && !['x', 'z'].includes(p.mirror)) bad('的 mirror 只能是 x、z'); if (p.repeat && !(Number.isInteger(p.repeat.n) && p.repeat.n > 0 && p.repeat.n <= 60 && (!p.repeat.step || num(p.repeat.step, 3)))) bad('的 repeat 要是 { n, step: [x, y, z], turn }'); if (p.at && !num(p.at, 3)) bad('的 at 要是 3 个数字'); if (p.rot && !num(p.rot, 3)) bad('的 rot 要是 3 个数字')
      if (p.shape === 'lathe') { if (!p.profile?.length || !p.profile.every((q) => num(q, 2))) bad('缺少 profile [[半径, 高度], …]') } else if (p.shape === 'extrude') { const o = (l) => Array.isArray(l) && l.length > 2 && l.every((q) => Array.isArray(q) && q.length >= 2 && q.every(Number.isFinite)); if (!o(p.outline)) bad('缺少 outline [[x, y], …]，至少 3 个点'); else if (!(p.depth > 0)) bad('缺少 depth'); else if (p.holes && !(Array.isArray(p.holes) && p.holes.every(o))) bad('的 holes 要是轮廓的数组') } else if (p.shape === 'loft') { if (!(p.rings?.length > 1) || !p.rings.every((q) => Array.isArray(q) && q.length >= 3 && q.length <= 6 && q.every(Number.isFinite) && q[1] >= 0 && q[2] >= 0 && (q[5] === undefined || (q[5] > 0 && q[5] <= 1)))) bad('的 rings 要是 [高度, 宽, 深, 偏x, 偏z, 圆度 0.1~1]，至少两圈') } else if (p.shape === 'tube') { if (!(p.points?.length > 1) || !p.points.every((q) => num(q, 3))) bad('缺少 points') } else if (!num(p.size, 3)) bad('的 size 要是 [宽, 高, 深]')
      if (p.shape === 'image') { if (!p.src || !take(p.src)) bad(`的图片 ${p.src} 不存在`) } else if (p.shape === 'model') { if (!/^(objects|models)\/[^/]+\.glb$/.test(p.src ?? '') || !take(p.src)) bad(`的模型文件 ${p.src} 不存在`); else if (o.action?.move) for (const n of readGlb(take(p.src)).nodes) names.add(n) } else if (p.shape === 'mesh') { if (!o.mesh || !num(p.v, 2) || !num(p.i, 2)) bad('的网格信息不全') } else if (!/^#[0-9a-f]{6}$/i.test(p.color ?? '')) bad('的 color 要是 #rrggbb')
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
/** 情景任务：单词要在场景的模型里，要做动作的得真有动作 */
export function missionErrors(list, objects) {
  if (!Array.isArray(list)) return ['要是任务数组']
  const errs = [], ids = new Set(), all = Object.values(objects)
  for (const m of list) {
    const e = (t) => errs.push(`「${m.title ?? m.id}」${t}`); if (!m.id || !m.title || !m.zh) e('缺少 id / title / zh'); if (ids.has(m.id)) e('id 重复'); ids.add(m.id); if (!(m.steps?.length > 1)) { e('至少两步'); continue }
    m.steps.forEach((s, i) => { const at = `第 ${i + 1} 步`, l = all.filter((o) => o.word === s.word); if (['say', 'zh', 'done', 'doneZh'].some((k) => !s[k])) e(`${at}缺少 say / zh / done / doneZh`); if (!l.length) e(`${at}：场景里没有「${s.word}」`); else if (s.do && !(s.do === 'off' ? ['open', 'toggle', 'do'] : ACTIONS).some((k) => l.some((o) => o.action?.type === k))) e(`${at}：「${s.word}」不能${s.do === 'off' ? '关' : '做动作'}`); if (s.do && !['on', 'off'].includes(s.do)) e(`${at}：do 只能是 on、off`) })
  }
  return errs
}
const LEVELS = ['kid', 'teen', 'adult'], GAMES = ['pop', 'find', 'ask', 'say']
/** 练习主题：阶段、玩法要对，用到的单词场景里要有 */
export function playErrors(list, objects) {
  if (!Array.isArray(list)) return ['要是练习主题的数组']
  const errs = [], ids = new Set(), words = new Set(Object.values(objects).filter((o) => !o.fixed).map((o) => o.word))
  for (const p of list) {
    const e = (t) => errs.push(`「${p.title ?? p.id}」${t}`); if (!p.id || !p.title || !p.zh) e('缺少 id / title / zh'); if (ids.has(p.id)) e('id 重复'); ids.add(p.id)
    if (!LEVELS.includes(p.level)) e(`level 只能是 ${LEVELS.join('、')}`); if (!GAMES.includes(p.game)) e(`game 只能是 ${GAMES.join('、')}`); if (!(p.words?.length >= 3 && p.words.length <= 12)) { e('words 要 3 到 12 个'); continue }
    for (const w of p.words) if (!words.has(w)) e(`场景里没有「${w}」`); for (const a of p.asks ?? []) { if (!a.en || !a.zh) e('asks 缺少 en / zh'); if (!p.words.includes(a.word)) e(`asks 的答案「${a.word}」不在 words 里`) } if (p.asks?.length && p.game !== 'find') e('asks 只有 find 用得上')
  }
  return errs
}
/** 场景的布置：房间、窗户，物件有没有超出去、叠在一起 */
export function checkScene(s) {
  const errs = [], e = (m) => errs.push(m), seen = new Set(), fs2 = []
  if (!s.title || !s.zh || !s.room?.w || !s.room?.d) { e('缺少 title / zh / room'); return errs }
  const m = s.room, own = !m.shell; if (own && !(m.w >= 2.5 && m.w <= 9 && m.d >= 2.5 && m.d <= 9 && m.h >= 2.2 && m.h <= 4)) e('房间的 w、d 要在 2.5 到 9 米，h 在 2.2 到 4 米'); if (own && !['wood', 'tile'].includes(m.floor)) e('room.floor 只能是 wood、tile'); for (const k of ['wall', 'wainscot']) if (own && !/^#[0-9a-f]{6}$/i.test(m[k] ?? '')) e(`room.${k} 要是 #rrggbb`)
  for (const n of m.windows ?? []) if (!['left', 'back'].includes(n.wall) || ![n.at, n.w, n.h, n.y].every((v) => v > 0) || n.at - n.w / 2 < 0 || n.at + n.w / 2 > (n.wall === 'back' ? m.w : m.d) || n.y + n.h > m.h) e('窗户要在墙的范围内（wall、at、w、h、y）')
  if (s.plays) for (const m of playErrors(s.plays, s.objects)) e(`plays：${m}`)
  for (const it of s.items) {
    const d = s.objects[it.object]; if (!d) { e(`物件 ${it.object} 不存在`); continue }
    if (seen.has(it.object) && !it.pin) e(`${it.object} 重复了`); seen.add(it.object); if (d.fixed || d.far) continue
    const f = footprint(d, it.at, it.ry); if (own) if (f.x0 < -0.02 || f.z0 < -0.02 || f.x1 > s.room.w + 0.02 || f.z1 > s.room.d + 0.02) e(`${it.object} 超出房间`)
    for (const o of fs2) if (!(it.pin && o.it.pin) && hit(f, o.f, -0.012) && !o.d.surfaces && !d.surfaces) e(`${it.object} 和 ${o.it.object} 重叠`); fs2.push({ f, d, it })
  }
  return errs
}
