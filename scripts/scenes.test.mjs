import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDub } from '../server/dub.mjs'
import { createScenes } from '../server/scenes.mjs'
import { MISSIONS, OBJECT, SCENE } from '../server/schema.mjs'
import { unzip, zip } from '../server/zip.mjs'
import { check, load, readMissions, readScene, ROOT, sceneIds } from './lib.mjs'

const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(3000, 7)]).toString('base64')
async function rig(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenes-')), scenes = createScenes({ builtin: ROOT, data: path.join(dir, 'scenes'), dub: () => dub, ...options })
  const dub = createDub(dir, scenes.lines, { synth: { status: async () => ({ ok: true }), clone: async () => Buffer.from('PK'), speak: async () => ({ mp3: Buffer.alloc(400, 1), sec: 1 }) } })
  const server = createServer((q, s) => q.url.startsWith('/api/dub') ? dub.handle(q, s, 'me') : q.url.startsWith('/api/') ? scenes.handle(q, s, 'me') : scenes.serve(q, s, new URL(q.url, 'http://x')) || s.writeHead(404).end())
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`; t.after(() => { server.close(); dub.flush(); fs.rmSync(dir, { recursive: true, force: true }) })
  const call = async (method, p, body, headers = {}) => { const r = await fetch(base + p, { method, headers: { Origin: base, ...headers }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)) }), json = r.headers.get('content-type')?.includes('json'); return { status: r.status, headers: r.headers, v: json ? await r.json() : Buffer.from(await r.arrayBuffer()) } }
  return { dir, dub, scenes, call, import: (b) => call('POST', '/api/scenes/import', b) }
}
/** 改包里的一个文件再打回去 */
const tamper = (buf, name, change) => zip([...unzip(buf, 1e8)].map(([n, get]) => [n, n.endsWith(name) ? Buffer.from(change(get())) : get()]))
const edit = (fn) => (b) => { const v = JSON.parse(b); fn(v); return JSON.stringify(v) }

test('导入的规矩认识现有内容的每个字段，一个都不丢', () => {
  for (const id of sceneIds(ROOT)) {
    const { objects, created, hidden, ...s } = readScene(ROOT, id); assert.deepEqual(SCENE.parse(s), s, id)
    for (const [k, o] of Object.entries(objects)) assert.deepEqual(OBJECT.parse(o), o, `${id}/${k}`); const m = readMissions(ROOT, id); assert.deepEqual(MISSIONS.parse(m), m)
  }
  for (const [k, o] of Object.entries(load(ROOT).library)) assert.deepEqual(OBJECT.parse(o), o, k)
})
test('场景包：导出再导入，内容一样，能打开，名字不撞', async (t) => {
  const { call, dir, import: load1 } = await rig(t)
  for (const id of ['cafe', 'at-home']) {
    const out = await call('GET', `/api/scenes/${id}/export`), r = (await load1(out.v)).v; assert.equal(out.status, 200); assert.ok(!r.error, r.error); assert.match(r.zh, / 2$/)
    const was = readScene(ROOT, id), now = readScene(path.join(dir, 'scenes'), r.id), usedOnly = Object.fromEntries(Object.entries(was.objects).filter(([k]) => was.items.some((i) => i.object === k)))
    assert.deepEqual(now.objects, usedOnly); assert.deepEqual(now.items, was.items); assert.deepEqual(now.room, was.room); assert.deepEqual(readMissions(path.join(dir, 'scenes'), r.id), readMissions(ROOT, id)); assert.deepEqual(check(load(path.join(dir, 'scenes'))), [])
    const index = (await call('GET', '/scenes/index.json')).v; assert.ok(index[r.id].mine && !index[id].mine && index[r.id].v)
    const a = (await call('GET', `/scenes/${id}.json`)).v, b = (await call('GET', `/scenes/${r.id}.json?v=1`)).v; assert.deepEqual(b.objects, a.objects); assert.ok((await call('GET', '/scenes/lines.json')).v.lines.some((l) => l.scenes.includes(r.id)))
    for (const src of new Set(Object.values(b.objects).flatMap((o) => o.parts.map((p) => p.src).filter(Boolean)))) { const f = await call('GET', `/scenes/${r.id}/${encodeURI(src)}`); assert.equal(f.status, 200, src); assert.match(f.headers.get('content-security-policy'), /sandbox/) }
    if (id === 'at-home') { const x = await call('GET', `/scenes/${id}.bin`), y = await call('GET', `/scenes/${r.id}.bin`); assert.ok(x.v.equals(y.v)) }
  }
})
test('坏包、夹带的包都不收，也不留下半个场景', async (t) => {
  const { call, dir, import: load1 } = await rig(t), good = (await call('GET', '/api/scenes/cafe/export')).v, all = (await call('GET', '/api/scenes/at-home/export')).v, err = async (b, re) => assert.match((await load1(b)).v.error ?? '', re)
  await err(Buffer.from('hello'.repeat(30)), /打不开/); await err(good.subarray(0, good.length >> 1), /打不开/); const flip = Buffer.from(good); flip[good.indexOf('scene.json') + 40] ^= 255; await err(flip, /打不开|内容不对|读不出来/)
  await err(zip([['a/x.txt', Buffer.from('1')]]), /不是图舌场景/); await err(zip([['a/dub.json', Buffer.from('{}')]]), /配音包/); await err(tamper(good, 'pack.json', edit((v) => { v.version = 2 })), /先更新/)
  await err(tamper(good, 'objects/cake.json', edit((o) => { o.parts[0].size = [1e9, 1, 1] })), /cake\.json/); await err(tamper(good, 'objects/cake.json', edit((o) => { delete o.example })), /cake\.json/)
  await err(tamper(good, 'scene.json', edit((s) => { s.items[0].object = '../../x' })), /scene\.json/); await err(tamper(good, 'scene.json', edit((s) => { s.items[0].object = 'nope' })), /少了/)
  for (const src of ['images/../../../set.json', '../a.svg', 'images/a.html', 'http://x.y/z.svg']) await err(tamper(good, 'objects/cake.json', edit((o) => { o.parts.push({ shape: 'image', size: [1, 1, 0], src }) })), /文件不对/)
  await err(tamper(all, 'objects/sofa.json', edit((o) => { const p = o.parts.find((x) => x.shape === 'mesh' || x.shape === 'model'); if (p.shape === 'mesh') p.v = [0, 9e6]; else p.src = 'models/none.glb' })), /网格不完整|少了/)
  assert.equal((await call('POST', '/api/scenes/import', good, { Origin: 'http://evil.example' })).status, 403)
  assert.deepEqual(sceneIds(path.join(dir, 'scenes')), []); assert.deepEqual(fs.existsSync(path.join(dir, 'scenes/.agent/incoming')) ? fs.readdirSync(path.join(dir, 'scenes/.agent/incoming')) : [], [])
  const extra = await load1(tamper(good, 'objects/cake.json', edit((o) => { o.evil = '<script>'; o.parts[0].evil = 1 }))); assert.ok(!JSON.stringify(readScene(path.join(dir, 'scenes'), extra.v.id)).includes('evil'))
})
test('连配音一起带走：同一个音色只补缺的，没有的新建一套', async (t) => {
  const a = await rig(t), { v: s } = await a.call('POST', '/api/dub/sets', { name: '小孩', voice: { zh: '小孩', clip: wav } }), keys = (await a.call('GET', '/api/scenes/cafe')).v.lines.map((l) => l.key)
  const heard = async () => (await a.call('GET', '/api/scenes/cafe')).v.words.find((w) => w.word === 'mug').voiced; assert.deepEqual(await heard(), [false, false])
  await a.call('POST', `/api/dub/sets/${s.id}/queue`, { keys }); await a.dub.idle(); assert.equal((await a.call('GET', '/api/scenes/cafe')).v.dub.have, keys.length); assert.deepEqual(await heard(), [true, true])
  const pack = (await a.call('GET', '/api/scenes/cafe/export?dub=1')).v, lean = (await a.call('GET', '/api/scenes/cafe/export')).v; assert.ok(![...unzip(lean, 1e8).keys()].some((n) => n.includes('/dub/')))
  const again = (await a.import(pack)).v; assert.deepEqual(again.dub, { name: '小孩', added: 0 }); assert.equal((await a.call('GET', '/api/dub')).v.sets.length, 1)
  const b = await rig(t), r = (await b.import(pack)).v; assert.deepEqual(r.dub, { name: '小孩', added: keys.length }); const d = (await b.call('GET', `/api/scenes/${r.id}`)).v; assert.equal(d.dub.have, d.lines.length)
})
test('自带的不能改，复制一份就能改；删了能撤销；改例句、隐藏、删任务都算数', async (t) => {
  const { call } = await rig(t); assert.match((await call('PUT', '/api/scenes/cafe', { zh: 'x' })).v.error, /复制一份/); assert.match((await call('DELETE', '/api/scenes/cafe')).v.error, /复制一份/); assert.equal((await call('GET', '/api/scenes/nope')).status, 404)
  const { id } = (await call('POST', '/api/scenes/at-home/copy')).v, get = async () => (await call('GET', `/api/scenes/${id}`)).v, before = await get(); assert.ok(before.mine)
  await call('PUT', `/api/scenes/${id}`, { title: 'My Room', zh: '我的家' }); assert.equal((await get()).zh, '我的家'); await call('PUT', `/api/scenes/${id}/word`, { object: 'sofa', en: 'I like this sofa.', enZh: '我喜欢这个沙发。' })
  let now = await get(); assert.equal(now.words.find((w) => w.word === 'sofa').en, 'I like this sofa.'); assert.ok(now.lines.some((l) => l.en === 'I like this sofa.')); assert.match((await call('PUT', `/api/scenes/${id}/word`, { object: 'sofa', en: ' ' })).v.error, /都要写/)
  await call('PUT', `/api/scenes/${id}/missions`, { missions: now.missions.slice(1) }); assert.equal((await get()).missions.length, before.missions.length - 1); assert.ok((await call('PUT', `/api/scenes/${id}/missions`, { missions: [{ id: 'a', title: 'A', zh: '甲', steps: [{ word: 'zzz', say: 'a', zh: 'a', done: 'a', doneZh: 'a' }] }] })).v.error)
  const { items } = (await call('POST', `/api/scenes/${id}/item`, { object: 'sofa', what: 'remove' })).v; assert.ok(!(await get()).words.some((w) => w.word === 'sofa')); await call('POST', `/api/scenes/${id}/items`, { items }); assert.ok((await get()).words.some((w) => w.word === 'sofa'))
  await call('PUT', `/api/scenes/${id}`, { hidden: true }); assert.ok((await call('GET', '/scenes/index.json')).v[id].hidden); assert.ok(!(await call('GET', '/scenes/lines.json')).v.lines.some((l) => l.scenes.includes(id)))
  const { undo } = (await call('DELETE', `/api/scenes/${id}`)).v; assert.equal((await call('GET', `/api/scenes/${id}`)).status, 404); assert.equal((await call('POST', '/api/scenes/restore', { undo })).v.id, id); assert.equal((await get()).zh, '我的家')
})
