import './style.css'
import './scroll.css'
import './platform'
import type { Thing } from './build'
import { forget, loadCatalog, loadScene, type Entry, type Pack } from './content'
import { lang, tr } from './i18n.ts'
import { asVoiceKey, commandOf, helpHtml, isVoiceKey, kbd, lessonButton, setVoiceKey, usedFor, voiceName, type Command } from './keys'
import { createLabels } from './labels'
import { LANGS, nameOf, setLang } from './lang'
import { distinct, Round, sample, shuffle, wid } from './learning'
import { fetchMini, miniReady } from './mouth'
import { createQuest, LESSONS } from './missions'
import { confetti } from './cheer'
import { createPlay } from './play'
import { ideas } from './play-rules'
import { readySfx, sfx } from './sfx'
import { loadDub, sceneVoice, sceneVoiceOn, SERVER, setSceneVoice, silence, speak, speakWord, useDub, useScene } from './speak'
import { Stage } from './stage'
import { offline } from './store/offline'
import { add, swap, type Host } from './store/picker'
import { syncEdits } from './store/sync'
import { log, since, sync } from './diary'
import { canHear } from './ear'
import { chosenMic, pickMic } from './mic'
import { createTalk, TALK_BAR } from './talk'
import { createTapPair, switchable } from './taps'
import type { Area } from './types'
import { $, aside, closeSheet, esc, FRAME, icon, mean, sheet, toast, trapFocus, VOICE } from './ui'

let scenes: Record<string, Entry> = await loadCatalog(), pack!: Pack, agent: Awaited<ReturnType<typeof import('./agent').initAgent>> | null = null
const params = new URLSearchParams(location.search), DEV = import.meta.env.DEV, shot = params.get('shot')
const seen = new Set<string>(JSON.parse(localStorage.getItem('ts-scene.seen') || '[]'))
const review = new Set<string>(JSON.parse(localStorage.getItem('ts-scene.review') || '[]'))
let sceneId = scenes[params.get('scene') ?? ''] ? params.get('scene')! : localStorage.getItem('ts-scene.last') ?? ''
const shown = () => Object.entries(scenes).filter(([, s]) => !s.hidden)
if (!scenes[sceneId] || (scenes[sceneId].hidden && shot !== 'clean')) sceneId = (SERVER ? shown() : shown().sort((a, b) => b[1].count - a[1].count))[0][0] // 在线体验版第一次打开，先看单词最多的
let current: Thing | null = null, held: Thing | null = null, game: Round | null = null
/** 鼠标正指着的物件，没打开词卡时快捷键对它起作用 */
let pointed: Thing | null = null
let guide: { items: Thing[]; index: number } | null = null
let turn = 0, area = '', zoomed = false, tags = localStorage.getItem('ts-scene.tags') !== 'off', highlight = localStorage.getItem('ts-scene.highlight') !== 'off'
/** 专注模式（勿扰）：不出现任何文字，点物件就动，说英语指挥。词卡照常排好但不显示，快捷键和「把它关上」都靠它 */
let quiet = !shot && localStorage.getItem('ts-scene.quiet') === 'on', quietAt = Date.now()

$('#app').innerHTML = `
<div id="stage"></div><div id="labels"></div>
<header class="top">
  <button id="scenes" aria-haspopup="menu" aria-expanded="false"></button>
  <div class="scene-drop" role="menu" hidden></div>
</header>
<aside class="tools" aria-label="${tr('视角与选项')}">
  <button id="walk"></button>
  <button id="home" class="round" aria-label="${tr('回到全景')}" data-tip="${tr('回到全景')}">${icon('home')}</button>
  <button id="quiet" class="round">${icon('moon')}</button>
  <div class="tools-extra" aria-hidden="true">
    <button id="tool-tags" class="round" aria-label="${tr('场景单词标签')}" data-tip="${tr('隐藏单词标签')}">${icon('tag')}</button>
    <button id="tool-highlight" class="round" aria-label="${tr('选中边框高亮')}" data-tip="${tr('关闭边框高亮')}">${icon('frame')}</button>
    <button id="tool-voices" class="round" aria-label="${tr('配音')}" data-tip="${tr('配音')}">${icon('mic')}</button>
    <button id="tool-keys" class="round keyed" aria-label="${tr('快捷键')}" data-tip="${tr('快捷键 (?)')}">${icon('keys')}</button>
    ${DEV ? `<button id="tool-edit" class="round" aria-label="${tr('编辑物件')}" data-tip="${tr('编辑物件')}" hidden>${icon('cube')}</button>` : ''}
    <button id="tool-add" class="round" aria-label="${tr('添加物件')}" data-tip="${tr('添加物件')}">${icon('plus')}</button>
    <button id="tool-menu" class="round" aria-label="${tr('更多菜单')}" data-tip="${tr('更多菜单')}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>
  </div>
  <button id="more" class="round" aria-label="${tr('展开工具')}" aria-expanded="false" data-tip="${tr('展开工具')}">${icon('down')}</button>
  <div class="popover" role="menu" hidden></div>
</aside>
<nav class="rooms" aria-label="${tr('选择房间')}" hidden></nav>
<div class="room-tip" hidden aria-hidden="true"></div>
<div class="room-pop" role="dialog" aria-label="${tr('房间学习进度')}" hidden></div>
<div class="joy"><i></i></div>
<div class="loading" role="status" hidden></div>
<div class="tip" hidden></div>
<button id="held" hidden></button>
<section class="card" hidden aria-live="polite"></section>
<div class="dock" hidden>
  <p id="intro">${tr('单击听词，双击开关，拖动看四周')}<span class="keyed">${tr('，按 ? 看快捷键')}</span></p>
  <button id="play">${icon('star')}<span>${tr('玩一玩')}</span><b class="sum" hidden></b>${kbd('5')}</button>
  <nav class="bar" aria-label="${tr('学习')}">
    <button id="study">${icon('book')}<span>${tr('学 5 个词')}</span>${kbd('1')}</button>
    <button id="words"><span class="ring-wrap"><svg class="ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="track" cx="12" cy="12" r="9"/><circle class="fill" cx="12" cy="12" r="9" pathLength="100"/></svg><b></b></span><span>${tr('单词本')}</span>${kbd('/')}</button>
    <button id="find">${icon('listen')}<span>${tr('听音找物')}</span>${kbd('2')}</button>
    <button id="tasks" hidden>${icon('flag')}<span>${tr('情景任务')}</span>${kbd('3')}</button>
    <button id="talk">${VOICE}<span>${tr('说英语')}</span>${kbd('')}</button>
  </nav>
</div>
${TALK_BAR()}
${FRAME}`

const stage = new Stage($('#stage'), {
  onTap: tap, onCancelTap: cancelTap, onRoom: enter, onCamera: () => labels.refresh(),
  onStep: () => { cancelTap(); if (current && !busy() && !guide) { stage.select(null); card(null) } },
  onHover: t => { pointed = t; const tip = $('.tip'); tip.hidden = !t || busy(); if (t) tip.textContent = t.def.word },
})
/** 正在练：听音找物、情景任务、玩一玩，随便哪一个 */
const busy = () => !!game || quest.active || play.active
stage.setHighlight(highlight)
const words = () => stage.things.filter(t => !t.def.fixed)
const nearby = () => words().filter(t => !area || t.item?.room === area)
const labels = createLabels(stage, $('#labels'), () => {
  if (!tags || busy() || !pack) return []
  if (current) return zoomed ? [] : [current]
  if (stage.mode === 'walk' || (pack.rooms?.length && !area)) return []
  return nearby().filter(t => !t.def.far).sort((a, b) => Number(seen.has(wid(a))) - Number(seen.has(wid(b))))
}, t => { if (t === current) speakWord(t.def); else tap(t) })
$('#stage').addEventListener('pointermove', e => { $('.tip').style.transform = `translate(${e.clientX}px, ${e.clientY - 16}px) translate(-50%, -100%)` })
$('#stage').addEventListener('pointerleave', () => { pointed = null; $('.tip').hidden = true })
{
  let dragStart: { x: number; y: number } | null = null, fadeTimer = 0
  const stageEl = $('#stage')
  const endDrag = () => {
    dragStart = null
    clearTimeout(fadeTimer)
    fadeTimer = window.setTimeout(() => $('#app').classList.remove('orbiting'), 140)
  }
  stageEl.addEventListener('pointerdown', e => { clearTimeout(fadeTimer); dragStart = { x: e.clientX, y: e.clientY } })
  stageEl.addEventListener('pointermove', e => {
    if (!dragStart || !cardEl.hidden) return
    if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 10) $('#app').classList.add('orbiting')
  })
  addEventListener('pointerup', endDrag)
  addEventListener('pointercancel', endDrag)
}

let talk: ReturnType<typeof createTalk> | undefined
/** 词卡和题卡都占同一块位置，给场景留出可点的中心。 */
const cardEl = $('.card')
function layout() {
  talk?.sync()
  const active = !cardEl.hidden && !quiet
  $('#app').classList.toggle('carded', active)
  if (active) $('#app').classList.remove('orbiting')
  const side = matchMedia('(min-width: 760px), (min-width: 600px) and (max-height: 500px)').matches
  const roomsRect = $('.rooms').getBoundingClientRect()
  const top = ($('.rooms').hidden || roomsRect.height === 0 ? $('.top') : $('.rooms')).getBoundingClientRect().bottom
  const bottom = $('#stage').clientHeight - cardEl.getBoundingClientRect().top
  const reframe = active && (zoomed || busy() || guide)
  const tray = document.querySelector<HTMLElement>('.tray:not([hidden])'), right = tray ? tray.offsetWidth / 2 + 6 : 0 // 搭房间时右边有一列东西，场景往左让
  stage.frameOffset(reframe ? right - (side ? cardEl.offsetWidth / 2 + 12 : 0) : 0, reframe && !side ? (bottom - top) / 2 : 0)
  $('#app').style.setProperty('--card-height', cardEl.offsetHeight + 'px')
  const hand = $('#held')
  hand.hidden = quiet || !held || busy() || held === current
  if (held) hand.textContent = tr('放回{0}', held.def.zh || held.def.word)
  if (!matchMedia('(min-width: 960px)').matches) { closeSceneDrop(); closeRoomPop(); hideRoomTip() }
  else if (!$('.room-pop').hidden) positionRoomPop()
  moveRoomPill()
  labels.refresh()
}
const observer = new ResizeObserver(layout)
for (const el of [cardEl, $('#stage'), $('.rooms')]) observer.observe(el)

async function open(id: string) {
  const n = ++turn, wait = setTimeout(() => $('.loading').hidden = false, 200), { title, zh } = scenes[id]
  // 场景还没下载完就先写上名字，图标转着，不空一块
  $('#scenes').innerHTML = `<i class="spin"></i><span lang="en">${esc(title)}</span><small class="scene-zh">${esc(zh)}</small>${icon('down')}`
  $('.loading').innerHTML = `<i class="spin"></i>${tr('正在打开「{0}」', esc(zh || title))}`
  try {
    const [p] = await Promise.all([loadScene(id, scenes[id].v), useScene(id)]); if (n !== turn) return
    closeSheet(); closeSceneDrop(); closePopover(); closeRoomPop(); hideRoomTip(); silence(); quest.stop(); play.stop(); game = guide = null; held = current = null; zoomed = false
    pack = p; sceneId = id; if (!shot) localStorage.setItem('ts-scene.last', id)
    const room = pack.rooms?.[0]
    area = room?.id ?? ''
    stage.load(visible(pack))
    if (room && params.get('shot') !== 'clean') stage.goRoom(room, false)
    renderTabs(); renderRooms(); viewButton(); count(); card(null); tasksButton(); syncTools(); talk?.newScene()
    $('.dock').hidden = false; fillLang()
  } catch (e) { if (n === turn) { toast(tr('场景没打开：{0}', (e as Error).message)); if (pack) renderTabs(); else $('#scenes .spin').remove() } }
  finally { clearTimeout(wait); if (n === turn) $('.loading').hidden = true }
}
/** 用日语、韩语打开时发现缺译文：开发时交给 Agent 去补，补好一批页面就跟着换上 */
const fillLang = () => { if (pack?.lack && !scenes[sceneId].here) void agent?.fill(sceneId, lang) }
const visible = (p: Pack): Pack => ({ ...p, items: p.items.filter((i) => !i.hidden) })
const place = (t: Thing) => t.id + t.item!.at.join()
/** 内容文件变了：只重新读变了的场景，原地换上，不刷新页面。视角、打开的卡片和正在玩的游戏都留着，新来的物件拉近给你看 */
async function update(ids: string[]) {
  cancelTap(); forget(ids); scenes = await loadCatalog()
  if (!scenes[sceneId] || scenes[sceneId].hidden) { await open(shown()[0][0]); return }
  if (!ids.includes(sceneId)) { renderTabs(); return }
  const n = ++turn, p = await loadScene(sceneId, scenes[sceneId].v); if (n !== turn) return
  play.refresh()
  const was = new Map(stage.things.map((t) => [t.id, JSON.stringify(t.def)])), before = new Set(stage.things.map(place)), on = new Map(stage.things.map((t) => [place(t), t.on])), cur = current, hand = held
  pack = p; stage.load(visible(pack), true); renderTabs(); renderRooms(); count()
  const find = (t: Thing | null) => t && (stage.things.find((x) => place(x) === place(t)) ?? null)
  for (const t of stage.things) { const was = on.get(place(t)); if (was !== undefined && was !== t.on) stage.setOn(t, was) }
  held = find(hand); if (held) stage.setHeld(held, true)
  tasksButton(); if (quest.active) { quest.refresh(); return }
  const session = game ?? guide
  if (session) {
    const items = session.items.map(find)
    if (items.some(t => !t)) { stopPractice(); return }
    session.items = items as Thing[]
    if (game) { labels.mark(game.hinted && !game.answered ? game.target : null); return }
  }
  // 换了模型的也算新来的
  const added = [...new Map(stage.things.filter((t) => t.id !== cur?.id && (was.has(t.id) ? was.get(t.id) !== JSON.stringify(t.def) : !before.has(place(t)))).map((t) => [t.id, t])).values()]
  if (!guide && added.length === 1) { stage.select(null); card(null); stage.focus(added[0]); stage.flash(added[0]) } else if (cur) { const t = find(cur) ?? stage.things.find((x) => x.id === cur.id) ?? null; stage.select(t); card(t) }
}

/** 在这台设备上换模型、加单词，见 src/store/ */
const host: Host = { scene: () => sceneId, pack: () => pack, area: () => area, changed: () => update([sceneId]) }

function roomStats(id: string) {
  const list = distinct(words().filter(t => t.item?.room === id))
  return { done: list.filter(t => seen.has(wid(t))).length, total: list.length }
}
function renderTabs() {
  const b = $('#scenes'), room = pack.rooms?.find(r => r.id === area)
  b.innerHTML = `${icon('layers')}<span lang="en">${esc(pack.title)}</span><small class="scene-zh">${esc(pack.zh)}</small>${room ? `<em class="room-tag">${esc(room.zh || room.title)}</em>` : ''}${icon('down')}`
  b.setAttribute('aria-label', tr('切换场景与房间，当前是{0}', `${pack.title} ${pack.zh}${room ? ' ' + room.zh : ''}`))
}
let sceneDropPinned = false, sceneDropOpenTimer = 0, sceneDropCloseTimer = 0
function openSceneDrop(pinned = false) {
  clearTimeout(sceneDropOpenTimer); clearTimeout(sceneDropCloseTimer)
  if (!matchMedia('(min-width: 960px)').matches) return
  closePopover(); closeRoomPop(); hideRoomTip()
  sceneDropPinned = pinned
  const drop = $('.scene-drop')
  drop.innerHTML = shown().map(([id, s]) => `<button role="menuitemradio" aria-checked="${id === sceneId}" data-scene="${esc(id)}" aria-pressed="${id === sceneId}"><span><b lang="en">${esc(s.title)}</b><small>${esc(s.zh)}</small></span>${id === sceneId ? icon('check') : ''}</button>`).join('') + (SERVER ? `<div class="drop-div" role="separator"></div><button class="drop-admin" role="menuitem" data-admin="1">${icon('layers')}<span><b>${tr('场景管理')}</b><small>${tr('新建、导入导出、配音')}</small></span>${icon('next')}</button>` : `<div class="drop-div" role="separator"></div>`) + `<button class="drop-admin" role="menuitem" data-plaza="1">${icon('globe')}<span><b>${tr('场景广场')}</b><small>${tr('看看别人做的，装上就能学')}</small></span>${icon('next')}</button>`
  drop.hidden = false
  $('#scenes').setAttribute('aria-expanded', 'true')
}
function closeSceneDrop() {
  clearTimeout(sceneDropOpenTimer); clearTimeout(sceneDropCloseTimer)
  sceneDropPinned = false
  const drop = $('.scene-drop')
  if (!drop || drop.hidden) return
  drop.hidden = true
  $('#scenes')?.setAttribute('aria-expanded', 'false')
}
function roomCardsHtml() {
  return (pack.rooms ?? []).map(a => {
    const st = roomStats(a.id), pct = st.total ? Math.round((st.done / st.total) * 100) : 0, fin = st.total > 0 && st.done === st.total
    return `<button class="room-card${fin ? ' done' : ''}" data-room="${esc(a.id)}" aria-pressed="${a.id === area}"><span class="rc-top"><b>${esc(a.zh || a.title)}</b><small>${st.done}/${st.total}</small></span><span class="rc-en" lang="en">${esc(a.title)}</span><span class="rc-bar"><i style="width:${pct}%"></i></span></button>`
  }).join('')
}
let roomPopPinned = false, roomPopOpenTimer = 0, roomPopCloseTimer = 0
function hideRoomTip() {
  const tip = $('.room-tip')
  if (tip && !tip.hidden) tip.hidden = true
}
function positionRoomPop() {
  const pop = $('.room-pop'), r = $('.rooms').getBoundingClientRect()
  if (r.height > 0) pop.style.top = `${Math.round(r.bottom + 8)}px`
}
function renderRoomPop() {
  const pop = $('.room-pop'), all = distinct(words()), n = all.filter(t => seen.has(wid(t))).length
  pop.innerHTML = `<div class="rp-head"><b>${esc(pack.zh || pack.title)} · ${tr('房间进度')}</b><small>${tr('{0}/{1} 词', n, all.length)}</small></div><div class="room-grid">${roomCardsHtml()}</div>`
  positionRoomPop()
}
function openRoomPop(pinned = false) {
  clearTimeout(roomPopOpenTimer); clearTimeout(roomPopCloseTimer)
  if (!pack?.rooms?.length || !matchMedia('(min-width: 960px)').matches) return
  hideRoomTip(); closeSceneDrop(); closePopover()
  roomPopPinned = pinned
  renderRoomPop()
  $('.room-pop').hidden = false
  $('.rooms .rooms-more')?.setAttribute('aria-expanded', 'true')
}
function closeRoomPop() {
  clearTimeout(roomPopOpenTimer); clearTimeout(roomPopCloseTimer)
  roomPopPinned = false
  const pop = $('.room-pop')
  if (pop && !pop.hidden) pop.hidden = true
  $('.rooms .rooms-more')?.setAttribute('aria-expanded', 'false')
}
$('#scenes').onclick = () => {
  if (matchMedia('(min-width: 960px)').matches) {
    clearTimeout(sceneDropOpenTimer)
    if (!$('.scene-drop').hidden && sceneDropPinned) closeSceneDrop()
    else openSceneDrop(true)
    return
  }
  const rooms = pack.rooms ?? []
  const roomCards = rooms.length ? `<h4>${esc(pack.zh || pack.title)} · ${tr('房间导航')}</h4><div class="room-grid">${roomCardsHtml()}</div>` : ''
  sheet(`<h3>${tr('场景与房间')}</h3>${roomCards}${rooms.length ? `<h4>${tr('切换场景')}</h4>` : ''}<div class="menu">${shown().map(([id, s]) => `<button data-scene="${esc(id)}" aria-pressed="${id === sceneId}"><span><b lang="en">${esc(s.title)}</b> ${esc(s.zh)}</span>${id === sceneId ? icon('check') : icon('next')}</button>`).join('')}${SERVER ? `<div class="menu-div" role="separator"></div><button data-option="admin">${icon('layers')}<span><b>${tr('场景管理')}</b><small>${tr('新建、导入导出、配音')}</small></span>${icon('next')}</button>` : '<div class="menu-div" role="separator"></div>'}<button data-option="plaza">${icon('globe')}<span><b>${tr('场景广场')}</b><small>${tr('看看别人做的，装上就能学')}</small></span>${icon('next')}</button></div>`)
}
$('#scenes').addEventListener('pointerenter', e => {
  if (e.pointerType === 'touch' || !matchMedia('(min-width: 960px)').matches) return
  clearTimeout(sceneDropCloseTimer)
  if ($('.scene-drop').hidden) {
    clearTimeout(sceneDropOpenTimer)
    sceneDropOpenTimer = window.setTimeout(() => openSceneDrop(false), 140)
  }
})
$('#scenes').addEventListener('pointerleave', e => {
  if (e.pointerType === 'touch') return
  clearTimeout(sceneDropOpenTimer)
  if (!$('.scene-drop').hidden && !sceneDropPinned) {
    clearTimeout(sceneDropCloseTimer)
    sceneDropCloseTimer = window.setTimeout(closeSceneDrop, 200)
  }
})
$('.scene-drop').addEventListener('pointerenter', e => {
  if (e.pointerType !== 'touch') clearTimeout(sceneDropCloseTimer)
})
$('.scene-drop').addEventListener('pointerleave', e => {
  if (e.pointerType === 'touch' || sceneDropPinned) return
  clearTimeout(sceneDropCloseTimer)
  sceneDropCloseTimer = window.setTimeout(closeSceneDrop, 200)
})
$('.scene-drop').onclick = e => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-scene], [data-admin]')
  if (!el) return
  closeSceneDrop()
  if (el.dataset.plaza) { location.href = 'plaza.html'; return }
  if (el.dataset.admin) { location.href = scenes[sceneId]?.here ? 'admin.html' : `admin.html#${sceneId}`; return }
  if (el.dataset.scene !== sceneId) open(el.dataset.scene!)
}
function moveRoomPill() {
  const el = $('.rooms'), pill = el.querySelector<HTMLElement>('.room-pill')
  if (!pill || el.hidden) return
  const active = el.querySelector<HTMLElement>('button[data-room][aria-pressed="true"]')
  if (!active || active.offsetWidth === 0) { pill.style.opacity = '0'; return }
  pill.style.opacity = '1'
  pill.style.width = `${active.offsetWidth}px`
  pill.style.transform = `translateX(${active.offsetLeft}px)`
}
function syncRoomStates() {
  const el = $('.rooms')
  el.querySelectorAll<HTMLElement>('button[data-room]').forEach(btn => {
    const id = btn.dataset.room!, st = roomStats(id)
    btn.setAttribute('aria-pressed', String(id === area))
    btn.classList.toggle('done', st.total > 0 && st.done === st.total)
  })
  el.querySelector<HTMLElement>('button[data-room][aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  moveRoomPill()
  if (!$('.room-pop').hidden) renderRoomPop()
}
function renderRooms() {
  const el = $('.rooms'), rooms = pack.rooms ?? []
  el.hidden = !rooms.length
  if (!rooms.length) { closeRoomPop(); hideRoomTip() }
  el.innerHTML = `<span class="room-pill" aria-hidden="true"></span>` + rooms.map(a => `<button data-room="${esc(a.id)}" aria-pressed="${a.id === area}">${esc(a.zh || a.title)}</button>`).join('') + (rooms.length ? `<button class="rooms-more" type="button" aria-label="${tr('查看房间学习进度')}" aria-haspopup="dialog" aria-expanded="false">${icon('down')}</button>` : '')
  syncRoomStates()
  labels.refresh()
}
function enter(id: string) { if (id !== area) { area = id; renderTabs(); syncRoomStates(); labels.refresh() } }
function enterRoom(r: Area) { enter(r.id); stage.goRoom(r) }
function overview() {
  zoomed = false
  const r = pack.rooms?.find(r => r.id === area)
  if (r) stage.goRoom(r)
  else stage.reset()
}
function viewButton() {
  const walk = stage.mode === 'walk', label = walk ? tr('切回俯视') : tr('走进去')
  const btn = $('#walk')
  btn.innerHTML = icon(walk ? 'above' : 'feet')
  btn.setAttribute('aria-label', label)
  btn.dataset.tip = label
  $('#app').classList.toggle('walking', walk)
  if (walk) { closeRoomPop(); hideRoomTip() }
}
function setView(m: 'orbit' | 'walk') {
  if (m === stage.mode) return
  const room = pack.rooms?.find(r => r.id === area)
  if (!busy()) { guide = null; zoomed = false; stage.select(null); card(null) }
  stage.setMode(m)
  if (room) enterRoom(room)
  viewButton()
  if (m === 'walk' && !localStorage.getItem('ts-scene.walked')) {
    localStorage.setItem('ts-scene.walked', '1')
    toast(matchMedia('(pointer: coarse)').matches ? tr('左下角摇杆走动，拖动画面转头') : tr('用 W A S D 或方向键走动，拖动画面转头'))
  }
}
function count() {
  const all = distinct(words()), n = all.filter(t => seen.has(wid(t))).length
  const pct = all.length ? Math.round((n / all.length) * 100) : 0
  $('#words b').textContent = `${n}/${all.length}`
  const fill = $('#words .fill')
  if (fill) fill.style.strokeDashoffset = String(100 - pct)
  $('#words').classList.toggle('done', all.length > 0 && n === all.length)
  $('#intro').hidden = !!localStorage.getItem('ts-scene.explored') || !all.length
  $('#study').hidden = $('#find').hidden = !all.length
  $('#study span').textContent = all.length < 5 ? tr('跟着学') : tr('学 5 个词')
}
function learn(t: Thing) {
  seen.add(wid(t))
  localStorage.setItem('ts-scene.seen', JSON.stringify([...seen]))
  localStorage.setItem('ts-scene.explored', '1')
  count()
  syncRoomStates()
}
function focus(t: Thing) {
  zoomed = true
  if (t.item?.room) enter(t.item.room)
  stage.focus(t); viewButton(); layout()
}
/** 单词本、复习都可能指向关着的柜子或抽屉里的东西。 */
function reveal(t: Thing) {
  for (let b = box(t); b; b = box(t)) stage.setOn(b, true)
}
/** 记进学习记录，记的时候带上在哪个场景、是不是专注模式 */
const note = (e: Parameters<typeof log>[0]) => { if (!shot) log({ ...e, s: sceneId, ...(quiet ? { q: 1 } : {}) }) }
const wordOf = (t: Thing) => ({ w: t.def.word, zh: t.def.zh })
function showWord(t: Thing, closeUp = false) {
  if (held === t) putBack()
  if (closeUp) { reveal(t); focus(t) }
  stage.select(t); learn(t); speakWord(t.def); note({ k: 'word', ...wordOf(t) }); card(t)
}
function dismiss() {
  silence(); guide = null; stage.select(null); card(null)
  if (zoomed) overview()
}
const taps = createTapPair(inspect, t => {
  learn(t)
  if (current) { stage.select(t); act(t) }
  else { stage.select(null); act(t, false); labels.refresh() }
})
function cancelTap() {
  if (taps.cancel()) stage.select(current)
}
// 不让上一次轻点跨过弹窗、工具栏、视角切换或失焦。
addEventListener('pointerdown', e => { if (e.target !== $('#stage canvas')) cancelTap() }, true)
addEventListener('blur', cancelTap)
addEventListener('keydown', cancelTap)

function tap(t: Thing | null, event?: PointerEvent) {
  $('.tip').hidden = true
  if (game) { if (t) answer(t); return }
  if (quest.active) { if (t) quest.tap(t); return }
  if (play.active) { if (t) play.tap(t); return }
  if (guide) {
    if (t && t === current) speakWord(t.def)
    else if (t) toast(tr('跟学中，关闭词卡可自由探索'))
    return
  }
  if (quiet) return touch(t)
  if (t && event && switchable(t)) {
    stage.select(t)
    taps.hit(t, event)
    return
  }
  taps.cancel()
  if (!t) { dismiss(); return }
  inspect(t)
}
/** 专注模式里点一下：能动的就动，不能动的念单词。点空地方，放下手里的，或者站起来 */
function touch(t: Thing | null) {
  taps.cancel()
  if (!t) { const x = held ?? stage.things.find(x => x.def.action?.type === 'sit' && x.on); if (x) act(x); else dismiss(); return }
  if (talk?.tapped(t)) { stage.select(t); learn(t); if (t.def.action) act(t); else card(t); silence(); return }
  if (t.def.action) { stage.select(t); learn(t); act(t) } else showWord(t)
}
function setQuiet(on: boolean) {
  const mine = quiet && !on ? since(quietAt) : []; quietAt = Date.now()
  quiet = on; localStorage.setItem('ts-scene.quiet', on ? 'on' : 'off')
  if (on) { closePopover(); closeSceneDrop(); closeRoomPop(); hideRoomTip(); $('.toast').hidden = true; if (game) stopPractice(); else if (quest.active) quest.click('stop'); else if (play.active) play.click('stop'); else if (guide) dismiss() }
  quietButton(); talk?.quiet(); layout()
  const said = mine.filter(e => e.k === 'say' || e.k === 'miss' || e.k === 'chat').length, n = new Set(mine.filter(e => e.w && e.ok !== 0).map(e => e.w)).size
  if (said || n) toast(tr('刚才说了 {0} 句，碰到 {1} 个词', said, n), diary, false, tr('看记录'))
}
function quietButton() {
  const b = $('#quiet'), label = quiet ? tr('退出专注模式') : tr('专注模式'); document.body.classList.toggle('quiet', quiet)
  b.setAttribute('aria-pressed', String(quiet)); b.setAttribute('aria-label', label); b.dataset.tip = label
}
function inspect(t: Thing) {
  showWord(t)
  const p = stage.project(t), r = cardEl.getBoundingClientRect()
  if (p.x < r.right && p.y > r.top && p.x > r.left) focus(t)
}
function actionLabel(t: Thing) {
  const a = t.def.action
  if (!a) return ''
  if (a.type === 'pick') return held === t ? `Put the ${t.def.word} back` : `Pick up the ${t.def.word}`
  if (a.type === 'sit') return t.on ? 'Stand up' : 'Sit down'
  return a.label![t.on ? 1 : 0] ?? a.label![0]
}
const example = ({ def: d }: Thing) => `<button class="ex" data-do="example"><span lang="en">${esc(d.example.en)}</span><small>${mean(d.example.zh)}</small>${icon('speaker')}${kbd('E')}</button>`
function card(t: Thing | null, note = '') {
  taps.cancel(); talk?.hush()
  current = t; cardEl.hidden = !t; cardEl.className = 'card'
  labels.mark(null); syncTools()
  if (!t) { layout(); return }
  const d = t.def, g = guide
  const attribution = d.credit ? `<p class="credit">${tr('模型')} · ${esc(d.credit)}</p>` : ''
  cardEl.innerHTML = `
    ${g ? `<div class="sequence">${tr('跟学')} · ${g.index + 1} / ${g.items.length}<progress value="${g.index + 1}" max="${g.items.length}"></progress></div>` : ''}
    <div class="head"><div><h2 lang="en">${esc(d.word)}</h2><p><i>${esc(d.ipa)}</i>${mean(d.zh)}</p></div>
      <button class="round main" data-do="word" aria-label="${tr('听单词')}" title="${tr('听单词')}">${icon('speaker')}${kbd(tr('空格'))}</button>
      ${!g && held !== t ? `<button class="round" data-do="focus" aria-label="${tr('拉近看')}" title="${tr('拉近看')}">${icon('focus')}${kbd('H')}</button>` : ''}
      <button class="round" data-do="close" aria-label="${tr('关闭词卡')}">${icon('close')}</button>
    </div>
    <div class="reading">${example(t)}<button data-do="repeat" title="${tr('跟读')}">${icon('mic')}<small>${tr('跟读')}</small>${kbd('R')}</button></div><p class="heard" role="status" hidden></p>
    ${note ? `<button class="note replay" data-do="note" lang="en">${esc(note)} ${icon('speaker')}</button>` : ''}
    ${!g && (d.action || d.lesson) ? `<div class="two">${d.action ? `<button class="act" data-do="action" lang="en">${esc(actionLabel(t))}${kbd('F')}</button>` : ''}${d.lesson ? `<button class="act soft" data-do="lesson">${tr('小课堂')} · ${tr(LESSONS[d.lesson][1])}</button>` : ''}</div>` : ''}
    ${g ? `<div class="two"><button class="act plain" data-do="prev" ${g.index ? '' : 'disabled'}>${kbd('←')}${tr('上一个')}</button><button class="act" data-do="advance">${g.index + 1 === g.items.length ? tr('听音测一测') : tr('下一个')}${kbd(tr('回车'))}</button></div>` : ''}
    ${attribution}${!DEV && !g && !d.fixed ? `<button class="swap" data-do="swap">${icon('cube')}${tr('换模型')}</button>` : ''}`
  cardEl.scrollTop = 0
  layout()
}
cardEl.onclick = e => {
  const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-do]'), what = hit?.dataset.do
  if (!what) return
  if (play.active) return what === 'talk' ? talk?.open() : play.click(what, Number(hit.dataset.i ?? -1))
  if (game) return gameClick(what)
  if (quest.active) return what === 'talk' ? talk?.open() : quest.click(what)
  const t = current; if (!t) return
  if (what === 'close') dismiss()
  else if (what === 'word') speakWord(t.def)
  else if (what === 'focus') focus(t)
  else if (what === 'example') speak(t.def.example.en)
  else if (what === 'repeat') void talk?.read(t, cardEl)
  else if (what === 'note') speak($('.replay').textContent!.trim())
  else if (what === 'action') act(t)
  else if (what === 'lesson') lesson(t.def.lesson!)
  else if (what === 'swap') swap(host, t)
  else if (guide && (what === 'prev' || what === 'advance')) {
    guide.index += what === 'prev' ? -1 : 1
    if (guide.index === guide.items.length) startGame(guide.items)
    else showWord(guide.items[guide.index], true)
  }
}
/** 做动作，返回要说的话。want 不写就是切换；写了就保证变成那个状态 */
function perform(t: Thing, want?: 'on' | 'off'): { ok: boolean; say: string } {
  const a = t.def.action; if (!a) return { ok: true, say: '' }
  if (a.type === 'pick') { const back = want ? want === 'off' : held === t; if (held) stage.setHeld(held, false); held = back ? null : t; if (held) stage.setHeld(held, true); return { ok: true, say: back ? `You put the ${t.def.word} back.` : `You pick up the ${t.def.word}.` } }
  if (a.type === 'do') { if (a.need && held?.def.word !== a.need) return { ok: false, say: `You need the ${a.need}.` }; stage.flash(t); return { ok: true, say: a.say![0] } }
  if (a.type === 'sit') {
    if (want ? want === 'off' : t.on) { stage.stand(); return { ok: true, say: 'You stand up.' } }
    for (const o of stage.things) if (o.def.action?.type === 'sit') o.on = false; stage.sit(t); viewButton(); t.on = true; return { ok: true, say: `You sit on the ${t.def.word}.` }
  }
  const on = want ? want === 'on' : !t.on; stage.setOn(t, on); return { ok: true, say: a.say![on ? 0 : 1] }
}
function act(t: Thing, showCard = true) { const { say, ok } = perform(t); speak(say); note({ k: 'tap', en: say, ...wordOf(t), ok: ok ? 1 : 0 }); if (showCard) card(t, say) }
/** 关着的柜子、冰箱里的东西看不见：返回最外面那个关着的 */
function box(t: Thing): Thing | null {
  const home = t.def.home
  const b = home?.on && stage.things.find(x => x.id === home.on)
  if (!b) return null
  // 门上的把手、锁等装在外侧，查词时无需先开门。
  const inside = !home.part || b.def.holds
  return box(b) ?? (inside && b.def.action?.type === 'open' && !b.on && stage.within(t, b) ? b : null)
}

/* ---------- 任务和小课堂 ---------- */
const putBack = () => { if (held) { stage.setHeld(held, false); held = null } }
const quest = createQuest({
  stage, scene: () => sceneId, missions: () => pack.missions ?? [], things: words, box, perform, learn, area: () => area, goRoom: enterRoom, lesson, focus, overview,
  mark: labels.mark, layout, log: note,
  room: (t) => pack.rooms?.find((r) => r.id === t.item?.room), clear() { putBack(); game = guide = null; stage.select(null); card(null) },
})
/* ---------- 玩一玩 ---------- */
const play = createPlay({
  stage, scene: () => sceneId, plays: () => pack.plays ?? [], things: words, near: () => shuffle(distinct(inView())), area: () => area, rooms: () => pack.rooms ?? [], goRoom: enterRoom, overview, focus, box, reveal, perform, learn,
  mark: labels.mark, layout, log: note, clear() { if (quest.active) quest.stop(); putBack(); game = guide = null; stage.select(null); card(null) },
  bar: (show) => show ? talk?.show() : talk?.close(), listen: async (o) => talk?.listen(o), chat() { if (SERVER) { if (!quiet) setQuiet(true); talk?.topics() } else talk?.open() },
  ...(DEV ? { make: (l) => agent?.theme(l) } : {}),
})
$('#play').onclick = () => play.open()
function tasksButton() { const k = quest.any(); $('#tasks').hidden = !k; $('#tasks span').textContent = k === 'lessons' ? tr('小课堂') : tr('任务与课堂') }
/* ---------- 说英语 ---------- */
talk = createTalk({
  things: words, area: () => area, rooms: () => pack?.rooms ?? [], current: () => current, held: () => held, rests: (list) => stage.rests(list), box, perform, quest, play, layout, goRoom(r) { dismiss(); enterRoom(r) }, setView(to) { setView(to); if (to === 'orbit') { dismiss(); overview() } }, scene: () => ({ title: pack?.title ?? '', walk: stage.mode === 'walk', talks: pack?.talks ?? [], missions: pack?.missions ?? [] }), busy: () => !!game || !!guide, quiet: () => quiet, log: note,
  present(t, run, closeUp = false, mute = false) {
    const sit = !closeUp && t.def.action?.type === 'sit', far = !!box(t) || !!t.item?.room && t.item.room !== area
    reveal(t); if (t.item?.room) enter(t.item.room); if (!sit && held !== t && (closeUp || far)) focus(t)
    stage.select(t); learn(t); const say = run(); card(t, say); if (!mute) speak(say)
    if (sit || held === t) return
    const p = stage.project(t), r = cardEl.getBoundingClientRect(); if (!p.visible || (p.x < r.right && p.x > r.left && p.y > r.top)) focus(t)
  },
})
$('#talk').onclick = () => talk?.open()
$('#quiet').onclick = () => setQuiet(!quiet)
quietButton(); voiceBadge(); if (quiet) talk.quiet()
function lesson(id: string) { import('./lessons').then((m) => m.openLesson(id, () => quest.list('lessons'), () => quest.learned(id), note)) }
/** 分享：先拍几张，整个场景一张，每个房间一张 */
async function photos() {
  const out: Blob[] = [], add = async (aim?: () => void) => { const b = await stage.snap(960, 640, aim); if (b) out.push(b) }
  if (stage.mode === 'walk') { await add(); setView('orbit') } dismiss(); stage.select(null)
  await add(() => stage.peek(1.12)); if (pack.rooms?.length) for (const r of pack.rooms.slice(0, 3)) await add(() => stage.goRoom(r, false)); else for (const turn of [0.35, -0.35]) await add(() => stage.peek(0.62, turn))
  const r = pack.rooms?.find(x => x.id === area); if (r) stage.goRoom(r, false); else stage.reset(false); return out
}
async function share() { try { await (await import('./plaza/share')).shareSheet(sceneId, scenes[sceneId], photos) } catch (e) { toast((e as Error).message) } }
/** 学习记录 */
function diary() { void import('./diary-view').then(m => m.openDiary(w => words().find(t => t.def.word === w)?.id)) }

/* ---------- 一组词先跟学，再用相同物件练听力 ---------- */
/** 这个房间里看得见、没关在柜子里的；能直接点到的够五个，就只用它们 */
function inView() {
  const items = nearby().filter(t => stage.shown(t) && !t.def.far && !box(t))
  // 优先选当前看得见、能直接点到的物件。全屋视角先按房间缩近再找。
  const visible: Thing[] = []
  for (const t of shuffle(items)) {
    const p = stage.project(t)
    if (p.visible && p.x > 12 && p.x < $('#stage').clientWidth - 12 && p.y > 112 && p.y < $('#stage').clientHeight - 98 && stage.pick(p.x, p.y, 0) === t) visible.push(t)
    if (visible.length >= 18) break
  }
  return distinct(visible).length >= 5 ? visible : items
}
function pool(study: boolean) {
  putBack()
  const result = sample(inView(), seen, review, study)
  if (!result.length) toast(tr('这里暂时没有可练习的物件，换个房间试试'))
  return result
}
$('#study').onclick = () => {
  const items = pool(true); if (!items.length) return
  guide = { items, index: 0 }; showWord(items[0], true)
}
$('#find').onclick = () => { readySfx(); startGame(pool(false)) }
function startGame(items: Thing[]) {
  if (!items.length) return
  putBack(); guide = null; current = null
  game = new Round(shuffle(items))
  stage.select(null); ask()
}
function stopPractice() {
  game = guide = null
  silence(); stage.select(null); card(null); overview()
}
function ask(note = '', fresh = !note) {
  const g = game!, t = g.target, d = t.def
  if (fresh) {
    if (t.item?.room) enter(t.item.room)
    if (!stage.shown(t) && t.def.show) setView(t.def.show === 'walk' ? 'walk' : 'orbit')
    reveal(t); overview()
  }
  cardEl.hidden = false; cardEl.className = 'card quest'
  cardEl.innerHTML = `<div class="head"><div><p>${tr('听音找物')} · ${g.index + 1} / ${g.items.length}</p><h2 lang="en">Find the ${esc(t.def.word)}.</h2></div>
    <button class="round main" data-do="word" aria-label="${tr('再听一遍')}" title="${tr('再听一遍')}">${icon('speaker')}${kbd(tr('空格'))}</button><button class="round" data-do="stop" aria-label="${tr('退出练习')}">${icon('close')}</button></div>
    ${g.detail ? `<p class="mean"><i>${esc(d.ipa)}</i>${mean(d.zh)}</p>${example(t)}` : ''}
    <p class="note">${note || tr('点场景里对应的物件')}</p>
    <div class="two"><button class="act plain" data-do="detail">${g.detail ? tr('收起意思') : tr('看意思')}${kbd('I')}</button><button class="act soft" data-do="hint">${icon('bulb')}${g.hinted ? tr('再定位') : tr('提示')}${kbd('H')}</button></div>`
  layout()
  if (fresh) speak(`Find the ${t.def.word}.`)
}
function remember(g: Round) {
  if (g.missed.has(wid(g.target))) review.add(wid(g.target))
  else review.delete(wid(g.target))
  localStorage.setItem('ts-scene.review', JSON.stringify([...review]))
}
function answer(t: Thing) {
  const g = game!, correct = g.answer(t)
  if (correct === undefined) return
  remember(g); note({ k: 'find', en: `Find the ${g.target.def.word}.`, ...wordOf(g.target), ok: correct ? 1 : 0, ...(correct ? {} : { say: t.def.word }) })
  if (!correct) {
    ask(tr('这是 {0}{1}，再试一次', `<b lang="en">${esc(t.def.word)}</b>`, aside(t.def.zh))); sfx('wrong'); speakWord(t.def); return
  }
  labels.mark(null)
  learn(t); stage.flash(t); speak(`Yes! The ${t.def.word}.`)
  const retry = g.retry
  if (g.last) { sfx(retry.length ? 'win' : 'best'); confetti() } else { sfx('right', g.index); confetti(true) }
  cardEl.className = 'card quest ok'
  cardEl.innerHTML = `<div class="head"><div><p>${g.last ? tr('本轮完成') : tr('找到了')} · ${g.index + 1} / ${g.items.length}</p><h2 lang="en">${esc(t.def.word)}</h2><p><i>${esc(t.def.ipa)}</i>${mean(t.def.zh)}</p></div><button class="round main" data-do="word" aria-label="${tr('听单词')}" title="${tr('听单词')}">${icon('speaker')}${kbd(tr('空格'))}</button><button class="round" data-do="stop" aria-label="${tr('退出练习')}">${icon('close')}</button></div>
    ${g.last ? `<p class="note">${retry.length ? tr('独立找到 {0} 个，还有 {1} 个待复习', g.items.length - retry.length, retry.length) : tr('独立找到 {0} 个，全部一次答对', g.items.length)}</p>` : ''}
    ${example(t)}
    <button class="act" data-do="${g.last ? 'again' : 'next'}">${g.last ? retry.length ? tr('只练待复习的词') : tr('再来一轮') : tr('下一个')}${kbd(tr('回车'))}</button>`
  layout()
}
function gameClick(what: string) {
  const g = game!
  if (what === 'stop') stopPractice()
  else if (what === 'word') g.answered ? speakWord(g.target.def) : speak(`Find the ${g.target.def.word}.`)
  else if (what === 'example') speak(g.target.def.example.en)
  else if (what === 'detail') {
    g.detail = !g.detail
    if (g.detail) { g.mark(); remember(g); speakWord(g.target.def) }
    ask('', false)
  } else if (what === 'hint') {
    g.hinted = true; g.mark(); remember(g)
    focus(g.target); stage.flash(g.target); labels.mark(g.target)
    ask(`${tr('找「{0}」，点它', esc(g.target.def.zh || g.target.def.word))}<span class="keyed">${tr('或按回车')}</span>`)
  } else if (what === 'next' && g.next()) ask()
  else if (what === 'again') startGame(g.retry.length ? g.retry : pool(false))
}

/* ---------- 场景、单词本和编辑工具 ---------- */
function go(id: string) {
  const t = stage.things.find(x => x.id === id)
  if (!t) return
  quest.stop(); play.stop(); game = guide = null
  showWord(t, true)
}
$('#words').onclick = () => {
  const all = words(), total = distinct(all)
  const rooms = [...(pack.rooms ?? [])].sort((a, b) => +(b.id === area) - +(a.id === area))
  const groups = rooms.map(r => ({ title: [r.title, r.zh].filter(Boolean).join(' · '), items: all.filter(t => t.item?.room === r.id) }))
  groups.push({ title: rooms.length ? tr('其他') : '', items: all.filter(t => !rooms.some(r => r.id === t.item?.room)) })
  sheet(`<div class="wordhead"><h3>${tr('单词本')} <small>${esc(pack.zh || pack.title)} · ${tr('看过 {0}', $('#words b').textContent!)}</small></h3>
    <label>${icon('search')}<input type="search" aria-label="${tr('搜索单词')}" placeholder="${tr('输入英文或中文找物件')}"></label>
    <div class="filters"><button data-filter="all">${tr('全部')} ${total.length}</button><button data-filter="new">${tr('未看')} ${total.filter(t => !seen.has(wid(t))).length}</button><button data-filter="review">${tr('待复习')} ${total.filter(t => review.has(wid(t))).length}</button><button data-option="diary">${tr('学习记录')}</button></div></div>
    <button class="act" id="practice" hidden></button><div id="results"></div>`, true)
  let filter = 'all'
  const input = $<HTMLInputElement>('.wordhead input')
  function render() {
    const query = input.value.trim().toLowerCase()
    $('.filters').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)))
    const matches: Thing[] = []
    $('#results').innerHTML = groups.map(group => {
      const list = distinct(group.items).filter(t => {
        if (filter === 'new' && seen.has(wid(t)) || filter === 'review' && !review.has(wid(t))) return false
        return [t.def.word, t.def.zh, ...t.def.aliases ?? []].some(w => w.toLowerCase().includes(query))
      })
      if (!list.length) return ''
      matches.push(...list)
      return `${group.title ? `<h4>${esc(group.title)}</h4>` : ''}<ul class="words">${list.map(t => `<li><button data-go="${esc(t.id)}" class="${seen.has(wid(t)) ? 'seen' : ''}"><b lang="en">${esc(t.def.word)}</b><span>${esc(t.def.zh)}</span></button></li>`).join('')}</ul>`
    }).join('') || `<p class="empty">${query ? tr('没找到这个词，换个写法试试') : filter === 'review' ? tr('听音找物时，点错或用过提示的词会出现在这里。') : tr('这个场景的词都看过了。')}</p>`
    const practice = $('#practice')
    practice.hidden = filter !== 'review' || !matches.length
    if (!practice.hidden) {
      const queue = shuffle(distinct(matches)).slice(0, 5)
      practice.textContent = tr('听音复习 · {0} 个词', queue.length)
      practice.onclick = () => { closeSheet(); startGame(queue) }
    }
    $('.panel').scrollTop = 0
  }
  input.oninput = render
  $('.filters').onclick = e => { const b = (e.target as Element).closest('button'); if (b?.dataset.filter) { filter = b.dataset.filter; render() } }
  render()
}
$('#tasks').onclick = () => quest.list()
/** 换一套配音，或者去配音页管理 */
async function voices() {
  const v = await loadDub(); if (!v) { toast(SERVER ? tr('连不上配音服务，请稍后再试') : tr('还没有放配音，现在用的是系统朗读')); return }
  const row = (id: string, name: string, note: string, face: string) => `<button data-voice="${esc(id)}" aria-pressed="${v.using === id}">${face}<span><b>${esc(name)}</b><small>${esc(note)}</small></span>${v.using === id ? icon('check') : ''}</button>`
  sheet(`<h3>${tr('配音')}</h3><p class="lead">${tr('点一个就换上，马上念给你听。')}</p><div class="menu faces">${sceneVoice() !== null ? `<button data-option="theirs" aria-pressed="${sceneVoiceOn()}"><i>${icon('speaker')}</i><span><b>${tr('这个场景自带的配音')}</b><small>${esc(sceneVoice()!)}${sceneVoiceOn() ? '' : ` · ${tr('没有用')}`}</small></span>${sceneVoiceOn() ? icon('check') : ''}</button>` : ''}${v.builtin.map(s => row(s.id, s.zh, [s.about, s.fit].filter(Boolean).join('。'), `<i>${icon('mic')}</i>`)).join('')}${v.sets.map(s => row(s.id, s.name, s.voice, s.avatar ? `<img src="api/dub/sets/${s.id}/avatar?v=${s.rev}" alt="">` : `<i>${icon('mic')}</i>`)).join('')}${v.minis.map(s => row(s.id, s.name, `${s.about} · ${tr('离线发音')}`, `<i>${icon('mic')}</i>`)).join('')}${row('system', tr('系统朗读'), tr('手机或电脑自带的声音'), `<i>${icon('speaker')}</i>`)}</div>
    ${v.minis.length ? `<p class="lead below">${tr('离线发音是 AI 合成的，下载一次（约 9 MB），断网也能念。没有配音，或者配音服务没开时，会自动用它。')}</p>` : ''}${v.builtin.length ? `<p class="lead below">${tr('自带的声音是 AI 合成的。钟点和算式没有录全，会改用离线发音。')}</p>` : ''}<a class="act plain" href="store.html#voices">${icon('into')}${tr('下载到这台设备')}</a>${SERVER ? `<a class="act" href="dub.html">${icon('mic')}${tr('管理配音')}</a>` : ''}`)
}
function closePopover() {
  const pop = $('.popover')
  if (!pop || pop.hidden) return
  pop.hidden = true
  $('#tool-menu')?.setAttribute('aria-expanded', 'false')
}
function syncTools() {
  const tBtn = $('#tool-tags')
  if (tBtn) {
    tBtn.setAttribute('aria-pressed', String(tags))
    tBtn.dataset.tip = tags ? tr('隐藏单词标签') : tr('显示单词标签')
  }
  const hBtn = $('#tool-highlight')
  if (hBtn) {
    hBtn.setAttribute('aria-pressed', String(highlight))
    hBtn.dataset.tip = highlight ? tr('关闭边框高亮') : tr('开启边框高亮')
  }
  const eBtn = document.querySelector<HTMLElement>('#tool-edit')
  if (eBtn) {
    const show = !!current && !guide && !scenes[sceneId].here
    eBtn.hidden = !show
    if (show) eBtn.dataset.tip = `编辑 · ${current!.def.zh}`
  }
}
$('#more').onclick = () => {
  const rail = $('.tools'), open = !rail.classList.contains('open')
  rail.classList.toggle('open', open)
  $('.tools-extra').setAttribute('aria-hidden', String(!open))
  $('#more').setAttribute('aria-expanded', String(open))
  $('#more').setAttribute('aria-label', open ? tr('收起工具') : tr('展开工具'))
  $('#more').dataset.tip = open ? tr('收起工具') : tr('展开工具')
  if (!open) closePopover()
  else syncTools()
}
$('#tool-tags').onclick = () => {
  tags = !tags; localStorage.setItem('ts-scene.tags', tags ? 'on' : 'off')
  labels.refresh(); syncTools()
  toast(tags ? tr('已显示场景单词标签') : tr('已隐藏场景单词标签'))
}
$('#tool-highlight').onclick = () => {
  highlight = !highlight; localStorage.setItem('ts-scene.highlight', highlight ? 'on' : 'off')
  stage.setHighlight(highlight); syncTools()
  toast(highlight ? tr('已开启选中边框高亮') : tr('已关闭选中边框高亮'))
}
$('#tool-voices').onclick = () => { closePopover(); void voices() }
$('#tool-keys').onclick = () => { closePopover(); keysSheet() }
document.querySelector<HTMLElement>('#tool-edit')?.addEventListener('click', () => { closePopover(); if (current) edit(current) })
$('#tool-add').onclick = () => { closePopover(); if (DEV && !scenes[sceneId].here) agent?.handoff(); else if (!busy()) add(host) }
$('#tool-menu').onclick = e => {
  e.stopPropagation()
  const pop = $('.popover')
  if (!pop.hidden) { closePopover(); return }
  closeSceneDrop(); closeRoomPop(); hideRoomTip()
  const hiddenCount = DEV ? new Set(pack.items.filter(i => i.hidden && pack.objects[i.object]).map(i => i.object)).size : 0
  pop.innerHTML = `
    ${DEV && agent?.hasLogs() ? `<button role="menuitem" data-pop="logs">${icon('log')}<span><b>Agent 日志</b></span></button>` : ''}
    ${hiddenCount ? `<button role="menuitem" data-pop="gone">${icon('eyeoff')}<span><b>已隐藏物件</b><small>${hiddenCount} 个可恢复</small></span></button>` : ''}
    <button role="menuitem" data-pop="diary">${icon('log')}<span><b>${tr('学习记录')}</b><small>${tr('说过、点过、答过的都在')}</small></span></button>
    ${SERVER ? `<button role="menuitem" data-pop="chat">${icon('chat')}<span><b>${tr('聊一聊')}</b><small>${tr('和它用英语聊这个场景')}</small></span></button>` : ''}
    <button role="menuitem" data-pop="plaza">${icon('globe')}<span><b>${tr('场景广场')}</b><small>${tr('看看别人做的，装上就能学')}</small></span></button>
    <button role="menuitem" data-pop="share">${icon('out')}<span><b>${tr('分享这个场景')}</b><small>${tr('你改过的也一起带上')}</small></span></button>
    <button role="menuitem" data-pop="store">${icon('cube')}<span><b>${tr('模型中心')}</b><small>${tr('下载 3D 模型和语音')}</small></span></button>
    ${canHear && navigator.mediaDevices ? `<button role="menuitem" data-pop="mic">${icon('mic')}<span><b>${tr('麦克风')}</b><small>${esc(chosenMic())}</small></span></button>` : ''}
    <button role="menuitem" data-pop="lang">${icon('globe')}<span><b>${lang === 'zh' ? '语言 Language' : `${tr('语言')} Language`}</b><small>${nameOf(lang)}</small></span></button>
    <button role="menuitem" data-pop="guide">${icon('bulb')}<span><b>${tr('怎么玩')}</b><small>${tr('交互与练习说明')}</small></span></button>`
  pop.hidden = false
  $('#tool-menu').setAttribute('aria-expanded', 'true')
}
$('.popover').onclick = e => {
  const what = (e.target as HTMLElement).closest<HTMLElement>('[data-pop]')?.dataset.pop
  if (!what) return
  closePopover()
  if (what === 'admin') location.href = scenes[sceneId]?.here ? 'admin.html' : `admin.html#${sceneId}`
  else if (what === 'store') location.href = 'store.html'
  else if (what === 'plaza') location.href = 'plaza.html'
  else if (what === 'chat') { if (!quiet) setQuiet(true); talk?.topics() }
  else if (what === 'share') void share()
  else if (what === 'diary') diary()
  else if (what === 'mic') pickMic()
  else if (what === 'lang') sheet(`<h3>${tr('语言')}</h3><p class="lead">${tr('学的都是英语，这里选用哪种语言来解释。')}</p><div class="menu">${LANGS.map(id => `<button data-lang="${id}" lang="${id}" aria-pressed="${id === lang}"><span><b>${nameOf(id)}</b></span>${id === lang ? icon('check') : ''}</button>`).join('')}</div>`)
  else if (what === 'logs') agent?.logs()
  else if (what === 'gone') sheet(`<h3>已隐藏物件</h3>${gone() || '<p class="empty">暂无隐藏物件</p>'}`)
  else if (what === 'guide') sheet(`<h3>${tr('怎么玩')}</h3><p class="lead">${tr('单击物件听单词，双击门、冰箱、电灯等物件直接开关。点例句听整句。拖动旋转，双指或滚轮缩放。点房子回到全景。')}</p><p class="lead">${tr('跟学一组词，再听音找物。答错或用过提示的词会放入单词本的「待复习」，独立答对就会移出。')}</p><p class="lead">${tr('点「说英语」，说或打一句 Open the fridge，场景就照着做；问 Where is the sofa，镜头带你过去。词卡上点「跟读」，念例句看哪个词没听清。')}</p>`)
}
addEventListener('pointerdown', e => {
  const target = e.target as Element
  if (!$('.popover').hidden && !target.closest('.tools')) closePopover()
  if (!$('.scene-drop').hidden && !target.closest('.top')) closeSceneDrop()
  if (!$('.room-pop').hidden && !target.closest('.rooms') && !target.closest('.room-pop')) closeRoomPop()
})
function edit(t: Thing) {
  sheet(`<h3>编辑 · ${esc(t.def.word)}</h3><div class="menu">
    <button data-option="swap">${icon('cube')}换模型</button><button data-option="swap-here">${icon('cube')}用下载的模型换，只改这台设备</button>
    ${pack.old?.includes(t.id) ? '<button data-option="revert">换回上一版</button>' : ''}
    ${t.def.parts.some(p => p.shape === 'model') ? '<button data-option="turn">转 90°</button><button data-option="bigger">大一点</button><button data-option="smaller">小一点</button>' : ''}
    <button data-option="hide">${icon('eyeoff')}隐藏</button><button class="danger" data-option="remove">${icon('trash')}删除</button></div>`)
}
$('.sheet').onclick = e => {
  const el = e.target as HTMLElement
  if (el === $('.sheet') || el.closest('[data-close]')) { silence(); closeSheet(); return }
  const d = el.closest('button')?.dataset
  if (!d) return
  if (d.room) { closeSheet(); const r = pack.rooms?.find(a => a.id === d.room); if (r && !play.room(r.id)) { if (!busy()) dismiss(); enterRoom(r) } return }
  if (d.scene) { closeSheet(); if (d.scene !== sceneId) open(d.scene); return }
  if (d.back) { closeSheet(); agent?.item({ id: d.back }, 'show'); return }
  if (d.go) { closeSheet(); go(d.go); return }
  if (d.lang) { closeSheet(); if (d.lang !== lang) setLang(d.lang); return }
  if (d.voice) { closeSheet(); useDub(d.voice).then(async () => { if (d.voice!.startsWith('mini:') && !miniReady()) { toast(tr('正在下载，下完就用这个声音念')); if (!await fetchMini()) { toast(tr('没有下载成，先用系统朗读'), undefined, true); return } } speak(current?.def.word ?? stage.things[0]?.def.word ?? 'Hello! Nice to meet you.') }, e => toast(e.message)); return }
  const what = d.option
  if (!what) return
  closeSheet()
  if (what === 'tags') { tags = !tags; localStorage.setItem('ts-scene.tags', tags ? 'on' : 'off'); labels.refresh() }
  else if (what === 'diary') diary()
  else if (what === 'voices') void voices()
  else if (what === 'plaza') location.href = 'plaza.html'
  else if (what === 'theirs') { setSceneVoice(!sceneVoiceOn()); speak(current?.def.word ?? words()[0]?.def.word ?? 'Hello!') }
  else if (what === 'keys') keysSheet()
  else if (what === 'admin') location.href = scenes[sceneId]?.here ? 'admin.html' : `admin.html#${sceneId}`
  else if (what === 'add') agent?.handoff()
  else if (what === 'logs') agent?.logs()
  else if (current) {
    const t = current
    if (what === 'edit') edit(t)
    else if (what === 'hide' || what === 'remove') { dismiss(); agent?.item(t, what) }
    else if (what === 'swap') agent?.swap(t)
    else if (what === 'swap-here') swap(host, t)
    else if (what === 'revert' || what === 'turn' || what === 'bigger' || what === 'smaller') agent?.tune(t, what)
  }
}
const gone = () => { const { objects } = pack, ids = [...new Set(pack.items.filter((i) => i.hidden && objects[i.object]).map((i) => i.object))]; return DEV && ids.length ? `<h4>已隐藏，点一下恢复</h4><ul class="words">${ids.map((id) => `<li><button data-back="${id}" class="off"><b lang="en">${esc(objects[id].word)}</b><span>${esc(objects[id].zh)}</span></button></li>`).join('')}</ul>` : '' }

$('#held').onclick = () => { putBack(); layout() }
$('#home').onclick = () => {
  if (!busy()) dismiss()
  setView('orbit'); enter(''); stage.reset()
}
$('#walk').onclick = () => setView(stage.mode === 'walk' ? 'orbit' : 'walk')
$('.rooms').onclick = e => {
  const btn = (e.target as Element).closest<HTMLButtonElement>('button')
  if (!btn) return
  if (btn.classList.contains('rooms-more')) {
    clearTimeout(roomPopOpenTimer)
    if (!$('.room-pop').hidden && roomPopPinned) closeRoomPop()
    else openRoomPop(true)
    return
  }
  const r = pack.rooms?.find(a => a.id === btn.dataset.room)
  if (!r) return
  hideRoomTip(); closeRoomPop()
  if (play.room(r.id)) return
  if (!busy()) dismiss()
  enterRoom(r)
}
$('.rooms').addEventListener('pointerover', e => {
  if (e.pointerType === 'touch' || !matchMedia('(min-width: 960px)').matches) return
  const btn = (e.target as Element).closest<HTMLButtonElement>('button')
  if (!btn) return
  if (btn.classList.contains('rooms-more')) {
    hideRoomTip()
    clearTimeout(roomPopCloseTimer)
    if ($('.room-pop').hidden) {
      clearTimeout(roomPopOpenTimer)
      roomPopOpenTimer = window.setTimeout(() => openRoomPop(false), 150)
    }
    return
  }
  const id = btn.dataset.room
  if (!id || !$('.room-pop').hidden) return
  const r = pack.rooms?.find(a => a.id === id); if (!r) return
  const st = roomStats(id), pct = st.total ? Math.round((st.done / st.total) * 100) : 0, fin = st.total > 0 && st.done === st.total
  const tip = $('.room-tip'), rect = btn.getBoundingClientRect()
  tip.innerHTML = `<div class="rt-top"><b lang="en">${esc(r.title)}</b><small${fin ? ' class="done"' : ''}>${st.done}/${st.total}</small></div><span class="rt-bar${fin ? ' done' : ''}"><i style="width:${pct}%"></i></span>`
  tip.style.left = `${Math.max(96, Math.min(innerWidth - 96, Math.round(rect.left + rect.width / 2)))}px`
  tip.style.top = `${Math.round(rect.bottom + 8)}px`
  tip.hidden = false
})
$('.rooms').addEventListener('pointerout', e => {
  if (e.pointerType === 'touch') return
  const from = (e.target as Element).closest<HTMLButtonElement>('button')
  const to = (e.relatedTarget as Element | null)?.closest<HTMLButtonElement>('button')
  if (from === to) return
  if (from?.dataset.room) hideRoomTip()
  if (from?.classList.contains('rooms-more')) {
    clearTimeout(roomPopOpenTimer)
    if (!$('.room-pop').hidden && !roomPopPinned) {
      clearTimeout(roomPopCloseTimer)
      roomPopCloseTimer = window.setTimeout(closeRoomPop, 200)
    }
  }
})
$('.room-pop').addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') clearTimeout(roomPopCloseTimer) })
$('.room-pop').addEventListener('pointerleave', e => {
  if (e.pointerType === 'touch' || roomPopPinned) return
  clearTimeout(roomPopCloseTimer)
  roomPopCloseTimer = window.setTimeout(closeRoomPop, 200)
})
$('.room-pop').onclick = e => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-room]')?.dataset.room
  const r = pack.rooms?.find(a => a.id === id)
  if (!r) return
  closeRoomPop()
  if (play.room(r.id)) return
  if (!busy()) dismiss()
  enterRoom(r)
}
{ const j = $('.joy'), k = j.querySelector('i')!, move = (e: PointerEvent) => { const r = j.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / 40, y = (e.clientY - r.top - r.height / 2) / 40, L = Math.max(1, Math.hypot(x, y)); stage.joy = { x: x / L, y: y / L }; k.style.transform = `translate(${x / L * 34}px, ${y / L * 34}px)`; stage.draw() }, end = () => { stage.joy = { x: 0, y: 0 }; k.style.transform = '' }
  j.onpointerdown = (e) => { j.setPointerCapture(e.pointerId); move(e) }; j.onpointermove = (e) => { if (j.hasPointerCapture(e.pointerId)) move(e) }; j.onpointerup = j.onpointercancel = end }

/* ---------- 快捷键 ---------- */
/** 用 Tab 在按钮之间走的时候，空格和回车还是点那个按钮 */
let tabbing = false
addEventListener('pointerdown', () => { tabbing = false }, true)
/** 按顺序找词卡上的按钮，有就替你点 */
function clickCard(...names: string[]) {
  if (cardEl.hidden) return false
  for (const n of names) { const b = cardEl.querySelector<HTMLButtonElement>(`[data-do="${n}"]`); if (b && !b.disabled) { b.click(); return true } }
  return false
}
/** 自由看时，挨个看这个房间的词；从没看过的开始。关着的柜子里的不算 */
function browse(step: 1 | -1) {
  const list = distinct(nearby().filter(t => stage.shown(t) && !t.def.far && !box(t))); if (!list.length) { toast(tr('这里没有可以看的物件，换个房间试试')); return }
  const at = current ? list.findIndex(t => wid(t) === wid(current!)) : -1, fresh = Math.max(0, list.findIndex(t => !seen.has(wid(t))))
  showWord(list[at < 0 ? step > 0 ? fresh : list.length - 1 : (at + step + list.length) % list.length], true)
}
/** 找东西时按回车：定位过就算找到它，没定位过就看鼠标指着谁 */
function confirm() {
  const p = pointed && stage.things.includes(pointed) ? pointed : null
  if (quest.active) return quest.confirm(p)
  if (play.active) return play.confirm(p)
  const t = game!.hinted ? game!.target : p
  if (t) answer(t)
  return !!t
}
function run(c: Command) {
  if (c === 'quiet') { setQuiet(!quiet); return }
  if (quiet && ['detail', 'repeat', 'study', 'find', 'tasks', 'book', 'help', 'play', 'ways'].includes(c)) return
  // 一问一答时，1、2、3 是选第几个
  if (play.active) { const i = ['study', 'find', 'tasks'].indexOf(c); if (i >= 0) { play.choose(i); return } if (['act', 'example', 'detail', 'prev', 'play', 'book'].includes(c)) return }
  const practising = busy(), free = !practising && !guide, t = free && !current && pointed && stage.things.includes(pointed) ? pointed : null
  const point = () => { if (free && !current) toast(tr('鼠标指着一个物件再按，或者按回车挨个看')) }
  if (c === 'hear') { if (!clickCard('word')) t ? speakWord(t.def) : point() }
  else if (c === 'example') { if (!clickCard('example')) game ? gameClick('example') : quest.active ? quest.click('example') : t ? speak(t.def.example.en) : point() }
  else if (c === 'detail') { if (!clickCard('zh', 'detail') && free) current ? dismiss() : t ? inspect(t) : point() }
  else if (c === 'act') { if (!clickCard('action')) { if (!t) point(); else if (t.def.action) { learn(t); act(t, false); labels.refresh() } else inspect(t) } }
  else if (c === 'repeat') clickCard('repeat')
  else if (c === 'ways') clickCard('ways')
  else if (c === 'diary') diary()
  else if (c === 'talk') { if (!game && !guide) talk?.open() }
  else if (c === 'play') { if (free && !quiet) play.open() }
  else if (c === 'hint') clickCard('hint', 'focus')
  // 换下一题后鼠标要再动一下才算指着，免得连按回车把停在鼠标底下的东西当成答案
  else if (c === 'next') { if (clickCard('advance', 'next', 'again', 'list')) pointed = null; else if (!practising) browse(1); else if (!confirm()) toast(tr('鼠标指着它按回车，或者按 H 看提示')) }
  else if (c === 'prev') { if (!clickCard('prev') && free) browse(-1) }
  else if (c === 'view') $('#walk').click()
  else if (c === 'help') keysSheet()
  // 练到一半时底部这几个按钮是收起来的，快捷键也不打断
  else if (free) { const b = $<HTMLButtonElement>({ study: '#study', find: '#find', tasks: '#tasks', book: '#words' }[c]); if (!b.hidden) { b.click(); if (c === 'book') $('.wordhead input').focus() } }
}
/* ---------- 改语音输入的键 ---------- */
function voiceBadge() { const k = $('#talk kbd'); k.textContent = tr(voiceName()); talk?.redraw() }
function keysSheet() {
  sheet(helpHtml())
  $('.panel').onclick = e => {
    const what = (e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key; if (!what) return
    if (what === 'reset') { setVoiceKey(null); voiceBadge(); keysSheet(); return }
    const row = $('.voice-key'), wait = !row.matches('.wait'); if (!wait) { keysSheet(); return }
    row.classList.add('wait'); row.querySelector('kbd')!.textContent = tr('按一个键…'); (e.target as HTMLElement).textContent = tr('取消')
  }
}
/** 正在等他按新的键时，这一下归它 */
function catchKey(e: KeyboardEvent) {
  if ($('.sheet').hidden || !document.querySelector('.panel .voice-key.wait')) return false
  e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { keysSheet(); return true }
  const k = asVoiceKey(e); if (k === null) return true
  if (!k) { toast(tr('这个键有别的用处，换一个试试')); return true }
  setVoiceKey(k.code === 'Digit4' ? null : k); voiceBadge(); keysSheet(); const old = usedFor(k.name)
  toast(old ? tr('语音输入改成 {0} 了，它原来的「{1}」要点按钮', tr(k.name), tr(old)) : tr('语音输入改成 {0} 了', tr(k.name))); return true
}
/** 弹层里的键，返回要点的按钮 */
function sheetButton(e: KeyboardEvent, typing: boolean) {
  const panel = $('.panel'), find = (s: string) => panel.querySelector<HTMLElement>(s), lesson = find('.lesson'), c = commandOf(e)
  if (typing) return c === 'next' && e.key === 'Enter' && (e.target as Element).closest('.wordhead') ? find('#results [data-go]') : null
  if (lesson) return lessonButton(lesson, e)
  // 搭房间的「怎么搭」：1、2、3 选搭法，M 换难度，回车关上
  if (find('[data-way]')) { const i = ['study', 'find', 'tasks'].indexOf(c ?? ''); return i >= 0 ? panel.querySelectorAll<HTMLElement>('[data-way]')[i] : c === 'ways' ? document.querySelector<HTMLElement>('.sheet-title [data-hard][aria-selected="false"]') : c === 'next' && e.key === 'Enter' ? $('.dialog [data-close]') : null }
  if (c === 'help' && find('.shortcuts') || c === 'diary' && find('.diary')) return $('.dialog [data-close]')
  return c === 'next' && e.key === 'Enter' ? find('.today, #practice:not([hidden])') : null
}
function press(e: KeyboardEvent) {
  const el = e.target as HTMLElement, typing = !!el.closest?.('input, textarea, select'), on = document.activeElement as HTMLElement | null
  if (tabbing && (e.code === 'Space' || e.key === 'Enter') && on?.matches('button, a')) return
  if ($('.sheet').hidden) { const c = typing ? null : isVoiceKey(e, quiet) ? 'talk' : commandOf(e, stage.mode === 'walk'); if (!c) return; e.preventDefault(); on?.blur(); if (c === 'talk' && play.active && clickCard('read')) return; if (c === 'talk' && !game && !guide && talk?.press()) { spoke = e.code; return } run(c); if (!cardEl.hidden) $('.tip').hidden = true }
  else { const b = sheetButton(e, typing); if (!b) return; e.preventDefault(); b.click() }
}
/** 语音键还按着。松开就把这句发出去，按得短就接着直接说 */
let spoke = ''
addEventListener('keyup', e => { if (spoke && e.code === spoke) { spoke = ''; talk?.release() } })
addEventListener('blur', () => { if (spoke) { spoke = ''; talk?.release() } })
addEventListener('keydown', e => {
  if (catchKey(e)) return
  trapFocus(e)
  if (e.key === 'Tab') tabbing = true
  if (e.key !== 'Escape') return press(e)
  if (!$('.room-pop').hidden) { closeRoomPop(); return }
  if (!$('.scene-drop').hidden) { closeSceneDrop(); return }
  if (!$('.popover').hidden) { closePopover(); return }
  if (!$('.sheet').hidden) { silence(); closeSheet() }
  else if (quiet) setQuiet(false)
  else if (game) stopPractice()
  else if (quest.active) quest.click('stop')
  else if (play.active) play.click('stop')
  else if (talk?.on && !current) talk.close()
  else dismiss()
})

void loadDub()
viewButton()
await open(sceneId)
// 别的设备上换过的模型、加的单词
if (!shot) void syncEdits().then(yes => { if (yes) void update([sceneId]) })
offline()
if (!shot) void sync()
// 截图用：?shot=ui&scene=cafe&focus=cake；shot=clean 不显示界面
if (shot === 'clean') document.body.classList.add('clean')
const f = stage.things.find((t) => t.id === params.get('focus')); if (f) { if (shot === 'clean') stage.portrait(f); else { focus(f); stage.select(f); card(f) } }
if (DEV) {
  Object.assign(window, { __stage: stage })
  // 一次只处理一批变化，后来的合并到下一批
  let queue: string[] = [], running = false
  import.meta.hot?.on('ts-scene:content', async ({ scenes: ids }: { scenes: string[] }) => { queue.push(...ids); if (running) return; running = true; try { while (queue.length) { const q = [...new Set(queue)]; queue = []; await update(q); agent?.contentChanged(); fillLang() } } catch (e) { console.error(e) } finally { running = false } })
  if (!shot) import('./agent').then((m) => m.initAgent({ scene: () => sceneId, scenes: () => scenes, open, show: go, layout: () => { stage.resize(); if (!current && !busy()) overview() }, home: () => { if (!current && !busy()) overview() }, near: (id) => { const r = stage.things.find((t) => t.id === id)?.item?.room; return [...new Map(words().filter((t) => !t.def.far && (!r || t.item?.room === r)).map((t) => [t.id, t.def])).entries()] }, label: (id) => pack.objects[id]?.word ?? id, ideas: (l) => ideas(l, pack.rooms?.find((r) => r.id === area)?.zh, pack.missions ?? [], pack.talks ?? []) })).then((a) => { agent = a; fillLang() })
}
