// 内容：读写、算尺寸、自动找空位、编辑、校验。命令行、页面和 Agent 工具共用这一份。
// 每个场景自成一体：content/scenes/<id>/ 里有布置 scene.json、自己的模型 objects/ 和图片 images/。
// content/library/ 是物件库，只当模板：加单词时复制一份进场景，之后互不影响。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readGlb } from './glb.mjs'
import { checkObject as verifyObject, checkScene, LESSONS, missionErrors, playErrors } from './verify.mjs'
import { bounds, facing, findSpot, footprint, hit, modelPart, newWord, reshape, round, sizeOf, surfacesOf, toId } from './place.mjs'

export { bounds, facing, findSpot, sizeOf, toId }

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export { LESSONS }

/* ---------- 读写 ---------- */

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
  for (const [id, d] of Object.entries(s.objects)) if (d.word === o.word) { if (d.lang && d.example.en !== next.example.en) for (const l of Object.values(d.lang)) delete l.example; Object.assign(d, next); saveObject(sceneDir(db.root, sceneId), id, d) }
}
/** 改情景任务时，英文没变的句子留着译文，变了的作废 */
function keepLang(old, list) {
  const parts = (l) => l.flatMap((m) => [[m, 'title', m.title], ...m.steps.flatMap((x) => [[x, 'say', x.say], [x, 'done', x.done]])]), was = new Map(), used = new Map()
  for (const [o, k, en] of parts(old)) for (const [l, v] of Object.entries(o.lang ?? {})) if (v[k]) { was.set(`${l} ${en}`, v[k]); used.set(`${l} ${v[k]}`, true) }
  const langs = new Set([...was.keys()].map((k) => k.split(' ')[0])), next = JSON.parse(JSON.stringify(list))
  for (const [o, k, en] of parts(next)) for (const l of new Set([...langs, ...Object.keys(o.lang ?? {})])) { const kept = was.get(`${l} ${en}`), now = o.lang?.[l]?.[k], v = kept ?? (used.has(`${l} ${now}`) ? undefined : now); if (v) o.lang = { ...o.lang, [l]: { ...o.lang?.[l], [k]: v } }; else if (now) delete o.lang[l][k] }
  return next
}
/** 情景任务整份写回去；空的就不留文件。exact：译文照给的存 */
export function saveMissions(db, id, list, exact = false) {
  const file = path.join(sceneDir(db.root, id), 'missions.json'), errs = missionErrors(list, sceneOf(db, id).objects); if (errs.length) throw new Error(errs.slice(0, 8).join('\n'))
  if (list.length) fs.writeFileSync(file, pretty(exact ? list : keepLang(readMissions(db.root, id), list))); else fs.rmSync(file, { force: true })
}
/** 练习主题存在 scene.json 的 plays 里，整份替换；英文没变的句子留着译文 */
export function savePlays(db, id, list) {
  const s = sceneOf(db, id), errs = playErrors(list, s.objects); if (errs.length) throw new Error(errs.slice(0, 8).join('\n'))
  const seen = new Set(s.items.filter((i) => !i.hidden).map((i) => s.objects[i.object]?.word)), old = new Set((s.plays ?? []).map((p) => p.id)); for (const p of list) for (const w of p.words) if (!old.has(p.id) && !seen.has(w)) throw new Error(`「${p.title}」里的「${w}」在场景里是隐藏的，换一个`)
  const was = new Map(); for (const p of s.plays ?? []) { was.set(p.title, p.lang); for (const a of p.asks ?? []) was.set(a.en, a.lang) }
  const keep = (o, en) => { const { lang, ...rest } = o, old = lang ?? was.get(en); return old ? { ...rest, lang: old } : rest }
  s.plays = list.map((p) => keep({ ...p, ...(p.asks ? { asks: p.asks.map((a) => keep(a, a.en)) } : {}) }, p.title)); if (!s.plays.length) delete s.plays; saveScene(db, id)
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
/** 换掉模型，单词、例句、动作、位置都保留。next：parts，可带 action、surfaces、credit；front 是正面朝向，不给就自己判断 */
export function replaceObject(db, sceneId, id, next, { front } = {}) {
  const s = sceneOf(db, sceneId), dir = sceneDir(db.root, sceneId)
  const { def, plan, size, ry } = reshape(s, id, next, front)
  const errs = checkObject(id, def, next.dir ?? dir); if (errs.length) throw new Error(`没通过校验：\n${errs.slice(0, 8).join('\n')}`)
  keep(db, sceneId, id); if (next.glb) fs.writeFileSync(path.join(dir, 'objects', `${id}.glb`), next.glb)
  s.objects[id] = def; saveObject(dir, id, def); for (const q of plan) { q.it.at = q.at; q.ry ? q.it.ry = q.ry : delete q.it.ry } saveScene(db, sceneId); return { size, ry }
}
/** 导入 .glb。object：换掉场景里这件；word：当成新单词放进来 */
export function importModel(db, sceneId, buf, { object, word, zh, ipa = '', example, credit = '' }) {
  const info = readGlb(buf), s = sceneOf(db, sceneId)
  const heavy = [info.triangles > 80000 && `有 ${Math.round(info.triangles / 10000)} 万个面`, info.bytes > 8e6 && `文件 ${(info.bytes / 1e6).toFixed(0)} MB`].filter(Boolean).join('、'), tips = heavy ? [`${heavy}，手机上可能会卡，有低面数的版本更好`] : []
  if (object) {
    const it = s.items.find((i) => i.object === object); if (!it) throw new Error(`场景里没有 ${object}`); const file = path.join(sceneDir(db.root, sceneId), 'objects', `${object}.glb`), had = fs.existsSync(file) ? fs.readFileSync(file) : null, was = s.objects[object].action?.type
    // 校验要看到文件，所以先写；没成功就还原
    const p = modelPart(`objects/${object}.glb`, info.size, sizeOf(s, it)); keep(db, sceneId, object); const mark = versions(db.root, sceneId, object).at(-1); fs.writeFileSync(file, buf)
    try { replaceObject(db, sceneId, object, { parts: [p], credit, rigid: true, doors: info.doors }) } catch (e) { had ? fs.writeFileSync(file, had) : fs.renameSync(file, path.join(historyDir(db.root, sceneId, object), mark, 'failed.glb')); throw e }
    // 上面两次留底，只留第一次（那时文件还是旧的）
    const extra = versions(db.root, sceneId, object).at(-1); fs.mkdirSync(path.join(db.root, '.agent/trash'), { recursive: true }); fs.renameSync(path.join(historyDir(db.root, sceneId, object), extra), path.join(db.root, '.agent/trash', `${sceneId}-${object}-${extra}`))
    if (was === 'open' && !info.doors.length) tips.push('导入的模型是一整块，不能再打开了'); return { id: object, ...info, tips }
  }
  const id = toId(word ?? ''); if (!id || !/[a-z]/.test(id)) throw new Error('要写英文单词'); if (!zh?.trim()) throw new Error('要写中文意思'); if (findModel(db, sceneId, word)) throw new Error(`已经有「${word}」了，点那件东西再换模型`)
  const def = newWord({ word, zh, ipa, example, credit, scenes: [sceneId], size: info.size }, `objects/${id}.glb`), lib = libraryDir(db.root); fs.mkdirSync(path.join(lib, 'objects'), { recursive: true }); fs.writeFileSync(path.join(lib, 'objects', `${id}.glb`), buf); db.library[id] = def; saveObject(lib, id, def)
  const r = addWords(db, [def.word], sceneId); if (r.failed.length) throw new Error(r.failed[0].why); return { id, ...info, tips }
}
/** 导入的模型转 90°，或者放大缩小 */
export function adjustModel(db, sceneId, id, { turn = 0, scale = 1 }) {
  const s = sceneOf(db, sceneId), def = s.objects[id], p = def?.parts.find((x) => x.shape === 'model'); if (!p) throw new Error('只有导入的模型能这样调'); if (![0, 90].includes(turn) || !(scale > 0.2 && scale < 5)) throw new Error('调整的幅度不对')
  if (turn) { p.turn = ((p.turn ?? 0) + turn) % 360; p.size = [p.size[2], p.size[1], p.size[0]] } p.size = p.size.map((v) => round(v * scale)); if (Math.max(...p.size) > 4 || Math.max(...p.size) < 0.02) throw new Error('不能再调了')
  saveObject(sceneDir(db.root, sceneId), id, def)
}

/* ---------- 校验：AI 写完物件后必须通过 ---------- */
/** dir 是物件所在的场景或物件库目录 */
export const checkObject = (id, o, dir) => verifyObject(id, o, (f) => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p) : null })
/** 场景的任务可以没有 */
function checkMissions(file, objects) {
  if (!fs.existsSync(file)) return []; let list; try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return [`不是有效的 JSON：${e.message}`] } return missionErrors(list, objects)
}
export function check(db) {
  const errs = [], objects = (list, dir, name) => { for (const [id, o] of Object.entries(list)) for (const m of checkObject(id, o, dir)) errs.push(`${name}/objects/${id}.json：${m}`) }
  objects(db.library, libraryDir(db.root), 'library')
  for (const [id, s] of Object.entries(db.scenes)) {
    objects(s.objects, sceneDir(db.root, id), `scenes/${id}`); for (const m of checkMissions(path.join(sceneDir(db.root, id), 'missions.json'), s.objects)) errs.push(`scenes/${id}/missions.json：${m}`)
    for (const m of checkScene(s)) errs.push(`scenes/${id}/scene.json：${m}`)
  }
  return errs
}
