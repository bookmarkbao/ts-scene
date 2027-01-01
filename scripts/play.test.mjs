import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { understand } from '../src/english.ts'
import { addLine, answerOf, askAbout, aThing, buildOrder, checkOrder, clue, GAMES, groups, ideas, itIs, LEVELS, makeAsks, makeOrders, MENU, mentions, more, parseAdd, rate, reach, readRight, untie, within, yesNo } from '../src/play-rules.ts'
import { load, readMissions, ROOT } from './lib.mjs'
import { sceneLines } from './pack.mjs'
import { sfxList, sound } from './sfx.mjs'

/** 每次一样的随机数 */
const dice = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647
const room = [
  { word: 'bed', type: 'sit', n: 1 }, { word: 'pillow', base: 'bed', n: 1, type: 'do' }, { word: 'desk', n: 1 }, { word: 'phone', base: 'desk', n: 1, type: 'pick' }, { word: 'computer', base: 'desk', n: 1, type: 'toggle', label: ['Turn on', 'Turn off'] },
  { word: 'chair', n: 4 }, { word: 'wardrobe', type: 'open', n: 1, label: ['Open', 'Close'] }, { word: 'shirt', base: 'wardrobe', inside: true, n: 1, type: 'pick', shut: true }, { word: 'socks', base: 'dresser', inside: true, n: 1, type: 'pick' },
]
const one = (w) => room.find((x) => x.word === w)

test('三个阶段都有玩法，玩法都有名字', () => { assert.equal(LEVELS.length, 3); for (const [l] of LEVELS) { assert.ok(MENU[l].length >= 3); for (const [g, n] of MENU[l]) { assert.ok(GAMES[g]); assert.ok(g === 'build' ? n === 0 : n >= 5 && n <= 10) } } })
test('英语说得对：冠词、复数、在里面还是在上面', () => {
  assert.deepEqual(['bed', 'iron', 'milk', 'apple juice', 'socks', 'utensil holder', 'umbrella', 'bell pepper', 'sheets of paper'].map(aThing), ['a bed', 'an iron', 'milk', 'apple juice', 'socks', 'a utensil holder', 'an umbrella', 'a bell pepper', 'sheets of paper'])
  assert.equal(itIs('socks'), "They're socks."); assert.deepEqual(['chair', 'shelf', 'box', 'knife', 'cherry', 'tray'].map(more), ['chairs', 'shelves', 'boxes', 'knives', 'cherries', 'trays'])
  assert.deepEqual(['fruit bowl', 'table', 'TV stand', 'nightstand', 'umbrella stand', 'bed'].map((b) => within(b)), ['in', 'on', 'on', 'on', 'in', 'on']); assert.equal(within('nightstand', true), 'in')
})
test('加东西怎么说都行，听错一点也行', () => {
  const words = ['bed', 'pillow', 'desk lamp', 'office chair', 'rug'].map((w) => [w]), at = (s) => { const r = parseAdd(s, words); return [r.i < 0 ? '' : words[r.i][0], r.verb] }
  for (const [s, w, v] of [['Add the bed.', 'bed', true], ['add bed', 'bed', true], ['bed', 'bed', false], ['Put the pillow on the bed.', 'pillow', true], ['at the bed', 'bed', true], ['and the pillow', 'pillow', true], ['Can you add a desk lamp, please?', 'desk lamp', true], ["Let's add the office chair", 'office chair', true], ['I want the rug', 'rug', false], ['add the pilot', 'pillow', true], ['the bad', 'bed', false]]) assert.deepEqual(at(s), [w, v], s)
  for (const s of ['', 'hello', 'add the elephant', 'I do not know']) assert.equal(at(s)[0], '', s)
})
test('问答：答案只有一个，选项不重样，说短的说长的都听得懂', () => {
  const where = askAbout('where', one('pillow'), room, '', dice()); assert.equal(where.en, 'Where is the pillow?'); assert.equal(where.options[where.right], 'It is on the bed.'); assert.equal(new Set(where.options).size, 3)
  for (const s of ["It's on the bed.", 'on the bed', 'bed', 'the bat']) assert.equal(answerOf(where, s), where.right, s); assert.equal(answerOf(where, 'I have no idea'), -1)
  const many = askAbout('many', one('chair'), room, 'in the bedroom', dice()); assert.equal(many.en, 'How many chairs are there in the bedroom?'); assert.equal(many.options[many.right], 'There are four chairs.'); for (const s of ['four', 'for', '4', 'There are four chairs']) assert.equal(answerOf(many, s), many.right, s)
  const open = askAbout('open', one('wardrobe'), room); assert.equal(open.en, 'Is the wardrobe open?'); assert.equal(open.right, 1); assert.equal(answerOf(open, "No, it isn't."), 1); assert.equal(answerOf(open, 'it is not'), 1); assert.equal(answerOf(open, 'yes it is'), 0); assert.equal(yesNo('maybe'), -1)
  assert.equal(askAbout('many', one('bed'), room), null); assert.equal(askAbout('where', one('desk'), room), null); assert.equal(askAbout('what', one('socks'), room, '', dice()).en, 'What are these?')
  for (let s = 1; s < 30; s++) { const l = makeAsks(room, 6, '', dice(s)); assert.ok(l.length >= 5); assert.equal(new Set(l.map((a) => a.word)).size, l.length); assert.ok(l.some((a) => a.kind !== 'what')); for (const a of l) { assert.ok(a.options[a.right]); assert.equal(answerOf(a, a.options[a.right]), a.right, a.options[a.right]); assert.ok(!(one(a.word).shut && a.kind !== 'where')) } }
})
test('线索只对得上一件，对不上就直接说名字', () => { assert.equal(clue(one('phone'), room), 'It is on the desk. It starts with the letter P.'); assert.equal(clue(one('socks'), room), 'They are in the dresser. They start with the letter S.'); assert.equal(clue({ word: 'pen', base: 'desk', n: 1 }, room), 'Find the pen.'); assert.match(clue(one('wardrobe'), room), /You can open it/) })
test('下指令：标准答案自己听得懂，动作错了看得出来', () => {
  const words = room.map((f) => f.word), known = room.map((f) => ({ word: f.word, type: f.type, label: f.label })), hear = (s) => understand(s, known, [])
  for (let s = 1; s < 20; s++) for (const o of makeOrders(room, 6, dice(s))) assert.equal(checkOrder(o, hear(o.en), words), 'right', o.en)
  const o = { word: 'wardrobe', ask: 'open', want: 'on', en: 'Open the wardrobe.' }; assert.equal(checkOrder(o, hear('close the wardrobe'), words), 'word'); assert.equal(checkOrder(o, hear('open the sofa'), words), 'no'); assert.equal(checkOrder(o, hear('wardrobe'), words), 'word')
})
test('搭房间：每一种都排到，底下的先来、大的先来，窗户不收', () => {
  const all = [{ word: 'window', base: -1, size: 3, keep: true }, { word: 'bed', base: -1, size: 2.5 }, { word: 'pillow', base: 1, size: 0.5 }, { word: 'desk', base: -1, size: 1.8 }, { word: 'phone', base: 3, size: 0.2 }, { word: 'rug', base: -1, size: 2 }, { word: 'tray', base: 3, size: 0.4 }, { word: 'cup', base: 6, size: 0.1 }, { word: 'vase', base: 0, size: 0.3 }, { word: 'a', base: 10, size: 1 }, { word: 'b', base: 9, size: 1 }]
  const l = buildOrder(all); assert.deepEqual(l.map((i) => all[i].word), ['bed', 'rug', 'desk', 'pillow', 'tray', 'phone', 'cup', 'vase', 'a', 'b'])
  for (const [n, i] of l.entries()) { const b = all[i].base; if (b >= 0 && !all[b].keep && all[i].size < 1) assert.ok(l.indexOf(b) < n, all[i].word) }
  assert.deepEqual(groups(l).map((g) => g.length), [6, 4]); assert.deepEqual(groups(l, 99), [l]); assert.deepEqual(groups([]), [])
  // 毛巾挂在毛巾架上、毛巾架又算在毛巾上：不能互相等；自己垫自己、三个绕一圈也一样
  for (const bases of [[1, 0], [0], [1, 2, 0], [1, 2, 1], [-1, 0, 1, 4, 3], [5, 0, 1, 2, 3, 4]]) { const free = untie(bases); for (let i = 0; i < free.length; i++) { let n = 0; for (let k = i; free[k] >= 0; k = free[k]) assert.ok(++n <= free.length, `${bases} 绕圈了`) } }
  assert.deepEqual(untie([-1, 0, 1, 1]), [-1, 0, 1, 1]); assert.equal(untie([1, 0]).filter((b) => b < 0).length, 1)
  // 再小的也碰得到，再大的也不能满屏幕都算
  assert.deepEqual([5, 200, 2000].map(reach), [58, 90, 140])
  assert.equal(addLine('teen', 'pillow', 'bed'), 'Add the pillow.'); assert.equal(addLine('adult', 'pillow', 'bed'), 'Put the pillow on the bed.'); assert.equal(addLine('adult', 'bed'), 'Add the bed.')
})
test('读一读：念对了才算，整句里有也算，错过两次放宽一点', () => {
  for (const s of ['Towel.', 'the towel', 'Add the towel', 'This is a towel.', 'towels']) assert.ok(readRight(s, ['towel']), s)
  for (const s of ['', 'elephant', 'bathtub', 'hello there', 'table']) for (const n of [0, 5]) assert.ok(!readRight(s, ['towel holder']), s)
  assert.ok(readRight('telly', ['television', 'telly'])); assert.ok(!readRight('bathtub', ['cabinet'], 9))
})
test('几颗星；听没听到这个词', () => { assert.deepEqual([rate(0, 6), rate(2, 6), rate(4, 6)], [3, 2, 1]); assert.equal(mentions('it is on the coat rack', 'coat rack'), 1); assert.ok(mentions('the code rack', 'coat rack') > 0.72); assert.ok(mentions('the sofa', 'kettle') < 0.6) })
test('自带的练习主题：词都在场景里，三个阶段都有', () => {
  for (const [id, s] of Object.entries(load(ROOT).scenes)) {
    const words = new Set(s.items.filter((i) => !i.hidden).map((i) => s.objects[i.object]).filter((o) => o && !o.fixed).map((o) => o.word)), ids = new Set()
    assert.ok(s.plays?.length >= 3, id); for (const [l] of LEVELS) assert.ok(s.plays.some((p) => p.level === l), `${id} 没有 ${l} 的主题`)
    for (const p of s.plays) { assert.ok(!ids.has(p.id), p.id); ids.add(p.id); assert.ok(GAMES[p.game] && p.game !== 'build'); for (const w of p.words) assert.ok(words.has(w), `${id}/${p.id}：没有 ${w}`); for (const a of p.asks ?? []) assert.ok(p.words.includes(a.word), `${id}/${p.id}：谜语答案 ${a.word} 不在 words 里`) }
  }
  assert.ok(readMissions(ROOT, 'at-home').length)
})
test('会念的句子都列给配音页', () => {
  const { lines } = sceneLines(ROOT), has = (en) => lines.some((l) => l.en === en); for (const en of ['Add the bed.', "It's a bed.", 'Where is the bed?', 'Keep going!', 'Tap and listen.']) assert.ok(has(en), en)
  for (const id of ['at-home', 'cafe']) for (const p of load(ROOT).scenes[id].plays) for (const a of p.asks ?? []) assert.ok(lines.find((l) => l.en === a.en)?.zh, a.en)
})
test('音效文件：只认那几个名字，没有就是空的', () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-sfx-')); assert.deepEqual(sfxList(r), {}); fs.mkdirSync(path.join(r, '.models/sfx'), { recursive: true }); for (const n of ['right', 'other']) fs.writeFileSync(path.join(r, `.models/sfx/${n}.mp3`), 'x')
  assert.deepEqual(Object.keys(sfxList(r)), ['right']); assert.equal(sound(r, '../../secret'), null); assert.equal(sound(r, 'right').length, 1)
})
test('推荐的主题跟着房间走，不重样', () => { for (const l of LEVELS) { const x = ideas(l[0], '卧室', [{ zh: '泡茶' }], [{ zh: '点单' }]); assert.ok(x.length >= 3 && x.some((s) => s.includes('卧室'))); assert.equal(new Set(x).size, x.length) } })
