// 玩一玩：按阶段分的小游戏。点一点、听音找物、一问一答、下指令。一轮 5 到 10 个，做完放礼花、给星星。搭房间不是闯关，在 puzzle.ts，这里只管从哪里进去。
// 和平时的点选、跟学、任务互不相干：开始时先收掉别的。出什么题、算不算对在 play-rules.ts。
import './play.css'
import type { Thing } from './build'
import { confetti, hideWord, praise, showWord, stars, tellWord } from './cheer'
import type { Entry } from './diary'
import { inRoom, tidy, understand, type Known } from './english.ts'
import { tr } from './i18n.ts'
import { kbd } from './keys'
import { distinct, shuffle, wid } from './learning'
import { answerOf, checkOrder, clue, END, GAMES, LEVELS, makeAsks, makeOrders, MENU, pickHeard, PRAISE, quick, rate, roundOf, within, type Ask, type Fact, type Order } from './play-rules.ts'
import type { Heard } from './ear'
import { createPuzzle } from './puzzle'
import { readySfx, setSfx, sfx, sfxOn } from './sfx'
import { silence, speak, speakWord } from './speak'
import type { Stage } from './stage'
import type { Area, Level, Play } from './types'
import { $, closeSheet, esc, icon, mean, sheet } from './ui'

export interface PlayHost {
  stage: Stage
  scene(): string
  plays(): Play[]
  /** 场景里能学的东西，隐藏的不算 */
  things(): Thing[]
  /** 这个房间里看得见、点得到的 */
  near(): Thing[]
  area(): string
  rooms(): Area[]
  goRoom(r: Area): void
  overview(): void
  focus(t: Thing): void
  box(t: Thing): Thing | null
  /** 打开关着它的柜子 */
  reveal(t: Thing): void
  perform(t: Thing, want: 'on' | 'off'): { ok: boolean; say: string }
  learn(t: Thing): void
  mark(t: Thing | null): void
  layout(): void
  log(e: Omit<Entry, 'id' | 'at'>): void
  /** 开始前收掉别的卡片和游戏 */
  clear(): void
  /** 说话用的输入条 */
  bar(show: boolean): void
  /** 听一句英语。用不了是 undefined，取消了是 null */
  listen(o: { thinking: () => void }): Promise<Heard | null | undefined>
  /** 自由聊 */
  chat(): void
  /** 让 Agent 做一个新主题，开发时才有 */
  make?(level: Level): void
}
export type By = 'voice' | 'type' | 'try' | undefined
const LEVEL = 'ts-scene.level', BEST = 'ts-scene.plays', STARS = 'ts-scene.stars'
const kept = <T>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? or } catch { return or } }
/** 选过的阶段；没选过就是 null */
export const levelNow = (): Level | null => { const l = localStorage.getItem(LEVEL); return LEVELS.some(([id]) => id === l) ? l as Level : null }
const the = (t: Thing) => `<b lang="en">${esc(t.def.word)}</b>`, zhOf = (t: Thing) => t.def.zh || t.def.word, isOn = (t: Thing) => t.on

/** 正在玩的一轮。miss 是错过或者看过提示的第几题 */
interface Run { play: Play; list: Thing[]; k: number; total: number; got: number; row: number; miss: Set<number>; done: Set<Thing>; asks: Ask[]; orders: Order[]; note: string; hinted: boolean; /** 做对了，在放动画 */ ok: boolean; /** 点错的选项 */ bad: Set<number>; end: boolean; room: string; /** 答对以后场景回的那句 */ reply: string }

export function createPlay(h: PlayHost) {
  let run: Run | null = null, turn = 0, landing: (() => void) | null = null, landTimer = 0, last: Thing | null = null, level: Level = levelNow() ?? 'kid'
  const best = kept<Record<string, number>>(BEST, {}), card = $('.card'), keyOf = (p: Play) => `${h.scene()}/${p.id || `${p.level}-${p.game}`}`
  let total = kept(STARS, 0)
  const puzzle = createPuzzle(h, () => open())
  const after = (ms: number, f: () => void) => { const me = turn; window.setTimeout(() => { if (me === turn && run) f() }, ms) }
  function earn(n: number) { total += n; run!.got += n; localStorage.setItem(STARS, String(total)); badge() }
  function badge() { const b = document.querySelector('#play .sum'); if (b) { b.innerHTML = `${icon('star')}${total}`; (b as HTMLElement).hidden = !total } }

  /* ---------- 房间里有什么 ---------- */
  const here = (area: string) => h.things().filter((t) => !t.def.far && t.def.show !== 'walk' && (!area || t.item?.room === area))
  /** 东西放在谁上面：写明了的用写明的，没写的按位置算 */
  function bases(list: Thing[]) { const rests = h.stage.rests(list); return (t: Thing) => (t.def.home?.on ? list.find((x) => x.id === t.def.home!.on) : rests.get(t)) ?? null }
  const inside = (b: Thing) => b.def.action?.type === 'open' || !!b.def.holds && within(b.def.word) === 'in'
  function facts(area: string): Fact[] {
    const list = here(area).filter((t) => t.group.visible), on = bases(list)
    return distinct(list).map((t) => { const b = on(t); return { word: t.def.word, type: t.def.action?.type, label: t.def.action?.label, on: isOn(t), base: b?.def.word, inside: b ? inside(b) : false, n: list.filter((x) => wid(x) === wid(t) && !x.def.face).length, shut: !!h.box(t) } })
  }
  const roomTitle = () => h.rooms().find((r) => r.id === run!.room)?.title
  /** 主题里的词多数在哪个房间，就去哪个 */
  function roomFor(words: string[]) {
    if (!h.rooms().length) return ''; const n = new Map<string, number>(); for (const w of words) for (const r of new Set(h.things().filter((t) => t.def.word === w).map((t) => t.item?.room ?? ''))) n.set(r, (n.get(r) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1] || Number(b[0] === h.area()) - Number(a[0] === h.area()))[0]?.[0] ?? h.area()
  }
  const find = (word: string) => { const l = h.things().filter((t) => t.def.word === word); return l.find((t) => t.item?.room === run!.room) ?? l[0] }

  /* ---------- 开始、结束 ---------- */
  function start(p: Play) {
    stop(); closeSheet(); h.clear(); readySfx()
    const words = p.words.filter((w) => h.things().some((t) => t.def.word === w)), r: Run = run = { play: { ...p, words }, list: [], k: 0, total: 0, got: 0, row: 0, miss: new Set(), done: new Set(), asks: [], orders: [], note: '', hinted: false, ok: false, bad: new Set(), end: false, reply: '', room: words.length ? roomFor(words) : h.area() }
    turn++; last = null; h.stage.setHighlight(false); look()
    const mine = words.map(find).filter(Boolean), n = roundOf(p), all = () => mine.length ? shuffle(mine) : easy(h.near()).slice(0, n)
    if (p.game === 'pop' || p.game === 'find') r.list = all()
    // 要先飞到房间里，才知道哪些点得到
    const go = () => {
      if (p.game === 'pop' || p.game === 'find') { if (!r.list.length) r.list = all(); r.total = r.list.length }
      else if (p.game === 'ask') { const f = facts(r.room), l = mine.length ? f.filter((x) => words.includes(x.word)) : f; r.asks = makeAsks(l.length >= 3 ? f.length > l.length ? pad(l, f) : l : f, n, roomTitle() ? inRoom(roomTitle()!) : '').filter((a) => find(a.word)).slice(0, n); r.total = r.asks.length }
      else { const f = facts(r.room); const l = words.flatMap((w) => f.find((x) => x.word === w) ?? []); r.orders = l.length ? makeOrders(l, n, () => 0.999999) : makeOrders(f, n); /* 主题按写的先后来，不打乱 */ r.total = r.orders.length }
      if (!r.total) { stop(); return }
      if (p.level === 'adult' || p.game === 'say') h.bar(true); begin()
    }
    render(); after(mine.length ? 500 : 700, go)
  }
  /** 小朋友先从画面里大的、好点的里面挑 */
  const easy = (l: Thing[]) => level === 'adult' ? l : shuffle(l.map((t) => ({ t, s: h.stage.project(t).size })).sort((a, b) => b.s - a.s).slice(0, level === 'kid' ? 10 : 18).map((x) => x.t))
  /** 主题里的词先问；别的词只用来当错误选项和垫底 */
  const pad = (l: Fact[], f: Fact[]) => [...l, ...f.filter((x) => !l.includes(x) && (x.n > 1 || l.some((y) => y.base === x.base && x.base)))]
  function look() { const r = h.rooms().find((x) => x.id === run!.room); if (r) h.goRoom(r); else h.overview() }
  function stop() { puzzle.stop(); if (!run) return; land(); hideWord(true); h.stage.stopPop(); h.stage.dropHand(); run = null; turn++; landing = null; silence(); h.mark(null); h.bar(false); h.stage.setHighlight(localStorage.getItem('ts-scene.highlight') !== 'off'); h.clear() }
  function finish() {
    const r = run!; r.end = true; const n = rate(r.miss.size, r.total), key = keyOf(r.play), big = n === 3
    best[key] = Math.max(best[key] ?? 0, n); localStorage.setItem(BEST, JSON.stringify(best)); h.mark(null); h.bar(false); look(); sfx(big ? 'best' : 'win'); confetti(); render(); for (let i = 0; i < n; i++) after(500 + i * 260, () => sfx('star', i)); after(900, () => speak(END[n - 1]))
  }

  /* ---------- 一题 ---------- */
  function begin() {
    const r = run!; if (r.k >= r.total) { finish(); return } r.ok = false; r.hinted = false; r.note = ''; r.bad.clear(); point(null); const g = r.play.game
    if (g === 'pop') { const t = next(); h.mark(t); if (t) h.stage.flash(t) }
    else if (g === 'find') { const t = r.list[r.k]; h.reveal(t); if (r.k && !h.stage.shown(t)) look() }
    else if (g === 'ask') { const a = r.asks[r.k], t = find(a.word); if (a.kind === 'what') { h.focus(t); point(t) } else { if (a.kind !== 'where') h.reveal(t); look() } }
    else look()
    render(); hearIt()
  }
  /** 一直描着边：几件东西挨在一起时，看得出问的是哪件 */
  function point(t: Thing | null) { h.stage.setHighlight(!!t); h.stage.select(t) }
  const next = () => run!.list.find((t) => !run!.done.has(t)) ?? null
  const riddle = (t: Thing) => run!.play.asks?.find((a) => a.word === t.def.word)
  /** 找东西时念的那句：谜语、线索，或者直接说名字 */
  function findLine(t: Thing) { const q = riddle(t); if (q) return q.en; if (run!.play.level === 'kid') return `Find the ${t.def.word}.`; const f = facts(run!.room), me = f.find((x) => x.word === t.def.word); return me ? clue(me, f) : `Find the ${t.def.word}.` }
  /** 再听一遍 */
  function hearIt() {
    const r = run!, g = r.play.game; if (r.end) return
    if (g === 'pop') { if (last) speakWord(last.def); else speak('Tap and listen.') } else if (g === 'find') speak(findLine(r.list[r.k])); else if (g === 'ask') speak(r.asks[r.k].en); else if (r.hinted) speak(r.orders[r.k].en)
  }
  /** 做对了：加星、出声、单词跳出来，放完接着下一题 */
  function right(t: Thing, by: By, more: { en: string; say?: string; quiet?: boolean; from?: { x: number; y: number }; then?: () => void }) {
    const r = run!; r.row++; const plus = by === 'voice' || by === 'type' ? 2 : 1, words = r.row > 1 ? PRAISE[Math.min(r.row, PRAISE.length) - 1] : PRAISE[0]
    point(null); r.ok = true; r.note = ''; r.reply = more.quiet ? more.say ?? '' : ''; earn(plus); h.learn(t); h.mark(null); h.log({ k: 'play', en: more.en, ...(by ? { by } : {}), w: t.def.word, zh: t.def.zh, ok: 1 }); r.k++
    const go = more.then ?? begin; if (r.play.game === 'pop') { sfx('tap'); render(); tell(t, go); speakWord(t.def); return }
    sfx('right', r.row); render()
    if (more.quiet) { praise(words, plus); after(2300, go) } else { leap(t, { praise: words, star: plus, from: more.from }, go) }
    after(160, () => speak(more.say ?? t.def.word))
  }
  /** 单词跳到屏幕中间，放完做 then。再来一个时前一个马上收尾 */
  function leap(t: Thing, o: { praise?: string; star?: number; from?: { x: number; y: number }; hold?: number }, then: () => void) {
    land(); sfx('pop'); h.stage.pop(t, { hold: o.hold ?? 1500, ...(o.from ? { from: o.from } : {}), color: run!.row > 4 ? '#ffc21a' : '#ff8a2b' }); showWord({ word: t.def.word, ipa: t.def.ipa, zh: t.def.zh, praise: o.praise, star: o.star }, land)
    landing = () => { hideWord(); h.stage.skipPop(); const me = turn; landing = null; window.setTimeout(() => { if (me === turn && run) then() }, 300) }; landTimer = window.setTimeout(land, 560 + (o.hold ?? 1500))
  }
  /** 没有对错的玩法用这个：东西到中间来，读一下单词就回去，不喊 Yes、不放光 */
  function tell(t: Thing, then: () => void) {
    const s = $('#stage').getBoundingClientRect(), c = card.getBoundingClientRect(), low = c.width > s.width * 0.6 ? c.top : s.bottom, size = Math.min(260, s.width * 0.5, (low - s.top) * 0.4), x = s.width / 2, y = (low - s.top) * 0.42; land(); tellWord(t.def, s.left + x, s.top + y + size * 0.55)
    landing = () => { const me = turn; landing = null; hideWord(); h.stage.landNow(); window.setTimeout(() => { if (me === turn && run) then() }, 120) }; landTimer = window.setTimeout(() => hideWord(), 1600)
    h.stage.bring(t, { mid: { x, y, size }, hold: 1150, high: 0 }, () => { if (landing) { const f = landing; clearTimeout(landTimer); f() } })
  }
  function land() { clearTimeout(landTimer); landing?.() }
  function wrong(en: string, t: Thing | null, said: string, note: string, word?: Thing) { const r = run!; r.row = 0; r.miss.add(r.k); r.note = note; h.log({ k: 'play', en, ok: 0, say: said, ...(word ?? t ? { w: (word ?? t)!.def.word, zh: (word ?? t)!.def.zh } : {}) }); sfx('wrong'); render(); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake') }

  /* ---------- 点、说、选 ---------- */
  function tap(t: Thing, by: By = undefined) {
    const r = run; if (puzzle.active) { speakWord(t.def); return } if (!r || r.end || !r.total) return; const g = r.play.game
    if (g === 'pop') {
      last = t; if (r.done.has(t)) { tell(t, () => render()); speakWord(t.def); return }
      if (landing) { land(); return } if (r.ok) return
      // 点亮着的，或者点别的都算；别的就顶掉一个还没点的
      if (!r.list.includes(t)) { const i = r.list.findIndex((x) => !r.done.has(x)); if (i < 0) return; r.list[i] = t }
      r.done.add(t); right(t, by, { en: t.def.word }); return
    }
    if (r.ok) return
    if (g === 'find') {
      const goal = r.list[r.k], en = findLine(goal); if (wid(t) === wid(goal)) { right(t, by, { en, say: `Yes! The ${t.def.word}.` }); return }
      if (h.box(goal) === t) { h.reveal(goal); return }
      wrong(en, goal, t.def.word, tr('这是 {0}（{1}），再听一遍找找', the(t), esc(zhOf(t)))); speakWord(t.def); return
    }
    speakWord(t.def)
  }
  function choose(i: number, by: By = undefined) {
    const r = run; if (!r || r.ok || r.play.game !== 'ask' || !r.asks[r.k] || i < 0) return; const a = r.asks[r.k], t = find(a.word); if (i >= a.options.length || r.bad.has(i)) return
    if (i === a.right) { if (a.kind === 'where') { h.reveal(t); h.focus(t) } right(t, by, { en: a.en, say: a.options[i], quiet: a.kind !== 'what' }); return }
    r.bad.add(i); wrong(a.en, t, a.options[i], r.play.level === 'adult' ? tr('不对，再看看') : tr('不是这个，再看看')); speak('Try again.')
  }
  /** 说了或者打了一句 */
  function said(text: string, by: By) {
    if (puzzle.active) { puzzle.said(text, by); return } const r = run; if (!r || r.end) return; const g = r.play.game, lost = () => { r.note = tr('听到的是 “{0}”，没对上，再说一次', `<span lang="en">${esc(tidy(text))}</span>`); h.log({ k: 'play', en: g === 'ask' ? r.asks[r.k]?.en : g === 'say' ? r.orders[r.k]?.en : '', say: tidy(text), ok: 0, ...(by ? { by } : {}) }); sfx('wrong'); render() }
    if (landing) land(); if (r.ok && g !== 'pop') return
    if (g === 'ask') { const i = answerOf(r.asks[r.k], text); if (i < 0) return lost(); choose(i, by); return }
    if (g === 'say') return order(text, by, lost)
    const list = distinct([...(g === 'find' ? [r.list[r.k]] : []), ...here(r.room).filter((t) => t.group.visible && !h.box(t))]), i = pickHeard(text, list.map((t) => [t.def.word, ...t.def.aliases ?? []]), 0.74); if (i < 0) return lost(); tap(list[i], by)
  }
  /** 看意思说英语：说对了场景照着做 */
  function order(text: string, by: By, lost: () => void) {
    const r = run!, o = r.orders[r.k], list = distinct(here(r.room).filter((t) => t.group.visible)), known = list.map((t): Known => ({ word: t.def.word, aliases: t.def.aliases, type: t.def.action?.type, label: t.def.action?.label })), t = find(o.word), how = checkOrder(o, understand(text, known, h.rooms().map((x) => x.title)), list.map((x) => x.def.word))
    if (how === 'no') return lost(); if (how === 'word') { wrong(o.en, t, tidy(text), tr('东西说对了，动作再想想')); return }
    let say = ''; if (o.want) { h.reveal(t); h.focus(t); say = h.perform(t, o.want).say } else { h.reveal(t); h.focus(t); const f = facts(r.room).find((x) => x.word === o.word), title = roomTitle(); say = f?.base ? `The ${o.word} ${/are /.test(o.en) ? 'are' : 'is'} ${within(f.base, f.inside)} the ${f.base}.` : title ? `The ${o.word} ${/are /.test(o.en) ? 'are' : 'is'} ${inRoom(title)}.` : 'Right here.' }
    right(t, by, { en: o.en, say, quiet: true, then: () => { if (o.ask === 'take') h.perform(t, 'off'); begin() } })
  }
  function hint() {
    const r = run!; if (r.ok || r.end) return; const g = r.play.game; r.hinted = true; if (g !== 'pop') r.miss.add(r.k)
    if (g === 'pop') { const t = next(); if (t) { h.stage.flash(t); h.mark(t) } }
    else if (g === 'find') { const t = r.list[r.k]; h.reveal(t); h.focus(t); h.mark(t); h.stage.flash(t); r.note = tr('要找的是 {0}，点它', the(t)) }
    else if (g === 'ask') h.focus(find(r.asks[r.k].word)); else speak(r.orders[r.k].en)
    render()
  }
  function click(what: string, i = -1) {
    if (puzzle.active) { puzzle.click(what); return } const r = run; if (!r) return
    if (what === 'stop') { stop(); h.overview() } else if (what === 'word') hearIt(); else if (what === 'hint') hint(); else if (what === 'pick') choose(i); else if (what === 'again') { const p = r.play; start(p.id ? h.plays().find((x) => x.id === p.id) ?? p : p) } else if (what === 'next') { const l = r.play.level; stop(); h.overview(); open(l) } else if (what === 'chip') { const t = find([...chips()][i]); if (t) leap(t, { hold: 900 }, () => {}), speakWord(t.def) }
  }

  /* ---------- 卡片 ---------- */
  const chips = () => { const r = run!; return new Set(r.play.game === 'ask' ? r.asks.map((a) => a.word) : r.play.game === 'say' ? r.orders.map((o) => o.word) : r.list.map((t) => t.def.word)) }
  const ORDER: Record<Order['ask'], (zh: string) => string> = { open: (z) => tr('打开{0}', z), close: (z) => tr('关上{0}', z), on: (z) => tr('把{0}打开', z), off: (z) => tr('把{0}关掉', z), take: (z) => tr('拿起{0}', z), where: (z) => tr('问一问：{0}在哪里？', z) }
  function render() {
    const r = run; if (!r) return; const p = r.play, g = p.game, name = p.id ? p.zh || p.title : tr(GAMES[g][1]); card.hidden = false; card.className = `card quest play g-${g}${r.ok || r.end ? ' ok' : ''}`
    if (r.end) {
      const n = rate(r.miss.size, r.total); card.innerHTML = `<div class="head"><div><p>${tr('这一轮做完了')} · ${esc(name)}</p>${stars(n)}</div><b class="sum">${icon('star')}+${r.got}</b><button class="round" data-do="stop" aria-label="${tr('关闭')}">${icon('close')}</button></div>
      <p class="note">${n === 3 ? tr('{0} 个全对，一次都没错', r.total) : r.miss.size >= r.total ? tr('做完 {0} 个了，下次试试不看提示', r.total) : tr('做了 {0} 个，{1} 个没用提示、没出错', r.total, r.total - r.miss.size)}</p><div class="learned">${[...chips()].map((w, i) => `<button data-do="chip" data-i="${i}"><b lang="en">${esc(w)}</b></button>`).join('')}</div>
      <div class="two"><button class="act plain" data-do="next">${tr('换个玩法')}</button><button class="act" data-do="again">${tr('再来一轮')}${kbd(tr('回车'))}</button></div>`; h.layout(); return
    }
    const wait = !r.total, a = r.asks[r.k], o = r.orders[r.k], t = r.list[r.k], at = Math.min(r.k + (r.ok ? 0 : 1), r.total), goal = find(o?.word ?? a?.word ?? ''), adult = p.level === 'adult'
    const big = wait ? '' : r.ok ? r.reply : g === 'pop' ? '' : g === 'find' ? t ? findLine(t) : '' : g === 'ask' ? a?.en ?? '' : r.hinted ? o.en : ''
    const sub = wait ? tr('正在准备…') : g === 'pop' ? last ? tr('跟着念：{0}。再点下一件', `<b lang="en">${esc(last.def.word)}</b>`) : tr('点亮着的东西，听它叫什么') : g === 'find' ? t && riddle(t) && (r.hinted || p.level === 'kid') ? mean(riddle(t)!.zh) : tr('点场景里对应的物件') : g === 'ask' ? adult ? tr('直接用英语回答') : '' : !r.ok && o ? `<b class="do">${esc(ORDER[o.ask](goal ? zhOf(goal) : o.word))}</b>` : ''
    card.innerHTML = `<div class="head"><div><p>${esc(name)}${wait ? '' : ` <span class="at">${at} / ${r.total}</span>`}</p><span class="dots" aria-hidden="true">${Array.from({ length: r.total }, (_, i) => `<i class="${i < r.k ? r.miss.has(i) ? 'half' : 'on' : ''}"></i>`).join('')}</span></div><b class="sum">${icon('star')}${r.got}</b>
      <button class="round speak" data-do="talk" aria-label="${tr('说英语')}" title="${tr('说英语')}">${icon('mic')}</button>${g === 'say' && !r.hinted ? '' : `<button class="round main" data-do="word" aria-label="${tr('再听一遍')}" title="${tr('再听一遍')}">${icon('speaker')}${kbd(tr('空格'))}</button>`}<button class="round" data-do="stop" aria-label="${tr('退出练习')}">${icon('close')}</button></div>
      ${big ? `<p class="line" lang="en">${esc(big)}</p>` : ''}${sub ? `<p class="sub">${sub}</p>` : ''}
      ${g === 'ask' && a && !r.ok && (!adult || r.hinted) ? `<div class="picks">${a.options.map((s, i) => `<button data-do="pick" data-i="${i}" lang="en" ${r.bad.has(i) ? 'disabled' : ''}>${esc(s)}${kbd(String(i + 1))}</button>`).join('')}</div>` : ''}${r.note ? `<p class="note">${r.note}</p>` : ''}
      ${wait || r.ok || g === 'pop' ? '' : `<div class="two"><button class="act soft" data-do="hint">${icon('bulb')}${g === 'say' ? tr('看英语怎么说') : g === 'ask' && adult && !r.hinted ? tr('给我选项') : tr('提示')}${kbd('H')}</button></div>`}`
    h.layout()
  }

  /* ---------- 选阶段和玩法 ---------- */
  function open(to: Level = level) {
    level = to; readySfx(); const done = (p: Play) => best[keyOf(p)] ?? 0, mine = h.plays().filter((p) => p.level === level && p.words.filter((w) => h.things().some((t) => t.def.word === w)).length > 2)
    const room = h.rooms().find((r) => r.id === h.area()), info = LEVELS.find(([l]) => l === level)!
    // 搭房间不数星星，写搭到哪了
    const made = puzzle.progress(h.area()), roomCard = (how: string) => !made.total ? '' : `<button data-game="build" class="g-build"><i>${icon(GAMES.build[2])}</i><span><b>${tr(GAMES.build[1])}</b><small>${made.done >= made.total ? tr('搭完了，再搭一遍') : made.begun ? tr('接着搭') : tr(how)}</small>${made.begun ? `<em class="bar-of"><i style="width:${made.done / made.total * 100}%"></i></em>` : ''}</span><b class="at">${made.done} / ${made.total}</b></button>`
    sheet(`<div class="seg" role="tablist">${LEVELS.map(([l, zh]) => `<button role="tab" data-level="${l}" aria-selected="${l === level}">${tr(zh)}</button>`).join('')}</div>
      <p class="lead">${tr(info[2])}</p><div class="games">${MENU[level].map(([g, , how]) => { if (g === 'build') return roomCard(how); const p = quick(level, g); return `<button data-game="${g}" class="g-${g}"><i>${icon(GAMES[g][2])}</i><span><b>${tr(GAMES[g][1])}</b><small>${tr(how)}</small></span>${done(p) ? stars(done(p)) : icon('next')}</button>` }).join('')}${level === 'adult' ? `<button data-chat class="g-chat"><i>${icon('chat')}</i><span><b>${tr('自由聊')}</b><small>${tr('没有标准答案，想到什么说什么')}</small></span>${icon('next')}</button>` : ''}</div>${room ? `<p class="lead below">${tr('用的是「{0}」里的东西，换个房间就换一批。', esc(room.zh || room.title))}</p>` : ''}
      ${mine.length ? `<h4>${tr('练习主题')}</h4><ul class="words wide">${mine.map((p) => `<li><button data-play="${esc(p.id)}" class="${done(p) ? 'seen' : ''}"><b lang="en">${esc(p.title)}</b><span>${[esc(p.zh), tr(GAMES[p.game][1])].filter(Boolean).join(' · ')}</span>${done(p) ? stars(done(p)) : ''}</button></li>`).join('')}</ul>` : ''}
      ${h.make ? `<button class="act plain" data-make>${icon('plus')}${tr('让 Agent 做一个新主题')}</button>` : ''}
      <div class="foot"><b class="sum">${icon('star')}${total}</b><small>${tr('开口说的得两颗星，点的得一颗')}</small><button data-sfx aria-pressed="${sfxOn()}">${icon('sound')}${sfxOn() ? tr('音效开着') : tr('音效关了')}</button></div>`)
    $('.dialog').onclick = (e) => {
      const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return
      if (d.level) { localStorage.setItem(LEVEL, d.level); badge(); open(d.level as Level) } else if (d.game === 'build') { pin(); build(h.area()) } else if (d.game) { pin(); start(quick(level, d.game as Play['game'])) } else if (d.play) { const p = h.plays().find((x) => x.id === d.play); if (p) { pin(); start(p) } }
      else if (d.chat !== undefined) { pin(); closeSheet(); h.chat() } else if (d.make !== undefined) { closeSheet(); h.make!(level) } else if (d.sfx !== undefined) { setSfx(!sfxOn()); open(level) }
    }
  }
  function build(room: string) { stop(); closeSheet(); h.clear(); readySfx(); puzzle.start(level, room) }
  const pin = () => localStorage.setItem(LEVEL, level)
  badge()
  return {
    get active() { return !!run || puzzle.active }, open: () => open(), start, stop, tap, said, click, choose,
    /** 按回车：鼠标指着的就当作点了它 */
    confirm(t: Thing | null) { if (puzzle.active) return puzzle.confirm(); if (run?.end) { click('again'); return true } if (!run || !t) return false; tap(t); return true },
    /** 场景内容变了，这一轮就不算了 */
    refresh() { stop(); puzzle.forget() },
    /** 正在搭房间时点了别的房间：换去搭那一间。返回 true 就是这里管了 */
    room(id: string) { if (!puzzle.active) return false; if (puzzle.room !== id || puzzle.done) build(id); return true },
  }
}
