import assert from 'node:assert/strict'
import test from 'node:test'
import { commandOf, helpHtml, padKey } from '../src/keys.ts'

const e = (code, more = {}) => ({ code, key: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more })
test('学习循环的键', () => {
  assert.deepEqual(['Space', 'KeyE', 'KeyI', 'KeyF', 'KeyH', 'Enter', 'ArrowRight', 'ArrowLeft'].map((c) => commandOf(e(c))), ['hear', 'example', 'detail', 'act', 'hint', 'next', 'next', 'prev'])
  assert.equal(commandOf(e('Slash')), 'book'); assert.equal(commandOf(e('Slash', { shiftKey: true })), 'help')
})
test('不抢浏览器的组合键、输入法和长按', () => { for (const k of ['metaKey', 'ctrlKey', 'altKey', 'repeat', 'isComposing']) assert.equal(commandOf(e('KeyF', { [k]: true })), null, k) })
test('走动用的键都空着', () => {
  for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ArrowUp', 'ArrowDown']) assert.equal(commandOf(e(c)), null, c)
  for (const c of ['ArrowLeft', 'ArrowRight']) assert.equal(commandOf(e(c), true), null, c)
  assert.equal(commandOf(e('Enter'), true), 'next')
})
test('小课堂的数字键盘', () => { assert.deepEqual(['7', '+', '-', '*', '/', '=', 'Backspace', 'q'].map(padKey), ['7', '+', '−', '×', '÷', '=', 'C', null]) })
test('说明里没有漏掉的键', () => { for (const k of ['空格', 'E', 'I', 'F', 'H', '回车', '←', '→', '1', '2', '3', '4', 'R', '/', 'V', 'Esc', '?']) assert.ok(helpHtml().includes(`>${k}</kbd>`), k) })
