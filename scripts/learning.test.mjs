import assert from 'node:assert/strict'
import test from 'node:test'
import { distinct, Round, sample, shuffle, wid } from '../src/learning.ts'

const thing = word => ({ def: { word } })
const [cup, chair, soap, broom, lamp, bed] = ['cup', 'chair', 'soap', 'broom', 'lamp', 'bed'].map(thing)
const items = [cup, chair, soap, broom, lamp, bed, thing('Chair')]

test('按词去重，同名物件不重复出题，少于五个词也可以练习', () => {
  assert.deepEqual(distinct(items), items.slice(0, 6))
  assert.deepEqual(sample([chair, chair], new Set(), new Set(), true), [chair])
  assert.equal(wid(thing('Coffee table')), 'coffee-table')
})

test('跟学优先新词，听音优先待复习，其次是看过的词', () => {
  const seen = new Set(['bed', 'lamp']), review = new Set(['bed'])
  const study = sample(items, seen, review, true)
  assert.equal(study.length, 5)
  assert.ok(study.slice(0, 4).every(t => !seen.has(wid(t))))
  assert.deepEqual(sample(items, seen, review, false).slice(0, 2), [bed, lamp])
})

test('打乱顺序后仍然只考本组，不改变原词序', () => {
  const group = [cup, lamp, soap]
  assert.deepEqual(new Set(shuffle(group)), new Set(group))
  assert.deepEqual(group, [cup, lamp, soap])
})

test('答对后的连续点选不会跳题，场景里同名的另一个物件也算对', () => {
  const round = new Round([chair, cup])
  assert.equal(round.next(), false)
  assert.equal(round.answer(thing('Chair')), true)
  assert.equal(round.answer(cup), undefined)
  assert.equal(round.answer(chair), undefined)
  assert.equal(round.index, 0)
  assert.equal(round.next(), true)
  assert.equal(round.target, cup)
  assert.equal(round.last, true)
  assert.equal(round.answer(cup), true)
  assert.equal(round.next(), false)
  assert.deepEqual(round.retry, [])
})

test('点错或看过提示的词才进入重练，多次点错只记一次', () => {
  const round = new Round([cup, soap, broom])
  assert.equal(round.answer(soap), false)
  assert.equal(round.answer(soap), false)
  round.answer(cup)
  round.next()
  round.answer(soap)
  round.next()
  round.mark()
  round.answer(broom)
  assert.deepEqual(round.retry, [cup, broom])
  assert.deepEqual(new Round(round.retry).retry, [])
})
