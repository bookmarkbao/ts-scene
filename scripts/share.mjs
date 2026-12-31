// 场景包：拆开检查、打成页面要的样子、写介绍卡片。不读写文件，后台和浏览器用同一份；包的格式见 server/scenes.mjs 开头。
// 包可能是任何人做的：字段按 server/schema.mjs 过滤，文件按开头几个字节认，不对就整个不收。
import { ABOUT, MISSIONS, OBJECT, read, SCENE } from '../server/schema.mjs'
import { keyOf } from '../src/key.ts'
import { readGlb } from './glb.mjs'
import { facing } from './place.mjs'
import { checkObject, checkScene, missionErrors } from './verify.mjs'

const LIMIT = { all: 600_000_000, objects: 1500, clips: 20_000, clip: 3_000_000, shot: 4_000_000 }
const FILE = { image: /^images\/[a-z0-9\u4e00-\u9fff_][a-z0-9\u4e00-\u9fff_ -]*\.(svg|png|jpe?g|webp)$/i, model: /^(objects|models)\/[a-z0-9\u4e00-\u9fff_][a-z0-9\u4e00-\u9fff_ -]*\.glb$/i }
/** 物件用到的图片和模型文件 */
export const used = (o) => [...new Set(o.parts.filter((p) => p.src).map((p) => p.src))]
const begins = (b, ...codes) => codes.every((c, i) => b[i] === c)
/** 预览图只收 jpg、png、webp */
export const photo = (b) => begins(b, 0xff, 0xd8, 0xff) ? 'jpg' : begins(b, 0x89, 0x50, 0x4e, 0x47) ? 'png' : begins(b, 0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 ? 'webp' : ''
const isMp3 = (b) => begins(b, 0x49, 0x44, 0x33) || b[0] === 0xff && (b[1] & 0xe0) === 0xe0

/** 拆开、逐个查过。names 是包里的全部文件名，get 按名字取内容，没有就返回 null */
export function openPack(names, get) {
  const at = names.find((n) => /(^|\/)pack\.json$/.test(n) && !n.startsWith('__MACOSX'))
  if (!at) throw new Error(names.some((n) => /(^|\/)dub\.json$/.test(n)) ? '这是配音包，请到「配音」里导入' : '这不是图舌场景的场景包')
  const base = at.slice(0, -'pack.json'.length); let sum = 0
  const take = (n, must = true) => { const b = get((base + n).normalize('NFC')); if (!b) { if (must) throw new Error(`场景包里少了 ${n}`); return null } sum += b.length; if (sum > LIMIT.all) throw new Error('场景包太大了'); return b }
  let info; try { info = JSON.parse(new TextDecoder().decode(take('pack.json'))) } catch { throw new Error('场景包里的清单读不出来') }
  if (info?.format !== 'ts-scene') throw new Error('这不是图舌场景的场景包'); if (info.version !== 1) throw new Error('这个场景包是新版本导出的，请先更新图舌场景')
  const scene = read(SCENE, take('scene.json'), 'scene.json'), ids = [...new Set(scene.items.map((i) => i.object))]; if (!ids.length) throw new Error('场景包是空的'); if (ids.length > LIMIT.objects) throw new Error('场景里的物件太多了')
  const objects = {}, files = new Map()
  for (const k of ids) {
    const o = objects[k] = read(OBJECT, take(`objects/${k}.json`), `objects/${k}.json`), bad = (m) => { throw new Error(`场景包里的「${o.word}」${m}`) }
    if (o.mesh) { const b = take(`objects/${k}.bin`), { v, i } = o.mesh; if (b.length < v * 13 + i * 2 || o.parts.some((p) => p.shape === 'mesh' && (!p.v || !p.i || p.v[0] + p.v[1] > v || p.i[0] + p.i[1] > i))) bad('网格不完整'); files.set(`objects/${k}.bin`, b) }
    for (const p of o.parts) if (p.src !== undefined || p.shape === 'model' || p.shape === 'image') { if (!FILE[p.shape]?.test(p.src ?? '')) bad('用到的文件不对'); if (files.has(p.src)) continue; const b = take(p.src); if (p.shape === 'model') try { readGlb(b) } catch (e) { bad(`的模型打不开：${e.message}`) } files.set(p.src, b) }
  }
  const m = take('missions.json', false), missions = m ? read(MISSIONS, m, 'missions.json') : []
  const errs = [...ids.flatMap((k) => checkObject(k, objects[k], (f) => files.get(f) ?? null).map((e) => `objects/${k}.json：${e}`)), ...missionErrors(missions, objects).map((e) => `missions.json：${e}`), ...checkScene({ ...scene, objects }).map((e) => `scene.json：${e}`)]
  if (errs.length) throw new Error(`场景包没通过检查：${errs.slice(0, 3).join('；')}${errs.length > 3 ? `，还有 ${errs.length - 3} 处` : ''}`)
  const about = ABOUT.parse(info), shots = []
  for (let n = 1; n <= about.shots; n++) { const b = ['jpg', 'png', 'webp'].reduce((f, x) => f ?? take(`shots/${n}.${x}`, false), null); if (b && b.length <= LIMIT.shot && photo(b)) shots.push(b) }
  return { base, scene, objects, missions, files, about: about.about, author: about.author, from: about.from, shots, voice: voice(take) }
}
/** 包里带的配音，只要声音，不要音色原声。坏的那句跳过 */
function voice(take) {
  for (const dir of ['voice/voice.json', 'dub/dub.json']) {
    const b = take(dir, false); if (!b) continue; let v; try { v = JSON.parse(new TextDecoder().decode(b)) } catch { return null }
    const clips = new Map(); for (const l of Array.isArray(v?.lines) ? v.lines.slice(0, LIMIT.clips) : []) { if (typeof l?.text !== 'string' || typeof l.file !== 'string' || l.text.length > 600) continue; const mp3 = take(`${dir.split('/')[0]}/${l.file}`, false); if (mp3 && mp3.length > 200 && mp3.length < LIMIT.clip && isMp3(mp3)) clips.set(keyOf(l.text), mp3) }
    return clips.size ? { name: String(v.name ?? '').slice(0, 40), clips } : null
  }
  return null
}

/** 打成页面要的两份：场景和全部网格。binOf 取某个物件的网格 */
export function assemble({ objects, ...scene }, missions, binOf) {
  const mine = {}, bins = []; let at = 0
  for (const { object } of scene.items) {
    if (mine[object] || !objects[object]) continue; const def = mine[object] = { ...objects[object] }
    if (def.mesh) { const b = binOf(object); def.mesh = { ...def.mesh, at }; bins.push([at, b]); at += b.length + (4 - b.length % 4) % 4 }
  }
  // 从原型搬来的网格物件没写朝向，在这里判断好，拉近看时用
  scene.items = scene.items.map((i) => { const d = objects[i.object]; if (!d?.mesh || d.fixed) return i; const f = facing({ ...scene, objects }, i); return f.guess ? i : { ...i, front: f.ry } })
  const bin = bins.length ? new Uint8Array(at) : null; for (const [n, b] of bins) bin.set(b, n)
  return { scene: { ...scene, objects: mine, missions }, bin }
}

/** 介绍卡片上要的：有哪些词、几个房间、能做什么。广场的清单、装之前的介绍都用它 */
export function describe({ scene, objects, missions = [], about, author = '', from = null, voice = null }) {
  const words = new Map(), kinds = new Set(), lessons = new Set(), credits = new Set()
  for (const i of scene.items) { const o = objects[i.object]; if (!o || i.hidden) continue; if (o.credit) credits.add(o.credit); if (o.fixed || i.plain) continue; if (o.action) kinds.add(o.word); if (o.lesson) lessons.add(o.lesson); if (!words.has(o.word)) words.set(o.word, { w: o.word, zh: o.zh, ...(i.room ? { r: i.room } : {}) }) }
  return { title: scene.title, zh: scene.zh, about: about ?? { zh: '', en: '' }, author, from, words: [...words.values()], rooms: (scene.rooms ?? []).map(({ id, title, zh }) => ({ id, title, zh })), missions: missions.map(({ title, zh }) => ({ title, zh })), acts: kinds.size, lessons: lessons.size, credits: [...credits], voice: voice && { name: voice.name, count: voice.clips.size } }
}
