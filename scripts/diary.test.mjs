import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { cleanEntry, createDiary } from '../server/diary.mjs'

const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }
async function ask(api, method, body, who = 'me', origin = 'http://x') {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method, url: '/api/diary', headers: { origin, host: 'x' } }); let code = 200, out = ''
  await api.handle(req, { headersSent: false, writeHead(c) { code = c; return this }, end(b) { out = String(b) }, destroy() {} }, who); return { code, v: JSON.parse(out) }
}
const T = 1_700_000_000_000, one = (n, more = {}) => ({ id: (T + n).toString(36).padStart(9, '0') + 'aaaaaa', at: T + n, k: 'say', en: `Open ${n}.`, ok: 1, ...more })

test('只留认识的字段，看不懂的不收', () => {
  assert.deepEqual(cleanEntry({ ...one(1), by: 'voice', q: 1, evil: 'x', say: ' You   open it. ' }), { id: one(1).id, at: T + 1, k: 'say', en: 'Open 1.', say: 'You open it.', ok: 1, q: 1, by: 'voice' })
  for (const bad of [null, {}, { ...one(1), id: '../../x' }, { ...one(1), k: 'clear' }, { ...one(1), at: 'x' }]) assert.equal(cleanEntry(bad), null)
  assert.equal(cleanEntry({ ...one(1), en: 'a'.repeat(999) }).en.length, 300)
})
test('两台设备合在一起，各取各没有的；重复送的不记两次；换账号看不到', async (t) => {
  const dir = temp(t), api = createDiary(dir), a = (await ask(api, 'POST', { entries: [one(1), one(2, { ok: 0 })] })).v; assert.equal(a.entries.length, 2); assert.equal(a.last, 2)
  const b = (await ask(api, 'POST', { entries: [one(3)] })).v; assert.equal(b.entries.length, 3)
  const a2 = (await ask(api, 'POST', { book: a.book, after: a.last, entries: [one(1)] })).v; assert.deepEqual(a2.entries.map((e) => e.en), ['Open 3.'])
  assert.equal((await ask(api, 'POST', { book: a.book, after: 3 })).v.entries.length, 0); assert.equal((await ask(api, 'POST', {}, 'other')).v.entries.length, 0)
  // 重启后还在；后台换了一本，就从头给
  const again = createDiary(dir); assert.equal((await ask(again, 'POST', { book: a.book, after: 1 })).v.entries.length, 2); assert.equal((await ask(again, 'POST', { book: 'old', after: 99 })).v.entries.length, 3)
})
test('清空后别的设备也跟着清，清空前没送来的不再收', async (t) => {
  const api = createDiary(temp(t)), v = (await ask(api, 'POST', { entries: [one(1)] })).v, c = (await ask(api, 'DELETE', { at: T + 5 })).v; assert.equal(c.book, v.book)
  const b = (await ask(api, 'POST', { book: v.book, after: v.last, entries: [one(2)] })).v; assert.deepEqual(b.entries.map((e) => e.k), ['clear']); assert.ok(b.entries[0].at >= T + 5)
  assert.equal((await ask(api, 'POST', { book: v.book, after: b.last, entries: [{ ...one(9), at: b.entries[0].at + 1 }] })).v.entries.length, 1)
})
test('写到一半断电也读得出来；太多时丢最早的；别的网站不能写', async (t) => {
  const dir = temp(t); let api = createDiary(dir, { limit: 10 }); await ask(api, 'POST', { entries: [one(1), one(2)] }); const f = path.join(dir, 'diary/me.jsonl'); fs.appendFileSync(f, '{"n":3,"id":')
  api = createDiary(dir, { limit: 10 }); assert.equal((await ask(api, 'POST', { entries: [one(4)] })).v.entries.length, 3); assert.equal((await ask(createDiary(dir), 'POST', {})).v.entries.length, 3)
  const v = (await ask(api, 'POST', { entries: Array.from({ length: 20 }, (_, k) => one(10 + k)) })).v; assert.equal(v.entries.length, 8); assert.equal(v.entries.at(-1).en, 'Open 29.')
  assert.equal((await ask(api, 'POST', { entries: [one(50)] }, 'me', 'http://evil')).code, 403)
})
test('一次取不完的分几次给', async (t) => { const api = createDiary(temp(t)); for (let k = 0; k < 3; k++) await ask(api, 'POST', { after: 0, entries: Array.from({ length: 500 }, (_, i) => one(k * 500 + i)) }); const v = (await ask(api, 'POST', {})).v; assert.equal(v.entries.length, 1000); assert.equal(v.more, true); const w = (await ask(api, 'POST', { book: v.book, after: v.last })).v; assert.equal(w.entries.length, 500); assert.equal(w.more, false) })
