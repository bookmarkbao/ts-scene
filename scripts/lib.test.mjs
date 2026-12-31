import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { ROOT, addWords, bounds, check, copyScene, editItem, findObject, load, relayout, removeScene, saveObject, sceneDir, toId } from './lib.mjs'
import { catalog, packScene } from './pack.mjs'

// 在临时副本里测，不碰真实内容
function copy() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-test-')); for (const p of ['content', 'public']) fs.cpSync(path.join(ROOT, p), path.join(d, p), { recursive: true }); return load(d) }
const empty = (db) => { db.scenes.kitchen.items = db.scenes.kitchen.items.filter((i) => i.pin); return db }

test('真实内容通过校验', () => assert.deepEqual(check(load()), []))
test('座椅可以省略俯仰角，指定时必须在可转头范围内', () => {
  const db = load(), action = db.scenes['at-home'].objects.chair.action
  delete action.pitch
  assert.deepEqual(check(db), [])
  action.pitch = -0.73
  assert.deepEqual(check(db), [])
  for (const value of [-1.4, 1.4, '0']) {
    action.pitch = value
    assert.match(check(db).join('\n'), /pitch/)
  }
})
test('单词转成文件名', () => { assert.equal(toId(' The Coffee Machine '), 'coffee-machine'); assert.equal(toId("doctor's bag"), 'doctors-bag') })
test('可以用中文、别名和冠词找到物件', () => { const db = copy(); assert.equal(findObject(db.library, '苹果'), 'apple'); assert.equal(findObject(db.library, 'cup'), 'mug'); assert.equal(findObject(db.library, 'the kettle'), 'kettle') })
test('有模型的单词放进场景并写盘，且不重叠', () => {
  const db = empty(copy()), r = addWords(db, ['kettle', 'apple', 'clock', 'plant'], 'kitchen')
  assert.deepEqual(r.placed.map((p) => p.on), ['counter', 'table', 'wall', 'floor']); assert.deepEqual(check(db), [])
  assert.ok(load(db.root).scenes.kitchen.items.some((i) => i.object === 'apple'))
})
test('重复加只提示，不会多出一件', () => { const db = copy(), n = db.scenes.kitchen.items.length; assert.equal(addWords(db, ['apple'], 'kitchen').exists.length, 1); assert.equal(db.scenes.kitchen.items.length, n) })
test('没有模型的单词进待做清单，做好后自动移出', () => {
  const db = copy(); assert.deepEqual(addWords(db, ['spaceship', 'spaceship'], 'kitchen').missing, ['spaceship', 'spaceship']); assert.equal(db.todo.filter((t) => t.word === 'spaceship').length, 1)
  db.library.spaceship = { ...db.library.apple, word: 'spaceship', zh: '飞船' }; assert.equal(addWords(db, ['spaceship'], 'kitchen').placed.length, 1); assert.ok(!db.todo.some((t) => t.word === 'spaceship'))
})
test('不指定场景时按物件自己的场景放', () => { const db = copy(); db.scenes.cafe.items = db.scenes.cafe.items.filter((i) => i.object !== 'cake'); assert.equal(addWords(db, ['cake']).placed[0].scene, 'cafe') })
test('桌面摆满后明确说放不下', () => {
  const db = empty(copy()); for (let i = 0; i < 60; i++) db.library[`box${i}`] = { ...db.library.cake, word: `box${i}`, place: { on: ['table'] } }
  const r = addWords(db, Array.from({ length: 60 }, (_, i) => `box${i}`), 'kitchen'); assert.ok(r.placed.length > 3); assert.ok(r.failed.length > 0); assert.match(r.failed[0].why, /没有放得下的空位/)
})
test('墙上的东西不会被家具挡住，地上的东西正面朝外', () => {
  const db = copy(), low = { ...db.library.clock, word: 'low thing', zh: '矮处的东西', place: { on: ['wall'], height: 0.45 } }, tall = { ...db.library.plant, word: 'tall thing', zh: '高个子', parts: [{ shape: 'box', size: [0.4, 1.6, 0.3], color: '#cc5544' }] }; Object.assign(db.library, { 'low-thing': low, 'tall-thing': tall })
  addWords(db, ['low thing', 'tall thing'], 'cafe'); const at = (id) => db.scenes.cafe.items.find((i) => i.object === id), c = at('counter'), l = at('low-thing'), half = bounds(db.library.counter).max[0]; assert.ok(l.ry === 90 || Math.abs(l.at[0] - c.at[0]) > half); assert.equal(at('tall-thing').ry, 0)
})
test('重新摆放保留全部物件', () => { const db = copy(), n = db.scenes.cafe.items.length; assert.deepEqual(relayout(db, 'cafe').lost, []); assert.equal(db.scenes.cafe.items.length, n) })
test('写错的物件会被指出来', () => { const db = copy(); db.library.bad = { word: 'bad', parts: [{ shape: 'blob', size: [1, 1, 1] }] }; const e = check(db).join('\n'); assert.match(e, /缺少 zh/); assert.match(e, /shape 只能是/); assert.match(e, /缺少例句/) })
test('旋转后的尺寸算得对', () => { const b = bounds({ parts: [{ shape: 'box', size: [1, 0.2, 0.2], at: [0, 0, 0], rot: [0, 90, 0] }] }); assert.deepEqual([b.max[0], b.max[2]], [0.1, 0.5]) })

/* ---------- 场景互相独立 ---------- */
test('复制的场景有自己的模型和图片，改它不影响原来的，删掉也不影响', () => {
  const db = copy(), id = copyScene(db, 'cafe'), mug = { ...db.scenes[id].objects.mug, zh: '改过的杯子' }; saveObject(sceneDir(db.root, id), 'mug', mug)
  let now = load(db.root); assert.equal(now.scenes[id].objects.mug.zh, '改过的杯子'); assert.equal(now.scenes.cafe.objects.mug.zh, '马克杯'); assert.equal(now.library.mug.zh, '马克杯'); assert.ok(fs.existsSync(path.join(sceneDir(db.root, id), 'images/menu.svg')))
  removeScene(now, id); now = load(db.root); assert.ok(!now.scenes[id]); assert.deepEqual(check(now), [])
})
test('加单词时从物件库复制一份进场景；每个场景的数据包只有自己的东西', () => {
  const db = copy(); addWords(db, ['toaster'], 'cafe'); assert.ok(fs.existsSync(path.join(sceneDir(db.root, 'cafe'), 'objects/toaster.json')))
  const p = JSON.parse(packScene(db.root, 'cafe').json); assert.ok(p.objects.toaster); assert.ok(!p.objects.fridge); assert.equal(packScene(db.root, 'cafe').bin, null); assert.ok(!('items' in catalog(db.root).cafe))
})
test('At Home：删冰箱会带走里面的东西，再加回到原处', () => {
  const db = copy(), s = db.scenes['at-home'], at = s.items.find((i) => i.object === 'fridge').at, gone = editItem(db, 'at-home', { object: 'fridge' }, 'remove').map((i) => i.object); assert.ok(gone.includes('milk') && gone.includes('eggs') && !gone.includes('sofa'))
  addWords(db, ['fridge', 'milk'], 'at-home'); assert.deepEqual(s.items.find((i) => i.object === 'fridge').at, at); assert.ok(s.items.some((i) => i.object === 'milk')); assert.throws(() => editItem(db, 'at-home', { object: 'wall' }, 'remove'), /不能动/); assert.deepEqual(check(load(db.root)), [])
})
test('At Home：新单词能放到桌上、地上和墙上，都在屋里', () => {
  const db = copy(); db.library.poster = { ...db.library.clock, word: 'poster', zh: '海报' }; saveObject(path.join(db.root, 'content/library'), 'poster', db.library.poster)
  const r = addWords(db, ['cutting board', 'waiter', 'poster', 'charging cable'], 'at-home'); assert.deepEqual(r.failed, []); assert.deepEqual(r.placed.map((p) => p.word), ['waiter', 'poster', 'charging cable']); assert.deepEqual(check(load(db.root)), [])
})

/* ---------- 任务 ---------- */
test('任务跟着场景走：打进数据包，复制场景时一起带走，删掉物件不会报错', () => {
  const db = copy(); assert.equal(JSON.parse(packScene(db.root, 'at-home').json).missions.length, 29); assert.equal(JSON.parse(packScene(db.root, 'cafe').json).missions, undefined)
  const id = copyScene(db, 'at-home'); editItem(db, id, { object: 'fridge' }, 'remove'); assert.equal(JSON.parse(packScene(db.root, id).json).missions.length, 29); assert.deepEqual(check(load(db.root)), [])
})
test('写错的任务会被指出来', () => {
  const db = copy(), s = { say: 'x', zh: 'x', done: 'x', doneZh: 'x' }; fs.writeFileSync(path.join(sceneDir(db.root, 'cafe'), 'missions.json'), JSON.stringify([{ id: 'a', title: 'A', zh: '甲', steps: [{ word: 'rocket', ...s }, { word: 'table', do: 'on', ...s }, { word: 'mug', do: 'off', ...s }] }])); const e = check(load(db.root)).join('\n')
  assert.match(e, /没有「rocket」/); assert.match(e, /「table」不能做动作/); assert.match(e, /「mug」不能关/)
})
