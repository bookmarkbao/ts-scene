import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fit, readGlb } from './glb.mjs'
import { ROOT, adjustModel, bounds, changed, check, importModel, load, replaceObject, revertObject, sceneDir, sizeOf } from './lib.mjs'
import { objToGlb } from './convert.mjs'
import { searchModels, takeModels } from './models.mjs'
import { callTool, createTask, prompt, readTask } from './tasks.mjs'

function root() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-model-')); for (const p of ['content', '.claude']) fs.cpSync(path.join(ROOT, p), path.join(d, p), { recursive: true }); return d }
/** 造一个最小的 .glb：一个 w×h×d 的盒子，可带父节点缩放 */
export function box(w, h, d, { scale = 1, more = {} } = {}) {
  const v = [], idx = []; for (const x of [0, w]) for (const y of [0, h]) for (const z of [0, d]) v.push(x, y, z); for (const [a, b, c, e] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) idx.push(a, b, c, a, c, e)
  const p = Buffer.from(new Float32Array(v).buffer), i = Buffer.from(new Uint16Array(idx).buffer), bin = Buffer.concat([p, i]), j = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1], scale: [scale, scale, scale] }, { mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.8, 0.2, 0.1, 1] } }], buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: p.length }, { buffer: 0, byteOffset: p.length, byteLength: i.length }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [0, 0, 0], max: [w, h, d] }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }], ...more }
  let s = JSON.stringify(j); while (Buffer.byteLength(s) % 4) s += ' '; const head = Buffer.alloc(20), t = Buffer.from(s), c = Buffer.alloc(8); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + t.length + bin.length, 8); head.writeUInt32LE(t.length, 12); head.write('JSON', 16); c.writeUInt32LE(bin.length, 0); c.write('BIN\0', 4); return Buffer.concat([head, t, c, bin])
}

test('读 .glb 的尺寸和面数，父节点的缩放也算上；打不开的说清原因', () => {
  const r = readGlb(box(1, 2, 3, { scale: 0.1 })); assert.deepEqual(r.size.map((v) => +v.toFixed(3)), [0.1, 0.2, 0.3]); assert.equal(r.triangles, 12)
  assert.throws(() => readGlb(Buffer.from('SketchUp model file here')), /不是 .glb/); assert.throws(() => readGlb(box(1, 1, 1, { more: { extensionsRequired: ['KHR_draco_mesh_compression'] } })), /Draco/); assert.throws(() => readGlb(box(1, 1, 1, { more: { images: [{ uri: 'a.png' }] } })), /还依赖别的文件/)
  assert.deepEqual(fit([1, 1, 4], [2, 1, 0.5]), { turn: 90, size: [2, 0.5, 0.5] })
})
test('导入模型换掉一件：单词和位置不变，不超过原来大小，能调能换回，别的场景不受影响', () => {
  const r = root(), db = load(r), s = db.scenes['at-home'], it = s.items.find((i) => i.object === 'sofa'), was = sizeOf(s, it), old = structuredClone(s.objects.sofa), at = [...it.at]
  importModel(db, 'at-home', box(20, 9, 8), { object: 'sofa', credit: 'Test, CC0' }); let now = load(r).scenes['at-home'], o = now.objects.sofa, size = sizeOf(now, now.items.find((i) => i.object === 'sofa')); assert.equal(o.word, 'sofa'); assert.equal(o.credit, 'Test, CC0'); assert.equal(o.action.type, 'sit'); assert.ok(size.every((v, i) => v <= was[i] + 0.01), `${size} / ${was}`)
  assert.ok(fs.existsSync(path.join(sceneDir(r, 'at-home'), 'objects/sofa.glb'))); assert.deepEqual(check(load(r)), []); assert.deepEqual(changed(r, 'at-home').filter((x) => x === 'sofa'), ['sofa'])
  const d2 = load(r), w = d2.scenes['at-home'].objects.sofa.parts[0].size[0]; adjustModel(d2, 'at-home', 'sofa', { turn: 90 }); assert.equal(load(r).scenes['at-home'].objects.sofa.parts[0].size[2], w)
  revertObject(load(r), 'at-home', 'sofa'); now = load(r).scenes['at-home']; assert.deepEqual(now.objects.sofa, old); assert.deepEqual(now.items.find((i) => i.object === 'sofa').at, at); revertObject(load(r), 'at-home', 'sofa'); assert.equal(load(r).scenes['at-home'].objects.sofa.parts[0].shape, 'model')
})
test('导入失败时什么都不变', () => { const r = root(), before = JSON.stringify(load(r).scenes.cafe); assert.throws(() => importModel(load(r), 'cafe', Buffer.from('x'.repeat(40)), { object: 'mug' }), /不是 .glb/); assert.throws(() => importModel(load(r), 'cafe', box(1, 1, 1), { word: 'mug', zh: '杯' }), /已经有/); assert.equal(JSON.stringify(load(r).scenes.cafe), before); assert.deepEqual(changed(r, 'cafe'), []) })
test('导入当新单词：自动摆好，进物件库', () => { const r = root(); importModel(load(r), 'cafe', box(300, 200, 100), { word: 'Radio', zh: '收音机', credit: 'x' }); const db = load(r); assert.ok(db.scenes.cafe.items.some((i) => i.object === 'radio')); assert.ok(db.library.radio); assert.deepEqual(check(db), []) })
test('重新建模：保留单词和朝向，尺寸差太多、丢了开合都会被指出来', async () => {
  const r = root(), t = createTask(r, { kind: 'remodel', scene: 'at-home', objects: ['armchair', 'wardrobe'], brief: '要有扶手' }), call = (n, a) => callTool({ root: r, client: 'a' }, n, { task: t.id, ...a }); assert.match(prompt(r, t), /重新做[\s\S]*armchair、wardrobe[\s\S]*要有扶手/)
  assert.match((await call('scene_task_read')).text, /armchair（扶手椅）：宽 [\d.]+、高 [\d.]+、深 [\d.]+ 米/); const s0 = load(r).scenes['at-home'], [w, h, d] = sizeOf(s0, s0.items.find((i) => i.object === 'armchair')), part = (a, b, c) => [{ shape: 'loft', rings: [[0, a, c], [b, a, c]], color: '#336644' }]
  await assert.rejects(call('scene_object_save', { word: 'armchair', object: { parts: part(w * 4, h, d) } }), /尺寸差太多/); await call('scene_object_save', { word: 'armchair', object: { parts: part(w, h, d) } }); await assert.rejects(call('scene_object_save', { word: 'wardrobe', object: { parts: part(1, 2, 0.5) } }), /也要能[\s\S]*action.move/)
  const s = load(r).scenes['at-home'], a = s.items.find((i) => i.object === 'armchair'); assert.equal(readTask(r, t.id).words[0].state, 'placed'); assert.ok(sizeOf(s, a).every((v, i) => Math.abs(v - [w, h, d][i]) < 0.02))
  // 坐下时眼睛还在原来的地方
  const eye = (sc) => { const q = sc.items.find((i) => i.object === 'armchair'), v = sc.objects.armchair.action.eye, g = (q.ry ?? 0) * Math.PI / 180; return [q.at[0] + v[0] * Math.cos(g) + v[2] * Math.sin(g), q.at[1] + v[1], q.at[2] - v[0] * Math.sin(g) + v[2] * Math.cos(g)] }, was = eye(s0), now = eye(s)
  assert.ok(was.every((v, i) => Math.abs(v - now[i]) < 0.03), `${was} / ${now}`); assert.deepEqual(check(load(r)), [])
})
test('新形状的尺寸：镜像、重复、放样、轮廓', () => {
  assert.deepEqual(bounds({ parts: [{ shape: 'box', size: [0.1, 0.1, 0.1], at: [0.5, 0, 0], mirror: 'x' }] }).min[0], -0.55); assert.equal(bounds({ parts: [{ shape: 'box', size: [0.1, 0.1, 0.1], repeat: { n: 3, step: [0, 0.2, 0] } }] }).max[1], 0.5)
  assert.deepEqual(bounds({ parts: [{ shape: 'loft', rings: [[0, 1, 0.5], [0.4, 0.6, 0.3, 0.3]] }] }).max, [0.6, 0.4, 0.25]); assert.deepEqual(bounds({ parts: [{ shape: 'extrude', outline: [[0, 0], [1, 0], [0, 2]], depth: 0.2 }] }).max, [1, 2, 0.1])
})

/* ---------- 本地模型库 ---------- */
const cupboard = () => { const more = { nodes: [{ name: 'box_door', mesh: 0 }, { name: 'box', mesh: 0, children: [0] }], scenes: [{ nodes: [1] }] }; return box(1, 2, 0.5, { more }) }
function shelf(r) { const lib = [['kit/fridge-a', 'fridge_A', cupboard()], ['kit/couch', 'couch', box(2, 1, 1)], ['kit/cooking-pot', 'cookingPot', box(1, 1, 1)], ['kit/fridge-magnet-set', 'fridge_magnet_set', box(1, 1, 1)]].map(([id, name, b]) => { const f = path.join(r, '.models/lib', `${id}.glb`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); const i = readGlb(b); return { id, name, pack: 'Kit', credit: 'Ann, Kit, CC0', triangles: i.triangles, size: i.size, ...(i.doors.length ? { doors: i.doors } : {}) } }); fs.writeFileSync(path.join(r, '.models/index.json'), JSON.stringify(lib)) }
test('搜模型：名字拆词、单复数、近义词都能找到，最像的排前面', () => { const r = root(); shelf(r); const f = (q) => searchModels(r, q).map((m) => m.id); assert.equal(f('fridges')[0], 'kit/fridge-a'); assert.deepEqual(f('sofa'), ['kit/couch']); assert.equal(f('saucepan')[0], 'kit/cooking-pot'); assert.deepEqual(f('rocket'), []) })
test('认出门和合页：换上带门的模型还能打开', () => {
  const r = root(); shelf(r); assert.deepEqual(readGlb(cupboard()).doors, [{ part: 'box_door', rot: [0, -108, 0] }]); importModel(load(r), 'at-home', cupboard(), { object: 'wardrobe', credit: 'x' }); const a = load(r).scenes['at-home'].objects.wardrobe.action; assert.equal(a.type, 'open'); assert.equal(a.move[0].part, 'box_door'); assert.deepEqual(check(load(r)), [])
})
test('Agent 用库里的模型拼物件：文件进场景，尺寸和署名自动补上', async () => {
  const r = root(); shelf(r); const t = createTask(r, { words: ['水壶架'], scene: 'cafe', options: { web: true } }), call = (n, a) => callTool({ root: r, client: 'a' }, n, { task: t.id, ...a }); assert.match(prompt(r, t), /scene_model_search/); assert.match((await call('scene_model_search', { query: 'pot' })).text, /lib:kit\/cooking-pot/)
  await call('scene_object_save', { word: '水壶架', object: { word: 'pot rack', zh: '锅架', ipa: '/x/', example: { en: 'x', zh: 'x' }, place: { on: ['table', 'counter'] }, parts: [{ shape: 'model', src: 'lib:kit/cooking-pot', size: 0.2 }, { shape: 'model', src: 'lib:kit/cooking-pot', size: [0.1, 0.3, 0.3], at: [0.2, 0, 0] }] } })
  const o = load(r).scenes.cafe.objects['pot-rack']; assert.deepEqual(o.parts.map((p) => p.size), [[0.2, 0.2, 0.2], [0.1, 0.1, 0.1]]); assert.equal(o.credit, 'Ann, Kit, CC0'); assert.ok(fs.existsSync(path.join(r, 'content/library', o.parts[0].src))); assert.deepEqual(check(load(r)), []); assert.throws(() => takeModels(r, [], { parts: [{ shape: 'model', src: 'lib:kit/none' }] }), /没有/)
})
test('.obj 转 .glb：面、颜色和尺寸都在', () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-obj-')); fs.writeFileSync(path.join(d, 'a.mtl'), 'newmtl red\nKd 1 0 0\n'); fs.writeFileSync(path.join(d, 'a.obj'), 'v 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 0\nusemtl red\nf 1 2 3 4\n'); const b = objToGlb(path.join(d, 'a.obj')), i = readGlb(b); assert.equal(i.triangles, 2); assert.deepEqual(i.size, [2, 1, 0]); assert.match(b.toString('latin1'), /"baseColorFactor":\[1,0,0,1\]/) })
test('重做时能指定抽屉里的东西跟着哪个部件走，跟着别的开关转的动作也保留', () => {
  const r = root(), db = load(r), part = (n) => [{ shape: 'box', size: [0.3, 0.05, 0.2], color: '#3b7cc4', name: n }]; replaceObject(db, 'at-home', 'scarf', { parts: part('a'), on: 'dresser', part: 'd' }); replaceObject(db, 'at-home', 'vinyl-record', { parts: [{ shape: 'cyl', size: [0.29, 0.01, 0.29], color: '#222222', name: 'r' }], moves: [{ part: 'r', spin: [0, 3, 0], with: 'record player' }] })
  const o = load(r).scenes['at-home'].objects; assert.deepEqual([o.scarf.home.on, o.scarf.home.part], ['dresser', 'd']); assert.equal(o['vinyl-record'].moves[0].with, 'record player'); assert.deepEqual(check(load(r)), [])
})

test('玄关的门把手、门锁和猫眼都是独立单词，并挂在同一扇可旋转门板上', () => {
  const { objects, items } = load().scenes['at-home']
  const door = objects.door
  const leaf = door.action.move.find(m => m.rot?.[1] && door.parts.some(p => p.name === m.part))
  assert.ok(leaf)
  for (const id of ['door-handle', 'door-lock', 'peephole']) {
    assert.ok(items.some(it => it.object === id))
    const { home, word } = objects[id]
    assert.ok(word)
    assert.equal(home.on, 'door')
    assert.equal(home.part, leaf.part)
  }
})
