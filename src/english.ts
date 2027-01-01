// 听懂一句英语想干什么：打字和说话都走这里。只用规则，不联网。
// 语音识别常把一个词写成读音相近的另一个（tray → trey，coat rack → code rack），场景里有哪些词是知道的，按读音就近找回来。

/* ---------- 读音有多像 ---------- */
/** 拼写变成大致的读音，一个字符一个音。大写的是两个字母发一个音；词和词连起来，分词分错了也能对上 */
export function sound(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, '').split(' ').map((w) => w
    .replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^wh/, 'w').replace(/tion|sion/g, 'Sn').replace(/igh/g, 'i').replace(/gh/g, '').replace(/ph/g, 'f').replace(/tch|ch/g, 'C').replace(/sh/g, 'S').replace(/th/g, 'T').replace(/ck/g, 'k').replace(/qu/g, 'kw').replace(/x/g, 'ks').replace(/e[iy]/g, 'a')
    .replace(/dg(?=[eiy])/g, 'J').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/j/g, 'J').replace(/([bcdfgklmnprstvzCSTJ])e(s?)$/, '$1$2').replace(/([^aeiou])le$/, '$1l').replace(/(.)\1+/g, '$1').replace(/[aeiouy]+[wh]?(?![aeiouy])/g, (v) => v[0] === 'y' ? 'i' : v[0]).replace(/(?!^)h/g, '')).join('').replace(/(.)\1+/g, '$1')
}
const V = 'aeiou', NEAR: Record<string, number> = {}
for (const [pairs, cost] of [['bp dt gk vf zs JC TS', 0.25], ['td sS SC Ts Tt Tf Td zJ zT wv mn', 0.4], ['rl nl bv pf gJ dJ tC kC hk rw', 0.6]] as [string, number][]) for (const [a, b] of pairs.split(' ')) NEAR[a + b] = NEAR[b + a] = Math.min(cost, NEAR[a + b] ?? 1)
const gap = (c: string) => V.includes(c) ? 0.35 : c === 'h' || c === 'r' ? 0.5 : 1
const swap = (a: string, b: string) => a === b ? 0 : V.includes(a) && V.includes(b) ? 0.3 : NEAR[a + b] ?? (V.includes(a) || V.includes(b) ? 1.2 : 1)
/** 两串读音有多像，1 是一样，0 是完全不同 */
export function alike(a: string, b: string) {
  if (a === b) return a ? 1 : 0
  let row = [0]; for (const c of b) row.push(row[row.length - 1] + gap(c)); const none = row[row.length - 1]; let total = 0
  for (const c of a) { const next = [row[0] + gap(c)]; total += gap(c); for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + gap(c), next[j - 1] + gap(b[j - 1]), row[j - 1] + swap(c, b[j - 1]))); row = next }
  return Math.max(0, 1 - row[b.length] / Math.max(none, total, 1))
}
export const plain = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()
/** 在一串名字里找最像的那个，不够像就是 -1。写法一样的优先，前面的优先 */
export function nearest(text: string, names: string[], least = 0.68) {
  const p = plain(text).replace(/ /g, ''); if (!p) return -1
  const same = names.findIndex((n) => plain(n).replace(/ /g, '') === p); if (same >= 0) return same
  const s = sound(text); let best = -1, top = least; names.forEach((n, i) => { const v = alike(s, sound(n)); if (v > top) { top = v; best = i } }); return best
}

/* ---------- 想干什么 ---------- */
/** 场景里的一件东西。label 是动作的说法：[没开时, 开着时] */
export interface Known { word: string; aliases?: string[]; type?: 'toggle' | 'open' | 'pick' | 'do' | 'sit'; label?: string[] }
/** i 是第几件东西，room 是第几个房间 */
export type Wish = { do: 'act'; i: number; want: 'on' | 'off' } | { do: 'wrong' | 'find' | 'name'; i: number } | { do: 'go'; room: number } | { do: 'view'; to: 'walk' | 'orbit' } | { do: 'what' | 'stand' | 'drop' | 'help' | 'hello' | 'thanks' | 'lost' }

/** 对着它能说的整句话：Turn on the lamp、Pick up the cup。没有动作的返回空 */
export function phrase(k: Known, on = false): string {
  if (k.type === 'pick') return on ? `Put the ${k.word} back` : `Pick up the ${k.word}`
  if (k.type === 'sit') return on ? 'Stand up' : `Sit on the ${k.word}`
  const l = k.label?.[on ? 1 : 0] ?? ''; if (!l || l.includes('…')) return ''
  return l.split(' ').length > 1 && !/^turn (on|off)$/i.test(l) ? l : `${l} the ${k.word}`
}
const OPEN = 1, POWER = 2, TAKE = 4, SIT = 8, ANY = 15
const VERBS: [RegExp, 'on' | 'off' | 'find' | 'go', number][] = [
  [/^(?:open|unlock)(?: up)? (.+)$/, 'on', OPEN], [/^(?:close|shut)(?: up)? (.+)$/, 'off', OPEN],
  [/^(?:turn|switch|put) on (.+)$/, 'on', POWER], [/^(?:turn|switch) (.+) on$/, 'on', POWER], [/^start (.+)$/, 'on', POWER],
  [/^(?:turn|switch) off (.+)$/, 'off', POWER], [/^(?:turn|switch) (.+) off$/, 'off', POWER], [/^stop (.+)$/, 'off', POWER],
  [/^(?:put|drop)(?: down| back| away)? (.+?)(?: down| back| away)?$/, 'off', TAKE],
  [/^(?:pick up|take|grab|get|hold|bring me|give me|pass me|i want|i need)(?: out)? (.+)$/, 'on', TAKE], [/^pick (.+) up$/, 'on', TAKE],
  [/^sit(?: down)?(?: on| in| at)? (.+)$/, 'on', SIT], [/^use (.+)$/, 'on', ANY],
  [/^(?:where is|where are|where's|wheres|find|look for|look at|show me|point to|is there|are there|can you see|i can see|i see|do you have) (.+)$/, 'find', 0],
  [/^(?:go|walk|come|move|run|get|take me|let's go|lets go)(?: back)?(?: to| into| in| out to)? (.+)$/, 'go', 0], [/^enter (.+)$/, 'go', 0],
]
/** 换看法：从上面看，或者走进去。聊天模型听写出来的可能是中文 */
const WALK = /^(?:(?:go |switch |change )?(?:to |into )?(?:the )?(?:walk|walking|first person|footprint|inside)(?: mode| view)|(?:let me |let's |let us |we )?(?:walk|look|go|step|come) (?:around |in |inside )?(?:around|in|inside)(?: here| (?:the |this )?(?:room|house|place|scene))?|walk)$/
const ABOVE = /^(?:(?:go |switch |change )?(?:to |into )?(?:the )?(?:overview|bird'?s eye|birds eye|top|top down|overhead)(?: mode| view)?|(?:show me |see |look at |i want to see |view )?(?:(?:the )?(?:whole|entire) (?:room|house|place|scene|kitchen)|everything|it all)(?: from (?:above|the top|up there))?|(?:look |view |see it |see |show me )?(?:down )?from (?:above|the top)|zoom out|go (?:back )?up|step (?:back|out)(?: outside)?)$/
const HEADS = ['open', 'close', 'turn on', 'turn off', 'pick up', 'put back', 'take', 'sit on', 'where is', 'find', 'go to', 'show me']
const IT = /^(?:it|this|that|them|these|those|this one|that one|this thing|that thing)$/
const bare = (s: string) => s.replace(/\b(?:the|a|an|my|your|our|some|please|now|too)\b/g, ' ').replace(/\s+/g, ' ').trim()
const fits = (k: Known, kind: number) => kind === ANY ? !!k.type : k.type === 'pick' ? !!(kind & TAKE) : k.type === 'sit' ? !!(kind & SIT) : k.type === 'open' ? !!(kind & OPEN) : k.type === 'toggle' && !!(kind & POWER) && /^(turn|start|play|run|switch)/i.test(k.label?.[0] ?? '')

/**
 * 听懂一句话。things 按「离得近的在前」排好，同名的只留一件；it 是「它」指谁。
 * 先认动作，再在能做这个动作的东西里找读音最近的，所以听错一两个音也对得上。
 */
export function understand(text: string, things: Known[], rooms: string[], it = -1): Wish {
  const names: string[] = [], who: number[] = []
  things.forEach((k, i) => { for (const n of [k.word, ...k.aliases ?? []]) { names.push(n); who.push(i) } })
  const exact = (s: string) => { const p = s.replace(/ /g, ''), all = names.map((n) => plain(n).replace(/ /g, '')), i = all.indexOf(p); return i >= 0 ? i : all.findIndex((m) => m + 's' === p || m === p + 's') }
  /** 说的是哪件东西；能做这个动作的优先 */
  const thing = (s: string, ok: (k: Known) => boolean = () => true): number => {
    const w = bare(s); if (IT.test(s) || IT.test(w)) return it
    const e = exact(w); if (e >= 0) return who[e]
    const short = bare(s.replace(/ (?:in|on|at|from|of|for|under|near|next|by|with|and) .*$/, '')), tries = short && short !== w ? [w, short] : [w]
    for (const t of tries) { const e = exact(t); if (e >= 0) return who[e] }
    for (const t of tries) { const at = names.map((_, n) => n).filter((n) => ok(things[who[n]])), a = nearest(t, at.map((n) => names[n]), 0.64), b = nearest(t, names, 0.68); if (a >= 0) return who[at[a]]; if (b >= 0) return who[b] }
    // 形容词在前面：the big red lamp
    const words = w.split(' '); for (let n = 1; n < words.length; n++) { const e = exact(words.slice(n).join(' ')); if (e >= 0) return who[e] }
    return -1
  }
  const room = (s: string) => { const w = bare(s), same = rooms.findIndex((r) => plain(r) === w); if (same >= 0) return same; const first = rooms.findIndex((r) => plain(r).replace(/ \d+$/, '') === w); return first >= 0 ? first : nearest(w, rooms, 0.7) }

  if (/足迹|走进去|走动|第一人称/.test(text)) return { do: 'view', to: 'walk' }; if (/俯[瞰视]|鸟瞰|全景|从上面看/.test(text)) return { do: 'view', to: 'orbit' }
  let t = plain(text); if (!t) return { do: 'lost' }
  for (let was = ''; was !== t;) { was = t; t = t.replace(/^(?:please|ok|okay|hey|um|uh|well|so|now|and|then|just|can you|could you|will you|would you|can i|can we|may i|i want to|i'd like to|i would like to|let me|let's|lets|i will|i'll|i am going to|i'm going to)\s+(?=\S)/, '').replace(/\s+(?:please|now|for me|thanks|thank you)$/, '') }
  if (/^(?:hello|hi|hey|good (?:morning|afternoon|evening))(?: there)?$/.test(t)) return { do: 'hello' }
  if (/^(?:thanks|thank you)(?: very much| so much)?$/.test(t) && !things.some((k) => k.label?.some((l) => plain(l).endsWith('thank you')))) return { do: 'thanks' }
  if (/^(?:help|help me|what can i (?:say|do))$/.test(t)) return { do: 'help' }
  if (/^(?:what is|what's|whats|what are|what) (?:this|that|it|these|those)(?: called| thing)?$/.test(t)) return { do: 'what' }
  if (/^(?:stand|get) up$/.test(t)) return { do: 'stand' }
  if (/^(?:put|drop) (?:it|this|that|them)(?: down| back| away)?$|^(?:put (?:down|back|away)|drop)(?: it)?$/.test(t)) return { do: 'drop' }
  if (/^sit(?: down)?$/.test(t)) { const i = things.findIndex((k) => k.type === 'sit'); if (i >= 0) return { do: 'act', i, want: 'on' } }

  if (WALK.test(t)) return { do: 'view', to: 'walk' }; if (ABOVE.test(t)) return { do: 'view', to: 'orbit' }

  // 动作自己的说法：Roll the die、Make the bed、Order a coffee
  const said: { i: number; want: 'on' | 'off'; s: string }[] = []
  things.forEach((k, i) => { for (const on of [false, true]) { const s = phrase(k, on); if (s && (k.type === 'do' || k.type === 'toggle' || k.type === 'open')) said.push({ i, want: on ? 'off' : 'on', s: bare(plain(s)) }) } })
  const own = said.findIndex((x) => x.s === bare(t)); if (own >= 0) return { do: 'act', i: said[own].i, want: said[own].want }

  const read = (s: string): Wish | null => {
    for (const [re, what, kind] of VERBS) {
      const m = re.exec(s); if (!m) continue
      if (what === 'go') { const r = room(m[1]); if (r >= 0) return { do: 'go', room: r }; const i = thing(m[1]); if (i >= 0) return { do: 'find', i }; continue }
      if (what === 'find') { const i = thing(m[1]); if (i >= 0) return { do: 'find', i }; const r = room(m[1]); if (r >= 0) return { do: 'go', room: r }; continue }
      const i = thing(m[1], (k) => fits(k, kind)); if (i < 0) continue
      return fits(things[i], kind) ? { do: 'act', i, want: what } : { do: 'wrong', i }
    }
    return null
  }
  const sure = read(t); if (sure && sure.do !== 'wrong') return sure
  // 晾衣夹 clothespins 会听成 close pins：整句更像一件东西的名字，就不是动作
  const whole = nearest(bare(t), names, 0.8); if (whole >= 0) return { do: 'name', i: who[whole] }
  if (sure) return sure
  // 动作听岔了：clothes the door、where ease the sofa
  const w = t.split(' '); for (const n of [2, 1]) if (w.length > n) { const h = nearest(w.slice(0, n).join(' '), HEADS, 0.72); if (h >= 0) { const x = read(`${HEADS[h]} ${w.slice(n).join(' ')}`); if (x) return x } }
  const near = nearest(bare(t), said.map((x) => x.s), 0.8); if (near >= 0) return { do: 'act', i: said[near].i, want: said[near].want }

  const r = rooms.findIndex((x) => plain(x) === bare(t)); if (r >= 0) return { do: 'go', room: r }
  const i = thing(t.replace(/^(?:it is|it's|its|this is|that is|that's|these are|they are|they're|i think it is|i think it's)\s+/, '')); if (i >= 0) return { do: 'name', i }
  // 一整句话里提到了某件东西
  for (let n = Math.min(3, w.length); n; n--) for (let a = 0; a + n <= w.length; a++) { const e = exact(w.slice(a, a + n).join(' ')); if (e >= 0) return { do: 'name', i: who[e] } }
  return { do: 'lost' }
}

/* ---------- 回答 ---------- */
export const plural = (word: string) => /s$/i.test(word) && !/(ss|us|is)$/i.test(word)
export const inRoom = (title: string) => /\d$/.test(title) ? `in ${title}` : /balcony|terrace/i.test(title) ? `on the ${title.toLowerCase()}` : /entrance|door/i.test(title) ? `at the ${title.toLowerCase()}` : `in the ${title.toLowerCase()}`
const be = (word: string) => plural(word) ? 'are' : 'is'
export const askWhere = (word: string) => `Where ${be(word)} the ${word}?`
export const whereIs = (word: string, room?: string, box?: string) => box ? `The ${word} ${be(word)} in the ${box}.` : room ? `The ${word} ${be(word)} ${inRoom(room)}.` : `The ${word} ${be(word)} right here.`
export const thisIs = (word: string) => plural(word) ? `These are the ${word}.` : `This is the ${word}.`
export const roomIs = (title: string) => /\d$/.test(title) ? `This is ${title}.` : `This is the ${title.toLowerCase()}.`
export const already = (word: string, k: Known, want: 'on' | 'off') => k.type === 'pick' ? want === 'on' ? `You already have the ${word}.` : `You don't have the ${word}.` : `The ${word} ${be(word)} already ${k.type === 'open' ? want === 'on' ? 'open' : 'closed' : want}.`
/** 固定的几句，配音页也要列出来 */
export const TALK = { lost: 'Sorry, say that again?', hello: 'Hello! Nice to meet you.', thanks: "You're welcome.", what: 'Tap something first, then ask me.', empty: 'Your hands are empty.', up: 'You are already standing.', walk: 'You are inside now. Take a look around.', above: 'Here is everything from above.' }

/* ---------- 跟读 ---------- */
const LIGHT = /^(?:a|an|the|of|to|is|are|in|on|and|my|it)$/
/** 逐个词看有没有听清。识别会把两个词连成一个、一个拆成两个，都算对；the、a 这类轻读的不挑 */
export function judge(heard: string, target: string): { text: string; ok: boolean }[] {
  const h = plain(heard).split(' ').filter(Boolean), out = target.split(/\s+/).filter(Boolean).map((text) => ({ text, ok: false })), w = out.map((x) => sound(plain(x.text))); let at = 0
  for (let i = 0; i < out.length; i++) {
    if (out[i].ok) continue
    let best = 0.58, to = -1, both = false
    for (let j = at; j < Math.min(h.length, at + 4); j++) for (const n of [1, 2]) {
      const s = sound(h.slice(j, j + n).join(' ')), late = (j - at) * 0.03, v = alike(s, w[i]) - late; if (v > best) { best = v; to = j + n; both = false }
      if (n === 1 && i + 1 < out.length) { const v = alike(s, w[i] + w[i + 1]) - late - 0.05; if (v > best) { best = v; to = j + n; both = true } }
    }
    if (to >= 0) { out[i].ok = true; if (both) out[i + 1].ok = true; at = to }
  }
  for (const [i, x] of out.entries()) if (!x.ok && LIGHT.test(plain(x.text)) && ((out[i - 1]?.ok ?? true) && (out[i + 1]?.ok ?? true)) && h.length) x.ok = true
  return out
}
export const wrongWay = (k: Known) => { const p = phrase(k); return `You can't do that with the ${k.word}.${p ? ` Try this: ${p}.` : ''}` }
/** 显示听到的话。偶尔会把普通的词听成脏话，不给学生看 */
export const tidy = (s: string) => s.replace(/\b(?:fuck|shit|bitch|cunt|dick|cock|pussy|nigg|fag|whore|slut)\w*/gi, '…')
