import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDub } from '../server/dub.mjs'
import { Offline, plausible, seconds } from '../server/speech.mjs'
import { keyOf, spoken } from '../server/text.mjs'
import { unzip, zip } from '../server/zip.mjs'
import { lessonLines } from '../src/lesson-text.ts'
import { ROOT } from './lib.mjs'
import { sceneLines } from './pack.mjs'

const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(3000, 7)]).toString('base64'), jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300)]).toString('base64')
const voice = { name: 'Kid', zh: '小朋友', clip: wav, avatar: jpg }
const some = ['sofa', 'Come and sit on the sofa.', 'Find the sofa.'].map((en, i) => ({ key: keyOf(en), en, zh: '沙发', kind: ['word', 'example', 'find'][i], scenes: ['a'] }))
async function rig(t, synth = {}, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dub-')), said = []
  const all = { status: async () => ({ ok: true }), clone: async () => Buffer.from('PK voice'), speak: async (text) => { said.push(text); return { mp3: Buffer.alloc(400, said.length), sec: 1.2 } }, ...synth }
  const make = () => createDub(dir, () => ({ scenes: {}, lines: some }), { synth: all, ...options })
  let dub = make(); const server = createServer((q, s) => dub.handle(q, s, q.headers['x-user'] ?? 'me')); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`
  t.after(() => { server.close(); dub.flush(); fs.rmSync(dir, { recursive: true, force: true }) })
  const call = async (method, p = '', body, headers = {}) => { const r = await fetch(`${base}/api/dub${p}`, { method, headers: { Origin: base, ...headers }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)) }); const type = r.headers.get('content-type') ?? ''; return { status: r.status, headers: r.headers, v: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) } }
  return { call, said, dir, dub: () => dub, restart: async () => { await dub.idle(); dub.flush(); dub = make() } }
}

test('要配音的句子：页面会念的都在，不重复，隐藏的不算', () => {
  const { lines, scenes } = sceneLines(ROOT), by = new Map(lines.map((l) => [l.en, l]))
  assert.equal(new Set(lines.map((l) => l.key)).size, lines.length)
  assert.ok(lines.every((l) => l.en && l.zh && l.en.length <= 300 && l.scenes.length && l.scenes.every((s) => scenes[s])))
  for (const en of ['sofa', 'Come and sit on the sofa.', 'Find the sofa.', 'Yes! The sofa.', 'You sit on the sofa.', 'Open the large pantry.', 'Today is Monday.', 'Touch the red paint.']) assert.ok(by.has(en), en)
  assert.equal(keyOf('sofa'), keyOf('Sofa.')); assert.equal(spoken('  T-shirt '), 'T-shirt.'); assert.equal(spoken('What is it?'), 'What is it?')
  assert.ok(lessonLines('days').some(([en, zh]) => en === 'Sunday comes after Saturday.' && zh === '星期六后面是星期日。'))
})

test('一套配音：建、一键配、只配没配的、换音色后算旧的', async (t) => {
  const { call, said, dub } = await rig(t), { v: s } = await call('POST', '/sets', { name: '小孩', voice })
  assert.deepEqual([s.name, s.done, s.total, s.avatar], ['小孩', 0, 3, true])
  await call('POST', `/sets/${s.id}/queue`, { keys: [some[0].key] }); await dub().idle(); assert.deepEqual(said, ['Sofa.'])
  await call('POST', `/sets/${s.id}/queue`, {}); await dub().idle(); assert.equal(said.length, 3)
  await call('POST', `/sets/${s.id}/queue`, {}); await dub().idle(); assert.equal(said.length, 3, '配过的不重配')
  await call('POST', `/sets/${s.id}/queue`, { keys: [some[0].key], again: true }); await dub().idle(); assert.equal(said.length, 4)
  const { v: changed } = await call('PUT', `/sets/${s.id}`, { voice: { ...voice, zh: '老师' } }); assert.deepEqual([changed.done, changed.old, changed.voice.zh], [0, 3, '老师'])
  await call('POST', `/sets/${s.id}/queue`, {}); await dub().idle(); assert.equal((await call('GET')).v.sets[0].done, 3)
  assert.equal((await call('POST', '/sets', { name: '小孩', voice })).v.name, '小孩 2')
  assert.match((await call('POST', '/sets', { name: 'x', voice: { name: 'y' } })).v.error, /原声/)
})

test('播放：没配过的现配并留着，能只取一段；每个账号各选各的', async (t) => {
  const { call, said } = await rig(t), { v: s } = await call('POST', '/sets', { name: 'A', voice })
  assert.equal((await call('GET', '/using')).v.using, 'system')
  const say = `/sets/${s.id}/say?t=${encodeURIComponent('Two plus two equals four.')}`, first = await call('GET', say), again = await call('GET', say, undefined, { Range: 'bytes=0-9' })
  assert.equal(first.status, 200); assert.equal(first.v.length, 400); assert.equal(again.status, 206); assert.equal(again.v.length, 10); assert.equal(said.length, 1)
  assert.equal((await call('GET', say, undefined, { 'If-None-Match': first.headers.get('etag') })).status, 304)
  assert.equal((await call('GET', '/using')).v.using, s.id, '没选过就用配过的那套')
  await call('POST', '/using', { id: 'system' }); assert.equal((await call('GET', '/using')).v.using, 'system'); assert.equal((await call('GET', '/using', undefined, { 'x-user': 'kid' })).v.using, s.id)
  assert.equal((await call('POST', '/using', { id: 'nope' })).status, 404)
  assert.equal((await call('DELETE', `/sets/${s.id}`, undefined, { Origin: 'http://evil.example' })).status, 403)
  await call('DELETE', `/sets/${s.id}`); assert.equal((await call('GET', say)).status, 404)
})

test('语音合成连不上时停下来，剩下的留着；重启后接着配；念坏的单独记', async (t) => {
  let down = true
  const { call, dub, restart, said } = await rig(t, { speak: async (text) => { if (down) throw new Offline('没开'); if (text === 'Find the sofa.') throw new Error('长度不对'); said.push(text); return { mp3: Buffer.alloc(300), sec: 1 } } }), { v: s } = await call('POST', '/sets', { name: 'A', voice })
  await call('POST', `/sets/${s.id}/queue`, {}); await dub().idle(); let now = (await call('GET')).v.sets[0]; assert.deepEqual([now.left, now.error, now.failed], [3, '没开', 0])
  assert.equal((await call('GET', `/sets/${s.id}/say?t=sofa`)).status, 503)
  down = false; await restart(); await dub().idle(); now = (await call('GET')).v.sets[0]; assert.deepEqual([now.done, now.left, now.failed], [2, 0, 1])
})

test('配音包：导出再导入一样，mp3 能直接听；坏文件不留半套', async (t) => {
  const { call, dub, dir } = await rig(t), { v: s } = await call('POST', '/sets', { name: '小孩 / 1', voice })
  await call('POST', `/sets/${s.id}/queue`, {}); await dub().idle()
  const out = await call('GET', `/sets/${s.id}/export`), names = [...unzip(out.v).keys()]; assert.ok(names.includes('小孩 1/单词/sofa.mp3') && names.includes('小孩 1/dub.json') && !names.some((n) => n.endsWith('.pt')))
  const { v: back } = await call('POST', '/import', out.v); assert.deepEqual([back.done, back.total, back.voice.zh, back.avatar], [3, 3, '小朋友', true]); assert.notEqual(back.id, s.id)
  assert.match((await call('POST', '/import', Buffer.from('hello'.repeat(20)))).v.error, /打不开/)
  assert.match((await call('POST', '/import', out.v.subarray(0, 900))).v.error, /打不开/)
  assert.equal(fs.readdirSync(path.join(dir, 'dub/sets')).length, 2)
  assert.match((await call('POST', `/sets/${s.id}/save`)).v.error, /网盘/)
})
test('zip 和 mp3 长度', () => {
  const files = [['中文/a.txt', Buffer.from('你好')], ['b', Buffer.alloc(0)]], got = unzip(zip(files)); for (const [n, d] of files) assert.deepEqual(got.get(n)(), d)
  const frame = Buffer.alloc(96); frame.set([0xff, 0xf3, 0x44, 0xc4]); assert.equal(seconds(Buffer.concat(Array(50).fill(frame))), 1.2); assert.equal(seconds(Buffer.alloc(50)), 0)
  assert.ok(plausible('Sofa.', 0.7) && !plausible('Sofa.', 9) && !plausible('Sofa.', 0.1))
})
