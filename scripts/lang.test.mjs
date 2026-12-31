import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { localize, tr, useLang } from '../src/i18n.ts'
import { clockZh, timeZh } from '../src/lesson-text.ts'
import { badUi, langIds, missing, missingUi, readUi, saveLang, uiKeys } from './lang.mjs'
import { addWords, editWord, load, readMissions, ROOT, saveMissions } from './lib.mjs'
import { packScene } from './pack.mjs'
import { callTool, createTask, prompt, readTask, wantLang } from './tasks.mjs'

const root = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-lang-')); for (const p of ['content', '.claude']) fs.cpSync(path.join(ROOT, p), path.join(d, p), { recursive: true }); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
const drop = (r, scene, word) => { const f = path.join(r, 'content/scenes', scene, 'objects', `${word}.json`), o = JSON.parse(fs.readFileSync(f, 'utf8')); delete o.lang; fs.writeFileSync(f, JSON.stringify(o)) }

test('界面的字每种语言都有，空位对得上，没有多余的', () => {
  const keys = new Set(uiKeys(ROOT)); assert.ok(keys.size > 300)
  for (const l of langIds(ROOT)) { assert.deepEqual(missingUi(ROOT, l), [], `${l}：运行 npm run lang 看缺哪些，用 scene_lang_save 补`); for (const [k, v] of Object.entries(readUi(ROOT, l))) { assert.ok(keys.has(k), `${l} 多了「${k}」`); assert.equal(badUi(k, v), '', `${l}「${k}」`) } }
})
test('自带的场景每件东西都带着每种语言的译文', () => { const db = load(ROOT); for (const l of langIds(ROOT)) for (const id of Object.keys(db.scenes)) assert.deepEqual(missing(db, id, l), [], `${id} ${l}`) })

test('译文跟着物件走；英文例句改了，旧译文作废', (t) => {
  const r = root(t); drop(r, 'cafe', 'cake'); let db = load(r); assert.deepEqual(missing(db, 'cafe', 'ja').map(([k]) => k), ['word/cake', 'example/cake'])
  assert.throws(() => saveLang(db, 'cafe', 'ja', { 'word/cake': 'ケーキ', 'word/nope': 'x' }), /没有「word\/nope」/); assert.equal(missing(load(r), 'cafe', 'ja').length, 2)
  saveLang(db, 'cafe', 'ja', { 'word/cake': ' ケーキ ', 'example/cake': 'お皿の上です。' }); db = load(r); assert.equal(db.scenes.cafe.objects.cake.lang.ja.word, 'ケーキ'); assert.equal(db.library.cake.lang.ja.word, 'ケーキ')
  editWord(db, 'cafe', 'cake', { zh: '小蛋糕' }); assert.equal(missing(load(r), 'cafe', 'ja').length, 0); editWord(db, 'cafe', 'cake', { en: 'I like cake.' }); assert.deepEqual(missing(load(r), 'cafe', 'ja').map(([k]) => k), ['example/cake'])
  for (const bad of ['zh', 'en', 'JA', '../x', 'qq']) assert.throws(() => saveLang(db, 'cafe', bad, { title: 'x' }), /语言代码/)
})
test('改情景任务：没变的句子留着译文，变了的要重译', (t) => {
  const r = root(t), db = load(r), list = readMissions(r, 'at-home'), plain = JSON.parse(JSON.stringify(list), (k, v) => k === 'lang' ? undefined : v); saveMissions(db, 'at-home', plain); assert.deepEqual(missing(load(r), 'at-home', 'ja'), [])
  const next = readMissions(r, 'at-home'); next[0].steps[0].say = 'Find the island now.'; saveMissions(db, 'at-home', next); assert.deepEqual(missing(load(r), 'at-home', 'ko').map(([k]) => k), [`mission/${list[0].id}/1/say`])
})
test('从物件库加进来的单词自带译文', (t) => { const r = root(t), db = load(r); addWords(db, ['cake'], 'kitchen'); assert.deepEqual(missing(load(r), 'kitchen', 'ja'), []) })

test('发现缺译文就建任务，补齐才算完成；不打断别的任务，也不能动别的内容', async (t) => {
  const r = root(t), ctx = { root: r, client: 'a' }; assert.equal(wantLang(r, 'cafe', 'ja'), null); drop(r, 'cafe', 'cake'); const k = wantLang(r, 'cafe', 'ja'), call = (n, a) => callTool(ctx, n, { task: k.id, ...a }); assert.equal(k.kind, 'lang'); assert.equal(wantLang(r, 'cafe', 'ko'), null); assert.throws(() => wantLang(r, 'cafe', 'xx'), /还没有/)
  assert.match(prompt(r, k, true), /日语[\s\S]*scene_lang_read[\s\S]*旁边没有人/); await assert.rejects(call('scene_item', { object: 'cake', action: 'remove' }), /只补译文/); await assert.rejects(call('scene_done', { message: 'x' }), /还缺译文：日语 2 句/)
  assert.match((await call('scene_lang_read', { lang: 'ja', scene: 'cafe' })).text, /example\/cake\tShe is cutting/); await call('scene_lang_save', { lang: 'ja', scene: 'cafe', texts: { 'word/cake': 'ケーキ', 'example/cake': 'ケーキはお皿の上にあります。' } }); await call('scene_done', { message: '补好了' }); assert.equal(readTask(r, k.id).state, 'done')
  assert.equal(wantLang(r, 'cafe', 'ja'), null)
})
test('做新单词时，各种语言的译文没写齐不算完成', async (t) => {
  const r = root(t), k = createTask(r, { words: ['zzz'], scene: 'cafe' }), call = (n, a) => callTool({ root: r, client: 'a' }, n, { task: k.id, ...a }); await call('scene_object_save', { word: 'zzz', object: { word: 'zzz', zh: '测', ipa: '', example: { en: 'x', zh: 'x' }, place: { on: ['floor'] }, parts: [{ shape: 'box', size: [0.2, 0.2, 0.2], color: '#cc5544' }] } })
  await assert.rejects(call('scene_done', { message: 'x' }), /还缺译文：日语 2 句、韩语 2 句/)
})
test('加一种新语言：先列界面的字，占位不对的不收', async (t) => {
  const r = root(t); fs.cpSync(path.join(ROOT, 'src'), path.join(r, 'src'), { recursive: true }); const call = (n, a) => callTool({ root: r, client: 'a' }, n, a); assert.match((await call('scene_lang_read', { lang: 'es' })).text, /西班牙语还缺 \d+ 句/)
  await assert.rejects(call('scene_lang_save', { lang: 'es', texts: { '{0} 个': 'piezas' } }), /对不上/); await assert.rejects(call('scene_lang_save', { lang: 'es', texts: { 关闭: '<b>x</b>' } }), /不能有/); await call('scene_lang_save', { lang: 'es', texts: { 关闭: 'Cerrar' } }); assert.ok(langIds(r).includes('es'))
})
test('页面上：没有的译文留空，不拿中文顶替；韩语助词看收音', (t) => {
  t.after(() => useLang('zh', {})); const s = () => { const p = JSON.parse(packScene(ROOT, 'cafe').json); delete p.objects.cake.lang; return p }; let p = s(); assert.equal(localize(p), false); assert.equal(p.objects.cake.zh, '蛋糕'); assert.equal(timeZh(9, 5), '上午九点零五分。')
  useLang('ja', readUi(ROOT, 'ja')); p = s(); assert.equal(localize(p), true); assert.equal(p.objects.cake.zh, ''); assert.equal(p.objects.cake.example.zh, ''); assert.equal(p.zh, 'カフェ'); assert.equal(p.objects.mug.zh, 'マグカップ'); assert.equal(clockZh(9, 5), '午前9時5分')
  useLang('ko', readUi(ROOT, 'ko')); assert.equal(tr('这是{0}。', '코'), '이것은 코예요.'); assert.equal(tr('这是{0}。', '눈'), '이것은 눈이에요.'); assert.equal(tr('{0} 加 {1} 等于 {2}。', 3, 5, 8), '3 더하기 5는 8이에요.')
})
