// 搭房间：房间先清空（只是不显示），再把东西一件一件放回原来的位置，整个房间都放回去才算完。
// 它不是闯关：没有星星，也不喊 Yes。随时能停，每个房间记着自己搭到哪，下次接着搭。
// 三种搭法，各分简单和进阶：
//   拖一拖：简单的位置会亮；进阶只读单词，听懂了把对的那件拖出来，拿对了位置才亮。
//   点一点：简单的点一下自己飞过去；进阶只读单词，点出对的那件。
//   读一读：东西一件一件自动到中间来，也可以自己点一件。简单的先念一遍，跟着读；进阶只看东西，说出它的名字。读对了自己飞过去，没读对就停在中间接着教。
// 哪一种都能点「帮我放」，不会卡在某一件上。
import type { Thing } from './build'
import { confetti, hideWord, tellWord } from './cheer'
import { cancelHear, finish as heard, hearing, type Heard } from './ear'
import { tidy } from './english.ts'
import { tk, tr } from './i18n.ts'
import { cap, kbd, voiceName } from './keys'
import { distinct, shuffle, wid } from './learning'
import type { By, PlayHost } from './play'
import { addLine, buildOrder, GROUP, groups, parseAdd, reach, READY, readRight, STAY, untie, within } from './play-rules.ts'
import { sfx } from './sfx'
import { silence, speak, speakWord, speakWordThen } from './speak'
import type { Level } from './types'
import { $, closeSheet, esc, icon, sheet, toast } from './ui'

const SAVED = 'ts-scene.rooms', HOW = 'ts-scene.build'
const kept = <T>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? or } catch { return or } }
/** 一种东西，可能有几件（四把椅子）。base 是它放在谁上面 */
interface Block { word: string; list: Thing[]; base: Thing | null; inside: boolean }
interface Run { room: string; level: Level; blocks: Block[]; /** 现在右边摆着的几种 */ shelf: number[]; done: Set<Thing>; hidden: Thing[]; cur: number; miss: number; hinted: boolean; note: string; end: boolean; /** 为了放东西打开的柜子 */ opened: Set<Thing>; /** 读一读走到哪：在念、在听、在认 */ phase: '' | 'tell' | 'hear' | 'think'; /** 连着几次没听到声音 */ mute: number; /** 语音识别没下载，话筒等他自己点 */ deaf: boolean }
type Way = 'drag' | 'tap' | 'say'
const WAYS: [Way, string, string, string, string][] = [
  ['drag', 'hand', tk('拖一拖'), tk('位置会亮，把东西拖过去'), tk('只听单词，拿对了位置才亮')],
  ['tap', 'tap', tk('点一点'), tk('点一下，它自己飞过去'), tk('只听单词，点出对的那件')],
  ['say', 'mic', tk('读一读'), tk('东西到中间来，听一遍跟着读，读对了就飞过去'), tk('东西到中间来，不念单词，说对名字才飞过去')],
]

export function createPuzzle(h: PlayHost, menu: () => void) {
  const saved = kept<Record<string, string[]>>(SAVED, {}), how: { way: Way; hard: boolean; all: boolean } = { way: 'drag', hard: false, all: false, ...kept<object>(HOW, {}) }, card = $('.card'), photos = new Map<string, HTMLCanvasElement>()
  let run: Run | null = null, turn = 0, timer = 0, words = 0, dwell = 0, /** 镜头正对着哪件，空的就是整个房间 */ view = '', drag: { i: number; t: Thing; slot: Thing | null; x: number; y: number } | null = null, press: { i: number; id: number; x: number; y: number; top: number; touch: boolean; roll: boolean; v: number; at: number } | null = null, moved = false, round = 0, /** 读一读时停在中间的那件 */ shown: { i: number; t: Thing } | null = null
  const tray = document.createElement('div'); tray.className = 'tray'; tray.hidden = true; tray.setAttribute('role', 'group'); tray.setAttribute('aria-label', tr('还没放回去的东西')); $('#app').append(tray)
  const after = (ms: number, f: () => void) => { clearTimeout(timer); const me = turn; timer = window.setTimeout(() => { if (me === turn && run) f() }, ms) }
  const keyOf = (room: string) => `${h.scene()}/${room}`, b = (w: string) => `<b lang="en">${esc(w)}</b>`

  /* ---------- 房间里要搭哪些 ---------- */
  const here = (room: string) => h.things().filter((t) => !t.def.far && t.def.show !== 'walk' && (!room || t.item?.room === room))
  /** 窗户、灯的开关这类不收起来 */
  const stays = (t: Thing) => STAY.test(t.def.word) || !!t.def.face && !t.def.home?.on
  const todo = (room: string) => here(room).filter((t) => !stays(t))
  function plan(room: string): Block[] {
    const list = here(room), kinds = distinct(list), rests = h.stage.rests(list), on = (t: Thing) => (t.def.home?.on ? list.find((x) => x.id === t.def.home!.on) : rests.get(t)) ?? null
    const at = (t: Thing | null) => t ? kinds.findIndex((x) => wid(x) === wid(t)) : -1, all = kinds.map((t, i) => { const k = at(on(t)); return { word: t.def.word, base: k === i ? -1 : k, size: h.stage.project(t).size, keep: stays(t) } })
    const free = untie(all.map((x) => x.base)); all.forEach((x, i) => { x.base = free[i] })
    return buildOrder(all).map((i) => { const base = all[i].base >= 0 ? on(kinds[i]) : null; return { word: kinds[i].def.word, list: list.filter((t) => wid(t) === wid(kinds[i]) && !stays(t)), base: base && !stays(base) && wid(base) !== wid(kinds[i]) ? base : null, inside: !!base && (base.def.action?.type === 'open' || !!base.def.holds && within(base.def.word) === 'in') } })
  }
  /** 搭了几种、一共几种，给选玩法的弹层用 */
  function progress(room: string) {
    const n = new Map<string, number>(), have = new Map<string, number>(); for (const t of todo(room)) n.set(wid(t), (n.get(wid(t)) ?? 0) + 1); for (const w of saved[keyOf(room)] ?? []) have.set(w, (have.get(w) ?? 0) + 1)
    return { done: [...n].filter(([w, k]) => (have.get(w) ?? 0) >= k).length, total: n.size, begun: !!saved[keyOf(room)]?.length }
  }
  const left = (x: Block) => x.list.filter((t) => !run!.done.has(t)), full = (x: Block) => !left(x).length
  const ready = (x: Block) => !x.base || !run!.blocks.some((y) => y.list.includes(x.base!) && !full(y))
  const count = () => run!.blocks.filter(full).length, cur = (): Block | undefined => run!.blocks[run!.cur], title = () => { const r = h.rooms().find((x) => x.id === run!.room); return r ? r.zh || r.title : '' }
  const line = (x: Block) => addLine(run!.level, x.word, x.base?.def.word, x.inside)
  function save() { const r = run!; saved[keyOf(r.room)] = [...r.done].map(wid); localStorage.setItem(SAVED, JSON.stringify(saved)) }

  /* ---------- 开始、停下 ---------- */
  function start(level: Level, room = h.area(), fresh = false) {
    close(); const p = progress(room); if (!p.total) return; if (fresh || p.done >= p.total) { delete saved[keyOf(room)]; localStorage.setItem(SAVED, JSON.stringify(saved)) }
    const blocks = plan(room), r: Run = run = { room, level, blocks, shelf: [], done: new Set(), hidden: [], cur: -1, miss: 0, hinted: false, note: '', end: false, opened: new Set(), phase: '', mute: 0, deaf: false }; turn++
    const had = [...saved[keyOf(room)] ?? []]; for (const x of blocks) for (const t of x.list) { const i = had.indexOf(wid(t)); if (i >= 0) { had.splice(i, 1); r.done.add(t) } }
    h.stage.setHighlight(false); h.mark(null); shoot(blocks.filter((x) => !full(x)).slice(0, how.all ? 999 : GROUP)); r.hidden = blocks.flatMap((x) => x.list); h.stage.put(r.hidden.filter((t) => !r.done.has(t)), false)
    $('#app').classList.add('building'); view = ''; look(); render(); sfx('put'); if (level === 'adult' && how.way !== 'say') h.bar(true); after(650, next)
  }
  function look() { const r = h.rooms().find((x) => x.id === run!.room); if (r) h.goRoom(r); else h.overview() }
  /** 收场：东西全部显示，打开的柜子关上 */
  function close() {
    if (!run) return; const r = run; clearTimeout(timer); turn++; letGo(); hush(); shown = null; press = null; h.stage.dropHand(); hideWord(true); h.stage.put(r.hidden, true); for (const t of r.opened) h.stage.setOn(t, false)
    run = null; tray.hidden = true; tray.innerHTML = ''; $('#app').classList.remove('building'); silence(); h.bar(false); h.stage.setHighlight(localStorage.getItem('ts-scene.highlight') !== 'off')
  }
  function stop() { const r = run; if (!r) return; settle(); const n = count(), all = r.blocks.length, end = r.end; close(); h.clear(); if (!end && n) toast(tr('搭到 {0} / {1}，下次接着搭', n, all)) }
  function finish() { const r = run!; r.end = true; r.cur = -1; tray.hidden = true; $('#app').classList.remove('building'); h.stage.want([]); shut(null); h.bar(false); look(); render(); sfx('win'); confetti(); after(900, () => speak(READY)) }

  /* ---------- 轮到哪一件 ---------- */
  function next() {
    const r = run!, rest = r.blocks.map((_, i) => i).filter((i) => !full(r.blocks[i])); if (!rest.length) { finish(); return }
    const todo = r.shelf.filter((i) => !full(r.blocks[i])); if (!todo.length || how.all && todo.length < rest.length) { const group = how.all ? rest : groups(rest)[0]; r.shelf = how.hard ? shuffle(group) : group; todo.splice(0, todo.length, ...group); fill() }
    todo.sort((p, q) => p - q); r.cur = todo.find((i) => ready(r.blocks[i])) ?? todo[0]; r.miss = r.mute = 0; r.hinted = false; r.note = ''; r.phase = ''; aim(); render(); tell()
  }
  const tell = () => { const x = cur(); if (!x || run!.end) return; if (how.way !== 'say') speak(line(x)); else void teach() }
  /** 中间停着的、正在飞的都先了结 */
  const settle = () => { shown = null; h.stage.landNow() }
  const lit = () => !how.hard || run!.hinted
  /** 镜头对着它要去的地方；在柜子里的先把门打开。简单的把位置亮出来 */
  function aim(still = false, land = false) {
    const x = cur()!, t = left(x)[0]; if (!t) return; shut(t); for (let c = h.box(t); c; c = h.box(t)) { run!.opened.add(c); h.stage.setOn(c, true) }
    h.stage.want(lit() ? left(x) : []); if (still) return
    // 读一读：读的时候看整个房间，读对了镜头再跟过去
    if (how.way === 'say' && !land) { if (view) { view = ''; look() } return }
    const see = (f: () => void) => after(900, () => { if (!clear(t) && !drag) f() })
    // 在柜子、冰箱里的：转到打开的那一面，不然被柜门和侧板挡着
    if (x.inside && x.base) { if (view !== x.base.id || !clear(t)) { view = x.base.id; h.focus(x.base); if (lit()) see(() => { view = t.id; h.focus(t) }) } return }
    // 进阶：一直看整个房间，拉近了等于告诉他在哪；看不到才对着底下那件家具
    if (!lit()) { if (view) { view = ''; look() } if (x.base) see(() => { view = x.base!.id; h.focus(x.base!) }); return }
    // 简单：看得清就不动镜头。小东西先看底下那件家具，还看不清才凑近，不然不知道自己在哪
    if (clear(t)) return; view = x.base?.id ?? ''; if (x.base) { h.focus(x.base); see(() => { view = t.id; h.focus(t) }) } else { look(); see(() => { view = t.id; h.focus(t) }) }
  }
  /** 打开过的柜子，下一件不在里面就关上 */
  function shut(t: Thing | null) { for (const c of run!.opened) { let on = t?.def.home?.on, yes = false; for (let n = 0; on && n < 4; n++) { if (on === c.id) yes = true; on = h.stage.things.find((x) => x.id === on)?.def.home?.on } if (!yes) { h.stage.setOn(c, false); run!.opened.delete(c) } } }
  /** 空着的那块画面：不算卡片和右边那列 */
  function room() {
    const s = $('#stage').getBoundingClientRect(), c = card.getBoundingClientRect(), side = c.width < s.width * 0.6, top = Math.max($('.top').getBoundingClientRect().bottom, 60), r = tray.hidden ? s.right : tray.getBoundingClientRect().left
    return { x0: s.left, x1: r, y0: top, y1: (side ? s.bottom : c.top) - 8, left: s.left, top: s.top, /** 卡片在一边时它占的地方 */ card: side ? c : null }
  }
  function clear(t: Thing) { const a = room(), p = h.stage.spotOf(t), x = p.x + a.left, y = p.y + a.top; return h.stage.project(t).visible && !(a.card && x < a.card.right + 20 && y > a.card.top - 40) && x > a.x0 + 24 && x < a.x1 - 12 && y > a.y0 && y < a.y1 && (!lit() || p.size > 30) }

  /* ---------- 放进去 ---------- */
  /** 空着的那块画面中间，东西在这里给人看清楚 */
  function middle() { const a = room(), x = (a.x0 + a.x1) / 2, y = a.y0 + (a.y1 - a.y0) * 0.38, size = Math.min(230, (a.x1 - a.x0) * 0.5, (a.y1 - a.y0) * 0.42); return { x: x - a.left, y: y - a.top, size, left: a.left, top: a.top } }
  function label(t: Thing, m = middle(), ms = 1200) { tellWord(t.def, m.x + m.left, m.y + m.top + m.size * 0.55); clearTimeout(words); if (ms) words = window.setTimeout(() => hideWord(), ms) }
  const drop = (x: Block) => x.inside ? 0.06 : 0.4
  /** 自己飞过去：先到中间读一下单词，再顺着落到原来的位置。helped 是「帮我放」，不算他自己放的 */
  function bring(i: number, by: By, helped = false) {
    const r = run!, x = r.blocks[i]; if (shown?.i === i) return go(by, helped)
    settle(); if (r.end || !x || full(x)) return; if (!ready(x)) return wait(x) // 先让正在飞的落下，可能就是它
    hush(); clearTimeout(timer); r.cur = i; r.note = ''; const t = left(x)[0], el = tray.querySelector<HTMLElement>(`[data-i="${i}"]`)?.getBoundingClientRect(), m = middle()
    aim(); render(); speakWord(t.def); label(t, m)
    h.stage.bring(t, { ...(el?.width ? { from: { x: el.left + el.width / 2 - m.left, y: el.top + el.height / 2 - m.top } } : {}), mid: m, hold: 820, high: drop(x) }, () => land(i, t, by, drop(x), helped))
  }
  /** 停在中间的那件飞回去。位置亮着，镜头跟过去，看得到落在哪 */
  function go(by: By, helped = false) {
    const { i, t } = shown!, r = run!, x = r.blocks[i]; hush(); clearTimeout(timer); shown = null; r.hinted = true; r.phase = ''; aim(false, true); render(); label(t)
    if (helped) speakWord(t.def); h.stage.release(null, drop(x), () => land(i, t, by, drop(x), helped), helped ? 1000 : 620)
  }
  /** 帮我放：哪种搭法都有，永远不会卡住。底下的还没放，就先放底下的 */
  function help() {
    const r = run!; if (r.end || r.cur < 0 || h.stage.carrying) return; if (!shown) settle(); let i = full(r.blocks[r.cur]) ? r.blocks.findIndex((x) => !full(x)) : r.cur
    for (let n = 0; n < 9 && i >= 0 && !ready(r.blocks[i]); n++) i = r.blocks.findIndex((y) => y.list.includes(r.blocks[i].base!)); if (i >= 0) bring(i, undefined, true)
  }
  function wait(x: Block) { const first = x.base!.def.word; run!.note = tr('先放好 {0}，{1} 才有地方放', b(first), b(x.word)); sfx('tap'); render(); speak(addLine('kid', first)) }
  function land(i: number, t: Thing, by: By, high: number, helped = false) {
    const r = run; if (!r || r.done.has(t)) return; const x = r.blocks[i]; hideWord(); r.done.add(t); save(); h.stage.want(lit() ? left(x) : []); h.stage.drop(t, high); window.setTimeout(() => { if (run === r) sfx('put') }, high > 0.2 ? 240 : 40)
    if (!helped) { h.learn(t); h.log({ k: 'play', en: line(x), w: t.def.word, zh: t.def.zh, ok: 1, ...(by ? { by } : {}) }) } shelf(); render(); after(high > 0.2 ? 1000 : 800, next)
  }

  /* ---------- 读一读 ---------- */
  /** 不听了，念到一半的也不要 */
  function hush() { round++; cancelHear(); if (run) run.phase = '' }
  /** 点了一件：它到中间来，读对了才放 */
  function pull(i: number) {
    const r = run!, x = r.blocks[i]; if (shown?.i !== i) settle(); if (r.end || !x || full(x)) return; if (!ready(x)) return wait(x)
    clearTimeout(timer); if (shown?.i !== i) { hideWord(true); r.cur = i; r.miss = 0; r.hinted = false } r.mute = 0; r.note = ''; aim(); void teach()
  }
  /** 东西到中间来；简单的先念一遍给他听，再听他读 */
  async function teach() {
    const r = run, x = cur(); if (!r || r.end || !x || full(x) || how.way !== 'say') return
    if (!$('.sheet').hidden) { after(400, () => void teach()); return } // 弹层开着，等他关上
    hush(); const me = round, t = left(x)[0]
    if (shown?.t !== t) { settle(); const m = middle(), el = tray.querySelector<HTMLElement>(`[data-i="${r.cur}"]`)?.getBoundingClientRect(); shown = { i: r.cur, t }; render(); h.stage.bring(t, { ...(el?.width ? { from: { x: el.left + el.width / 2 - m.left, y: el.top + el.height / 2 - m.top } } : {}), mid: m, hold: Infinity, high: drop(x) }, () => {}) }
    if (lit()) { r.phase = 'tell'; render(); label(t, middle(), 0); await speakWordThen(t.def); if (me !== round) return; await new Promise((ok) => setTimeout(ok, 180)) } else { hideWord(true); await new Promise((ok) => setTimeout(ok, 420)) }
    if (me !== round || run !== r) return; if (r.deaf) { r.phase = ''; render() } else void listen()
  }
  async function listen() {
    const r = run; if (!r || r.end || !shown) return; hush(); const me = round; r.phase = 'hear'; render(); let got: Heard | null | undefined = null
    try { got = await h.listen({ thinking: () => { if (me === round) { r.phase = 'think'; render() } } }) } catch (e) { toast((e as Error).message, undefined, true) }
    if (me !== round || run !== r) return; r.phase = ''
    if (got === undefined) { r.deaf = true; if ($('.sheet').hidden) h.bar(true); render(); return } // 用不了话筒，就打字；弹层开着是在请他下载语音识别
    if (got?.text) { r.mute = 0; answer(got.text, 'voice'); return }
    // 没听到就再教一次；还是没有，等他自己点，不然话筒一直开着
    if (got && ++r.mute < 2) { render(); after(500, () => void teach()); return }
    if (got) r.note = got.silent ? tr('「{0}」没有声音，可能选错了麦克风', esc(got.mic || tr('麦克风'))) : tr('没听到，点话筒再读一次'); render()
  }
  function answer(text: string, by: By) {
    const r = run!, x = cur()!, d = x.list[0].def; if (readRight(text, [x.word, ...d.aliases ?? []], r.miss)) { r.note = tr('读对了'); go(by); return }
    r.miss++; r.note = tr('听成了 {0}，再来一次', `<b lang="en">${esc(tidy(text).replace(/[.!?]+$/, ''))}</b>`); sfx('tap'); h.log({ k: 'play', en: x.word, say: tidy(text), ok: 0, ...(by ? { by } : {}), w: x.word, zh: d.zh })
    if (how.hard && r.miss >= 2 && !r.hinted) { r.hinted = true; aim(); after(1000, () => void teach()) } else after(1000, () => void teach()); render()
  }

  /* ---------- 拖过去 ---------- */
  function begin(i: number) {
    const r = run!; settle(); const x = r.blocks[i]; if (r.end || !x || full(x)) return false
    if (how.hard && i !== r.cur) { slip(tr('这是 {0}，再听一遍，找对的那件', b(x.word)), x.word); return false } if (!ready(x)) { wait(x); return false }
    clearTimeout(timer); hideWord(true); r.cur = i; r.note = ''; const t = left(x)[0]
    // 进阶里拿对了，位置就亮出来：难在听懂是哪一件，不难在找地方
    r.hinted = true; drag = { i, t, slot: null, x: 0, y: 0 }; aim(true); $('#app').classList.add('dragging'); render(); speakWord(t.def)
    // 位置在画面外或者太小，不好对准：镜头过去，到了再看一次是不是已经在旁边了
    if (!clear(t)) { const big = x.base && x.base.id !== view ? x.base : t; view = big.id; h.focus(big); const me = drag; window.setTimeout(() => { if (drag === me && me.x) move(me.x, me.y, press?.touch ?? false) }, 700) }
    return true
  }
  /** x、y 是手指在页面上的位置；触屏时东西画在手指上面一点，不然被手挡住 */
  function move(x: number, y: number, touch: boolean) {
    if (!drag) return; drag.x = x; drag.y = y; const s = $('#stage').getBoundingClientRect(), at = { x: x - s.left, y: y - s.top - (touch ? 54 : 0) }, own = h.stage.spotOf(drag.t).size
    h.stage.carry(drag.t, at.x, at.y, Math.max(74, Math.min(own, s.height * 0.42)))
    let best = Infinity, slot: Thing | null = null; for (const t of left(run!.blocks[drag.i])) { const p = h.stage.spotOf(t), d = Math.hypot(p.x - at.x, p.y - at.y); if (d < reach(p.size) && d < best) { best = d; slot = t } }
    // 靠近就吸过去
    if (slot !== drag.slot) { drag.slot = slot; clearTimeout(dwell); if (slot) dwell = window.setTimeout(() => { if (drag?.slot === slot) snap() }, 30) }
  }
  function snap() { const d = drag!, t = d.slot!, hi = 0.05; letGo(); h.stage.release(null, hi, () => land(d.i, t, undefined, hi)) }
  function up() {
    if (!drag) return; if (drag.slot) { snap(); return } const d = drag, el = tray.querySelector<HTMLElement>(`[data-i="${d.i}"]`)?.getBoundingClientRect(), s = $('#stage').getBoundingClientRect(); letGo()
    h.stage.release(el ? { x: el.left + el.width / 2 - s.left, y: el.top + el.height / 2 - s.top } : { x: s.width, y: s.height / 2 }, 0, () => {})
    run!.note = tr('再靠近亮着的地方一点'); render()
  }
  /** 进阶里拿错：不扣什么，错两次就告诉他是哪一件 */
  function slip(note: string, said: string) {
    const r = run!, x = cur(); if (!x) return; r.note = note; r.miss++; sfx('tap'); h.log({ k: 'play', en: line(x), ok: 0, ...(said ? { say: said } : {}), w: x.word, zh: x.list[0].def.zh })
    if (r.miss >= 2) { r.note = ''; hint() } else { render(); if (said) tell() }
  }
  function letGo() { clearTimeout(dwell); drag = null; $('#app').classList.remove('dragging') }
  function hint() { const r = run!; if (r.end || !cur()) return; r.hinted = true; aim(); render(); tell() }

  // 手指在这一列上：横着拉、或者拉出了这一列，就是拿东西；上下划是翻这一列。翻也自己来，不交给浏览器：平板上斜着往下拖会被当成翻页，东西就拿不出来
  tray.addEventListener('pointerdown', (e) => {
    if (press && drag) return; const el = (e.target as Element).closest<HTMLElement>('button'); moved = false; cancelAnimationFrame(glide)
    press = el && run && e.button === 0 ? { i: Number(el.dataset.i), id: e.pointerId, x: e.clientX, y: e.clientY, top: tray.scrollTop, touch: e.pointerType === 'touch', roll: false, v: 0, at: e.timeStamp } : null
  })
  let glide = 0
  // 甩得快时，第一下移动就已经出了这一列，所以在整个窗口上听
  window.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return; const dx = e.clientX - press.x, dy = e.clientY - press.y, touch = press.touch
    if (!drag) {
      if (how.way === 'say' && !touch) return
      const out = e.clientX < tray.getBoundingClientRect().left, take = how.way !== 'say' && (touch ? out || !press.roll && dx < -9 && Math.abs(dx) > Math.abs(dy) * 0.6 : Math.hypot(dx, dy) > 6)
      if (!take) { if (touch && (press.roll || Math.abs(dy) > 9)) { press.roll = moved = true; const was = tray.scrollTop; tray.scrollTop = press.top - dy; press.v = (tray.scrollTop - was) / Math.max(1, e.timeStamp - press.at) * 16; press.at = e.timeStamp } return }
      moved = true; if (!begin(press.i)) { press = null; return }
    }
    move(e.clientX, e.clientY, touch)
  })
  const lift = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return; let v = press.roll && e.timeStamp - press.at < 60 ? press.v : 0; press = null; if (drag) { up(); return }
    const roll = () => { tray.scrollTop += v; v *= 0.94; if (Math.abs(v) > 0.4) glide = requestAnimationFrame(roll) }; if (v) roll()
  }
  window.addEventListener('pointerup', lift)
  window.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === press?.id) drag.slot = null; lift(e) })
  // 拖到一半切走了应用，松手的消息就收不到，不能一直停在拖的样子
  const lose = () => { if (drag) { drag.slot = null; up() } press = null }; window.addEventListener('blur', lose); document.addEventListener('visibilitychange', () => { if (document.hidden) { lose(); if (run && how.way === 'say') { hush(); render() } } })
  tray.addEventListener('dragstart', (e) => e.preventDefault())
  tray.onclick = (e) => {
    const r = run, el = (e.target as Element).closest<HTMLElement>('button'); if (!el || !r || moved) { moved = false; return } const i = Number(el.dataset.i), x = r.blocks[i]
    if (how.way === 'say') return pull(i)
    if (how.way === 'tap') { if (!how.hard || i === r.cur) bring(i, undefined); else slip(tr('这是 {0}，再听一遍，找对的那件', b(x.word)), x.word); return }
    if (how.hard) { r.note = tr('听单词，把对的那件拖出来'); render(); tell(); return }
    // 拖一拖里点一下：读这个单词，亮出它的位置，等他拖过去
    settle(); if (full(x)) return; if (!ready(x)) return wait(x); r.cur = i; r.note = ''; aim(); render(); speakWord(x.list[0].def)
  }

  /* ---------- 右边那列、卡片 ---------- */
  const pid = (t: Thing) => `${h.scene()}/${t.id}`
  /** 拍小图。拍过的留着，换场景内容时 refresh 会清掉 */
  function shoot(list: Block[]) { const need = list.map((x) => x.list[0]).filter((t) => !photos.has(pid(t))); if (need.length) h.stage.photos(need, 92, '#fffefa').forEach((c, i) => photos.set(pid(need[i]), c)) }
  function fill() {
    const r = run!; shoot(r.shelf.map((i) => r.blocks[i]))
    tray.innerHTML = r.shelf.map((i) => { const x = r.blocks[i]; return `<button data-i="${i}" aria-label="${how.hard ? tr('一件东西') : esc(x.word)}">${how.hard ? '' : `<span lang="en">${esc(x.word)}</span>`}</button>` }).join('')
    tray.querySelectorAll('button').forEach((el, n) => el.prepend(photos.get(pid(r.blocks[r.shelf[n]].list[0]))!)); tray.scrollTop = 0; shelf()
  }
  function shelf() {
    const r = run!; let some = false
    for (const el of tray.querySelectorAll<HTMLButtonElement>('button')) { const i = Number(el.dataset.i), x = r.blocks[i], n = left(x).length; el.hidden = !n; if (n) some = true; el.classList.toggle('wait', !ready(x)); el.classList.toggle('hot', i === r.cur && (lit() || !!shown)); el.dataset.n = n > 1 ? `×${n}` : '' }
    tray.hidden = !some || r.end; if (!drag) tray.querySelector('.hot:not([hidden])')?.scrollIntoView({ block: 'nearest' })
  }
  function render() {
    const r = run; if (!r) return; const n = count(), all = r.blocks.length, x = cur(), name = [tr('搭房间'), title()].filter(Boolean).join(' · ') ; card.hidden = false; card.className = `card quest play g-build${r.end ? ' ok' : ''}`
    if (r.end) { card.innerHTML = `<div class="head"><div><p>${esc(name)}</p><h3>${tr('搭完了')}</h3></div><button class="round" data-do="stop" aria-label="${tr('关闭')}">${icon('close')}</button></div><p class="note">${tr('{0} 种东西都回到了原来的位置', all)}</p><div class="two"><button class="act plain" data-do="redo">${tr('重新搭')}</button><button class="act" data-do="next">${tr('换个玩法')}</button></div>`; h.layout(); return }
    const say = how.way === 'say', show = x && lit() && (!say || !!shown), way = WAYS.find((w) => w[0] === how.way)!, round = (what: string, name: string, i: string, more = '') => `<button class="round${more}" data-do="${what}" aria-label="${name}" title="${name}">${icon(i)}`
    const todo = say ? !shown ? tr('正在准备…') : r.phase === 'tell' ? tr('先听一遍') : r.phase === 'hear' ? how.hard && !r.hinted ? tr('看图，说出它的英文名字') : tr('轮到你了，跟着读') : r.phase === 'think' ? tr('在认你说的话…') : tr('点话筒，读出来')
      : how.way === 'tap' ? show ? tr('点一下，它自己飞过去') : tr('听单词，点出对的那件') : show ? tr('拖到亮着的地方') : tr('听单词，把对的那件拖出来')
    const main = say ? `${show ? `${round('word', tr('再听一遍'), 'speaker')}</button>` : ''}${round('read', r.phase === 'hear' ? tr('说完了') : tr('点话筒，读出来'), r.phase === 'hear' ? 'stop' : 'mic', ` main read${r.phase === 'hear' ? ' on' : ''}`)}${cap(tr(voiceName()))}</button>`
      : `${round('talk', tr('说英语'), 'mic', ' speak')}${cap(tr(voiceName()))}</button>${round('word', tr('再听一遍'), 'speaker', ' main')}${kbd(tr('空格'))}</button>`
    card.innerHTML = `<div class="head"><div><p>${esc(name)} <span class="at">${n} / ${all}</span></p><span class="bar-of" role="progressbar" aria-valuenow="${n}" aria-valuemax="${all}"><i style="width:${n / all * 100}%"></i></span></div>
      ${main}${round('stop', tr('先停在这里'), 'close')}</button></div>
      ${show ? `<p class="line" lang="en">${esc(say ? x.word : line(x))}</p>` : ''}<p class="sub" role="status">${!x ? tr('正在准备…') : r.note && r.phase !== 'hear' ? r.note : todo}</p>
      <div class="ways"><button data-do="ways" aria-haspopup="dialog">${icon(way[1])}<b>${tr(way[2])}</b> · ${how.hard ? tr('进阶') : tr('简单')}${icon('down')}${kbd('M')}</button><button data-do="help">${tr('帮我放')}${kbd(tr('回车'))}</button>${x && !lit() && (!say || shown) ? `<button data-do="hint">${icon('bulb')}${tr('提示')}${kbd('H')}</button>` : ''}</div>`
    shelf(); h.layout()
  }
  /** 怎么搭：三种搭法、两档难度，随时能换，搭到哪不变 */
  function ways() {
    const r = run!; hush(); render(); if (shown) after(400, () => void teach())
    sheet(`<div class="seg" role="tablist"><button role="tab" data-hard="0" aria-selected="${!how.hard}">${tr('简单')}</button><button role="tab" data-hard="1" aria-selected="${how.hard}">${tr('进阶')}</button></div>
      <div class="games one">${WAYS.map(([w, i, name, easy, hard], n) => `<button data-way="${w}" class="g-${w}" aria-pressed="${w === how.way}"><i>${icon(i)}</i><span><b>${tr(name)}</b><small>${tr(how.hard ? hard : easy)}</small></span>${w === how.way ? icon('check') : ''}${kbd(String(n + 1))}</button>`).join('')}</div>
      <div class="foot"><small>${tr('换搭法不影响进度')}</small><button data-all aria-pressed="${how.all}">${tr('全部列出')}</button>${count() ? `<button data-redo>${tr('重新搭')}</button>` : ''}</div>`)
    $('.dialog').onclick = (e) => {
      const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d || run !== r) return
      if (d.hard) { change({ hard: d.hard === '1' }); ways() } else if (d.way) { closeSheet(); change({ way: d.way as Way }) } else if ('all' in d) { change({ all: !how.all }); ways() } else if ('redo' in d) { closeSheet(); redo() }
    }
  }
  function change(patch: Partial<typeof how>) {
    Object.assign(how, patch); localStorage.setItem(HOW, JSON.stringify(how)); if (!run || run.end) return; settle(); hush(); clearTimeout(timer); hideWord(true); h.bar(run.level === 'adult' && how.way !== 'say'); run.shelf = []; tray.innerHTML = ''; next()
  }
  function redo() {
    const r = run!, was = saved[keyOf(r.room)], { level, room, end } = r; start(level, room, true)
    if (was && !end) toast(tr('重新开始搭了'), () => { saved[keyOf(room)] = was; localStorage.setItem(SAVED, JSON.stringify(saved)); if (run?.room === room) start(level, room) })
  }

  return {
    get active() { return !!run }, get room() { return run?.room }, get done() { return !!run?.end }, start, stop, close, progress,
    click(what: string) {
      const r = run; if (!r) return
      if (what === 'stop') { stop(); h.overview() } else if (what === 'word') tell(); else if (what === 'hint') hint(); else if (what === 'ways') ways(); else if (what === 'help') help()
      else if (what === 'read') { if (r.phase === 'hear' && hearing()) heard(); else if (r.phase !== 'think') { r.note = ''; r.mute = 0; r.deaf = false; if (shown) void listen(); else pull(r.cur) } }
      else if (what === 'next') { stop(); h.overview(); menu() } else if (what === 'redo') redo()
    },
    /** 说了一句，或者打字：add the bed。房间里还没放的都听得懂 */
    said(text: string, by: By) {
      const r = run; if (!r || r.end) return; const l = r.blocks.map((x, i) => ({ x, i })).filter(({ x }) => !full(x)), got = parseAdd(text, l.map(({ x }) => [x.word, ...x.list[0].def.aliases ?? []]))
      if (got.i >= 0) { bring(l[got.i].i, by); return } if (shown) { answer(text, by); return } r.note = tr('听到的是 “{0}”，没对上，再说一次', `<span lang="en">${esc(tidy(text))}</span>`); h.log({ k: 'play', en: cur() ? line(cur()!) : '', say: tidy(text), ok: 0, ...(by ? { by } : {}) }); sfx('tap'); render()
    },
    /** 按回车：帮我放 */
    confirm() { if (!run) return false; if (!run.end) help(); return true },
    /** 场景内容变了，小图作废 */
    forget() { photos.clear() },
  }
}
