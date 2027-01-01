import assert from 'node:assert/strict'
import test from 'node:test'
import { asVoiceKey, commandOf, helpHtml, isVoiceKey, padKey, usedFor } from '../src/keys.ts'

const e = (code, more = {}) => ({ code, key: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more })
test('学习循环的键', () => {
  assert.deepEqual(['Space', 'KeyE', 'KeyI', 'KeyF', 'KeyH', 'Enter', 'ArrowRight', 'ArrowLeft'].map((c) => commandOf(e(c))), ['hear', 'example', 'detail', 'act', 'hint', 'next', 'next', 'prev'])
  assert.equal(commandOf(e('Slash')), 'book'); assert.equal(commandOf(e('Slash', { shiftKey: true })), 'help')
})
test('搭房间：换搭法是 M，帮我放是回车，提示是 H', () => { assert.deepEqual(['KeyM', 'Enter', 'KeyH'].map((c) => commandOf(e(c))), ['ways', 'next', 'hint']); assert.ok(helpHtml().includes('>M</kbd>')); assert.equal(usedFor('M'), '换搭法和难度') })
test('不抢浏览器的组合键、输入法和长按', () => { for (const k of ['metaKey', 'ctrlKey', 'altKey', 'repeat', 'isComposing']) assert.equal(commandOf(e('KeyF', { [k]: true })), null, k) })
test('走动用的键都空着', () => {
  for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ArrowUp', 'ArrowDown']) assert.equal(commandOf(e(c)), null, c)
  for (const c of ['ArrowLeft', 'ArrowRight']) assert.equal(commandOf(e(c), true), null, c)
  assert.equal(commandOf(e('Enter'), true), 'next')
})
test('小课堂的数字键盘', () => { assert.deepEqual(['7', '+', '-', '*', '/', '=', 'Backspace', 'q'].map(padKey), ['7', '+', '−', '×', '÷', '=', 'C', null]) })
test('说明里没有漏掉的键', () => { for (const k of ['空格', 'E', 'I', 'F', 'H', '回车', '←', '→', '1', '2', '3', '4', 'R', '/', 'V', 'Z', 'L', 'Esc', '?']) assert.ok(helpHtml().includes(`>${k}</kbd>`), k) })
test('语音输入的键：专注模式里是空格，也可以自己定', () => {
  assert.equal(commandOf(e('Digit4')), 'talk'); assert.equal(isVoiceKey(e('Space'), false, null), false); assert.equal(isVoiceKey(e('Space'), true, null), true); assert.equal(isVoiceKey(e('Space', { repeat: true }), true, null), false)
  const q = asVoiceKey(e('KeyQ', { key: 'q' })); assert.deepEqual(q, { code: 'KeyQ', name: 'Q' }); assert.equal(isVoiceKey(e('KeyQ'), false, q), true); assert.equal(isVoiceKey(e('KeyQ', { metaKey: true }), false, q), false)
  assert.deepEqual(asVoiceKey(e('Space', { key: ' ' })), { code: 'Space', name: '空格' }); assert.equal(usedFor('空格'), '再听一遍'); assert.equal(usedFor('Q'), '')
  for (const c of ['KeyW', 'KeyD', 'ArrowUp', 'Enter', 'Escape', 'Tab', 'F5']) assert.equal(asVoiceKey(e(c)), '', c); assert.equal(asVoiceKey(e('ShiftLeft', { shiftKey: true })), null)
})
