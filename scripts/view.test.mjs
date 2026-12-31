import assert from 'node:assert/strict'
import test from 'node:test'
import { choose, looks, pitchOf } from '../src/view.ts'

const side = (l, front) => Math.abs(((l.yaw - front) % 360 + 540) % 360 - 180)
test('没有遮挡就在正前方看，不管镜头原来在哪', () => { for (const front of [0, 90, 180, -90]) for (const now of [0, 77, -170]) { const b = choose(looks(front, now, 20), () => 1); assert.equal(side(b.look, front), 0); assert.equal(b.look.near, 1); assert.equal(b.tries, 1) } })
test('正面被挡住时偏得尽量少', () => { const b = choose(looks(180, 0, 20), (l) => side(l, 180) < 30 && l.pitch < 60 && l.near > .6 ? 0 : 1); assert.ok(side(b.look, 180) <= 36); assert.equal(b.seen, 1) })
test('两侧一样好时，挑离现在近的那一侧', () => { const b = choose(looks(0, 80, 20), (l) => side(l, 0) >= 60 ? 1 : 0); assert.equal(b.look.yaw, 60) })
test('只剩窄边的角度让一让', () => { const b = choose(looks(0, 90, 8, [.29, .8, .06]), (l) => side(l, 0) >= 60 ? .8 : 0); assert.equal(b.look.yaw, 60); assert.ok(side(choose(looks(0, 0, 20, [.03, .25, .2]), () => 1).look, 0) > 0) })
test('到处都挡住也给一个角度', () => assert.ok(choose(looks(null, 10, 20), () => 0).look))
test('平放的从上面看，挂墙上的平视', () => { assert.equal(pitchOf([.3, .02, .2], .8), 55); assert.equal(pitchOf([.4, .4, .05], 1.6), 8); assert.equal(pitchOf([2, .8, .9], 0), 20) })
