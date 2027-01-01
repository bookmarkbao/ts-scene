import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createChat, messages, readTurn, splitter, systemPrompt } from '../server/chat.mjs'
import { plausible } from '../server/speech.mjs'
import { topicsOf } from '../src/topics.ts'
import { understand } from '../src/english.ts'
import { ROOT, load, readMissions } from './lib.mjs'

const split = (...parts) => { const out = [], s = splitter((e) => out.push(`${e.t}:${e.text}`)); parts.forEach((p) => s.push(p)); s.end(); return out }
test('边收边拆：指令和一句一句的话，断在哪里都一样', () => {
  const want = ['act:open fridge', 'say:Sure, I opened it.', 'say:What would you like?'], text = '[open fridge]\nSure, I opened it. What would you like?'
  assert.deepEqual(split(text), want); assert.deepEqual(split(...text), want)
  assert.deepEqual(split("Let's take a look. [open fridge] There is milk inside."), ["say:Let's take a look.", 'act:open fridge', 'say:There is milk inside.'])
  // 太短的和下一句一起念；格式、表情、说到指令的去掉
  assert.deepEqual(split('Hi! **Nice** to see you 😀. Here is the command: '), ['say:Hi! Nice to see you .']); assert.deepEqual(split('你可以说 I want to sit. 对吗？好。'), ['say:你可以说 I want to sit.', 'say:对吗？ 好。'])
  assert.deepEqual(split('It costs $3.50 today'), ['say:It costs $3.50 today']); assert.deepEqual(split('[open'), ['say:open'])
})
test('说明写得短：东西再多，也只带眼前的和最近几句', () => {
  const v = readTurn({ text: 'hi', place: { scene: 'At Home', room: 'Kitchen', view: 'walk', here: Array.from({ length: 300 }, (_, i) => `thing number ${i} (closed)`), rooms: Array(30).fill('Room'), topic: { goal: 'x'.repeat(5000), who: 'y'.repeat(900) } }, said: Array.from({ length: 80 }, (_, i) => ({ me: i % 2 === 0, text: 'word '.repeat(200) })) })
  assert.equal(v.place.here.length, 24); assert.ok(systemPrompt(v, null).length < 3200); assert.ok(JSON.stringify(messages(v, null)).length < 5200)
  const small = systemPrompt(readTurn({ text: 'hi', place: { scene: 'Kitchen', here: ['fridge (closed)', 'kettle (off)'] } }), { name: 'Mia', about: 'a cook' }); assert.ok(small.length < 1500, String(small.length)); assert.match(small, /Mia/); assert.match(small, /fridge \(closed\)/); assert.doesNotMatch(small, /go bedroom|undefined/)
})
test('乱写的请求收得住', () => { for (const v of [null, {}, { place: 5, said: 'x', depth: 'constructor', cue: '__proto__', lang: 'toString', audio: 'AAAA' }]) { const t = readTurn(v); assert.equal(t.depth, 'normal'); assert.equal(t.cue, ''); assert.equal(t.audio, ''); assert.ok(systemPrompt(t, null).includes('Chinese')) } })
test('换看法：俯瞰和足迹', () => {
  const see = (s) => { const w = understand(s, [{ word: 'fridge', type: 'open', label: ['Open', 'Close'] }, { word: 'top hat' }], ['Living room', 'Kitchen']); return w.do === 'view' ? w.to : w.do }
  for (const s of ['Walk around.', 'Can we walk around inside the house?', 'Walk mode', 'Let us walk around inside.', 'switch to first person view', 'Let me look around', '走进去看看', '切换到足迹模式']) assert.equal(see(s), 'walk', s)
  for (const s of ['Overview', "Bird's eye view", 'Show me everything from above', 'I want to see the whole room from above', 'Zoom out', 'go back up', '俯瞰模式', '从上面看']) assert.equal(see(s), 'orbit', s)
  assert.equal(see('Go to the kitchen'), 'go'); assert.equal(see('Walk to the living room'), 'go'); assert.equal(see('Open the fridge'), 'act'); assert.equal(see('Look at the fridge'), 'find')
})
test('每个自带场景都有自己的话题，情景任务也能当话题聊', () => {
  const db = load(ROOT)
  for (const [id, s] of Object.entries(db.scenes)) { const t = topicsOf(s.talks, readMissions(ROOT, id)), all = [...t.common, ...t.scene, ...t.tasks]; assert.ok(t.scene.length >= 3, id); assert.equal(new Set(all.map((x) => x.id)).size, all.length); for (const x of all) { assert.ok(x.title && x.zh); assert.ok(x.goal.length <= 500) } }
})
test('中文念得慢一些，不算念坏了', () => { assert.ok(plausible('好的，我们一起去卧室看看吧。', 3.6)); assert.ok(!plausible('Hi.', 9)) })

/** 假的模型：按收到的说明回答 */
async function model(t, answer) {
  const seen = [], s = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; const v = JSON.parse(b); seen.push(v); const out = answer(v); if (typeof out === 'number') return res.writeHead(out).end(); res.writeHead(200, { 'Content-Type': 'text/event-stream' }); for (const c of out.match(/[\s\S]{1,5}/g) ?? []) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`); res.end('data: [DONE]\n\n') })
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close()); return { url: `http://127.0.0.1:${s.address().port}`, seen }
}
async function app(t, opts) {
  const chat = createChat(opts), s = createServer((req, res) => void chat.handle(req, res, 'me')); await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close()); const url = `http://127.0.0.1:${s.address().port}`
  return { get: () => fetch(`${url}/api/chat`).then((r) => r.json()), post: async (v, origin = url) => { const r = await fetch(`${url}/api/chat`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(v) }), b = await r.text(); return { status: r.status, body: b, events: b.startsWith('data:') ? b.trim().split('\n\n').map((x) => JSON.parse(x.slice(6))) : [] } } }
}
const WAV = `UklG${'A'.repeat(400)}`, isEars = (v) => /^Transcribe/.test(v.messages[0].content)
test('录音：先告诉页面听到了什么，再动场景，再一句句说', async (t) => {
  const m = await model(t, (v) => isEars(v) ? 'open the fridge' : '[open fridge]\nHere you go, my friend. Anything else you want?'), said = []
  const a = await app(t, { models: async () => [{ id: 'a', name: 'A', url: m.url, model: 'x', key: 'k', hears: true, ready: true }], partner: () => ({ name: 'Mia', about: '', say: async (s) => { said.push(s); if (/Anything/.test(s)) throw new Error('念不出来'); return Buffer.from('mp3') } }), voices: () => [{ id: 'v', name: 'V' }] })
  const info = await a.get(); assert.deepEqual(info.models, [{ id: 'a', name: 'A', hears: true, ready: true, note: '' }]); assert.doesNotMatch(JSON.stringify(info), /127\.0|"k"/)
  const r = await a.post({ audio: WAV }); assert.deepEqual(r.events.map((e) => e.t), ['heard', 'act', 'say', 'say', 'end']); assert.equal(r.events[0].text, 'open the fridge'); assert.equal(Buffer.from(r.events[2].audio, 'base64').toString(), 'mp3'); assert.equal(r.events[3].audio, undefined)
  assert.match(m.seen[1].messages.at(-1).content, /^open the fridge\n\(If I asked/); assert.equal((await a.post({ text: 'hi' }, 'http://evil')).status, 403)
})
test('没说话、模型坏了、没有模型，都说得清楚', async (t) => {
  const m = await model(t, (v) => isEars(v) ? '[none]' : 500), one = { id: 'a', name: 'A', url: m.url, model: 'x', hears: true, ready: true }, a = await app(t, { models: async () => [one] })
  assert.deepEqual((await a.post({ audio: WAV })).events, [{ t: 'miss' }]); assert.equal((await a.post({ text: 'hi' })).events.at(-1).t, 'error'); assert.equal((await a.post({})).status, 400)
  const none = await app(t, { models: async () => [{ ...one, ready: false }] }); assert.equal((await none.post({ text: 'hi' })).status, 503)
  const off = await app(t, { models: async () => { throw new Error('读不到') } }); assert.equal((await off.get()).error, '读不到')
})
test('只会看文字的模型，由会听的替它听；自言自语不念出来', async (t) => {
  const ears = await model(t, () => 'good morning'), big = await model(t, () => '<think>hmm</think>Good morning to you.'), a = await app(t, { models: async () => [{ id: 'big', name: 'Big', url: big.url, model: 'b', hears: false, ready: true }, { id: 'ear', name: 'Ear', url: ears.url, model: 'e', hears: true, ready: true }] })
  const r = await a.post({ audio: WAV, model: 'big' }); assert.deepEqual(r.events.map((e) => e.text ?? e.t), ['good morning', 'Good morning to you.', 'end']); assert.equal(ears.seen.length, 1); assert.equal(big.seen.length, 1)
})
