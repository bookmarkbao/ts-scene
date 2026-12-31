import assert from 'node:assert/strict'
import test from 'node:test'
import { split } from '../server/bin.mjs'
import { ROOT } from './lib.mjs'
import { LICENSE, mouthList, mouthPack, runtime } from './mouth.mjs'
const MINIS = ['linxi', 'suqing', 'luchuan']

const buf = (b) => new Uint8Array(b).buffer
test('离线发音的运行程序和记下的指纹一样', () => { assert.ok(runtime(ROOT).length > 4e6) })
test('离线发音：每个声音都念得出英语，念坏一句不影响下一句', { skip: !mouthPack(ROOT) && '没有下载模型（npm run mouth）' }, async () => {
  const p = split(mouthPack(ROOT)), [e] = mouthList(ROOT); assert.equal(e.bytes, mouthPack(ROOT).length); assert.match(LICENSE(ROOT), /Apache License[\s\S]*Carnegie Mellon/); assert.deepEqual(p.names.slice(2), MINIS)
  let got; globalThis.self = { postMessage: (m) => { got = m } }; await import('../src/mouth-worker.ts'); const ask = (m) => { self.onmessage({ data: { id: 1, ...m } }); return got }
  assert.equal(ask({ wasm: buf(p.get('wasm')), model: buf(p.get('model')) }).error, undefined)
  for (const voice of MINIS) assert.equal(ask({ voice, data: buf(p.get(voice)) }).error, undefined)
  const sec = (m) => { assert.equal(m.error, undefined); const d = new DataView(m.wav), s = new Int16Array(m.wav, 44); assert.equal(d.getUint32(24, true), 24000); assert.equal(d.getUint32(40, true), s.length * 2); assert.ok(s.some((v) => Math.abs(v) > 3000), '没有声音'); return s.length / 24000 }
  for (const voice of MINIS) { const one = sec(ask({ text: 'Sofa.', voice })), long = sec(ask({ text: 'You open the fridge. Come and sit on the sofa.', voice })); assert.ok(one > 0.3 && one < 2, `${voice} ${one}`); assert.ok(long > 2 && long < 7, `${voice} ${long}`) }
  assert.equal(ask({ text: ' ', voice: 'linxi' }).wav, null); assert.ok(ask({ text: 'Hello.', voice: 'nobody' }).error); assert.ok(sec(ask({ text: 'It is seven o’clock.', voice: 'suqing' })) > 0.5)
})
