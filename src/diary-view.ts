// 学习记录的页面：按天往回看，说的、点的、答的都在，能重听。
import { before, clear, read, sync, type Entry, type Kind } from './diary'
import { plain } from './english.ts'
import { lang, tk, tr } from './i18n.ts'
import { SERVER, speak } from './speak'
import { $, esc, icon, sheet, toast } from './ui'

const NAME: Record<Kind, string> = { say: tk('说'), miss: tk('说'), read: tk('跟读'), tap: tk('动手'), word: tk('看词'), find: tk('找物'), task: tk('任务'), lesson: tk('课堂'), chat: tk('聊天'), play: tk('玩一玩') }
const FILTER = { all: () => true, mine: (e: Entry) => ['say', 'miss', 'read', 'chat'].includes(e.k), wrong: (e: Entry) => e.ok === 0 }
const DAY = 86_400_000, midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)
function dayName(at: number) {
  const n = Math.round((midnight(Date.now()) - midnight(at)) / DAY), d = new Date(at)
  const date = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', weekday: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(d)
  return n === 0 ? `${tr('今天')} · ${date}` : n === 1 ? `${tr('昨天')} · ${date}` : date
}
/** 跟读时没听清的词标出来 */
const marked = (en: string, heard = '') => { const got = new Set(plain(heard).split(' ')); return en.split(' ').map((w) => plain(w).split(' ').every((x) => got.has(x)) ? esc(w) : `<u>${esc(w)}</u>`).join(' ') }
function row(e: Entry) {
  const word = e.w ? `${e.w}${e.zh ? ` ${e.zh}` : ''}` : ''; let main = esc(e.en ?? ''), sub = '', play = e.en ?? ''
  if (e.k === 'say') { sub = e.say ?? ''; if (!e.ok && !e.w) sub = `${tr('没听懂')} · ${sub}` }
  else if (e.k === 'miss') { main = `<em>${e.say === 'silent' ? tr('麦克风没有声音') : tr('没听清')}</em>`; play = '' }
  else if (e.k === 'read') { if (!e.ok) { main = marked(e.en!, e.say); sub = tr('听成：{0}', e.say ?? '') } else sub = tr('每个词都听清了') }
  else if (e.k === 'tap') sub = word
  else if (e.k === 'word') { main = esc(e.w ?? ''); sub = e.zh ?? ''; play = e.w ?? '' }
  else if (e.k === 'lesson' || e.k === 'chat') sub = e.say ?? ''
  else sub = e.ok ? word : tr('答成了 {0}', e.say ?? '')
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', hour12: false }).format(e.at), how = e.k === 'say' && e.by !== 'voice' ? e.by === 'type' ? tr('打字') : tr('点例句') : tr(NAME[e.k])
  return `<li class="${e.ok === 0 ? 'no' : e.ok ? 'yes' : ''}"><time>${time}</time><button ${play ? `data-play="${esc(play)}"` : 'disabled'}><small class="how">${how}</small><b lang="en">${main}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</button>${e.ok === undefined ? '' : `<i role="img" aria-label="${e.ok ? tr('对') : tr('不对')}">${icon(e.ok ? 'check' : 'close')}</i>`}</li>`
}
function section(day: number, list: Entry[], shown: Entry[], find: (w: string) => string | undefined) {
  const said = list.filter((e) => e.k === 'say' && e.by !== 'try' || e.k === 'miss' || e.k === 'chat'), good = said.filter((e) => e.ok || e.k === 'chat').length, words = new Map<string, string>(); for (const e of [...list].reverse()) if (e.w && e.ok !== 0) words.set(e.w, e.zh ?? '')
  const wrong = list.filter((e) => e.ok === 0).length, facts = [said.length && tr('说了 {0} 句，听懂 {1} 句', said.length, good), words.size && tr('学了 {0} 个词', words.size), wrong && tr('{0} 次没做对', wrong)].filter(Boolean).join(' · ')
  const chips = [...words].map(([w, zh]) => { const id = find(w); return `<button ${id ? `data-go="${esc(id)}"` : `data-play="${esc(w)}"`}><b lang="en">${esc(w)}</b>${zh ? ` ${esc(zh)}` : ''}</button>` })
  return `<section><h4>${dayName(day)}</h4><p class="lead">${facts}</p>${chips.length ? `<div class="learned">${chips.join('')}</div>` : ''}<ol>${shown.map(row).join('')}</ol></section>`
}

/** find：这个单词在现在的场景里是哪件东西，点了带过去 */
export async function openDiary(find: (word: string) => string | undefined) {
  sheet(`<h3>${tr('学习记录')}</h3><div class="diary"><div class="filters"><button data-show="all">${tr('全部')}</button><button data-show="mine">${tr('我说的')}</button><button data-show="wrong">${tr('没做对的')}</button></div><div class="days"></div><button class="act plain" data-older hidden>${tr('更早的')}</button><p class="lead below"></p></div>`, true)
  const root = $('.diary'), days = root.querySelector<HTMLElement>('.days')!, older = root.querySelector<HTMLElement>('[data-older]')!, foot = root.querySelector<HTMLElement>('.below')!
  let from = midnight(Date.now()) - 6 * DAY, show: keyof typeof FILTER = 'all', sure = 0, turn = 0
  async function draw() {
    const me = ++turn; let list = await read(from); const prev = await before(from)
    // 这几天没有，就直接翻到最近有的那几天
    if (!list.length && prev) { from = midnight(prev) - 6 * DAY; return draw() }
    if (me !== turn || !root.isConnected) return
    const by = new Map<number, Entry[]>(); for (const e of list) { const d = midnight(e.at); by.set(d, [...by.get(d) ?? [], e]) }
    root.querySelectorAll<HTMLElement>('[data-show]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.show === show)))
    const html = [...by].map(([d, l]) => [d, l, l.filter(FILTER[show])] as const).filter(([, , l]) => l.length).map(([d, l, s]) => section(d, l, s, find)).join('')
    days.innerHTML = html || `<p class="empty">${list.length ? show === 'wrong' ? tr('这几天没有做错的。') : tr('这几天还没有开口说。') : tr('还没有记录。说一句英语，或者点一件东西，就会记在这里。')}</p>`
    older.hidden = !prev; foot.innerHTML = list.length ? `${SERVER ? tr('只记文字，不留录音。存在这台设备和你自己的后台里，几台设备合在一起看。') : tr('只记文字，不留录音，存在这台设备上。')} <button data-clear>${tr('清空记录')}</button>` : ''
  }
  root.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return
    if (b.dataset.play) speak(b.dataset.play); else if (b.dataset.show) { show = b.dataset.show as typeof show; void draw() } else if (b.hasAttribute('data-older')) { from -= 30 * DAY; void draw() }
    else if (b.hasAttribute('data-clear')) { if (Date.now() - sure > 5000) { sure = Date.now(); b.textContent = tr('再点一次就全部清空，找不回来'); return } clear().then(draw, () => toast(tr('没有清空，要连上网才行'))) }
  }
  await draw(); if (await sync() && root.isConnected) await draw()
}
