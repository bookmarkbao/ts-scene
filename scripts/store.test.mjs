import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { join, split } from '../server/bin.mjs'
import { createDub } from '../server/dub.mjs'
import { cleanEdit, createModels } from '../server/models.mjs'
import { load, ROOT } from './lib.mjs'
import { createPacks } from './packs.mjs'
import { findSpot, modelPart, newWord, reshape, sizeOf } from './place.mjs'
import { rank } from './search.mjs'

const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'store-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
const ask = (api, method, url, body, who = 'me') => new Promise((ok) => { const raw = Buffer.isBuffer(body) ? body : body && Buffer.from(JSON.stringify(body)), req = Object.assign((async function* () { if (raw) yield raw })(), { method, url, headers: { origin: 'http://x', host: 'x' } }); void api.handle(req, { writeHead(c) { this.code = c; return this }, end(b) { let v = null; try { v = JSON.parse(b) } catch { /* 不是 JSON */ } ok({ code: this.code, raw: b, v }) } }, who) })
// 随便拿场景里的一个真模型
const GLB = (() => { const d = path.join(ROOT, 'content/scenes/at-home/models'); return fs.readFileSync(path.join(d, fs.readdirSync(d).find((f) => f.endsWith('.glb')))) })()
const model = { id: 'kenney-food/apple', name: 'apple', size: [0.4, 0.5, 0.4], credit: 'Kenney, CC0' }

test('包：装进去的拿得出来，坏的打不开', () => {
  for (const small of [false, true]) { const p = split(join({ kind: 'x', zh: '厨房' }, [['a.glb', Buffer.from('aaa')], ['空', Buffer.alloc(0)], ['b', Buffer.from('bb')]], small)); assert.equal(p.info.zh, '厨房'); assert.deepEqual(p.names, ['a.glb', '空', 'b']); assert.equal(p.get('b').toString(), 'bb'); assert.equal(p.get('空').length, 0); assert.equal(p.get('constructor'), null) }
  const b = join({}, [['a', Buffer.from('aaa')]]); assert.throws(() => split(b.subarray(0, b.length - 1)).get('a'), /没下载完整/); assert.throws(() => split(Buffer.from('hello world')), /打不开/)
})

test('自己导入的模型：存在后台，重启还在；删了别的设备也传不回来', async (t) => {
  const dir = temp(t), api = createModels(dir), id = 'a1b2c3d4e5f6', body = join({ kind: 'mine', model: { name: '  my   chair ', credit: '我', size: [9, 9, 9], at: 5 } }, [['model.glb', GLB]])
  const { v } = await ask(api, 'PUT', `/api/models/mine/${id}`, body); assert.equal(v.id, `mine/${id}`); assert.equal(v.name, 'my chair'); assert.notDeepEqual(v.size, [9, 9, 9])
  const again = createModels(dir); assert.deepEqual((await ask(again, 'GET', '/api/models')).v, { mine: [v], gone: [] })
  assert.deepEqual(split((await ask(again, 'GET', `/api/models/mine/${id}`)).raw).get('model.glb'), GLB)
  assert.equal((await ask(again, 'PUT', '/api/models/mine/000000000000', join({}, [['model.glb', Buffer.from('not a model at all....')]]))).code, 400)
  assert.equal((await ask(again, 'GET', '/api/models/mine/..%2F..%2Fx')).code, 404)
  await ask(again, 'DELETE', `/api/models/mine/${id}`); assert.deepEqual((await ask(again, 'GET', '/api/models')).v, { mine: [], gone: [id] }); assert.equal((await ask(createModels(dir), 'PUT', `/api/models/mine/${id}`, body)).code, 404)
})

test('改动按账号存，两台设备合起来，每一条后改的算数', async (t) => {
  const api = createModels(temp(t)), now = Date.now(), swap = (at, turn) => ({ at, kind: 'swap', model, turn }), send = async (edits, who) => (await ask(api, 'POST', '/api/models/edits', { edits }, who)).v.edits
  await send({ 'at-home/sofa': swap(now, 0), 'at-home/bed': swap(now, 0) }); const r = await send({ 'at-home/sofa': swap(now - 5, 90), 'at-home/bed': { at: now + 5, gone: true } })
  assert.equal(r['at-home/sofa'].turn, 0); assert.equal(r['at-home/bed'].gone, true); assert.deepEqual(await send({}, '../other'), {})
})

test('看不懂的改动不收，多余的字段丢掉', () => {
  const e = { at: 5, kind: 'add', model: { ...model, x: 1 }, word: 'apple', zh: '苹果', item: { at: [1, 0, 1], ry: 0, room: 'living' }, evil: 1 }
  const c = cleanEdit('at-home/apple', e); assert.equal(c.evil, undefined); assert.equal(c.model.x, undefined); assert.equal(c.item.room, 'living')
  for (const bad of [{ ...e, at: 'x' }, { ...e, kind: 'x' }, { ...e, model: { ...model, id: '../../etc' } }, { ...e, item: null }, { ...e, zh: ' ' }, { ...e, model: { ...model, size: [1, 2] } }]) assert.equal(cleanEdit('a/b', bad), null)
  assert.equal(cleanEdit('nokey', e), null)
})

test('页面上换模型：每个场景的每件东西都换得了，大小差不多，还在原来的地方', () => {
  for (const [id, s] of Object.entries(load(ROOT).scenes)) for (const object of new Set(s.items.map((i) => i.object))) {
    const o = s.objects[object]; if (o.fixed) continue; const it = s.items.find((i) => i.object === object), size = sizeOf(s, it), before = JSON.stringify(s)
    const { def, plan } = reshape(s, object, { parts: [modelPart('lib:x/y', model.size, size)], credit: model.credit, rigid: true }); assert.equal(JSON.stringify(s), before, '只算不改')
    assert.equal(def.word, o.word); assert.ok(def.parts[0].size.every((v, i) => v <= size[i] + 0.01), `${id}/${object}`); assert.ok(plan.every((p) => p.at.every(Number.isFinite)), `${id}/${object}`); assert.ok(def.action?.type !== 'open' || def.action.move)
  }
})

test('页面上加单词：放得进每个场景', () => {
  for (const [id, s] of Object.entries(load(ROOT).scenes)) { const d = newWord({ word: 'Unicorn', zh: '独角兽', size: [0.1, 0.1, 0.1] }, 'lib:x/y'); assert.equal(d.word, 'unicorn'); assert.match(d.example.en, /^This is a unicorn/); assert.ok(findSpot(s, d), id) }
})

test('搜模型：名字、近义词', () => {
  const l = ['chairDesk', 'couch_large1', 'fridge_A'].map((name) => ({ name })); assert.equal(rank(l, 'sofa')[0].name, 'couch_large1'); assert.equal(rank(l, 'refrigerator').length + rank(l, 'fridge').length > 0, true); assert.deepEqual(rank(l, 'zebra'), [])
})

test('模型包：清单和内容对得上（没下载过模型库就跳过）', (t) => {
  const p = createPacks(ROOT); if (!p.list().length) return t.skip('先运行 npm run models')
  for (const x of p.list()) { assert.ok(x.zh, x.id); const { info, get } = split(p.data(x.id)); assert.equal(info.models.length, x.count); for (const m of info.models) assert.equal(get(`${m.id.split('/')[1]}.glb`).length, m.bytes); for (const c of x.covers) assert.ok(p.cover(`${x.id}/${c}`)) }
  assert.equal(p.cover('../index'), null)
})

test('下载整套语音：带全部句子，不带原声', async (t) => {
  const dir = temp(t), id = 'abcdefab1234', d = path.join(dir, 'dub/sets', id); fs.mkdirSync(path.join(d, 'audio'), { recursive: true })
  fs.writeFileSync(path.join(d, 'set.json'), JSON.stringify({ name: '我的声音', voice: { zh: '我' }, rev: 2, at: 1 })); fs.writeFileSync(path.join(d, 'clip.wav'), 'SECRET-ORIGINAL'); fs.writeFileSync(path.join(d, 'index.json'), JSON.stringify({ '0123456789abcdef': { t: 'Sofa.', sec: 1, rev: 2, at: 9 }, fedcba9876543210: { t: 'Lost.', sec: 1, rev: 2, at: 9 } })); fs.writeFileSync(path.join(d, 'audio/0123456789abcdef.mp3'), 'MP3')
  const api = createDub(dir, () => ({ scenes: {}, lines: [] })), [s] = (await ask(api, 'GET', '/api/dub/device')).v.sets; assert.equal(s.count, 1); assert.equal(s.bytes, 3); assert.equal(s.v.split('-')[0], '2')
  const { raw } = await ask(api, 'GET', `/api/dub/sets/${id}/device`), p = split(raw); assert.deepEqual(p.names, ['0123456789abcdef']); assert.equal(p.info.v, s.v); assert.ok(!raw.includes('SECRET'))
})
