// 玩一玩的规则：三个阶段、有哪些玩法、出什么题、说的算不算对。只算，不碰页面和画面，测试直接用。
import { alike, plain, plural, phrase, sound, type Known, type Wish } from './english.ts'
import { tk } from './i18n.ts'
import type { Game, Level, Play } from './types'

/** kid 小学 1 到 3 年级：看到就点，点了就听。teen 初中：用固定句子问和答。adult 成人：开口说整句 */
export const LEVELS: [Level, string, string][] = [
  ['kid', tk('启蒙'), tk('小学 1 到 3 年级。点一点、搭一搭，听到什么跟着念什么')],
  ['teen', tk('进阶'), tk('初中。用固定的句子问在哪里、有几个，听线索找东西')],
  ['adult', tk('口语'), tk('成人。不给选项，开口说整句，也可以自由聊')],
]
export const GAMES: Record<Game, [title: string, zh: string, icon: string]> = {
  pop: ['Tap and say', tk('点一点，学单词'), 'tap'], build: ['Build the room', tk('搭房间'), 'blocks'], find: ['Listen and find', tk('听音找物'), 'listen'], ask: ['Questions', tk('一问一答'), 'ask'], say: ['You say it', tk('你来下指令'), 'mic'],
}
/** 每个阶段推荐的玩法，和一轮几题。搭房间没有题数，整个房间搭完才算完，见 puzzle.ts */
export const MENU: Record<Level, [Game, number, string][]> = {
  kid: [['pop', 6, tk('点亮着的东西，单词跳出来')], ['build', 0, tk('房间空了，一件件搭回去')], ['find', 5, tk('听到什么就点什么')]],
  teen: [['build', 0, tk('听单词，把东西放回原来的位置')], ['ask', 6, tk('在哪里、有几个、是什么')], ['find', 6, tk('听线索，猜是哪一件')]],
  adult: [['say', 6, tk('看意思说英语，场景照着做')], ['ask', 8, tk('没有选项，直接回答')], ['build', 0, tk('说 Put the pillow on the bed，枕头就过去')]],
}
/** 点了现成的玩法，没有选主题 */
export const quick = (level: Level, game: Play['game']): Play => ({ id: '', title: GAMES[game][0], zh: GAMES[game][1], level, game, words: [] })
export const roundOf = (p: Play) => p.words.length || MENU[p.level].find(([g]) => g === p.game)?.[1] || 6

/** 做完一轮给几颗星：全对三颗，错得不多两颗，做完就有一颗 */
export const rate = (missed: number, total: number) => !missed ? 3 : missed <= total / 3 ? 2 : 1
export const PRAISE = ['Yes!', 'Great!', 'Good job!', 'You got it!', 'Nice!', 'Awesome!']
export const END = ['Keep going!', 'Well done!', 'Perfect! You are amazing!'] as const

/* ---------- 英语怎么说 ---------- */
const MASS = /(?:^| )(?:milk|bread|butter|cheese|yogurt|rice|pasta|flour|sugar|tea|coffee|salt|pepper|honey|jam|lettuce|broccoli|garlic|oil|vinegar|juice|beer|sauce|ketchup|mustard|soap|tape|cereal|chocolate|detergent|softener|toothpaste|paper|basil|shampoo|wash|perfume)$/i
const VOWEL = /^(?:[aeio]|u(?!ten|ni|se))/i
export const several = (word: string) => plural(word.replace(/ of .*/, ''))
/** a bed、an iron、milk、socks */
export const aThing = (word: string) => several(word) || MASS.test(word) && !/^bell /.test(word) ? word : `${VOWEL.test(word) ? 'an' : 'a'} ${word}`
export const itIs = (word: string) => several(word) ? `They're ${word}.` : `It's ${aThing(word)}.`
export const whatIs = (word: string) => several(word) ? 'What are these?' : 'What is this?'
/** 一件变几件：chairs、shelves、boxes */
export const more = (word: string) => several(word) ? word : /(?:s|x|ch|sh)$/.test(word) ? `${word}es` : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : /(?:shel|lea|kni|loa)fe?$/.test(word) ? word.replace(/fe?$/, 'ves') : `${word}s`
const COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], SAME: Record<string, string[]> = { one: ['won'], two: ['to', 'too'], four: ['for'], six: ['sex', 'sicks'], eight: ['ate'], ten: ['tan'] }
/** 东西在一个能打开、能装的里面就说 in */
export const within = (base: string, opens = false) => opens || /\b(?:bowl|box|basket|bucket|crate|pantry|holder|fridge|oven|wardrobe|dresser|drawer|cabinets?|suitcase|stand)$/.test(base) && !/^(?:TV|night)/.test(base) ? 'in' : 'on'

/* ---------- 听说的是什么 ---------- */
/** 一句话里有没有这个词，1 是一模一样。识别常把词写成读音相近的，所以按读音比 */
export function mentions(heard: string, want: string) {
  const h = plain(heard).split(' ').filter(Boolean), w = plain(want), n = w.split(' ').length; if (!h.length || !w) return 0
  if (` ${h.join(' ')} `.includes(` ${w} `)) return 1
  const s = sound(w); let top = 0
  for (let k = Math.max(1, n - 1); k <= n + 1; k++) for (let i = 0; i + k <= h.length; i++) { const v = h.slice(i, i + k).join(' '); if (v.replace(/ /g, '') === w.replace(/ /g, '')) return 1; if (s.length > 1) top = Math.max(top, alike(sound(v), s) * 0.98) }
  return top
}
/** 说的是第几个。每个可以有几种说法；都不像就是 -1 */
export function pickHeard(heard: string, keys: string[][], least = 0.72) {
  let best = -1, top = least; keys.forEach((l, i) => { for (const k of l) { const v = mentions(heard, k) + k.length / 1000; if (v > top) { top = v; best = i } } }); return best
}
/** 加东西的说法：add the bed、add bed、put the pillow on the bed、bed 都行。add 常被听成 at、and、had */
const ADD = /^(?:(?:please|ok|now|then|and then) )*(?:(?:can|could) (?:you|we|i) |let's |lets |i (?:want|need|would like)(?: to)? |i'd like(?: to)? |i'll |we need )?(?:please )?(?:(add|added|adding|put|place|bring|get|give me|set|drop|move|build)|(at|and|ad|had|as|i'd|edit))?(?: (?:in|back|me|up|down))? ?/
export function parseAdd(text: string, words: string[][]): { i: number; verb: boolean } {
  const t = plain(text), m = ADD.exec(t), rest = t.slice(m?.[0].length ?? 0)
  // 只看放什么，不看放哪里：Put the pillow on the bed 说的是枕头
  const head = (rest || t).replace(/^(?:the|a|an|some|my) /, '').replace(/ (?:on|in|into|onto|to|at|next to|near|under|by|beside|here|there|please|now)(?: .*)?$/, ''), verb = !!(m?.[1] || m?.[2]) && !!rest
  const i = pickHeard(head, words); return { i: i >= 0 ? i : pickHeard(t, words, 0.85), verb }
}
const NO = /\b(?:no|nope|nah|not|isn't|isnt|aren't|arent)\b/, YES = /\b(?:yes|yeah|yep|yup|yea|sure|right|it is|they are)\b/
export const yesNo = (heard: string) => { const h = plain(heard); return NO.test(h) ? 1 : YES.test(h) ? 0 : -1 }

/* ---------- 出题 ---------- */
/** 房间里的一件东西。base 是它放在谁上面，n 是同样的有几件 */
export interface Fact { word: string; type?: Known['type']; label?: string[]; on?: boolean; base?: string; inside?: boolean; n: number; /** 藏在关着的柜子里 */ shut?: boolean }
export interface Ask { kind: 'what' | 'where' | 'many' | 'open'; word: string; en: string; options: string[]; right: number; /** 每个选项说到哪几个词就算 */ keys: string[][] }
type Rnd = () => number
/** 能不能说 Open / Turn on：掀马桶盖、弹出面包这类有自己的说法，不拿来问 */
const opens = (f: Fact) => f.type === 'open' && /^open/i.test(f.label?.[0] ?? 'Open'), powers = (f: Fact) => f.type === 'toggle' && /^turn/i.test(f.label?.[0] ?? '')
export const mix = <T>(list: T[], rnd: Rnd = Math.random) => { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]] } return l }
const be = (word: string) => several(word) ? 'are' : 'is', it = (word: string) => several(word) ? 'They are' : 'It is'
function choice(kind: Ask['kind'], word: string, en: string, right: [string, string[]], wrong: [string, string[]][], rnd: Rnd): Ask { const all = mix([right, ...wrong], rnd); return { kind, word, en, options: all.map(([s]) => s), right: all.indexOf(right), keys: all.map(([, k]) => k) } }
/** 这件东西能问什么；问不了就是 null。words 是用来当错误选项的 */
export function askAbout(kind: Ask['kind'], f: Fact, facts: Fact[], room = '', rnd: Rnd = Math.random): Ask | null {
  const others = mix([...new Set(facts.map((x) => x.word))].filter((w) => w !== f.word), rnd)
  // 垫在它下面的、放在它上面的都在画面中间，当错误选项会分不清
  if (kind === 'what') { const near = new Set([f.base, ...facts.filter((x) => x.base === f.word).map((x) => x.word)]), l = others.filter((w) => !w.includes(f.word) && !f.word.includes(w) && !near.has(w)).slice(0, 2); return l.length < 2 ? null : choice(kind, f.word, whatIs(f.word), [itIs(f.word), [f.word]], l.map((w) => [itIs(w), [w]]), rnd) }
  if (kind === 'where') {
    const spot = (b: string, i: boolean): [string, string[]] => [`${it(f.word)} ${within(b, i)} the ${b}.`, [b]]; if (!f.base) return null
    const bases = new Map(facts.filter((x) => x.base && x.base !== f.base && x.base !== f.word).map((x) => [x.base!, !!x.inside])); for (const x of facts) if (bases.size < 2 && x.word !== f.base && x.word !== f.word && !x.base && /table|desk|sofa|bed|chair|counter|shelf/.test(x.word)) bases.set(x.word, false)
    const l = mix([...bases], rnd).slice(0, 2); return l.length < 2 ? null : choice(kind, f.word, `Where ${be(f.word)} the ${f.word}?`, spot(f.base, !!f.inside), l.map(([b, i]) => spot(b, i)), rnd)
  }
  if (kind === 'many') {
    if (f.n < 2 || f.n > 10 || several(f.word)) return null; const n = f.n, say = (k: number): [string, string[]] => [k === 1 ? `There is one ${f.word}.` : `There are ${COUNT[k]} ${more(f.word)}.`, [COUNT[k], String(k), ...SAME[COUNT[k]] ?? []]]
    return choice(kind, f.word, `How many ${more(f.word)} are there${room ? ` ${room}` : ''}?`, say(n), mix([n - 1, n + 1, n + 2], rnd).filter((k) => k > 0).slice(0, 2).map(say), rnd)
  }
  const power = powers(f); if (!opens(f) && !power) return null
  const s = several(f.word), B = s ? 'Are' : 'Is', yes = s ? 'Yes, they are.' : 'Yes, it is.', no = s ? "No, they aren't." : "No, it isn't."
  return { kind, word: f.word, en: `${B} the ${f.word} ${power ? 'on' : 'open'}?`, options: [yes, no], right: f.on ? 0 : 1, keys: [['yes'], ['no']] }
}
/** 说的是哪个选项 */
export const answerOf = (a: Ask, heard: string) => a.kind === 'open' ? yesNo(heard) : pickHeard(heard, a.keys)
/** 出一轮，几种问法轮着来，同一个词只问一次 */
export function makeAsks(facts: Fact[], n: number, room = '', rnd: Rnd = Math.random): Ask[] {
  const out: Ask[] = [], used = new Set<string>(), pool = mix(facts, rnd), kinds: Ask['kind'][] = ['what', 'where', 'many', 'open']
  for (let idle = 0, k = 0; out.length < n && idle < kinds.length; k++) {
    const kind = kinds[k % kinds.length]; let got: Ask | null = null
    for (const f of pool) { if (used.has(f.word) || f.shut && kind !== 'where') continue; got = askAbout(kind, f, facts, room, rnd); if (got) { used.add(f.word); break } }
    if (got) { out.push(got); idle = 0 } else idle++
  }
  return out
}
/** 听线索猜：在哪里、能拿来做什么、什么字母开头。房间里只有它符合才行，不然就直接说名字 */
export function clue(f: Fact, facts: Fact[]): string {
  const first = (w: string) => w[0].toUpperCase(), same = facts.filter((x) => x.word !== f.word && x.base === f.base && first(x.word) === first(f.word)); if (same.length) return `Find the ${f.word}.`
  const s = several(f.word), I = s ? 'They' : 'It', does = opens(f) ? `You can open ${s ? 'them' : 'it'}. ` : f.type === 'sit' ? `You can sit on ${s ? 'them' : 'it'}. ` : ''
  return `${f.base ? `${I} ${be(f.word)} ${within(f.base, !!f.inside)} the ${f.base}. ` : ''}${does}${I} start${s ? '' : 's'} with the letter ${first(f.word)}.`
}
/** 让他说的指令。ask 是用哪句中文，见 play.ts */
export interface Order { word: string; ask: 'open' | 'close' | 'on' | 'off' | 'take' | 'where'; want?: 'on' | 'off'; en: string }
export function makeOrders(facts: Fact[], n: number, rnd: Rnd = Math.random): Order[] {
  const out: Order[] = [], kinds = new Map<string, number>()
  for (const f of mix(facts, rnd)) {
    const k: Known = { word: f.word, type: f.type, label: f.label }, ask = opens(f) ? f.on ? 'close' : 'open' : powers(f) ? f.on ? 'off' : 'on' : f.type === 'pick' && !f.shut ? 'take' : 'where'
    if (f.shut && ask !== 'where') continue; if ((kinds.get(ask) ?? 0) >= Math.ceil(n / 3)) continue; kinds.set(ask, (kinds.get(ask) ?? 0) + 1)
    out.push({ word: f.word, ask, want: ask === 'where' ? undefined : f.on && f.type !== 'pick' ? 'off' : 'on', en: ask === 'where' ? `Where ${be(f.word)} the ${f.word}?` : `${phrase(k, !!f.on && f.type !== 'pick')}.` }); if (out.length >= n) break
  }
  return out
}
/** 这句指令说对了没有。right 照做；word 是东西对、动作不对 */
export function checkOrder(o: Order, w: Wish, words: string[]): 'right' | 'word' | 'no' {
  if (!('i' in w) || words[w.i] !== o.word) return 'no'; return o.want ? w.do === 'act' && w.want === o.want ? 'right' : 'word' : w.do === 'find' ? 'right' : 'word'
}

/* ---------- 搭房间 ---------- */
/** 房间里的一种东西：base 是它放在第几种上面，没有就是 -1；size 是多大；keep 是窗户、插座这类不收起来的 */
export interface Block { word: string; base: number; size: number; keep?: boolean }
export const STAY = /^(?:window|curtains|curtain rod|tiles|radiator|rail|hook|outlet|light switch|ceiling light|countertop|cabinets|waiter)$/
/** 按什么顺序搭：大家具先来，再是放在它们上面、里面的，同一件家具上的挨在一起。底下的一定排在上面的前面 */
export function buildOrder(all: Block[]): number[] {
  const on = (i: number) => all[i].base >= 0 && !all[i].keep ? all[i].base : -1, kids = (b: number) => all.map((_, i) => i).filter((i) => !all[i].keep && on(i) === b).sort((p, q) => all[q].size - all[p].size)
  const out = kids(-1), seen = new Set(out), add = (b: number) => { for (const i of kids(b)) if (!seen.has(i)) { seen.add(i); out.push(i) } }
  for (let n = 0; n < out.length; n++) add(out[n])
  // 放在台面、窗台这类不收的东西上的；互相垫着、排不进去的放最后
  for (const [i, b] of all.entries()) if (b.keep) { const from = out.length; add(i); for (let n = from; n < out.length; n++) add(out[n]) }
  for (const [i, b] of all.entries()) if (!b.keep && !seen.has(i)) out.push(i)
  return out
}
/** 谁放在谁上面不能绕圈（毛巾挂在毛巾架上，毛巾架又算在毛巾上），不然两个互相等，永远放不下去。绕回来的那一件当作不靠别人 */
export function untie(bases: number[]): number[] {
  const out = [...bases]; for (let i = 0; i < out.length; i++) { const seen = new Set([i]); for (let k = i; out[k] >= 0; k = out[k]) { if (seen.has(out[k])) { out[k] = -1; break } seen.add(out[k]) } }
  return out
}
/** 读一读：念的是不是这个词，names 是它的几种叫法。整句里有也算；单个词容易认错，错过两次就放宽一点 */
export const readRight = (heard: string, names: string[], misses = 0) => names.some((n) => mentions(heard, n) >= (misses > 1 ? 0.55 : 0.66))
/** 一组几个 */
export const GROUP = 6
export const groups = <T>(list: T[], n = GROUP): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))
/** 拖到离原来的位置多近就算放对，屏幕像素。size 是那件东西在屏幕上有多大，大的宽松一点 */
export const reach = (size: number) => Math.max(58, Math.min(140, size * 0.45))
/** 搭的时候说的话：启蒙两个词，进阶一句话，口语说清楚放在哪 */
export const addLine = (level: Level, word: string, base = '', inside = false) => level === 'kid' ? `Add the ${word}.` : level === 'adult' && base ? `Put the ${word} ${within(base, inside)} the ${base}.` : `Add the ${word}.`

/** 整个房间搭完说一句 */
export const READY = 'Your room is ready!'

/* ---------- 推荐主题 ---------- */
/** 给这个场景推荐几个可以做的主题：看现在在哪个房间、有哪些情景任务和聊天话题。给 Agent 做主题时用 */
export function ideas(level: Level, room: string | undefined, missions: { zh: string }[], talks: { zh: string }[]): string[] {
  const at = room ? `${room}里` : '这里', own = { kid: [`${at}最常见的 5 样东西`, `${at}会动、能打开的东西`, '猜猜我在说哪一件'], teen: [`${at}的东西都放在哪里`, `数一数${at}有几个`, '这些东西是干什么用的'], adult: [`请人帮忙拿${at}的东西`, `给客人介绍${room ?? '这里'}`, '出门前把该关的都关好'] }[level]
  return [...new Set([...own, ...(level === 'kid' ? [] : missions.slice(0, 2).map((m) => m.zh)), ...(level === 'adult' ? talks.slice(0, 2).map((t) => t.zh) : [])])].slice(0, 6)
}
