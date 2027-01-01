// 配音页：左边是一套套配音，右边是这一套里的所有单词和句子。
import '../style.css'
import '../scroll.css'
import '../platform'
import './dub.css'
import { $, closeSheet, esc, FRAME, icon, sheet, toast, trapFocus } from '../ui'
import { call, loadLines, type DubSet, type Kind, type Line, type Lines, type Overview, type Progress } from './api'
import { bindSources, exportSheet, sources } from '../transfer'
import { readVoiceFile, talkVoices, type Voice } from './voices'

const KINDS: Record<Kind, string> = { word: '单词', example: '例句', task: '任务', find: '听音找物', action: '动作', lesson: '小课堂', talk: '说英语', play: '玩一玩' }
type State = 'done' | 'old' | 'failed' | 'queued' | 'none'
let book: Lines = { scenes: {}, lines: [] }, view: Overview = { sets: [], using: 'system', speech: { ok: true } }
let id = '', have: Progress['have'] = {}, failed: Record<string, string> = {}, queue = new Set<string>(), since = 0
let kind: Kind | '' = '', scene = '', state: '' | 'todo' | 'done' | 'failed' = '', query = '', checked = new Set<string>(), shown: Line[] = []

$('#app').innerHTML = `<div class="dub"><aside class="shelf"><header><a class="round" href="./" aria-label="回到场景" title="回到场景">${icon('prev')}</a><h1>配音</h1><button class="round" data-do="import" aria-label="导入配音" title="导入配音">${icon('into')}</button></header>
  <p class="warn" id="speech" hidden></p><ul id="sets"></ul><button class="act" data-do="new">${icon('plus')}新建配音</button></aside>
  <main class="main"><section id="head"></section><section id="tools"></section><ul id="lines"></ul><footer id="picked" hidden></footer></main></div>${FRAME}`
const wide = matchMedia('(min-width: 860px)'), cur = () => view.sets.find((s) => s.id === id)
const safe = <A extends unknown[]>(fn: (...a: A) => Promise<unknown>) => (...a: A) => { fn(...a).catch((e: Error) => toast(e.message)) }
const face = (s: DubSet) => s.avatar ? `<img src="api/dub/sets/${s.id}/avatar?v=${s.rev}" alt="" loading="lazy">` : `<i>${icon('mic')}</i>`
const voiceName = (v: { name: string; zh: string }) => v.zh && v.zh !== v.name ? `${v.zh} ${v.name}` : v.name

/* ---------- 试听：全页只有一个播放器 ---------- */
const player = new Audio(); let playing = '', from: HTMLElement | null = null
function hush() { player.pause(); from?.classList.remove('on', 'wait'); if (from) from.innerHTML = icon('play'); from = null; playing = '' }
function listen(url: string, button: HTMLElement) {
  if (playing === url) return hush()
  hush(); playing = url; from = button; button.classList.add('on', 'wait'); button.innerHTML = icon('stop')
  player.src = url; player.play().catch((e) => { if (e.name !== 'AbortError' && playing === url) { hush(); toast('这一句放不出来') } })
}
player.onplaying = () => from?.classList.remove('wait'); player.onended = hush

/* ---------- 左边 ---------- */
const percent = (s: DubSet) => s.total ? Math.floor(s.done / s.total * 100) : 0
const progress = (s: DubSet) => s.error ? '停下了' : s.left ? `正在配 · 还剩 ${s.left}` : s.done === s.total ? '全部配好' : `${s.done} / ${s.total}`
function renderSets() {
  $('#speech').hidden = view.speech.ok; $('#speech').textContent = view.speech.ok ? '' : `现在不能配新的：${view.speech.message}`
  $('#sets').innerHTML = view.sets.map((s) => `<li><button data-set="${s.id}" aria-current="${s.id === id}">${face(s)}<span><b>${esc(s.name)}</b><small>${esc(progress(s))}</small><progress max="100" value="${percent(s)}"></progress></span>${view.using === s.id ? '<em>正在用</em>' : ''}</button></li>`).join('')
    || '<li class="none">还没有配音。选一个喜欢的音色，就能给所有单词和句子配上。可以建好几套，例如「小孩」「老师」，随时切换。</li><li class="look"><button class="act plain" data-do="look">看看要配的内容</button></li>'
}

/* ---------- 右边 ---------- */
const stateOf = (k: string): State => queue.has(k) ? 'queued' : have[k] ? have[k][1] ? 'done' : 'old' : failed[k] ? 'failed' : 'none'
let pace: { at: number; left: number } | null = null
function eta(s: DubSet) {
  if (!pace || s.left > pace.left) pace = { at: Date.now(), left: s.left }
  const did = pace.left - s.left, ms = Date.now() - pace.at; if (did < 8) return ''
  const min = Math.ceil(s.left * ms / did / 60_000); return min > 1 ? `，约 ${min} 分钟` : '，不到 1 分钟'
}
function renderHead() {
  const s = cur(), el = $('#head')
  if (!s) { el.innerHTML = `<div class="who"><button class="round back" data-do="back" aria-label="返回">${icon('prev')}</button><div><h2>要配音的内容</h2><p>${book.lines.length} 条，建一套配音就能开始</p></div></div>`; return }
  const todo = s.total - s.done
  el.innerHTML = `<div class="who"><button class="round back" data-do="back" aria-label="返回">${icon('prev')}</button>${face(s)}<div><h2>${esc(s.name)}</h2><p>音色 · ${esc(voiceName(s.voice))}</p></div>
      <button class="round" data-play="api/dub/sets/${s.id}/voice?v=${s.rev}" aria-label="试听音色" title="试听音色">${icon('play')}</button><button class="round" data-do="more" aria-label="更多" title="更多">${icon('more')}</button></div>
    ${s.error ? `<div class="run bad"><p>停下了：${esc(s.error)}。还剩 ${s.left} 条</p><button data-do="resume">继续</button><button data-do="stop">不配了</button></div>`
      : s.left ? `<div class="run"><p>正在配音，还剩 ${s.left} 条${eta(s)}。关掉页面也会继续</p><button data-do="stop">停止</button><progress max="${s.total}" value="${s.done}"></progress></div>` : ''}
    <div class="two">${view.using === s.id ? `<button class="act plain" disabled>${icon('check')}正在用这套</button>` : `<button class="act plain" data-do="use" ${Object.keys(have).length ? '' : 'disabled'}>用这套</button>`}
      ${s.left ? '' : todo ? `<button class="act" data-do="all">${icon('mic')}一键配音 · ${todo} 条</button>` : `<button class="act soft" data-do="export">${icon('out')}导出</button>`}</div>`
  if (playing && from && !from.isConnected) { const b = el.querySelector<HTMLElement>(`[data-play="${playing}"]`); if (b) { from = b; b.classList.add('on'); b.innerHTML = icon('stop') } }
}
function match() {
  const q = query.trim().toLowerCase()
  const fits = (l: Line) => (!scene || l.scenes.includes(scene)) && (!q || l.en.toLowerCase().includes(q) || l.zh.includes(q)) && (!state || !id || (state === 'done' ? stateOf(l.key) === 'done' : state === 'failed' ? stateOf(l.key) === 'failed' : stateOf(l.key) !== 'done'))
  const base = book.lines.filter(fits); shown = kind ? base.filter((l) => l.kind === kind) : base; return base
}
function renderTools() {
  const base = match(), n = (k: Kind) => base.filter((l) => l.kind === k).length, s = cur()
  const box = $('#tools'); if (!box.innerHTML) box.innerHTML = `<label class="find">${icon('search')}<input type="search" aria-label="搜索" placeholder="搜英文或中文"></label><div class="chips" id="kinds"></div><div class="sift"><select id="scene" aria-label="场景"><option value="">全部场景</option>${Object.entries(book.scenes).map(([k, zh]) => `<option value="${esc(k)}">${esc(zh)}</option>`).join('')}</select><select id="state" aria-label="状态"></select><button id="every" role="checkbox"></button></div>`
  $('#kinds').innerHTML = `<button data-kind="" aria-pressed="${!kind}">全部 ${base.length}</button>${(Object.keys(KINDS) as Kind[]).map((k) => `<button data-kind="${k}" aria-pressed="${kind === k}">${KINDS[k]} ${n(k)}</button>`).join('')}`
  $('#state').hidden = !s; $('#state').innerHTML = [['', '全部状态'], ['todo', '没配的'], ['done', '配好的'], ...(s?.failed || state === 'failed' ? [['failed', '没配成的']] : [])].map(([v, t]) => `<option value="${v}" ${state === v ? 'selected' : ''}>${t}</option>`).join('')
  renderPicked()
}
function renderPicked() {
  const s = cur(), all = shown.length > 0 && shown.every((l) => checked.has(l.key)), b = $('#every'); b.hidden = !s || !shown.length; b.setAttribute('aria-checked', String(all)); b.innerHTML = `<i>${icon('check')}</i>全选 ${shown.length} 条`
  const bar = $('#picked'); bar.hidden = !s || !checked.size; if (!s) return
  const fresh = [...checked].filter((k) => stateOf(k) !== 'done' && !queue.has(k)).length
  bar.innerHTML = `<p>已选 ${checked.size} 条</p><button data-do="clear">取消</button><button data-do="again" title="配过的也重新配">重配 ${checked.size}</button><button class="go" data-do="some" ${fresh ? '' : 'disabled'}>${icon('mic')}配音 ${fresh || ''}</button>`
}
const LABEL: Record<State, string> = { done: '', old: '旧音色', failed: '没配成', queued: '排队中', none: '没配' }
function fill(li: HTMLElement, l: Line) {
  const st = id ? stateOf(l.key) : 'none', h = have[l.key]
  li.className = `${st}${checked.has(l.key) ? ' picked' : ''}`
  li.innerHTML = `${id ? `<button class="tick" role="checkbox" aria-checked="${checked.has(l.key)}" aria-label="选中"><i>${icon('check')}</i></button>` : ''}<div><b lang="en">${esc(l.en)}</b><span>${esc(l.zh)}</span></div>${id ? `<small ${st === 'failed' ? `title="${esc(failed[l.key])}"` : ''}>${st === 'done' ? `${h[0].toFixed(1)} 秒` : LABEL[st]}</small>
    ${h ? `<button class="round" data-play="api/dub/sets/${id}/say?t=${encodeURIComponent(l.en)}&at=${h[2]}" aria-label="播放">${icon('play')}</button><button class="round redo" data-one aria-label="重新配这一条" title="重新配这一条">${icon('redo')}</button>` : `<button class="round" data-one aria-label="配这一条" title="配这一条" ${st === 'queued' ? 'disabled' : ''}>${icon('mic')}</button>`}` : ''}`
}
const rows = new Map<string, HTMLElement>()
function renderLines() {
  match(); rows.clear(); hush(); const frag = document.createDocumentFragment()
  for (const l of shown) { const li = document.createElement('li'); li.dataset.k = l.key; fill(li, l); rows.set(l.key, li); frag.append(li) }
  $('#lines').replaceChildren(frag); $('#lines').scrollTop = 0
  if (!shown.length) $('#lines').innerHTML = `<li class="empty">${state === 'todo' ? '都配好了' : '没找到'}</li>`
}
const byKey = new Map<string, Line>()
/** 只重画变了的几行，正在播放的不打断 */
function refresh(keys: Iterable<string>) { for (const k of keys) { const li = rows.get(k), l = byKey.get(k); if (li && l && !(from && li.contains(from))) fill(li, l) } }
function renderAll() { renderSets(); renderHead(); renderTools(); renderLines(); $('.dub').classList.toggle('in', location.hash.length > 1 && (!!id || location.hash === '#all')) }

/* ---------- 读数据 ---------- */
async function pull(full = false, queued = false) {
  const want = id; if (!want) return
  const p = await call<Progress>('GET', `/sets/${want}/lines${full ? '' : `?since=${since}${queued ? '&queue=1' : ''}`}`); if (want !== id) return
  const was = queue, now = p.queue ? new Set(p.queue) : new Set([...queue].filter((k) => !p.have[k] && !p.failed[k])), changed = new Set([...Object.keys(p.have), ...Object.keys(p.failed)]); for (const k of was) if (!now.has(k)) changed.add(k); for (const k of now) if (!was.has(k)) changed.add(k)
  have = full ? p.have : { ...have, ...p.have }; failed = p.failed; queue = now; for (const [, , at] of Object.values(p.have)) since = Math.max(since, at)
  view.sets = view.sets.map((s) => s.id === want ? p.set : s)
  if (full) return
  renderSets(); renderHead(); renderPicked(); refresh(changed)
}
let timer = 0
/** 有在配的就两秒看一次 */
function watch() {
  clearTimeout(timer); if (document.hidden || !view.sets.some((s) => s.left && !s.error)) return
  timer = window.setTimeout(async () => {
    const before = cur()?.left
    try { view = await call<Overview>('GET'); if (id) await pull(); else renderSets(); if (before && !cur()?.left) { pace = null; renderTools(); const s = cur()!; if (!s.error) toast(s.failed ? `配好了，有 ${s.failed} 条没配成，可以再点一次` : `「${s.name}」配好了`) } } catch { /* 下次再试 */ }
    watch()
  }, 2000)
}
async function select(next: string) {
  id = next; have = {}; failed = {}; queue = new Set(); since = 0; checked = new Set(); pace = null
  if (id) await pull(true)
  renderAll(); watch()
}
async function reload(next = id) { view = await call<Overview>('GET'); await select(view.sets.some((s) => s.id === next) ? next : wide.matches ? view.sets[0]?.id ?? '' : '') }
const goto = (s: string) => { if (location.hash === `#${s}`) void select(s).catch((e) => toast(e.message)); else location.hash = s }
async function enqueue(keys: string[] | null, again = false) {
  await call('POST', `/sets/${id}/queue`, { ...(keys ? { keys } : {}), again }); pace = null; view = await call<Overview>('GET'); await pull(false, true); watch()
}

/* ---------- 建一套、换音色 ---------- */
let cancelPick = () => {}
/** 挑一个音色。先列图舌Talk 的，也可以选音色文件 */
function chooseVoice(title: string, done: (v: Voice) => void) {
  sheet(`<div class="pick"><h3>${title}</h3><div class="from"><button data-src="talk">图舌Talk</button><button data-src="file">音色文件</button></div><div class="body"></div></div>`, true)
  const body = $('.pick .body'), tab = (v: string) => $('.pick .from').querySelectorAll<HTMLElement>('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.src === v))); let run = 0
  cancelPick = () => { run++ }
  function list(voices: Voice[]) {
    // 念单词和句子常用的排前面
    const usual = ['我的声音', '年龄', '陪伴', '播报', '旁白', '生活'], rank = (c: string) => c === '其他' ? 99 : (usual.indexOf(c) + 1 || 50)
    let cat = '', q = ''; voices = [...voices].sort((a, b) => rank(a.category) - rank(b.category)); const cats = [...new Set(voices.map((v) => v.category))]
    body.innerHTML = `<label class="find">${icon('search')}<input type="search" aria-label="搜音色" placeholder="搜音色，例如 小孩、老师、播音"></label>${cats.length > 1 ? '<div class="chips"></div>' : ''}<ul class="faces2"></ul>`
    const draw = () => {
      const w = q.trim().toLowerCase(), l = voices.filter((v) => (!cat || v.category === cat) && (!w || [v.name, v.zh, v.tagline, v.category].some((x) => x.toLowerCase().includes(w))))
      const chips = body.querySelector('.chips'); if (chips) chips.innerHTML = ['', ...cats].map((c) => `<button data-cat="${esc(c)}" aria-pressed="${c === cat}">${esc(c || `全部 ${voices.length}`)}</button>`).join('')
      hush(); body.querySelector('ul')!.innerHTML = l.map((v) => `<li><button class="cover" data-v="${esc(v.id)}">${v.face ? `<img src="${esc(v.face)}" alt="" loading="lazy">` : `<i>${icon('mic')}</i>`}<b>${esc(v.zh || v.name)}</b><small>${esc(v.zh ? v.name : v.tagline)}</small></button><button class="round" data-play="${esc(v.sample)}" aria-label="试听 ${esc(v.zh || v.name)}">${icon('play')}</button></li>`).join('') || '<li class="empty">没找到</li>'
    }
    body.querySelector('input')!.oninput = (e) => { q = (e.target as HTMLInputElement).value; draw() }
    body.onclick = (e) => { const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.cat !== undefined) { cat = b.dataset.cat; draw() } else if (b.dataset.v) { hush(); done(voices.find((v) => v.id === b.dataset.v)!) } }
    draw()
  }
  async function talk() {
    const n = ++run; tab('talk'); body.onclick = null; body.innerHTML = '<p class="empty">正在读图舌Talk 的音色…</p>'
    try { const l = await talkVoices(); if (n !== run) return; if (l.length) list(l); else body.innerHTML = '<p class="empty">图舌Talk 里还没有音色，请先到它的「音色管理」导入或录一个</p>' } catch (e) { if (n === run) body.innerHTML = `<p class="empty">${esc((e as Error).message)}</p>` }
  }
  function file() {
    run++; tab('file'); body.innerHTML = `<p class="hint">图舌Talk「音色管理」右上角「…」里导出的 .tsvoice 文件。</p>${sources('选音色文件')}`
    bindSources(body, 'tsvoice,json', async (f) => list(await readVoiceFile(f)))
  }
  $('.pick .from').onclick = (e) => { const s = (e.target as HTMLElement).dataset.src; if (s === 'talk') void talk(); else if (s) file() }
  void talk()
}
const card = (v: Voice) => `<div class="chosen">${v.face ? `<img src="${esc(v.face)}" alt="">` : `<i>${icon('mic')}</i>`}<div><b>${esc(voiceName(v))}</b><small>${esc([v.category, v.tagline].filter(Boolean).join(' · '))}</small></div><button class="round" data-play="${esc(v.sample)}" aria-label="试听">${icon('play')}</button></div>`
function make() {
  chooseVoice('新建配音 · 选音色', (v) => {
    sheet(`<form class="form"><h3>新建配音</h3>${card(v)}<label>给这套配音起个名字<input name="name" maxlength="30" value="${esc((v.zh || v.name).slice(0, 30))}" placeholder="例如 小孩、老师"></label><button class="act" name="go" value="all">${icon('mic')}建好并一键配音 · ${book.lines.length} 条</button><button class="act plain" name="go" value="">先建好，我自己挑着配</button></form>`, true)
    submit(async (f, all) => {
      const s = await call<DubSet>('POST', '/sets', { name: String(f.get('name')).trim(), voice: await v.pack() }); if (all) await call('POST', `/sets/${s.id}/queue`, {})
      closeSheet(); view = await call<Overview>('GET'); goto(s.id)
    })
  })
}
function submit(run: (f: FormData, value: string) => Promise<unknown>) {
  const form = $<HTMLFormElement>('.form')
  form.onsubmit = async (e) => { e.preventDefault(); if (form.classList.contains('wait')) return; form.classList.add('wait'); hush(); try { await run(new FormData(form), ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? '') } catch (x) { toast((x as Error).message) } finally { form.classList.remove('wait') } }
}
function changeVoice(s: DubSet) {
  chooseVoice('换音色', (v) => {
    sheet(`<form class="form"><h3>把「${esc(s.name)}」换成这个音色</h3>${card(v)}<p>已经配好的 ${s.done} 条会先留着用，标成「旧音色」，重新配一遍才会变成新声音。</p><button class="act" value="all">${icon('mic')}换掉并全部重配</button><button class="act plain" value="">只换音色</button></form>`, true)
    submit(async (_, all) => { await call('PUT', `/sets/${s.id}`, { voice: await v.pack() }); if (all) await call('POST', `/sets/${s.id}/queue`, {}); closeSheet(); await reload(s.id) })
  })
}

/* ---------- 导入导出和其他 ---------- */
function importDub() {
  sheet(`<div class="imp"><h3>导入配音</h3><p class="lead">选从这里导出的配音包（.zip），里面的音色和声音都会带进来。</p>${sources('选配音包')}</div>`)
  bindSources($('.imp'), 'zip', async (f) => { const s = await call<DubSet>('POST', '/import', f); closeSheet(); toast(`导入了「${s.name}」，${s.done} 条`); view = await call<Overview>('GET'); goto(s.id) })
}
const exportDub = (s: DubSet) => exportSheet({
  title: s.name, file: s.name, folder: '配音包', lead: `一个 zip：每个单词和句子一个 mp3，能直接听，也能再导入。${s.done < s.total ? `现在配好了 ${s.done} 条，还差 ${s.total - s.done} 条。` : ''}`,
  url: () => `api/dub/sets/${s.id}/export`, save: () => call('POST', `/sets/${s.id}/save`), done: (r: { count: number }) => `${r.count} 条`,
})
function more(s: DubSet) {
  sheet(`<h3>${esc(s.name)}</h3><div class="menu"><button data-m="name">${icon('pen')}改名字</button><button data-m="voice">${icon('mic')}换音色</button><button data-m="again">${icon('redo')}全部重新配一遍</button><button data-m="export">${icon('out')}导出</button><button class="danger" data-m="remove">${icon('trash')}删除</button></div>`)
  $('.panel').onclick = (e) => {
    const m = (e.target as Element).closest<HTMLElement>('[data-m]')?.dataset.m; if (!m) return
    if (m === 'voice') changeVoice(s); else if (m === 'export') exportDub(s)
    else if (m === 'name') { sheet(`<form class="form"><h3>改名字</h3><label>名字<input name="name" maxlength="30" value="${esc(s.name)}"></label><button class="act">保存</button></form>`); $<HTMLInputElement>('.form input').select(); submit(async (f) => { await call('PUT', `/sets/${s.id}`, { name: String(f.get('name')) }); closeSheet(); await reload() }) }
    else if (m === 'again') sure('全部重新配一遍？', `${s.total} 条都会用现在的音色重新配，旧的会被换掉。`, '重新配', () => enqueue(null, true))
    else sure(`删除「${esc(s.name)}」？`, `配好的 ${s.done} 条声音会一起删掉，找不回来。想留着就先导出。`, '删除', async () => { await call('DELETE', `/sets/${s.id}`); if (location.hash) history.replaceState(null, '', location.pathname); await reload('') })
  }
}
function sure(title: string, text: string, button: string, run: () => Promise<unknown>) { sheet(`<h3>${title}</h3><p class="lead">${text}</p><div class="two"><button class="act plain" data-close>取消</button><button class="act danger" data-yes>${button}</button></div>`); $<HTMLButtonElement>('[data-yes]').onclick = safe(async () => { closeSheet(); await run() }) }

/* ---------- 点击 ---------- */
$('.sheet').addEventListener('click', (e) => { const el = e.target as HTMLElement; if (el === $('.sheet') || el.closest('[data-close]')) { cancelPick(); hush(); closeSheet() } })
addEventListener('keydown', (e) => { trapFocus(e); if (e.key === 'Escape') { cancelPick(); hush(); closeSheet() } })
// 试听按钮到处都有，统一在这里接，别的点击处理不用管
document.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-play]'); if (b) { e.stopPropagation(); listen(b.dataset.play!, b) } }, true)
$('#sets').onclick = (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-set]'); if (b) goto(b.dataset.set!) }
$('#lines').onclick = safe(async (e: MouseEvent) => {
  const el = e.target as Element, k = el.closest<HTMLElement>('li')?.dataset.k; if (!k || !id) return
  if (el.closest('[data-one]')) { await enqueue([k], true); return }
  if (checked.has(k)) checked.delete(k); else checked.add(k); refresh([k]); renderPicked()
})
const back = () => { history.replaceState(null, '', location.pathname); void select('').catch((e) => toast(e.message)) }
const ACTS: Record<string, (s: DubSet) => unknown> = {
  more, export: exportDub, all: () => enqueue(null), resume: () => enqueue([]),
  stop: async (s) => { await call('DELETE', `/sets/${s.id}/queue`); view = await call<Overview>('GET'); await pull(); renderTools() },
  use: async (s) => { await call('POST', '/using', { id: s.id }); view.using = s.id; renderSets(); renderHead(); toast(`场景里会用「${s.name}」的声音`) },
  clear: () => { const was = checked; checked = new Set(); refresh(was); renderPicked() },
  some: async () => { const keys = [...checked].filter((k) => stateOf(k) !== 'done'); ACTS.clear(cur()!); await enqueue(keys) }, again: async () => { const keys = [...checked]; ACTS.clear(cur()!); await enqueue(keys, true) },
}
$('.dub').onclick = safe(async (e: MouseEvent) => {
  const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return
  if (b.dataset.do === 'new') make(); else if (b.dataset.do === 'import') importDub(); else if (b.dataset.do === 'look') location.hash = 'all'; else if (b.dataset.do === 'back') back(); else if (b.dataset.do && cur()) await ACTS[b.dataset.do]?.(cur()!)
  else if (b.dataset.kind !== undefined) { kind = b.dataset.kind as Kind; renderTools(); renderLines(); renderPicked() }
  else if (b.id === 'every') { const all = shown.every((l) => checked.has(l.key)); for (const l of shown) if (all) checked.delete(l.key); else checked.add(l.key); refresh(shown.map((l) => l.key)); renderPicked() }
})
$('#tools').oninput = (e) => { const t = e.target as HTMLInputElement; if (t.type === 'search') query = t.value; else if (t.id === 'scene') scene = t.value; else state = t.value as typeof state; renderTools(); renderLines(); renderPicked() }
document.addEventListener('visibilitychange', () => { if (!document.hidden && view.sets.length) call<Overview>('GET').then((v) => { view = v; renderSets(); return id ? pull() : undefined }).then(watch, () => {}) })
addEventListener('hashchange', safe(async () => { const h = location.hash.slice(1); await select(view.sets.some((s) => s.id === h) ? h : wide.matches ? id || view.sets[0]?.id || '' : '') }))

try { [book, view] = await Promise.all([loadLines(), call<Overview>('GET')]); for (const l of book.lines) byKey.set(l.key, l); await select(view.sets.some((s) => `#${s.id}` === location.hash) ? location.hash.slice(1) : wide.matches ? view.sets.find((s) => s.id === view.using)?.id ?? view.sets[0]?.id ?? '' : '') } catch (e) { renderAll(); toast((e as Error).message) }
