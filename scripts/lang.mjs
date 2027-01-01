// 各种语言的译文。每个物件、房间、场景、情景任务自己带着：写在各自文件的 lang 里，复制和导出场景时跟着走。
// 界面上的字在 content/lang/<语言>.json，以中文原文当名字；有这个文件，页面上就能选这种语言。
// 缺哪些、怎么存只有这一份实现：MCP 工具（tasks.mjs）、命令行（npm run lang）都用它。
import fs from 'node:fs'
import path from 'node:path'
import { libraryDir, pretty, readMissions, saveMissions, saveObject, saveScene, sceneDir } from './lib.mjs'
import { SOURCES } from './models.mjs'

const dir = (root) => path.join(root, 'content/lang'), file = (root, lang) => path.join(dir(root), `${lang}.json`)
export const langIds = (root) => fs.existsSync(dir(root)) ? fs.readdirSync(dir(root)).filter((f) => /^[a-z]{2,3}\.json$/.test(f)).map((f) => f.slice(0, -5)).sort() : []
export const langName = (id) => new Intl.DisplayNames(['zh'], { type: 'language' }).of(id)
export const readUi = (root, lang) => { try { return JSON.parse(fs.readFileSync(file(root, lang), 'utf8')) } catch { return {} } }
export function checkLang(lang) { if (!/^[a-z]{2,3}$/.test(lang ?? '') || lang === 'zh' || lang === 'en' || langName(lang) === lang) throw new Error('lang 写语言代码，例如 ja、ko、es；中文是原文，英语是要学的，都不用译') }

/** 源码里要翻译的界面文字：tr('…') 和 tk('…')，加上模型包的名字 */
export function uiKeys(root) {
  const out = new Set(), walk = (d) => { for (const f of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.ts')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bt[rk]\('((?:[^'\\]|\\.)*)'/g)) out.add(m[1].replace(/\\(.)/g, '$1')) } }
  walk(path.join(root, 'src')); if (out.size) for (const s of Object.values(SOURCES)) if (s.zh) out.add(s.zh); return [...out]
}

/** 一个场景里要翻译的每一句：[编号, 英文, 中文, 现在的译文]。同一个单词有几件只算一条 */
function entries(db, scene, lang) {
  const s = db.scenes[scene]; if (!s) throw new Error(`没有场景 ${scene}，现有：${Object.keys(db.scenes).join('、')}`)
  const out = [['title', s.title, s.zh, s.lang?.[lang]?.title]], words = new Set()
  for (const r of s.rooms ?? []) out.push([`room/${r.id}`, r.title, r.zh, r.lang?.[lang]?.title])
  for (const t of s.talks ?? []) out.push([`talk/${t.id}`, t.title, t.zh, t.lang?.[lang]?.title])
  for (const p of s.plays ?? []) { out.push([`play/${p.id}`, p.title, p.zh, p.lang?.[lang]?.title]); (p.asks ?? []).forEach((a, n) => out.push([`play/${p.id}/${n + 1}`, a.en, a.zh, a.lang?.[lang]?.ask])) }
  for (const i of s.items) { const o = s.objects[i.object]; if (!o || o.fixed || words.has(o.word)) continue; words.add(o.word); out.push([`word/${o.word}`, o.word, o.zh, o.lang?.[lang]?.word], [`example/${o.word}`, o.example.en, o.example.zh, o.lang?.[lang]?.example]) }
  for (const m of readMissions(db.root, scene)) { out.push([`mission/${m.id}`, m.title, m.zh, m.lang?.[lang]?.title]); m.steps.forEach((x, n) => out.push([`mission/${m.id}/${n + 1}/say`, x.say, x.zh, x.lang?.[lang]?.say], [`mission/${m.id}/${n + 1}/done`, x.done, x.doneZh, x.lang?.[lang]?.done])) }
  return out
}
/** 缺的：[编号, 英文, 中文]。words 给了就只看这几个单词 */
export const missing = (db, scene, lang, words) => entries(db, scene, lang).filter(([k, , , v]) => !v && (!words || words.some((w) => k === `word/${w}` || k === `example/${w}`))).map(([k, en, zh]) => [k, en, zh])
export const missingUi = (root, lang) => { const have = readUi(root, lang); return uiKeys(root).filter((k) => !have[k]) }

const flat = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 300), oneLine = (v) => flat(v).trim()
const put = (o, lang, more) => { o.lang = { ...o.lang, [lang]: { ...o.lang?.[lang], ...more } } }
/** 存译文，返回存了几条。编号不认识的不存，一起报出来 */
export function saveLang(db, scene, lang, texts) {
  checkLang(lang); const known = new Set(entries(db, scene, lang).map(([k]) => k)), all = Object.entries(texts).map(([k, v]) => [k, oneLine(v)]), bad = all.filter(([k, v]) => !known.has(k) || !v); if (bad.length) throw new Error(`没有存：${bad.slice(0, 8).map(([k, v]) => v ? `没有「${k}」` : `「${k}」是空的`).join('、')}。编号照 scene_lang_read 给的抄`)
  const s = db.scenes[scene], text = new Map(all), missions = readMissions(db.root, scene); let head = false, tasks = false
  if (text.has('title')) { put(s, lang, { title: text.get('title') }); head = true }
  for (const r of s.rooms ?? []) if (text.has(`room/${r.id}`)) { put(r, lang, { title: text.get(`room/${r.id}`) }); head = true }
  for (const t of s.talks ?? []) if (text.has(`talk/${t.id}`)) { put(t, lang, { title: text.get(`talk/${t.id}`) }); head = true }
  for (const p of s.plays ?? []) { const id = `play/${p.id}`; if (text.has(id)) { put(p, lang, { title: text.get(id) }); head = true } (p.asks ?? []).forEach((a, n) => { if (text.has(`${id}/${n + 1}`)) { put(a, lang, { ask: text.get(`${id}/${n + 1}`) }); head = true } }) }
  // 物件库里同一个单词也带上，以后放进别的场景就不用再译
  for (const [where, objects] of [[sceneDir(db.root, scene), s.objects], [libraryDir(db.root), db.library]]) for (const [id, o] of Object.entries(objects)) {
    const word = text.get(`word/${o.word}`), example = text.get(`example/${o.word}`), same = objects === s.objects || o.example.en === Object.values(s.objects).find((x) => x.word === o.word)?.example.en
    if (o.fixed || (!word && !(example && same))) continue; put(o, lang, { ...(word ? { word } : {}), ...(example && same ? { example } : {}) }); saveObject(where, id, o)
  }
  for (const m of missions) { const id = `mission/${m.id}`; if (text.has(id)) { put(m, lang, { title: text.get(id) }); tasks = true } m.steps.forEach((x, n) => { for (const k of ['say', 'done']) if (text.has(`${id}/${n + 1}/${k}`)) { put(x, lang, { [k]: text.get(`${id}/${n + 1}/${k}`) }); tasks = true } }) }
  if (head) saveScene(db, scene); if (tasks) saveMissions(db, scene, missions, true); return all.length
}
/** 译文里的 {0} 要和原文一样多，也不能带进标签 */
export function badUi(key, v) { const holes = (s) => [...new Set([...s.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join(); return holes(key) !== holes(v) ? '{0} 这类空位和原文对不上' : /[<>"]/.test(v) ? '不能有 < > "' : '' }
export function saveUi(root, lang, texts) {
  checkLang(lang); const keys = uiKeys(root), known = new Set(keys), all = Object.entries(texts).map(([k, v]) => [k, flat(v)]) /* 接在别的字后面的，开头要留空格 */, bad = all.map(([k, v]) => !known.has(k) ? `没有「${k}」` : !v.trim() ? `「${k}」是空的` : badUi(k, v) && `「${k}」${badUi(k, v)}`).filter(Boolean); if (bad.length) throw new Error(`没有存：${bad.slice(0, 8).join('、')}`)
  const old = { ...readUi(root, lang), ...Object.fromEntries(all) }; fs.mkdirSync(dir(root), { recursive: true }); fs.writeFileSync(file(root, lang), JSON.stringify(Object.fromEntries(keys.filter((k) => old[k]).map((k) => [k, old[k]])), null, 1) + '\n'); return all.length
}
