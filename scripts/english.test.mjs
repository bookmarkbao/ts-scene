import assert from 'node:assert/strict'
import test from 'node:test'
import { alike, already, judge, nearest, phrase, plural, sound, thisIs, understand, whereIs } from '../src/english.ts'
import { load, ROOT } from './lib.mjs'

const home = load(ROOT).scenes['at-home'], seen = new Set(), things = []
for (const i of home.items) { const d = home.objects[i.object]; if (!d || d.fixed || i.hidden || seen.has(d.word)) continue; seen.add(d.word); things.push({ word: d.word, aliases: d.aliases, type: d.action?.type, label: d.action?.label }) }
const rooms = home.rooms.map((r) => r.title), at = (w) => things.findIndex((t) => t.word === w)
const ask = (s, it) => { const r = understand(s, things, rooms, it ? at(it) : -1); return [r.do, r.i !== undefined ? things[r.i].word : r.room !== undefined ? rooms[r.room] : '', r.want ?? ''].filter(Boolean).join(' ') }

test('开、关、拿、坐、找、去', () => {
  for (const [s, want] of Object.entries({
    'Open the fridge.': 'act fridge on', 'Close the fridge, please.': 'act fridge off', 'Can you open the door?': 'act door on', 'shut the window': 'act window off', 'Turn on the lamp': 'act lamp on', 'turn the lamp off': 'act lamp off', 'Switch off the television!': 'act television off',
    'Pick up the watering can.': 'act watering can on', 'pick the book up': 'act book on', 'Take the milk.': 'act milk on', 'Put the book back.': 'act book off', 'Put down the book': 'act book off', 'Sit on the sofa': 'act sofa on', 'Please sit down on the sofa.': 'act sofa on',
    'Where is the sofa?': 'find sofa', "Where's the kettle?": 'find kettle', 'Where are the keys?': 'find keys', 'Look at the clock': 'find clock', 'Go to the kitchen.': 'go Kitchen', "Let's go to the bathroom": 'go Bathroom', 'go to the bedroom': 'go Bedroom 1', 'Go to bedroom 2': 'go Bedroom 2', kitchen: 'go Kitchen', 'Go to the sofa': 'find sofa',
    'Roll the die.': 'act die on', 'Make the bed': 'act blanket on', 'Light the candle': 'act candle on', 'Blow out the candle': 'act candle off', 'Smell the basil.': 'act basil on', 'Play the guitar': 'act guitar on', 'lift the lid': 'act toilet on',
    sofa: 'name sofa', 'The lemon!': 'name lemon', "It's a razor.": 'name razor', 'I like the pineapple very much': 'name pineapple', 'What is this?': 'what', 'Stand up.': 'stand', 'Put it back': 'drop', Hello: 'hello', 'Thank you!': 'thanks', 'What can I say?': 'help',
  })) assert.equal(ask(s), want, s)
})
test('「它」指打开的那张词卡；没有就听不懂', () => { assert.equal(ask('Open it.', 'fridge'), 'act fridge on'); assert.equal(ask('turn it off', 'lamp'), 'act lamp off'); assert.equal(ask('open it'), 'lost') })
test('动作用错了要指出来，不照做', () => { assert.equal(ask('Open the sofa'), 'wrong sofa'); assert.equal(ask('Turn on the fridge'), 'wrong fridge'); assert.equal(ask('Sit on the lamp'), 'wrong lamp') })
test('识别写岔了的也听得懂：都是真识别出来的', () => {
  for (const [s, want] of Object.entries({ 'Pick up the cop.': 'act cap on', 'Where is the code rack?': 'find coat rack', 'Where is the foodstool?': 'find footstool', 'Where is the planned?': 'find plant', 'Where is the hangar?': 'find hanger', 'Where is the wodge?': 'find watch', 'Where is the apple jews?': 'find apple juice', 'Clothes the door.': 'act door off', 'Close pins.': 'name clothespins', 'Trey': 'name tray' })) assert.equal(ask(s), want, s)
})
test('不相干的话不乱动', () => { for (const s of ['', '...', 'The weather is lovely today', 'I went to school yesterday', '你好', 'xyzzy', 'asdf qwer', 'elephant', 'dinosaur']) assert.equal(ask(s), 'lost', s) })
test('每件东西：自己的说法、在哪儿，都听得懂', () => {
  for (const k of things) { assert.equal(ask(`Where is the ${k.word}?`), `find ${k.word}`); for (const on of [false, true]) { const s = phrase(k, on); if (!s || s === 'Stand up') continue; const r = understand(s, things, rooms); assert.equal(r.do, 'act', s); assert.equal(r.want, on ? 'off' : 'on', s); assert.equal(phrase(things[r.i], on), s) } }
})
test('读音', () => {
  assert.ok(alike(sound('tray'), sound('trey')) > 0.8); assert.ok(alike(sound('coat rack'), sound('code rack')) > 0.85); assert.ok(alike(sound('sofa'), sound('kettle')) < 0.5)
  assert.equal(nearest('lamp', ['limp', 'lamp']), 1); assert.equal(nearest('', ['a']), -1); assert.equal(alike('', ''), 0)
})
test('回答说得通', () => {
  assert.equal(whereIs('sofa', 'Living room'), 'The sofa is in the living room.'); assert.equal(whereIs('keys', 'Entrance'), 'The keys are at the entrance.'); assert.equal(whereIs('milk', 'Kitchen', 'fridge'), 'The milk is in the fridge.'); assert.equal(whereIs('bed', 'Bedroom 1'), 'The bed is in Bedroom 1.'); assert.equal(whereIs('basil', 'Balcony'), 'The basil is on the balcony.')
  assert.equal(thisIs('glasses'), 'These are the glasses.'); assert.deepEqual(['glass', 'glasses', 'jeans', 'sofa'].map(plural), [false, true, true, false]); assert.equal(already('fridge', { word: 'fridge', type: 'open' }, 'off'), 'The fridge is already closed.'); assert.equal(already('lamp', { word: 'lamp', type: 'toggle' }, 'on'), 'The lamp is already on.')
})
test('跟读：念对的都算对，漏掉的、念错的标出来', () => {
  const miss = (h, t) => judge(h, t).filter((x) => !x.ok).map((x) => x.text)
  assert.deepEqual(miss('The coat is on the coat rack.', 'The coat is on the coat rack.'), []); assert.deepEqual(miss('the code is on the coatrack', 'The coat is on the coat rack.'), []); assert.deepEqual(miss('I sit on the', 'I sit on the sofa.'), ['sofa.']); assert.deepEqual(miss('I drink every morning', 'I drink coffee every morning.'), ['coffee'])
  assert.equal(miss('', 'I sit on the sofa.').length, 5); assert.equal(miss('hello world', 'The milk is in the fridge.').length, 6)
})
