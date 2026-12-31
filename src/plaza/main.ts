// 场景广场：逛大家做的场景，装到这台设备上就能学。自己的场景在场景页的「分享这个场景」放上来（share.ts）。
import '../style.css'
import '../scroll.css'
import '../platform'
import '../store/store.css'
import './plaza.css'
import { describe, type Card, type Opened } from '../../scripts/share.mjs'
import { tr } from '../i18n.ts'
import { drive } from '../platform'
import { silence, speak } from '../speak'
import { download, file, installed, megabytes, type Installed } from '../store/device'
import { offline } from '../store/offline'
import { $, closeSheet, esc, FRAME, icon, sheet, toast, trapFocus } from '../ui'
import { install, openZip, remove } from './pack'
import { browse, dropSource, get, local, open, shared, type Listed, type Source } from './sources'

type Filter = 'all' | 'here' | 'mine'
let filter: Filter = location.hash === '#here' ? 'here' : 'all', query = '', cards: Listed[] = [], sources: Source[] = [], here: Installed[] = [], loading = true
$('#app').innerHTML = `<div class="store plaza"><header><a class="round" href="./" aria-label="${tr('回到场景')}" title="${tr('回到场景')}">${icon('prev')}</a><h1>${tr('场景广场')}<small lang="en">Scene Plaza</small></h1><button class="round" data-do="import" aria-label="${tr('导入场景')}" title="${tr('导入场景')}">${icon('into')}</button></header>
  <main><p class="hint">${tr('大家做好的场景都在这里，点开看看有什么，装上就能学。在场景里点「…」里的「分享这个场景」，就能把自己的放上来。')}</p>
  <label class="find">${icon('search')}<input type="search" aria-label="${tr('搜索场景')}" placeholder="${tr('搜名字、介绍或里面的单词')}" autocomplete="off" autocapitalize="off"></label><div class="filters"></div><div class="grid"></div><footer></footer></main></div>${FRAME}`
document.title = `${tr('场景广场')} · 图舌场景`
const main = $('main'), fail = (e: unknown) => { if ((e as Error).name !== 'AbortError') toast((e as Error).message) }

/** 装在设备上的图，要先从本地取出来 */
const kept = new Map<string, string>()
async function pictures(p: Installed) { return (await Promise.all(p.scene!.card.shots.map(async (s) => { const k = `s:${p.id}/${s}@${p.v}`; if (!kept.has(k)) { const b = await file(`s:${p.id}/${s}`); if (b) kept.set(k, URL.createObjectURL(new Blob([b]))) } return kept.get(k) ?? '' }))).filter(Boolean) }
const mine = (c: Listed) => here.find((p) => p.scene?.src === c.src && p.scene.of === c.of)
/** 列出来的一格：广场上的，或者只在这台设备上的 */
interface Cell { key: string; card: Card; got?: Installed; listed?: Listed; shots: string[] }
let cells: Cell[] = []
async function build() {
  const out: Cell[] = cards.map((c) => ({ key: `${c.src} ${c.of}`, card: c, listed: c, got: mine(c), shots: c.shots }))
  for (const p of here) if (!out.some((x) => x.got === p)) out.push({ key: p.key, card: p.scene!.card, got: p, shots: await pictures(p) })
  // 装好的场景，仓库里的图没有网就看不到，用本地的
  for (const c of out) if (c.got && c.listed) { const own = await pictures(c.got); if (own.length) c.shots = own }
  cells = out.sort((a, b) => Number(!!a.card.builtin) - Number(!!b.card.builtin) || (b.got?.at ?? b.card.at) - (a.got?.at ?? a.card.at))
}
const fits = (c: Cell) => (filter === 'all' || (filter === 'here' ? !!c.got : !!c.card.mine)) && query.toLowerCase().split(/\s+/).every((w) => !w || [c.card.title, c.card.zh, c.card.about.zh, c.card.about.en, c.card.author, ...c.card.words.flatMap((x) => [x.w, x.zh])].join(' ').toLowerCase().includes(w))
const img = (src: string, alt = '') => `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
const cover = (c: Cell) => c.shots[0] ? img(c.shots[0]) : `<i class="blank">${icon('layers')}</i>`
const newer = (c: Cell) => !!(c.got && c.listed && c.listed.v && c.listed.v !== c.got.v)
function draw() {
  if (filter === 'mine' && !cards.some((c) => c.mine) && !loading) filter = 'all'
  const list = cells.filter(fits), tabs: [Filter, string][] = [['all', tr('全部')], ['here', tr('已安装')], ...(cards.some((c) => c.mine) ? [['mine', tr('我放的')] as [Filter, string]] : [])]
  $('.filters').innerHTML = tabs.map(([k, t]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${t}</button>`).join('')
  $('.grid').innerHTML = list.map((c) => `<button class="scene" data-open="${cells.indexOf(c)}"><span class="cover">${cover(c)}${c.got ? `<em>${newer(c) ? tr('有更新') : tr('已安装')}</em>` : c.card.builtin ? `<em class="plain">${tr('自带')}</em>` : ''}</span><b lang="en">${esc(c.card.title)}</b>${c.card.zh ? `<span class="zh">${esc(c.card.zh)}</span>` : ''}<small>${tr('{0} 个词', c.card.words.length)}${c.card.voice ? ` · ${tr('带配音')}` : ''}${c.card.author ? ` · ${esc(c.card.author)}` : ''}</small></button>`).join('') || `<p class="empty">${loading ? tr('正在读取…') : filter === 'here' ? tr('还没有装场景。到「全部」里挑一个，或者用右上角导入场景包。') : tr('没有找到')}</p>`
  const bad = sources.filter((s) => s.error && s.mine)
  $('footer').innerHTML = `${tr('场景里只有模型、文字和声音，不含程序。装上的存在这台设备里，断网也能学。')}${bad.length ? `<br>${bad.map((s) => `${esc(s.name)}：${esc(s.error!)}`).join('<br>')}` : ''}<br><button class="link" data-do="sources">${tr('管理仓库')}</button>`
}
async function reload() { here = (await installed()).filter((p) => p.kind === 'scene' && p.scene); await build(); draw() }

/* ---------- 看一个场景 ---------- */
const doing = new Map<string, { at: number; stop: AbortController }>()
let looking: { key: string; opened?: { o: Opened; data: Uint8Array } } | null = null
const go = (id: string) => `./?scene=${encodeURIComponent(id)}`
function buttons(c: Cell | null, opened: boolean) {
  const run = c && doing.get(c.key); if (run) return `<button class="act plain" data-stop="${esc(c!.key)}"><progress max="1" value="${run.at}"></progress><span>${tr('停止下载')}</span></button>`
  if (opened) return `<button class="act" data-do="install">${icon('into')}${tr('装到这台设备')}</button>`
  if (c!.card.builtin) return `<a class="act" href="${go(c!.card.id)}">${tr('去学')}</a>`
  const take = c!.card.mine && c!.listed && shared(c!.listed) ? `<button class="act plain" data-do="take">${tr('从广场拿下来')}</button>` : ''
  if (c!.got) return `${newer(c!) ? `<button class="act" data-do="get">${icon('into')}${tr('更新')} · ${megabytes(c!.card.bytes)}</button>` : ''}<a class="act${newer(c!) ? ' plain' : ''}" href="${go(c!.got.id)}">${tr('去学')}</a><button class="act plain" data-do="drop">${icon('trash')}${tr('从这台设备删除')}</button>${take}`
  return `${c!.listed?.url ? `<button class="act" data-do="get">${icon('into')}${tr('装到这台设备')} · ${megabytes(c!.card.bytes)}</button>` : ''}${take}`
}
/** 一个场景里有什么：图、介绍、单词、任务、配音、用了谁的模型 */
function view(card: Omit<Card, 'id'>, shots: string[], foot: string) {
  const rooms = card.rooms.length > 1 ? [...card.rooms.map((r) => [r, card.words.filter((w) => w.r === r.id)] as const), [{ id: '', title: '', zh: '' }, card.words.filter((w) => !card.rooms.some((r) => r.id === w.r))] as const].filter(([, w]) => w.length) : [[{ id: '', title: '', zh: '' }, card.words] as const]
  const facts = [[card.words.length, tr('个词')], [card.rooms.length > 1 ? card.rooms.length : 0, tr('个房间')], [card.acts, tr('件能动手')], [card.missions.length, tr('个情景任务')], [card.lessons, tr('个小课堂')]].filter(([n]) => n)
  sheet(`<h3>${esc(card.title)}${card.zh ? `<small>${esc(card.zh)}</small>` : ''}</h3><div class="look">${shots.length ? `<div class="shots" tabindex="0">${shots.map((s, k) => img(s, tr('第 {0} 张图', k + 1))).join('')}</div>` : ''}
    ${card.author ? `<p class="by">${tr('{0} 做的', esc(card.author))}${card.from ? ` · ${tr('改自「{0}」', esc(card.from.zh || card.from.title))}${card.from.author ? `（${esc(card.from.author)}）` : ''}` : ''}</p>` : ''}
    ${card.about.zh ? `<p class="about">${esc(card.about.zh)}</p>` : ''}${card.about.en ? `<p class="about en" lang="en">${esc(card.about.en)}</p>` : ''}
    <ul class="facts">${facts.map(([n, t]) => `<li><b>${n}</b>${t}</li>`).join('')}</ul>
    ${card.voice ? `<p class="says">${icon('speaker')}${tr('带着「{0}」的配音，{1} 句', esc(card.voice.name || card.author), card.voice.count)}</p>` : ''}
    <h4>${tr('里面的单词')}</h4>${rooms.map(([r, w]) => `${r.title ? `<h5><span lang="en">${esc(r.title)}</span> ${esc(r.zh)}</h5>` : ''}<div class="chips">${w.map((x) => `<button data-say="${esc(x.w)}"><b lang="en">${esc(x.w)}</b>${esc(x.zh)}</button>`).join('')}</div>`).join('')}
    ${card.missions.length ? `<h4>${tr('情景任务')}</h4><ul class="tasks">${card.missions.map((m) => `<li><b lang="en">${esc(m.title)}</b> ${esc(m.zh)}</li>`).join('')}</ul>` : ''}
    ${card.credits.length ? `<details class="credit"><summary>${tr('用到的 3D 模型，{0} 位作者', card.credits.length)}</summary>${card.credits.map((x) => `<p>${esc(x)}</p>`).join('')}</details>` : ''}</div><div class="foot">${foot}</div>`, true)
}
function look(c: Cell) { looking = { key: c.key }; view(c.card, c.shots, buttons(c, false)) }
const now = () => cells.find((c) => c.key === looking?.key) ?? null
const foot = () => { const c = now(); if (c && !looking?.opened && !$('.sheet').hidden) $('.foot').innerHTML = buttons(c, false) }
async function fetchIt(c: Cell) {
  const l = c.listed!, stop = new AbortController(), run = { at: 0, stop }; if (doing.has(c.key)) return; doing.set(c.key, run); foot()
  try {
    // 别的网站先问一声，读不了能说清楚
    if (!local(l.url!)) { const r = await get(l.url!, stop.signal); await r.body?.cancel() }
    const data = await download(l.url!, (n) => { run.at = n; const p = looking?.key === c.key && document.querySelector<HTMLProgressElement>('.foot progress'); if (p) p.value = n }, stop.signal), id = await install(openZip(data), data, { src: l.src, of: l.of, v: l.v })
    doing.delete(c.key); await reload(); done(id, c.card.zh || c.card.title)
  } catch (e) { fail(e) } finally { doing.delete(c.key); foot() }
}
const done = (id: string, name: string) => toast(tr('「{0}」装好了', name), () => { location.href = go(id) }, false, tr('去学'))

/* ---------- 导入 ---------- */
function importSheet() {
  looking = null
  sheet(`<h3>${tr('导入场景')}</h3><div class="imp"><p class="lead">${tr('别人发给你的场景包（.zip），不用解压。')}</p><div class="menu">${drive ? `<button data-from="disk">${icon('cloud')}<span><b>${esc(drive.name)}</b><small>${tr('选场景包')}</small></span></button>` : ''}<button data-from="local">${icon('into')}<span><b>${tr('从文件导入')}</b><small>${tr('选场景包')}</small></span></button></div><input type="file" hidden>
    <form class="form"><label>${tr('或者贴网址：场景包，或别人的场景仓库')}<input name="url" type="url" inputmode="url" placeholder="https://" autocomplete="off" autocapitalize="off" required></label><button class="act">${tr('打开')}</button></form><p class="busy" role="status" hidden></p></div>`)
  const box = $('.imp'), input = box.querySelector<HTMLInputElement>('[type=file]')!, busy = box.querySelector<HTMLElement>('.busy')!, say = (s: string) => { busy.hidden = !s; busy.textContent = s }
  const take = async (b: Blob | null | undefined) => { if (!b) return; say(tr('正在读取…')); try { preview(new Uint8Array(await b.arrayBuffer())) } catch (e) { say((e as Error).message) } }
  input.onchange = () => { const f = input.files?.[0]; input.value = ''; void take(f) }
  box.querySelector<HTMLElement>('.menu')!.onclick = (e) => { const from = (e.target as Element).closest<HTMLElement>('[data-from]')?.dataset.from; if (from === 'local') input.click(); else if (from === 'disk') drive?.pick('zip').then(take, (x: Error) => say(x.message)) }
  box.querySelector('form')!.onsubmit = async (e) => {
    e.preventDefault(); say(tr('正在读取…'))
    try { const r = await open(box.querySelector<HTMLInputElement>('[name=url]')!.value); if ('pack' in r) preview(r.pack); else { closeSheet(); toast(tr('加上了「{0}」，{1} 个场景', r.added, r.count)); await refresh() } } catch (x) { say((x as Error).message) }
  }
}
/** 先看看里面有什么，再决定装不装 */
const temp: string[] = []
function preview(data: Uint8Array) {
  const o = openZip(data); for (const u of temp.splice(0)) URL.revokeObjectURL(u); for (const b of o.shots) temp.push(URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>])))
  looking = { key: '', opened: { o, data } }; view({ ...describe(o), shots: [], bytes: data.length, v: '', at: 0 }, temp, buttons(null, true))
}
function sourcesSheet() {
  sheet(`<h3>${tr('管理仓库')}</h3><p class="lead">${tr('仓库是别人放场景的地方，一个网址就是一个。加上以后，里面的场景会一起列在广场上。')}</p><ul class="repos">${sources.map((s) => `<li><span><b>${esc(s.name)}</b><small>${esc(s.error ?? tr('{0} 个场景', s.count))}</small><small>${esc(new URL(s.url).host)}</small></span>${s.mine ? `<button class="round" data-unlist="${esc(s.url)}" aria-label="${tr('去掉「{0}」', esc(s.name))}">${icon('trash')}</button>` : ''}</li>`).join('')}</ul><button class="act" data-do="import">${icon('plus')}${tr('加一个仓库')}</button>`)
}

async function refresh() { loading = true; cards = []; sources = []; await browse((c, s) => { cards = c; sources = s; void reload() }); loading = false; await reload() }
main.onclick = (e) => {
  const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return
  if (d.filter) { filter = d.filter as Filter; history.replaceState(null, '', filter === 'here' ? '#here' : location.pathname); draw() }
  else if (d.open) look(cells[+d.open]); else if (d.do === 'sources') sourcesSheet()
}
$('header [data-do]').onclick = importSheet
$<HTMLInputElement>('.find input').oninput = (e) => { query = (e.target as HTMLInputElement).value.trim(); draw() }
$('.sheet').onclick = async (e) => {
  const t = e.target as Element; if (t === $('.sheet') || t.closest('[data-close]')) { silence(); closeSheet(); looking = null; return }
  const d = t.closest<HTMLElement>('button')?.dataset, c = now(); if (!d) return
  if (d.say) speak(d.say)
  else if (d.stop) doing.get(d.stop)?.stop.abort()
  else if (d.unlist) { dropSource(d.unlist); closeSheet(); void refresh() }
  else if (d.do === 'import') importSheet()
  else if (d.do === 'get' && c) void fetchIt(c)
  else if (d.do === 'install' && looking?.opened) { const { o, data } = looking.opened; $('.foot').innerHTML = `<p class="busy">${tr('正在装…')}</p>`; try { const id = await install(o, data); closeSheet(); looking = null; await reload(); done(id, o.scene.zh) } catch (x) { fail(x); $('.foot').innerHTML = buttons(null, true) } }
  else if (d.do === 'drop' && c?.got) sure(tr('删除「{0}」？', c.card.zh || c.card.title), tr('只删这台设备上的，在它上面换过的模型和加的单词也会一起删掉。'), async () => { await remove(c.got!); await reload(); toast(tr('已删除')) })
  else if (d.do === 'take' && c?.listed) sure(tr('把「{0}」从广场拿下来？', c.card.zh || c.card.title), tr('别人就看不到了，已经装上的不受影响。'), async () => { const r = await fetch(`api/plaza/${c.listed!.of}`, { method: 'DELETE' }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tr('没有成功')); await refresh() })
}
function sure(title: string, note: string, run: () => Promise<void>) {
  sheet(`<h3>${esc(title)}</h3><p class="lead">${esc(note)}</p><div class="two"><button class="act plain" data-close>${tr('取消')}</button><button class="act danger" data-yes>${tr('确定')}</button></div>`)
  $('.panel').onclick = (e) => { if ((e.target as Element).closest('[data-yes]')) { closeSheet(); looking = null; run().catch(fail) } }
}
addEventListener('keydown', (e) => { trapFocus(e); if (e.key === 'Escape') { silence(); closeSheet(); looking = null } })

await reload(); await refresh(); offline()
