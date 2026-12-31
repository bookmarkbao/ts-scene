// 模型中心：把 3D 模型和配好的语音下载到这台设备上，断网也能用。
import '../style.css'
import '../scroll.css'
import '../platform'
import './store.css'
import { readGlb } from '../../scripts/glb.mjs'
import { tr } from '../i18n.ts'
import { checkMini, mini, MINIS, setMini } from '../mouth'
import { loadDub, SERVER, silence, speak, useDub, type Dub } from '../speak'
import { $, closeSheet, esc, FRAME, icon, sheet, toast, trapFocus } from '../ui'
import { cancel, doing, earOffer, installed, mouthOffer, packOffer, packs, start, voiceOffer, voiceOffers, type PackInfo, type VoiceOffer } from './catalog'
import { megabytes, room, saveMine, uninstall, type Installed, type Offer } from './device'
import { offline } from './offline'
import { removeMine, send, syncEdits, syncMine } from './sync'
import { thumbs } from './thumb'
import type { Model } from './unpack'

type Tab = 'models' | 'voices'
let tab: Tab = location.hash === '#voices' ? 'voices' : 'models', list: Installed[] = [], offers: PackInfo[] = [], voices: VoiceOffer[] = [], ear: Offer | null = null, mouth: Offer | null = null, dub: Dub | null = null, free = 0
$('#app').innerHTML = `<div class="store"><header><a class="round" href="./" aria-label="${tr('回到场景')}" title="${tr('回到场景')}">${icon('prev')}</a><h1>${tr('模型中心')}</h1></header>
  <div class="seg" role="tablist"><button role="tab" data-tab="models">${tr('3D 模型')}</button><button role="tab" data-tab="voices">${tr('语音')}</button></div>
  <main></main></div>${FRAME}`
document.title = `${tr('模型中心')} · 图舌场景`
const main = $('main'), fail = (e: unknown) => toast((e as Error).message)
const have = (key: string) => list.find((p) => p.key === key)

/** 右边的按钮：下载、进度、更新、已下载 */
function state(key: string, v: string) {
  const at = doing.get(key), p = have(key)
  if (at !== undefined) return `<button class="get" data-stop="${esc(key)}" aria-label="${tr('停止下载')}"><progress max="1" value="${at}"></progress><small>${at ? `${Math.round(at * 100)}%` : tr('等待中')}</small></button>`
  if (!p) return `<button class="get go" data-get="${esc(key)}">${tr('下载')}</button>`
  return `${v && p.v !== v ? `<button class="get go" data-get="${esc(key)}">${tr('更新')}</button>` : `<span class="have">${icon('check')}${tr('已下载')}</span>`}<button class="round" data-drop="${esc(key)}" aria-label="${tr('从这台设备删除')}" title="${tr('从这台设备删除')}">${icon('trash')}</button>`
}
function drawModels() {
  const mine = list.filter((p) => p.kind === 'mine').sort((a, b) => b.at - a.at)
  // 没有网时，下载过的也要列出来
  const all = [...offers, ...list.filter((p) => p.kind === 'model' && !offers.some((o) => o.id === p.id)).map((p) => ({ id: p.id, zh: p.name, author: p.note, count: p.count, bytes: p.bytes, v: p.v, covers: [], name: '', page: '', names: [] } as PackInfo))], left = offers.filter((p) => !have(`model/${p.id}`) && !doing.has(`model/${p.id}`))
  main.innerHTML = `<p class="hint">${tr('下载后回到场景，点一件东西，再点词卡下面的「换模型」；加新单词点右边工具里的加号。')}</p>
    <section><h2>${tr('自己的模型')}</h2><div class="models own"><button class="new" data-do="import">${icon('plus')}<small>${tr('导入 .glb')}</small></button>${mine.map((p) => `<button data-mine="${esc(p.id)}"><img data-thumb="${esc(p.key)}" alt=""><small>${esc(p.name)}</small></button>`).join('')}</div></section>
    <section><h2>${tr('模型包')}${left.length > 1 ? `<button class="link" data-do="all">${tr('全部下载')} · ${megabytes(left.reduce((n, p) => n + p.bytes, 0))}</button>` : ''}</h2>
    ${all.length ? `<ul class="packs">${all.map((p) => `<li><button class="open" data-pack="${esc(p.id)}"><span class="covers">${p.covers.slice(0, 4).map((c) => `<img src="packs/${esc(p.id)}/${esc(c)}.png?v=${esc(p.v)}" alt="">`).join('')}</span><span class="what"><b>${esc(tr(p.zh))}</b><small>${tr('{0} 个', p.count)} · ${megabytes(p.bytes)} · ${esc(p.author)}</small></span></button><div class="does">${state(`model/${p.id}`, offers.length ? p.v : '')}</div></li>`).join('')}</ul>` : `<p class="empty">${tr('这里没有模型包。你仍然可以导入自己的 .glb。')}</p>`}</section>`
  void thumbs(main)
}
function drawVoices() {
  const gone = list.filter((p) => p.kind === 'voice' && !voices.some((v) => v.id === p.id)), all = [...voices, ...gone.map((p) => ({ id: p.id, name: p.name, note: p.note, bytes: p.bytes, count: p.count, v: '', url: '', avatar: '' }))]
  const listen = ear ?? have('ear/en'), talk = mouth ?? have('mouth/en')
  main.innerHTML = `${listen ? `<section><h2>${tr('听你说英语')}</h2><ul class="packs voices"><li><div class="open"><i class="face">${icon('mic')}</i><span class="what"><b>${tr('语音识别')}</b><small>${megabytes(listen.bytes)} · TinyASR · Apache-2.0</small></span></div><div class="does">${state('ear/en', ear?.v ?? '')}</div></li></ul><p class="hint">${tr('下载后，在场景里点「说英语」，说一句 Open the fridge，场景就照着做。断网也能用，声音不上传。')}</p></section>` : ''}
    ${talk ? `<section><h2>${tr('离线发音')}</h2><ul class="packs voices"><li><div class="open"><i class="face">${icon('speaker')}</i><span class="what"><b>mili-tts</b><small>${megabytes(talk.bytes)} · Kevin Zhou · Apache-2.0</small></span></div><div class="does">${state('mouth/en', mouth?.v ?? '')}</div></li>${have('mouth/en') ? (dub?.minis ?? []).map((v) => `<li><button class="open" data-use="${esc(v.id)}" aria-pressed="${dub?.using === v.id}"><i class="face">${icon('mic')}</i><span class="what"><b>${esc(v.name)}${dub?.using === v.id ? `<em>${tr('正在用')}</em>` : ''}</b><small>${esc(v.about)}</small></span></button></li>`).join('') : ''}</ul><p class="hint">${tr('在这台设备上直接念英语，不联网。没有配音，或者配音服务没开时，会自动用它。')}</p></section>` : ''}
    <section><h2>${tr('配好的语音')}${SERVER ? `<a class="link" href="dub.html">${tr('管理配音')}</a>` : ''}</h2><p class="hint">${tr('下载后从这台设备直接放，不等网络，断网也能听。没录到的句子仍会联网现配，或用离线发音。')}</p>${all.length ? `<ul class="packs voices">${all.map((v) => `<li><button class="open" data-use="${esc(v.id)}" aria-pressed="${dub?.using === v.id}">${v.avatar ? `<img class="face" src="${esc(v.avatar)}" alt="">` : `<i class="face">${icon('mic')}</i>`}<span class="what"><b>${esc(v.name)}${dub?.using === v.id ? `<em>${tr('正在用')}</em>` : ''}</b><small>${tr('{0} 句', v.count)} · ${megabytes(v.bytes)}${v.note ? ` · ${esc(v.note)}` : ''}</small></span></button><div class="does">${state(`voice/${v.id}`, v.v)}</div></li>`).join('')}</ul><p class="hint">${tr('点名字就换上这套，马上念给你听。')}</p>` : `<p class="empty">${tr('还没有配好的语音。')}${SERVER ? tr('先到「管理配音」里配一套，再回来下载。') : ''}</p>`}</section>`
}
function draw() {
  for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab))
  const top = main.scrollTop; if (tab === 'models') drawModels(); else drawVoices()
  const used = list.reduce((n, p) => n + p.bytes, 0)
  main.insertAdjacentHTML('beforeend', `<footer>${used ? tr('这台设备上存了 {0}。', megabytes(used)) : tr('这台设备上还没有下载。')}${free ? tr('还能存 {0}。', free > 1e9 ? `${Math.floor(free / 1e9)} GB` : megabytes(free)) : ''}${SERVER ? tr('自己导入的模型、换过的模型和加的单词，后台也存着一份，换设备或清了浏览器都能拿回来。') : tr('清除浏览器数据会一起删掉。')}</footer>`); main.scrollTop = top
}
/** 下载时只动那一格，不整页重画 */
let last = 0
function tick() {
  let missing = false
  for (const [key, at] of doing) { const b = main.querySelector<HTMLElement>(`[data-stop="${CSS.escape(key)}"]`); if (!b) { missing = true; continue } b.querySelector('progress')!.value = at; b.querySelector('small')!.textContent = at ? `${Math.round(at * 100)}%` : '等待中' }
  if (missing && Date.now() - last > 100) { last = Date.now(); draw() }
}
async function reload() { [list, free] = await Promise.all([installed(), room()]); draw() }
async function get(key: string) {
  const id = key.slice(key.indexOf('/') + 1), p = offers.find((x) => x.id === id), v = voices.find((x) => x.id === id), o = key === 'ear/en' ? ear : key === 'mouth/en' ? mouth : key.startsWith('model/') ? p && packOffer(p) : v && voiceOffer(v); if (!o) { toast('连不上，请检查网络'); return }
  try { await start(o, tick) } catch (e) { fail(e) } await reload(); if (o.kind === 'mouth' && have(key) && mini() === 'off') setMini(MINIS[0].id); if (o.kind === 'voice' || o.kind === 'mouth') { dub = await loadDub(); draw() }
}

/* ---------- 看一包里有什么 ---------- */
function browse(id: string) {
  const p = offers.find((x) => x.id === id), got = have(`model/${id}`), models = got?.models ?? []
  sheet(`<h3>${esc(tr(p?.zh ?? got?.name ?? ''))}<small>${tr('{0} 个', p?.count ?? got?.count ?? 0)}</small></h3>${got ? `<div class="models">${models.map((m) => `<div><img data-thumb="${esc(m.id)}" alt=""><small>${esc(m.name.replace(/[-_]+/g, ' '))}</small></div>`).join('')}</div>` : `<div class="models">${(p?.covers ?? []).map((c) => `<div><img src="packs/${esc(id)}/${esc(c)}.png?v=${esc(p!.v)}" alt=""></div>`).join('')}</div><p class="names" lang="en">${esc((p?.names ?? []).map((n) => n.replace(/[-_]+/g, ' ')).join(' · '))}</p><button class="act" data-get="model/${esc(id)}">${icon('into')}${tr('下载')} · ${megabytes(p?.bytes ?? 0)}</button>`}${p ? `<p class="credit">${tr('{0}，作者 {1}，CC0', esc(p.name), esc(p.author))} · <a href="${esc(p.page)}" target="_blank" rel="noopener">${tr('出处')}</a></p>` : ''}`, true)
  void thumbs($('.panel')); $('.panel').onclick = (e) => { const key = (e.target as Element).closest<HTMLElement>('[data-get]')?.dataset.get; if (key) { closeSheet(); void get(key) } }
}

/* ---------- 导入自己的模型 ---------- */
function importSheet() {
  sheet(`<form class="form imp"><h3>${tr('导入自己的模型')}</h3><label class="drop"><input type="file"><b>${tr('选一个 .glb 文件')}</b><small>${tr('面数少、5 MB 以内的，手机上才流畅')}</small></label><label>${tr('名字，用英文，方便搜')}<input name="name" lang="en" maxlength="80" autocapitalize="off" required></label><label>${tr('作者和授权（自己做的可以不写）')}<input name="credit" maxlength="200" placeholder="Jane Doe, poly.pizza, CC BY 3.0"></label><p class="busy" role="status" hidden></p><button class="act" disabled>${tr('存起来')}</button></form>`)
  const form = $<HTMLFormElement>('.imp'), input = form.querySelector<HTMLInputElement>('[type=file]')!, name = form.querySelector<HTMLInputElement>('[name=name]')!, busy = form.querySelector<HTMLElement>('.busy')!, ok = form.querySelector<HTMLButtonElement>('.act')!; let glb: ArrayBuffer | null = null, info: ReturnType<typeof readGlb> | null = null
  const say = (s: string) => { busy.hidden = !s; busy.textContent = s }
  // 不写 accept：手机的文件选择器不认识 .glb，会把它变灰
  input.onchange = async () => {
    const f = input.files?.[0]; if (!f) return; glb = null; ok.disabled = true; say('')
    try { if (f.size > 60_000_000) throw new Error(tr('文件太大，最多 60 MB')); const b = await f.arrayBuffer(); info = readGlb(new Uint8Array(b)); glb = b; form.querySelector('.drop b')!.textContent = f.name; form.querySelector('.drop small')!.textContent = `${megabytes(f.size)} · ${tr('{0} 个面', info.triangles)}`; name.value ||= f.name.replace(/\.glb$/i, ''); ok.disabled = false; if (info.triangles > 80000 || f.size > 8e6) say(tr('这个模型比较大，手机上可能会卡')) } catch (e) { say((e as Error).message) }
  }
  form.onsubmit = async (e) => {
    e.preventDefault(); if (!glb || !info) return; ok.disabled = true; say(tr('正在存…'))
    try {
      const id = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join(''), { snapOne } = await import('../thumbs'), thumb = await snapOne(glb).catch(() => { throw new Error(tr('这个模型打不开，请换一个版本')) })
      const model: Model = { id: `mine/${id}`, name: name.value.trim(), credit: form.querySelector<HTMLInputElement>('[name=credit]')!.value.trim(), triangles: info.triangles, bytes: glb.byteLength, size: info.size, at: Date.now(), ...(info.doors.length ? { doors: info.doors } : {}) }
      await saveMine(model, glb, thumb); closeSheet(); await reload(); toast(tr('存好了，回到场景就能用'))
      if (SERVER) await send(id).then(reload, () => toast(tr('已存在这台设备上，连上网后再传到后台')))
    } catch (x) { say((x as Error).message); ok.disabled = false }
  }
}
function mineSheet(id: string) {
  const p = have(`mine/${id}`); if (!p) return; const m = p.models![0]
  sheet(`<h3>${esc(p.name)}</h3><div class="one"><img data-thumb="${esc(p.key)}" alt=""></div><p class="lead">${megabytes(p.bytes)} · ${tr('{0} 个面', m.triangles ?? 0)}${m.credit ? ` · ${esc(m.credit)}` : ''}${SERVER ? `<br>${p.sent ? tr('后台也存着一份') : tr('只存在这台设备上，连上网会自动传')}` : ''}</p><button class="act danger" data-gone>${icon('trash')}${tr('删除')}</button>`)
  void thumbs($('.panel')); $('.panel').onclick = async (e) => { if (!(e.target as Element).closest('[data-gone]')) return; sure(tr('删除「{0}」？', p.name), p.sent ? tr('所有设备上都会删掉，不能恢复。已经用在场景里的，在换过的设备上还留着。') : tr('不能恢复。已经用在场景里的不受影响。'), async () => { await removeMine(id); await reload(); toast(tr('已删除')) }) }
}
function sure(title: string, note: string, go: () => Promise<void>) {
  sheet(`<h3>${esc(title)}</h3><p class="lead">${esc(note)}</p><div class="two"><button class="act plain" data-no>${tr('取消')}</button><button class="act danger" data-yes>${tr('删除')}</button></div>`)
  $('.panel').onclick = (e) => { const t = e.target as Element; if (t.closest('[data-no]')) closeSheet(); else if (t.closest('[data-yes]')) { closeSheet(); go().catch(fail) } }
}

main.onclick = async (e) => {
  const b = (e.target as Element).closest<HTMLElement>('button'), d = b?.dataset; if (!d) return
  if (d.get) void get(d.get)
  else if (d.stop) { cancel(d.stop); draw() }
  else if (d.drop) { const p = have(d.drop); if (p) sure(tr('删除「{0}」？', p.name), p.kind === 'voice' || p.kind === 'ear' || p.kind === 'mouth' ? tr('只删这台设备上的，随时能再下载。') : tr('只删这台设备上的，随时能再下载。已经用在场景里的不受影响。'), async () => { await uninstall(p); if (p.kind === 'mouth') { setMini('off'); await checkMini() } await reload(); if (p.kind === 'voice' || p.kind === 'mouth') { dub = await loadDub(); draw() } }) }
  else if (d.do === 'all') for (const p of offers.filter((x) => !have(`model/${x.id}`))) void get(`model/${p.id}`)
  else if (d.do === 'import') importSheet()
  else if (d.pack) browse(d.pack)
  else if (d.mine) mineSheet(d.mine)
  else if (d.use) try { await useDub(d.use); if (dub) dub.using = d.use; draw(); speak('Hello! Nice to meet you.') } catch (x) { fail(x) }
}
$('.seg').onclick = (e) => { const t = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined; if (!t || t === tab) return; tab = t; silence(); history.replaceState(null, '', t === 'voices' ? '#voices' : '#models'); main.scrollTop = 0; draw() }
$('.sheet').onclick = (e) => { const t = e.target as Element; if (t === $('.sheet') || t.closest('[data-close]')) closeSheet() }
addEventListener('keydown', (e) => { trapFocus(e); if (e.key === 'Escape') closeSheet() })

await reload()
;[offers, voices, ear, mouth, dub] = await Promise.all([packs(), voiceOffers(), earOffer(), mouthOffer(), loadDub()]); draw()
void syncMine().then((yes) => { if (yes) void reload() }); void syncEdits(); offline()
