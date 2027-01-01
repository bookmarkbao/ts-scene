// 场景后台：左边是所有场景，右边是一个场景的四步——布置、单词、情景任务、配音。
// 新建场景：写描述、放图片，交给 Agent 自动造好（只有在装着项目的电脑上才行），最后配音。
import '../style.css'
import '../scroll.css'
import '../platform'
import '../dub/dub.css'
import '../agent.css'
import './admin.css'
import { agentsRow, copyConnect, getInfo, HINT, keepScroll, logRows, manual, post, status, wordRow, type Info } from '../agent-kit'
import { call as dubCall, type Kind, type Line, type Overview, type Progress } from '../dub/api'
import { bindSources, exportSheet, sources } from '../transfer'
import type { Mission } from '../types'
import { $, closeSheet, copyText, esc, FRAME, icon, sheet, toast, trapFocus } from '../ui'

interface Head { title: string; zh: string; hidden?: boolean; count: number; v: string; mine?: boolean }
interface Word { object: string; word: string; zh: string; ipa: string; en: string; enZh: string; act?: string; credit?: string; /** 单词、例句配好了没有 */ voiced: [boolean, boolean]; items: { object: string; at: number[]; hidden: boolean }[] }
interface Detail { id: string; title: string; zh: string; hidden: boolean; mine: boolean; rooms: string[]; words: Word[]; missions: Mission[]; lines: Omit<Line, 'scenes'>[]; dub: { id: string; name: string; have: number } | null }
type Tab = 'view' | 'words' | 'tasks' | 'dub'

const KINDS: Record<Kind, string> = { word: '单词', example: '例句', task: '任务', find: '听音找物', action: '动作', lesson: '小课堂', talk: '说英语', play: '玩一玩' }, ACT: Record<string, string> = { toggle: '能开关', open: '能打开', pick: '能拿', do: '能动', sit: '能坐' }
async function call<T>(method: string, path = '', body?: unknown): Promise<T> {
  let r: Response; try { r = await fetch(`api/scenes${path}`, { method, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) }) } catch { throw new Error('连不上图舌场景，请检查网络') }
  const v = await r.json().catch(() => null); if (!r.ok || !v) throw new Error(v?.error || `没有成功（HTTP ${r.status}）`); return v as T
}
const safe = <A extends unknown[]>(fn: (...a: A) => unknown) => async (...a: A) => { try { await fn(...a) } catch (e) { toast((e as Error).message) } }

let scenes: Record<string, Head> = {}, now: Detail | null = null, tab: Tab = 'view', page: 'scene' | 'new' | 'job' | '' = '', info: Info | null = null, query = ''
let voices: Overview | null = null, voice = '', prog: Progress | null = null, poll = 0
const wide = matchMedia('(min-width: 860px)')

$('#app').innerHTML = `<div class="dub admin"><aside class="shelf"><header><a class="round" href="./" aria-label="回到场景" title="回到场景">${icon('prev')}</a><h1>场景后台</h1><button class="round" data-do="import" aria-label="导入场景" title="导入场景">${icon('into')}</button></header>
  <div id="job"></div><ul id="sets"></ul><button class="act" data-do="new">${icon('plus')}新建场景</button><a class="act plain" href="dub.html">${icon('mic')}管理音色和配音</a></aside>
  <main class="main"></main></div>${FRAME}`
const main = $('.main')

/* ---------- 左边 ---------- */
function shelf() {
  $('#sets').innerHTML = Object.entries(scenes).map(([id, s]) => `<li><button data-scene="${esc(id)}" data-set class="${s.hidden ? 'dim' : ''}" aria-current="${page === 'scene' && now?.id === id}"><i>${icon('layers')}</i><span><b>${esc(s.zh)}</b><small><span lang="en">${esc(s.title)}</span> · ${s.count} 个词</small></span>${s.hidden ? '<em class="off">已隐藏</em>' : s.mine ? '' : '<em>自带</em>'}</button></li>`).join('')
  const t = info?.task, box = $('#job'); box.innerHTML = ''; if (!t || t.state !== 'waiting' || !['new', 'edit'].includes(t.kind)) return
  const [cls, a, b] = status(t, info!.running); box.innerHTML = `<button class="${cls}" data-do="job" aria-current="${page === 'job'}"><i></i><span><b>${esc(t.zh)}</b><small>${esc(a)} · ${esc(b)}</small></span>${icon('next')}</button>`
}
const reload = async () => { scenes = (await call<{ scenes: Record<string, Head> }>('GET')).scenes; shelf() }

/* ---------- 一个场景 ---------- */
async function open(id: string, t: Tab = 'view') {
  now = await call<Detail>('GET', `/${id}`); page = 'scene'; tab = t; query = ''; clearTimeout(poll); $('.dub').classList.add('in')
  if (location.hash !== `#${id}/${t}`) history.replaceState(null, '', `#${id}/${t}`)
  shelf(); draw()
}
/** 改过以后重新读一遍，停在原来那一页 */
async function again() { if (now) now = await call<Detail>('GET', `/${now.id}`); await reload(); draw(true) }
const dubState = (d: Detail) => !d.dub ? '还没配' : d.dub.have >= d.lines.length ? '配好了' : `${d.dub.have} / ${d.lines.length}`
function draw(stay = false) {
  if (page !== 'scene' || !now) return
  const d = now, live = d.words.filter((w) => w.items.some((i) => !i.hidden)), top = main.querySelector('.pane')?.scrollTop ?? 0
  const tabs: [Tab, string, string, boolean][] = [['view', '布置', d.rooms.length ? `${d.rooms.length} 个房间` : '1 个房间', true], ['words', '单词例句', `${live.length} 个`, live.length > 0], ['tasks', '情景任务', d.missions.length ? `${d.missions.length} 个` : '还没有', d.missions.length > 0], ['dub', '配音', dubState(d), !!d.dub && d.dub.have >= d.lines.length]]
  main.innerHTML = `<section class="top2"><div class="who"><button class="round back" data-do="back" aria-label="返回">${icon('prev')}</button><div><h2>${esc(d.zh)}</h2><p><span lang="en">${esc(d.title)}</span>${d.hidden ? ' · 已隐藏' : ''}${d.mine ? '' : ' · 自带的场景，复制一份就能改'}</p></div>
      <button class="round" data-do="export" aria-label="导出" title="导出">${icon('out')}</button><button class="round" data-do="more" aria-label="更多" title="更多">${icon('more')}</button></div>
    <nav class="steps">${tabs.map(([k, name, note, ok]) => `<button data-tab="${k}" aria-current="${tab === k}" class="${ok ? 'ok' : ''}"><i>${icon('check')}</i><span><b>${name}</b><small>${note}</small></span></button>`).join('')}</nav></section><section class="pane"></section>`
  const pane = $('.pane'); if (tab === 'view') { pane.classList.add('fill'); pane.innerHTML = `${frame(d.id, scenes[d.id]?.v)}<div class="two">${info && d.mine ? `<button class="act plain" data-do="ask">${icon('pen')}让 Agent 改</button>` : ''}${d.mine ? '' : `<button class="act plain" data-do="copy">${icon('copy')}复制一份来改</button>`}<a class="act" href="./?scene=${encodeURIComponent(d.id)}">${icon('play')}进去玩</a></div>` }
  else if (tab === 'words') words(); else if (tab === 'tasks') tasks(); else void sound()
  if (stay) pane.scrollTop = top
}
const frame = (id: string, v = '') => `<iframe class="look" title="场景预览" src="./?scene=${encodeURIComponent(id)}&shot=clean&v=${v}"></iframe>`

function words() {
  const d = now!, q = query.trim().toLowerCase(), list = d.words.filter((w) => !q || w.word.includes(q) || w.zh.includes(q) || w.en.toLowerCase().includes(q))
  $('.pane').innerHTML = `<label class="find">${icon('search')}<input type="search" value="${esc(query)}" placeholder="找单词、中文、例句" aria-label="找单词"></label>
    <ul class="rows">${list.map((w) => { const off = w.items.every((i) => i.hidden); const [a, b] = w.voiced, say = (on: boolean, text: string, tag: string, name: string) => on ? `<${tag} lang="en"><button class="say" data-play="${esc(text)}" title="听${name}">${esc(text)}</button></${tag}>` : `<${tag} lang="en">${esc(text)}</${tag}>`
      return `<li class="${off ? 'dim' : ''}" data-word="${esc(w.word)}"><div>${say(a, w.word, 'b', '单词')}<span>${esc(w.zh)}${w.items.length > 1 ? ` · ${w.items.length} 件` : ''}${w.act ? ` · ${ACT[w.act]}` : ''}${off ? ' · 已隐藏' : ''}${d.dub && !(a && b) ? ` · ${a ? '例句没配音' : b ? '单词没配音' : '没配音'}` : ''}</span>${say(b, w.en, 'p', '例句')}<span>${esc(w.enZh)}</span></div>${a || b ? `<button class="round" data-play="${esc(a ? w.word : w.en)}" ${a && b ? `data-then="${esc(w.en)}"` : ''} aria-label="试听" title="${a && b ? '听单词和例句' : a ? '听单词' : '听例句'}">${icon('play')}</button>` : ''}${d.mine ? `<button class="round" data-w="edit" aria-label="改" title="改">${icon('pen')}</button><button class="round" data-w="${off ? 'show' : 'hide'}" aria-label="${off ? '恢复显示' : '隐藏'}" title="${off ? '恢复显示' : '隐藏'}">${icon(off ? 'redo' : 'eyeoff')}</button><button class="round bad" data-w="remove" aria-label="删除" title="删除">${icon('trash')}</button>` : ''}</li>` }).join('') || '<li class="none">没找到</li>'}</ul>`
  const input = $<HTMLInputElement>('.pane input'); input.oninput = () => { hush(); query = input.value; words(); const i = $<HTMLInputElement>('.pane input'); i.focus(); i.setSelectionRange(query.length, query.length) }
}
function editWord(w: Word) {
  sheet(`<form class="form"><h3 lang="en">${esc(w.word)}</h3><label>中文<input name="zh" maxlength="40" value="${esc(w.zh)}"></label><label>音标<input name="ipa" maxlength="60" value="${esc(w.ipa)}"></label><label>例句<input name="en" maxlength="200" lang="en" value="${esc(w.en)}"></label><label>例句的中文<input name="enZh" maxlength="200" value="${esc(w.enZh)}"></label><button class="act">保存</button></form>`)
  $<HTMLFormElement>('.form').onsubmit = safe(async (e: SubmitEvent) => { e.preventDefault(); const f = new FormData(e.target as HTMLFormElement); await call('PUT', `/${now!.id}/word`, { object: w.object, ...Object.fromEntries(f) }); closeSheet(); await again(); toast(f.get('en') === w.en ? '改好了' : '改好了，新例句记得配音') })
}
async function wordAct(w: Word, what: 'hide' | 'show' | 'remove') {
  const id = now!.id, { items } = await call<{ items: { object: string; at: number[] }[] }>('POST', `/${id}/item`, { word: w.word, what }); await again()
  const n = new Set(items.map((i) => i.object)).size, also = n > 1 ? `，连同放在上面的一共 ${items.length} 件` : ''
  if (what === 'show') toast(`${w.word} 又显示了`); else toast(`${what === 'hide' ? '已隐藏' : '已删除'} ${w.word}${also}`, safe(async () => { if (what === 'remove') await call('POST', `/${id}/items`, { items }); else for (const i of items) await call('POST', `/${id}/item`, { object: i.object, at: i.at, what: 'show' }); await again() }))
}

function tasks() {
  const d = now!, ask = info && d.mine ? `<button class="act ${d.missions.length ? 'plain' : ''}" data-do="plan">${icon('flag')}让 Agent ${d.missions.length ? '再设计几个' : '设计几个任务'}</button>` : ''
  $('.pane').innerHTML = `${d.missions.length ? '' : '<p class="none">情景任务是像在那里过日子一样，跟着英语一步步做事，例如「泡一杯茶」。</p>'}${d.missions.map((m) => `<details class="quest2"><summary><div><b>${esc(m.zh)}</b><span lang="en">${esc(m.title)} · ${m.steps.length} 步</span></div>${d.mine ? `<button class="round bad" data-m="${esc(m.id)}" aria-label="删除" title="删除">${icon('trash')}</button>` : ''}</summary><ol>${m.steps.map((s) => `<li><b lang="en">${esc(s.say)}</b><span>${esc(s.zh)}</span></li>`).join('')}</ol></details>`).join('')}${ask}`
}

/* ---------- 配音 ---------- */
const player = new Audio(); let playing: HTMLElement | null = null, then = ''
const hush = () => { player.pause(); then = ''; if (playing) { playing.classList.remove('on'); if (playing.matches('.round')) playing.innerHTML = icon('play') } playing = null }
/** 单词列表里听的是正在用的那套，配音页听的是选中的那套 */
function start(text: string) { const b = playing; player.src = `api/dub/sets/${tab === 'words' ? now!.dub!.id : voice}/say?t=${encodeURIComponent(text)}`; player.play().catch(() => { if (playing === b) { hush(); toast('这一句放不出来') } }) }
player.onended = () => { if (!then) return hush(); const next = then; then = ''; start(next) }
async function sound(fresh = true) {
  clearTimeout(poll); const d = now!, here = () => page === 'scene' && now === d && tab === 'dub'
  if (fresh || !voices) { voices = await dubCall<Overview>('GET').catch((e) => { if (here()) $('.pane').innerHTML = `<p class="none">${esc((e as Error).message)}</p>`; return null }); if (!voices || !here()) return; if (!voices.sets.some((s) => s.id === voice)) voice = voices.sets.find((s) => s.id === voices!.using)?.id ?? voices.sets[0]?.id ?? '' }
  if (!voice) { $('.pane').innerHTML = `<div class="none"><p>还没有配音。先挑一个喜欢的音色建一套，再回来给「${esc(d.zh)}」配上。</p><a class="act" href="dub.html">${icon('mic')}去挑音色</a></div>`; return }
  prog = await dubCall<Progress>('GET', `/sets/${voice}/lines?queue=1`); if (!here()) return
  const p = prog, set = p.set, queue = new Set(p.queue ?? []), state = (k: string) => queue.has(k) ? 'queued' : p.have[k] ? p.have[k][1] ? 'done' : 'old' : p.failed[k] ? 'failed' : 'none'
  const got = d.lines.filter((l) => state(l.key) === 'done').length, todo = d.lines.filter((l) => ['none', 'old', 'failed'].includes(state(l.key))), left = d.lines.filter((l) => queue.has(l.key)).length, label: Record<string, string> = { queued: '排队中', done: '', old: '旧音色', failed: '没配好', none: '没配' }
  const pane = $('.pane'), top = pane.querySelector('.rows')?.scrollTop ?? 0; if (playing) return void (poll = window.setTimeout(() => void sound(false), 1500))
  pane.classList.add('fill'); pane.innerHTML = `<div class="chips">${voices!.sets.map((s) => `<button data-voice="${s.id}" aria-pressed="${s.id === voice}">${esc(s.name)}${voices!.using === s.id ? ' · 正在用' : ''}</button>`).join('')}<a href="dub.html">${icon('plus')}新音色</a></div>
    <div class="meter"><p><b>${got}</b> / ${d.lines.length} 条${set.error ? `，停下了：${esc(set.error)}` : left ? `，还剩 ${left} 条，关掉页面也会继续` : got === d.lines.length ? '，全部配好' : ''}</p><progress max="${d.lines.length}" value="${got}"></progress></div>
    ${set.error ? '<button class="act" data-do="resume">继续</button>' : left ? '<button class="act plain" data-do="stop">停止</button>' : todo.length ? `<button class="act" data-do="all" ${voices!.speech.ok ? '' : 'disabled'}>${icon('mic')}一键配音 · ${todo.length} 条</button>${voices!.speech.ok ? '' : `<p class="warn">现在不能配新的：${esc(voices!.speech.message ?? '')}</p>`}` : voices!.using === voice ? '' : `<button class="act" data-do="use">${icon('check')}场景里用这套</button>`}
    <ul class="rows">${d.lines.map((l) => `<li class="${state(l.key)}"><div><b lang="en">${esc(l.en)}</b><span>${KINDS[l.kind]} · ${esc(l.zh)}</span></div><small>${label[state(l.key)]}</small>${p.have[l.key] ? `<button class="round" data-play="${esc(l.en)}" aria-label="试听">${icon('play')}</button>` : ''}</li>`).join('')}</ul>`
  $('.pane .rows').scrollTop = top; const cell = main.querySelector('[data-tab="dub"]')
  if (cell) { cell.querySelector('small')!.textContent = got === d.lines.length ? '配好了' : `${got} / ${d.lines.length}`; cell.classList.toggle('ok', got === d.lines.length) }
  if (left && !set.error) poll = window.setTimeout(() => void sound(false).catch(() => {}), 1500)
}
const dubActs: Record<string, () => Promise<unknown>> = {
  all: () => { const p = prog!; return dubCall('POST', `/sets/${voice}/queue`, { keys: now!.lines.filter((l) => !p.have[l.key]?.[1]).map((l) => l.key) }) }, resume: () => dubCall('POST', `/sets/${voice}/queue`, { keys: [] }), stop: () => dubCall('DELETE', `/sets/${voice}/queue`),
  use: async () => { await dubCall('POST', '/using', { id: voice }); toast('场景里会用这套声音') },
}

/* ---------- 新建场景、让 Agent 改 ---------- */
let pics: string[] = []
const draft = { name: '', brief: '' }
/** 图缩到 1600 以内再传，Agent 看得清就行 */
async function shrink(f: File) {
  const url = URL.createObjectURL(f); try { const i = new Image(); i.src = url; await i.decode(); const k = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .85).split(',')[1] } catch { throw new Error(`「${f.name}」打不开，请换成 JPG 或 PNG`) } finally { URL.revokeObjectURL(url) }
}
const PLACE = `有什么写什么，写得越细越像。例如：

我的卧室不大，窗边是一张木书桌，桌上有台灯、笔记本电脑和一杯咖啡。床在左边，铺着蓝色的被子……

例句：I turn on the lamp at night. 晚上我打开台灯。`
/** scene：改这个场景；不给就是新建 */
function maker(scene: Detail | null, start = '') {
  page = scene ? 'scene' : 'new'; clearTimeout(poll); if (!scene) { now = null; history.replaceState(null, '', '#new') } $('.dub').classList.add('in'); shelf(); pics = []
  if (!info) {
    main.innerHTML = `<section class="top2"><div class="who"><button class="round back" data-do="back" aria-label="返回">${icon('prev')}</button><div><h2>新建场景</h2></div></div></section><section class="pane first"><div class="ways"><button data-do="import">${icon('into')}<span><b>导入场景包</b><small>别人分享的，或者自己在电脑上做好导出的</small></span></button><button data-do="pickcopy">${icon('copy')}<span><b>复制一个现有的</b><small>改单词、例句，去掉不要的物件</small></span></button><div>${icon('cube')}<span><b>让 Agent 从描述和图片造一个</b><small>模型库和 Agent 在电脑上：在 ts-scene 项目里运行 npm run dev，打开 localhost:5180/admin.html 新建。做好后导出，回来导入就能用。</small></span></div></div></section>`
    return
  }
  const on: Record<string, boolean> = { action: true, check: true, art: true, web: true, play: true, detail: false }; if (scene) on.play = start.includes('任务')
  const busy = info.task?.state === 'waiting' && (info.running || (info.task.client && Date.now() - info.task.touchedAt < 180_000))
  main.innerHTML = `<section class="top2"><div class="who"><button class="round back ${scene ? 'show' : ''}" data-do="${scene ? 'again' : 'back'}" aria-label="返回">${icon('prev')}</button><div><h2>${scene ? `让 Agent 改「${esc(scene.zh)}」` : '新建场景'}</h2><p>${scene ? '没提到的不会动' : '写描述、放图片，Agent 会挑单词、找模型、摆好、设计任务，最后你来配音'}</p></div></div></section>
    <form class="pane maker"><textarea name="brief" rows="9" aria-label="描述" placeholder="${esc(scene ? '例如：床换到窗边，墙改成浅蓝色，加一把吉他' : PLACE)}">${esc(scene ? start : draft.brief)}</textarea>
      <div class="pics"></div>${scene ? '' : `<label class="line2">场景名字<input name="name" maxlength="40" value="${esc(draft.name)}" placeholder="可以不写，由 Agent 来起"></label>`}
      <details><summary>要求（${Object.keys(info.options).length} 项）</summary><div class="opts">${Object.entries(info.options).map(([k, l]) => `<button type="button" role="checkbox" aria-checked="${on[k]}" data-opt="${k}"><i>${icon('check')}</i><span><b>${esc(l)}</b><small>${HINT[k] ?? ''}</small></span></button>`).join('')}</div></details>
      ${busy ? '<p class="warn">上一个还在做，等它做完再开始</p>' : ''}
      ${info.canRun ? `<button class="act" name="go" value="run" ${busy ? 'disabled' : ''}>${icon('play')}开始，让 ${info.canRun} 自动做</button><button class="act plain" name="go" value="copy" ${busy ? 'disabled' : ''}>${icon('copy')}复制给别的 Agent</button>` : `<button class="act" name="go" value="copy" ${busy ? 'disabled' : ''}>${icon('copy')}复制给 Agent</button>`}
      <p class="mid">第一次用别的 Agent，先点图标复制接入命令</p>${agentsRow(info)}</form>`
  const form = $<HTMLFormElement>('.maker'), box = $('.pics')
  const paint = () => { box.innerHTML = `${pics.map((p, i) => `<span><img src="data:image/jpeg;base64,${p}" alt="参考图 ${i + 1}"><button type="button" data-drop="${i}" aria-label="去掉">${icon('close')}</button></span>`).join('')}${pics.length < 8 ? `<label><input type="file" accept="image/*" multiple>${icon('plus')}<small>${pics.length ? '再加' : '放图片，可以直接粘贴'}</small></label>` : ''}` }
  const add = safe(async (files: File[]) => { for (const f of files.filter((x) => x.type.startsWith('image/'))) { if (pics.length >= 8) { toast('最多 8 张图'); break } pics.push(await shrink(f)) } paint() }); paint()
  form.onchange = (e) => { const t = e.target as HTMLInputElement; if (t.type === 'file') void add([...t.files ?? []]) }
  form.oninput = (e) => { const t = e.target as HTMLInputElement; if (!scene && (t.name === 'name' || t.name === 'brief')) draft[t.name] = t.value }
  form.onpaste = (e) => { const f = [...e.clipboardData?.files ?? []]; if (f.length) { e.preventDefault(); void add(f) } }
  form.ondragover = (e) => { e.preventDefault(); form.classList.add('over') }; form.ondragleave = () => form.classList.remove('over'); form.ondrop = (e) => { e.preventDefault(); form.classList.remove('over'); void add([...e.dataTransfer?.files ?? []]) }
  form.onclick = safe(async (e: MouseEvent) => { const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.drop) { pics.splice(+b.dataset.drop, 1); paint() } if (b.dataset.opt) { on[b.dataset.opt] = !on[b.dataset.opt]; b.setAttribute('aria-checked', String(on[b.dataset.opt])) } if (b.dataset.agent) await copyConnect(info!, b.dataset.agent) })
  form.onsubmit = safe(async (e: SubmitEvent) => {
    e.preventDefault(); const f = new FormData(form), brief = String(f.get('brief')).trim(), name = String(f.get('name') ?? '').trim(); if (!brief && !name && !pics.length) { toast(scene ? '写一下想怎么改' : '写几句描述，或者放几张图'); return }
    const run = (e.submitter as HTMLButtonElement | null)?.value === 'run'; form.classList.add('wait')
    try {
      const r = await post<Info>('start', { kind: scene ? 'edit' : 'new', scene: scene?.id, name, brief, pics, options: on }); if (!r) return
      info = { ...info!, ...r }; draft.name = draft.brief = ''; if (run) { const x = await post<Info>('run', { id: r.task!.id }); if (x) info = { ...info, ...x } } else if (await copyText(r.prompt)) toast('已复制，粘贴给 Agent'); else manual(r.prompt)
      job()
    } finally { form.classList.remove('wait') }
  })
  if (wide.matches) form.querySelector('textarea')!.focus()
}

/* ---------- 看 Agent 做 ---------- */
let shownJob = ''
function job() {
  const t = info?.task; if (!t) { location.hash = ''; return }
  page = 'job'; now = null; clearTimeout(poll); $('.dub').classList.add('in'); if (location.hash !== '#job') history.replaceState(null, '', '#job'); shelf()
  // 预览只在换了场景时重画，里面的东西会自己一件件出现
  const ready = t.scene && scenes[t.scene] ? t.scene : '', key = `${t.id}/${ready}`
  if (shownJob !== key || !main.querySelector('.jobs')) { shownJob = key; main.innerHTML = `<section class="top2"></section><section class="pane jobs">${ready ? frame(ready) : `<div class="look wait2"><div>${icon('cube')}<p>场景一建好，就能在这里看着东西一件件摆上</p></div></div>`}<div class="feed"></div></section>` }
  const [cls, a, b] = status(t, info!.running)
  $('.top2').innerHTML = `<div class="who ${cls}"><button class="round back" data-do="back" aria-label="返回">${icon('prev')}</button><i class="lamp"></i><div><h2>${esc(ready ? scenes[ready].zh : t.zh)}</h2><p>${esc(a)} · ${esc(b)}</p></div>
    ${t.state === 'waiting' ? `<button class="pill" data-do="cancel">结束</button>${info!.canRun && !info!.running ? `<button class="pill go2" data-do="run">${t.run ? '接着做' : `让 ${info!.canRun} 做`}</button>` : ''}${info!.running ? '' : '<button class="pill" data-do="recopy">复制提示词</button>'}` : ready ? `<button class="pill go2" data-do="todub">${icon('mic')}下一步：配音</button>` : ''}</div>`
  const feed = $('.feed'); keepScroll(feed, () => { feed.innerHTML = `${wordRow(t)}${logRows(t)}` })
}

/* ---------- 弹层：导入、导出、更多 ---------- */
function importScene() {
  sheet(`<div class="imp"><h3>导入场景</h3><p class="lead">选场景包（.zip），不用解压。布置、模型、单词例句、情景任务都会进来，带配音的也一起。</p>${sources('选场景包')}</div>`)
  bindSources($('.imp'), 'zip', async (f) => { const r = await call<{ id: string; zh: string; dub: { name: string; added: number } | null; warn: string }>('POST', '/import', f); closeSheet(); await reload(); await open(r.id); toast([`导入了「${r.zh}」`, r.dub?.added ? `配音「${r.dub.name}」补了 ${r.dub.added} 条` : '', r.warn].filter(Boolean).join('\n')) })
}
function exportScene(d: Detail) {
  const has = d.dub && d.dub.have > 0, q = () => $<HTMLInputElement>('.imp input[type=checkbox]')?.checked ? '?dub=1' : ''
  exportSheet({ title: d.zh, file: d.zh, folder: '场景包', lead: '一个 zip，装着这个场景的全部内容。发给别人，对方在自己的图舌场景里导入就能用。', more: has ? `<label class="with"><input type="checkbox" checked><span><b>带上「${esc(d.dub!.name)}」的配音</b><small>${d.dub!.have} 条，里面也有这个音色的原声</small></span></label>` : '', url: () => `api/scenes/${encodeURIComponent(d.id)}/export${q()}`, save: () => call('POST', `/${d.id}/save${q()}`), done: (r: { words: number; dub: number }) => `${r.words} 个单词${r.dub ? `，${r.dub} 条配音` : ''}` })
}
async function copyOf(id: string) { const r = await call<{ id: string }>('POST', `/${id}/copy`); await reload(); await open(r.id); toast(`复制成「${scenes[r.id].zh}」，改它不影响原来的`) }
function more(d: Detail) {
  sheet(`<h3>${esc(d.zh)}</h3><div class="menu">${d.mine ? `<button data-x="name">${icon('pen')}改名字</button>` : ''}<button data-x="copy">${icon('copy')}复制一份</button><button data-x="export">${icon('out')}导出</button>${d.mine ? `<button data-x="hide">${icon(d.hidden ? 'redo' : 'eyeoff')}${d.hidden ? '恢复显示' : '隐藏，学的人看不到'}</button><button class="danger" data-x="remove">${icon('trash')}删除</button>` : ''}</div>`)
  $('.panel').onclick = safe(async (e: MouseEvent) => {
    const x = (e.target as Element).closest<HTMLElement>('[data-x]')?.dataset.x; if (!x) return
    if (x === 'export') return exportScene(d); if (x === 'name') return rename(d)
    closeSheet(); if (x === 'copy') return copyOf(d.id)
    if (x === 'hide') { await call('PUT', `/${d.id}`, { hidden: !d.hidden }); await again(); toast(d.hidden ? '又显示了' : '已隐藏，内容都在') }
    if (x === 'remove') { const { undo } = await call<{ undo: string }>('DELETE', `/${d.id}`); await reload(); home(); toast(`已删除「${d.zh}」`, safe(async () => { const r = await call<{ id: string }>('POST', '/restore', { undo }); await reload(); await open(r.id) })) }
  })
}
function rename(d: Detail) {
  sheet(`<form class="form"><h3>改名字</h3><label>中文名<input name="zh" maxlength="40" value="${esc(d.zh)}"></label><label>英文名<input name="title" maxlength="40" lang="en" value="${esc(d.title)}"></label><button class="act">保存</button></form>`)
  $<HTMLFormElement>('.form').onsubmit = safe(async (e: SubmitEvent) => { e.preventDefault(); await call('PUT', `/${d.id}`, Object.fromEntries(new FormData(e.target as HTMLFormElement))); closeSheet(); await again() })
}

/* ---------- 点哪做哪 ---------- */
function home() { page = ''; now = null; hush(); clearTimeout(poll); history.replaceState(null, '', location.pathname); $('.dub').classList.remove('in'); main.innerHTML = ''; shelf(); if (wide.matches) { const id = Object.keys(scenes)[0]; if (id) void safe(open)(id) } }
const ACTS: Record<string, () => unknown> = {
  new: () => maker(null), import: importScene, back: home, again: () => { page = 'scene'; draw() }, more: () => now && more(now), export: () => now && exportScene(now), copy: () => now && copyOf(now.id), job,
  ask: () => now && maker(now), plan: () => now && maker(now, '给这个场景设计几个情景任务，已有的保留。'), pickcopy: () => { sheet(`<h3>复制哪一个</h3><div class="menu">${Object.entries(scenes).map(([id, s]) => `<button data-from-scene="${esc(id)}">${icon('layers')}${esc(s.zh)}</button>`).join('')}</div>`); $('.panel').onclick = safe(async (e: MouseEvent) => { const id = (e.target as Element).closest<HTMLElement>('[data-from-scene]')?.dataset.fromScene; if (id) { closeSheet(); await copyOf(id) } }) },
  run: async () => { const x = await post<Info>('run', { id: info!.task!.id }); if (x) { info = { ...info!, ...x }; job() } }, cancel: async () => { const x = await post<Info>('cancel', { id: info!.task!.id }); if (x) { info = { ...info!, ...x }; await reload(); job() } },
  recopy: async () => { if (await copyText(info!.prompt)) toast('已复制，粘贴给 Agent'); else manual(info!.prompt) }, todub: () => open(info!.task!.scene!, 'dub'),
}
$('.dub').onclick = safe(async (e: MouseEvent) => {
  const b = (e.target as Element).closest<HTMLElement>('button'); if (!b || b.closest('form')) return; const d = b.dataset
  if (d.scene) { hush(); return open(d.scene, page === 'scene' ? tab : 'view') } if (d.tab) { hush(); if (now) await open(now.id, d.tab as Tab); return }
  if (d.voice) { hush(); voice = d.voice; return sound(false) }
  if (d.play) { const same = playing === b; hush(); if (same) return; playing = b; then = d.then ?? ''; b.classList.add('on'); if (b.matches('.round')) b.innerHTML = icon('stop'); start(d.play); return }
  if (d.m) { e.preventDefault(); const was = now!.missions, id = now!.id; await call('PUT', `/${id}/missions`, { missions: was.filter((m) => m.id !== d.m) }); await again(); toast('任务已删除', safe(async () => { await call('PUT', `/${id}/missions`, { missions: was }); await again() })); return }
  if (d.w) { const w = now!.words.find((x) => x.word === b.closest<HTMLElement>('[data-word]')?.dataset.word); if (w) { if (d.w === 'edit') editWord(w); else await wordAct(w, d.w as 'hide') } return }
  if (d.do && dubActs[d.do] && tab === 'dub' && page === 'scene') { await dubActs[d.do](); return sound() }
  if (d.do) await ACTS[d.do]?.()
})
$('.sheet').onclick = (e) => { if (e.target === $('.sheet') || (e.target as Element).closest('[data-close]')) closeSheet() }
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); trapFocus(e) })
const go = safe(async () => { const [id, t] = decodeURIComponent(location.hash.slice(1)).split('/'); if (id === 'new') maker(null); else if (id === 'job' && info?.task) job(); else if (scenes[id]) await open(id, (['view', 'words', 'tasks', 'dub'].includes(t) ? t : 'view') as Tab); else home() })
addEventListener('hashchange', go)

if (import.meta.hot) {
  import.meta.hot.on('ts-scene:agent', safe(async (n: Info) => { const was = info?.task; info = { ...info!, ...n }; if (n.task?.scene && !scenes[n.task.scene]) await reload(); if (page === 'job') job(); else shelf(); if (n.task?.state === 'done' && was?.id === n.task.id && was.state === 'waiting') { await reload(); if (page === 'job') job(); else toast(`做好了：${n.task.message}`) } }))
  // 别处改了场景（Agent、场景页）：正在看的重新读；预览自己会更新，不重画
  import.meta.hot.on('ts-scene:content', safe(async ({ scenes: ids }: { scenes: string[] }) => { await reload(); if (page === 'job') job(); else if (page === 'scene' && now && ids.includes(now.id) && scenes[now.id] && main.querySelector('.steps') && (tab === 'words' || tab === 'tasks') && !document.activeElement?.closest('.pane')) { now = await call<Detail>('GET', `/${now.id}`); draw(true) } }))
  setInterval(() => { if (info?.task?.state === 'waiting') { shelf(); if (page === 'job') { const p = main.querySelector('.who p'), [, a, b] = status(info.task, info.running); if (p) p.textContent = `${a} · ${b}` } } }, 1000)
}
await safe(async () => { [info] = await Promise.all([getInfo(), reload()]); shelf(); await go() })()
