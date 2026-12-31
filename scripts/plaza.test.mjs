import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createPlaza } from '../server/plaza.mjs'
import { createScenes } from '../server/scenes.mjs'
import { CARD, PLAZA } from '../server/schema.mjs'
import { unzip, zip } from '../server/zip.mjs'
import { ROOT } from './lib.mjs'
import { packScene } from './pack.mjs'
import { build, builtins, plazaFiles } from './plaza.mjs'
import { assemble, describe, openPack } from './share.mjs'

const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'plaza-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]), MP3 = Buffer.concat([Buffer.from([0xff, 0xf3, 0x44, 0xc4]), Buffer.alloc(400, 2)])
const scenes = createScenes({ builtin: ROOT, data: path.join(os.tmpdir(), 'plaza-none') })
/** 照分享出来的样子做一个包 */
function share(id = 'kitchen', { info = {}, more = [], drop = [] } = {}) {
  const files = unzip(scenes.pack(id, 'me', false).data, 60_000_000), out = []
  for (const [n, f] of files) { const name = n.slice(n.indexOf('/') + 1); if (drop.includes(name)) continue; out.push([name, name === 'pack.json' ? Buffer.from(JSON.stringify({ ...JSON.parse(f()), about: { zh: '小厨房', en: 'A small kitchen' }, author: '小明', from: { title: 'Kitchen', zh: '厨房', author: '图舌场景' }, shots: 1, ...info })) : f()]) }
  return zip([...out, ['shots/1.jpg', JPG], ...more], true)
}
const openZip = (b) => { const f = unzip(b, 60_000_000); return openPack([...f.keys()], (n) => f.get(n)?.() ?? null) }
async function ask(api, method, url, body, who = 'me', origin = 'http://x') {
  const req = Object.assign(Readable.from(body ? [body] : []), { method, url: `/api/plaza${url}`, headers: { origin, host: 'x' } }); let code = 200, out
  await api.handle(req, { headersSent: false, writeHead(c) { code = c; return this }, end(b) { out = b }, destroy() {} }, who); let v = null; try { v = JSON.parse(out) } catch { /* 不是 JSON */ } return { code, v, raw: out }
}

test('装到浏览器里的场景，和服务器打出来的一样', () => {
  for (const id of ['at-home', 'cafe']) {
    const o = openZip(scenes.pack(id, 'me', false).data), a = assemble({ ...o.scene, objects: o.objects }, o.missions, (k) => o.files.get(`objects/${k}.bin`)), b = packScene(ROOT, id), want = JSON.parse(b.json)
    delete want.created; assert.deepEqual(JSON.parse(JSON.stringify(a.scene.objects)), want.objects); assert.deepEqual(JSON.parse(JSON.stringify(a.scene.items)), want.items); assert.deepEqual(a.bin && Buffer.from(a.bin), b.bin); assert.equal(a.scene.missions.length, want.missions?.length ?? 0)
  }
})
test('介绍、来源、图和配音都带得走；老的包没有这些也能开', () => {
  const o = openZip(share('kitchen', { more: [['voice/voice.json', Buffer.from(JSON.stringify({ name: '小明', lines: [{ text: 'apple', file: 'a.mp3' }, { text: 'bad', file: 'none.mp3' }, { text: 'no', file: '../../x' }] }))], ['voice/a.mp3', MP3]] })), d = describe(o)
  assert.deepEqual([d.author, d.about.en, d.from.author, o.shots.length, d.voice.count, d.voice.name], ['小明', 'A small kitchen', '图舌场景', 1, 1, '小明']); assert.ok(d.words.some((w) => w.w === 'apple' && w.zh)); assert.ok(d.acts > 0)
  const old = openZip(scenes.pack('cafe', 'me', false).data); assert.deepEqual([old.author, old.shots.length, old.voice], ['', 0, null])
})
test('不对的包不收，说得清楚哪里不对', () => {
  assert.throws(() => openZip(share('kitchen', { drop: ['objects/apple.json'] })), /少了 objects\/apple\.json/); assert.throws(() => openZip(zip([['a.txt', Buffer.from('x')]])), /不是图舌场景的场景包/); assert.throws(() => openZip(share('kitchen', { info: { version: 2 } })), /请先更新/)
  // 预览图不是图片就不要，介绍写坏了当没写
  const o = openZip(share('kitchen', { info: { shots: 2, about: 5, author: ['x'] }, more: [['shots/2.png', Buffer.from('<svg onload=alert(1)>')]] })); assert.equal(o.shots.length, 1); assert.deepEqual(o.about, { zh: '', en: '' }); assert.equal(o.author, '')
})
test('广场：放上去、别人看得到、同名更新、只能拿下自己的', async (t) => {
  const dir = temp(t); let api = createPlaza(dir); const a = (await ask(api, 'POST', '', share())).v; assert.match(a.id, /^s-/)
  const list = (await ask(api, 'GET', '/index.json', null, 'other')).v; assert.ok(PLAZA.safeParse(list).success); const [c] = list.scenes; assert.ok(CARD.safeParse(c).success); assert.equal(c.author, '小明'); assert.equal(c.mine, undefined); assert.doesNotMatch(JSON.stringify(list), /owner|"me"/)
  assert.deepEqual((await ask(api, 'GET', `/${c.shots[0].split('?')[0]}`)).raw, JPG); assert.equal(openZip((await ask(api, 'GET', `/${c.url}`)).raw).author, '小明')
  const b = (await ask(api, 'POST', '', share('kitchen', { info: { about: { zh: '新的', en: '' } } }))).v; assert.deepEqual(b, { id: a.id, updated: true }); assert.equal((await ask(api, 'POST', '', share(), 'other')).v.updated, false)
  assert.equal((await ask(api, 'DELETE', `/${a.id}`, null, 'other')).code, 403); assert.equal((await ask(api, 'DELETE', `/${a.id}`, null, 'me', 'http://evil')).code, 403)
  api = createPlaza(dir); const mine = (await ask(api, 'GET', '')).v.scenes; assert.equal(mine.length, 2); assert.equal(mine.find((x) => x.mine).about.zh, '新的')
  assert.equal((await ask(api, 'DELETE', `/${a.id}`)).code, 200); assert.equal((await ask(api, 'GET', `/${a.id}.zip`)).code, 404); assert.equal((await ask(api, 'GET', '/..%2f..%2fetc')).code, 404); assert.ok(!fs.existsSync(path.join(dir, 'plaza', `${a.id}.zip`)))
})
test('广场不收：没写介绍、没有图、带着音色原声', async (t) => {
  const api = createPlaza(temp(t)), no = async (b, re) => { const r = await ask(api, 'POST', '', b); assert.equal(r.code, 400); assert.match(r.v.error, re) }
  await no(share('kitchen', { info: { about: {} } }), /介绍/); await no(share('kitchen', { info: { author: '' } }), /作者/); await no(share('kitchen', { info: { shots: 0 } }), /图/); await no(share('kitchen', { more: [['dub/voice.wav', Buffer.alloc(100)]] }), /原声/); await no(Buffer.from('hello'), /打不开/)
})
test('自带的场景都有中英文介绍和预览图；清单谁都读得懂', () => {
  for (const { card, shots } of builtins(ROOT)) { assert.ok(card.about.zh && card.about.en && card.author, card.id); assert.ok(shots.length, `${card.id} 没有预览图，运行 npm run plaza -- shots`); assert.ok(CARD.safeParse(card).success) }
  const files = new Map(plazaFiles(ROOT)); for (const c of JSON.parse(files.get('index.json')).scenes) for (const s of c.shots) assert.ok(files.has(s.split('?')[0]), s)
})
test('给一个文件夹写清单，整个搬到别处就能用', (t) => {
  const dir = temp(t); assert.throws(() => build(dir), /没有场景包/); fs.writeFileSync(path.join(dir, '我的 厨房.zip'), share()); const [c] = build(dir), list = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).scenes[0]
  assert.ok(fs.existsSync(path.join(dir, decodeURIComponent(list.url)))); assert.ok(fs.existsSync(path.join(dir, list.shots[0].split('?')[0]))); assert.ok(CARD.safeParse(list).success); assert.equal(c.author, '小明')
  fs.writeFileSync(path.join(dir, 'x.zip'), 'bad'); assert.throws(() => build(dir), /x\.zip/)
})
