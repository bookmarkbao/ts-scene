import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDub } from '../server/dub.mjs'
import { seconds } from '../server/speech.mjs'
import { keyOf } from '../server/text.mjs'
import { zip } from '../server/zip.mjs'
import { keyOf as pageKey } from '../src/key.ts'
import { ROOT } from './lib.mjs'
import { sceneLines, voices } from './pack.mjs'
import { importVoice } from './voices.mjs'

test('页面和后台算出来的声音文件名一样', () => {
  for (const t of [...sceneLines(ROOT).lines.map((l) => l.en), 'sofa', '  T-shirt ', 'It is seven o’clock.', 'é'.repeat(70), 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), '']) assert.equal(pageKey(t), keyOf(t), t)
})

test('自带的配音：有名字，声音放得出来，没有夹带别的文件', () => {
  for (const v of voices(ROOT)) {
    assert.ok(v.zh, `${v.id} 的 voice.json 没写名字`); assert.equal(typeof v.order, 'number')
    const dir = path.join(ROOT, 'content/voices', v.id), files = fs.readdirSync(dir).filter((f) => f !== 'voice.json')
    for (const f of files) assert.match(f, /^[0-9a-f]{16}\.mp3$/, `${v.id} 里多了 ${f}，原声不要放进来`)
    assert.equal(new Set(v.have.match(/.{8}/g)).size, files.length); assert.ok(seconds(fs.readFileSync(path.join(dir, files[0]))) > 0.2)
  }
})

test('导入配音包：只拿用得到的句子，不带原声，说明留着', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.symlinkSync(path.join(ROOT, 'content'), path.join(root, 'real')); fs.mkdirSync(path.join(root, 'content')); for (const d of ['scenes', 'library']) fs.symlinkSync(path.join(root, 'real', d), path.join(root, 'content', d))
  const mp3 = Buffer.alloc(300, 1), info = { format: 'ts-scene-dub', version: 1, name: '老师', voice: { name: 'Teacher', zh: '老师', tagline: '温和' }, lines: [{ text: 'sofa', file: '单词/sofa.mp3' }, { text: 'not in any scene', file: '其他/x.mp3' }, { text: 'Find the sofa.', file: '任务/f.mp3', old: true }] }
  const pack = zip([['老师/dub.json', Buffer.from(JSON.stringify(info))], ['老师/voice.wav', Buffer.alloc(50)], ['老师/单词/sofa.mp3', mp3], ['老师/其他/x.mp3', mp3], ['老师/任务/f.mp3', mp3]])
  assert.equal(importVoice(root, pack, 'warm-teacher', '适合初学').count, 1)
  assert.deepEqual(fs.readdirSync(path.join(root, 'content/voices/warm-teacher')).sort(), [`${keyOf('sofa')}.mp3`, 'voice.json'].sort())
  importVoice(root, pack, 'warm-teacher'); assert.equal(voices(root)[0].fit, '适合初学')
  importVoice(root, pack); assert.deepEqual(voices(root).map((v) => [v.id, v.zh]), [['my-voice', '老师'], ['warm-teacher', '老师']])
  assert.throws(() => importVoice(root, pack, '../x'), /编号/); assert.throws(() => importVoice(root, zip([['a.txt', Buffer.from('a')]]), 'warm-teacher'), /配音包/)
})

test('没有自己的配音时用自带的，也能选自带的', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const ask = (dub, method, url, body) => new Promise((ok) => { const req = Object.assign((async function* () { if (body) yield Buffer.from(JSON.stringify(body)) })(), { method, url, headers: { origin: 'http://x', host: 'x' } }); void dub.handle(req, { writeHead(c) { this.code = c; return this }, end(b) { ok({ code: this.code, v: JSON.parse(b) }) } }, 'me') })
  const make = () => createDub(dir, () => ({ scenes: {}, lines: [] }), { builtin: () => ['little-girl', 'news-anchor'] }), dub = make()
  return (async () => {
    assert.equal((await ask(dub, 'GET', '/api/dub/using')).v.using, 'little-girl')
    assert.equal((await ask(dub, 'POST', '/api/dub/using', { id: 'news-anchor' })).code, 200); assert.equal((await ask(make(), 'GET', '/api/dub/using')).v.using, 'news-anchor')
    assert.equal((await ask(dub, 'POST', '/api/dub/using', { id: 'nobody' })).code, 404)
  })()
})
