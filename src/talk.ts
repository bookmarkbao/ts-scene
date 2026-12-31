// 说英语：打字或者说一句，场景照着做，再用英语回答。听不听得懂由 src/english.ts 的规则决定，录音和识别在 src/ear.ts，都不联网。
// 两处用它：底部的输入条（指挥场景、答任务），词卡上的「跟读」。
import type { Thing } from './build'
import { cancelHear, canHear, earReady, finish, hear, hearing, wake, type Heard } from './ear'
import { already, askWhere, judge, phrase, plain, roomIs, TALK, thisIs, tidy, understand, whereIs, wrongWay, type Known } from './english.ts'
import { tr } from './i18n.ts'
import { cap, voiceName } from './keys'
import type { Entry } from './diary'
import { distinct, shuffle, wid } from './learning'
import { pickMic } from './mic'
import { speak } from './speak'
import { doing, earOffer, start } from './store/catalog'
import { megabytes, type Offer } from './store/device'
import type { Area } from './types'
import { $, closeSheet, esc, icon, sheet, toast, VOICE } from './ui'

export interface TalkHost {
  /** 场景里能学的东西，隐藏的不算 */
  things(): Thing[]
  area(): string
  rooms(): Area[]
  current(): Thing | null
  held(): Thing | null
  /** 关着的柜子、冰箱：东西在里面时返回最外面那一个 */
  box(t: Thing): Thing | null
  perform(t: Thing, want?: 'on' | 'off'): { ok: boolean; say: string }
  goRoom(r: Area): void
  /** 亮出这件东西，动手，打开词卡。run 返回要说的话 */
  present(t: Thing, run: () => string, closeUp?: boolean): void
  /** 正在做情景任务时，说到的东西就当作点了它 */
  quest: { readonly active: boolean; tap(t: Thing): void }
  /** 跟学、听音找物时不能用 */
  busy(): boolean
  /** 专注模式：只留话筒，不出现文字 */
  quiet(): boolean
  /** 记进学习记录 */
  log(e: Omit<Entry, 'id' | 'at'>): void
  layout(): void
}
export const TALK_BAR = () => `<form class="talk" hidden autocomplete="off">
  <p class="said" role="status" hidden></p><div class="tries"></div>
  <div class="line"><button type="button" class="round" data-talk="close" aria-label="${tr('关闭')}">${icon('close')}</button><input lang="en" maxlength="120" enterkeyhint="send" autocapitalize="sentences" autocorrect="off" spellcheck="false" aria-label="${tr('用英语说你想做什么')}"><button class="round main" data-talk="go"></button></div>
  <div class="capsule"><button type="button" class="now" data-talk="end"><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><b role="status"></b></button><button type="button" data-talk="cancel" aria-label="${tr('取消')}">${icon('close')}</button></div></form>`

export function createTalk(h: TalkHost) {
  const bar = $<HTMLFormElement>('.talk'), input = bar.querySelector('input')!, go = bar.querySelector<HTMLButtonElement>('[data-talk=go]')!, said = bar.querySelector<HTMLElement>('.said')!, tries = bar.querySelector<HTMLElement>('.tries')!
  let on = false, offer: Offer | null = null, have = false, reading = false
  const known = (t: Thing): Known => ({ word: t.def.word, aliases: t.def.aliases, type: t.def.action?.type, label: t.def.action?.label })
  const isOn = (t: Thing) => t.def.action?.type === 'pick' ? h.held() === t : t.on
  /** 离得近的在前：打开着词卡的、这个房间的、别处的 */
  const sorted = () => { const c = h.current(), rank = (t: Thing) => t === c ? 0 : t === h.held() ? 1 : t.item?.room === h.area() ? 2 : 3; return h.things().filter((t) => t.group.visible || t === h.held() || h.box(t)).sort((a, b) => rank(a) - rank(b)) }

  /** 能不能说。旧设备不行，没放语音识别也不行，那就只留打字 */
  const voice = () => canHear && (have || !!offer)
  async function check() { if (!canHear) return; have = await earReady(); if (!have) offer = await earOffer(); draw() }
  function draw() {
    const busy = bar.dataset.state, send = !h.quiet() && (!!input.value.trim() || !voice())
    go.innerHTML = (busy === 'hear' ? icon('stop') : send ? icon('send') : VOICE) + (send || h.quiet() ? '' : cap(tr(voiceName()))); go.setAttribute('aria-label', busy === 'hear' ? tr('说完了') : send ? tr('发送') : tr('说英语'))
    input.placeholder = busy === 'hear' ? tr('在听，说完停一下…') : busy === 'think' ? tr('在认你说的话…') : voice() ? tr('点话筒说，或者打字') : tr('打一句英语')
    bar.querySelector('.now b')!.textContent = busy === 'think' ? tr('思考中') : tr('直接说'); bar.querySelector('.now')!.setAttribute('aria-label', busy === 'think' ? tr('思考中') : tr('直接说，说完了点这里'))
    document.body.classList.toggle('hears', voice())
  }
  const state = (s: '' | 'hear' | 'think') => { bar.dataset.state = s; draw() }
  function show() {
    const yes = (on || h.quiet()) && !h.busy(); if (bar.hidden === yes) { bar.hidden = !yes; $('#app').classList.toggle('talking', yes); if (!yes) cancelHear() }
    if (yes) { const list = h.quest.active || h.quiet() ? [] : suggest(); tries.hidden = !list.length; tries.innerHTML = list.map((s) => `<button type="button" lang="en" data-try="${esc(s)}">${esc(s)}</button>`).join('') }
    document.documentElement.style.setProperty('--talk', yes ? `${bar.offsetHeight + 10}px` : '0px')
  }
  /** 试着说的几句：打开着词卡就说它，不然挑这个房间里的 */
  let kept = { key: '', list: [] as string[] }
  function suggest() {
    const c = h.current(), key = c ? `${c.id}/${isOn(c)}` : h.area(); if (kept.key === key) return kept.list
    const line = (t: Thing) => phrase(known(t), isOn(t)), out: string[] = []
    if (c) out.push(...[line(c), askWhere(c.def.word)].filter(Boolean))
    else { const near = shuffle(distinct(h.things().filter((t) => t.group.visible && !t.def.far && (!h.area() || t.item?.room === h.area())))), kinds = new Set<string>(); for (const t of near) { const k = t.def.action?.type; if (k && !kinds.has(k) && line(t) && out.length < 2) { kinds.add(k); out.push(line(t)) } } if (near[0]) out.push(askWhere(near[near.length - 1].def.word)) }
    const room = shuffle(h.rooms().filter((r) => r.id !== h.area()))[0]; if (room && out.length < 3) out.push(`Go to the ${room.title.toLowerCase().replace(/ \d$/, '')}`)
    kept = { key, list: out.map((s) => /\?$/.test(s) ? s : `${s}.`) }; return kept.list
  }
  function reply(heard: string, answer = '', zh = '') {
    said.hidden = false; said.innerHTML = `<span>${tr('你说')}</span> <b lang="en">${esc(tidy(heard))}</b>${answer ? `<em lang="en">${esc(answer)}</em>` : ''}${zh ? `<small>${esc(zh)}</small>` : ''}`; if (answer) speak(answer)
  }

  /** 照着一句话做，记下说了什么、场景怎么回答 */
  function obey(text: string, by: Entry['by']) {
    let good = true, word: Thing | null = null, answer = ''
    const present = (t: Thing, run: () => string, close?: boolean) => { word = t; h.present(t, () => answer = run(), close) }
    const note = () => h.log({ k: 'say', en: tidy(text), say: answer, ok: good ? 1 : 0, by, ...(word ? { w: word.def.word, zh: word.def.zh } : {}) })
    const all = sorted(), things = distinct(all), rooms = h.rooms(), c = h.current(), w = understand(text, things.map(known), rooms.map((r) => r.title), c ? things.findIndex((t) => wid(t) === wid(c)) : -1), t = 'i' in w ? things[w.i] : null
    if (h.quest.active) {
      word = t; good = !!t || w.do === 'go'; if (!good) answer = TALK.lost; note()
      if (t) { reply(text); h.quest.tap(t) } else if (w.do === 'go') { reply(text); h.goRoom(rooms[w.room]) } else reply(text, TALK.lost, tr('没听出是哪件东西，说出它的英文名字就行'))
      show(); h.layout(); return
    }
    const done = (say = '', zh = '') => { answer ||= say; note(); reply(text, say, zh); show(); h.layout() }
    const perform = (x: Thing, want?: 'on' | 'off') => { const r = h.perform(x, want); good = r.ok; return r.say }
    if (t && w.do === 'act') {
      // 有好几件时，挑还没变成那样的：关着的灯才能打开
      const same = all.filter((x) => wid(x) === wid(t)), one = same.find((x) => (x === c || x.item?.room === t.item?.room) && isOn(x) !== (w.want === 'on')) ?? t, k = known(one)
      const kind = k.type; present(one, () => kind !== 'do' && isOn(one) === (w.want === 'on') ? already(one.def.word, k, w.want) : perform(one, w.want)); done()
    } else if (t && w.do === 'wrong') { good = false; present(t, () => wrongWay(known(t))); done() }
    else if (t && w.do === 'find') { const box = h.box(t), room = rooms.find((r) => r.id === t.item?.room); present(t, () => whereIs(t.def.word, room?.title, box?.def.word), true); done() }
    else if (t) { present(t, () => thisIs(t.def.word), true); done() }
    else if (w.do === 'go') { const r = rooms[w.room]; h.goRoom(r); done(roomIs(r.title)) }
    else if (w.do === 'what') { if (c) { present(c, () => thisIs(c.def.word)); done() } else done(TALK.what, tr('先点一件东西，再问它是什么')) }
    else if (w.do === 'drop') { const x = h.held(); if (x) { present(x, () => perform(x, 'off')); done() } else done(TALK.empty, tr('手里没有东西')) }
    else if (w.do === 'stand') { const x = h.things().find((y) => y.def.action?.type === 'sit' && y.on); if (x) { present(x, () => perform(x, 'off')); done() } else done(TALK.up, tr('你本来就站着')) }
    else if (w.do === 'hello' || w.do === 'thanks') done(TALK[w.do])
    else { good = w.do === 'help'; done(w.do === 'help' ? '' : TALK.lost, tr('试着说：打开、拿起、坐下，或者问它在哪儿。下面有例子')) }
  }

  /* ---------- 录音 ---------- */
  /** 不能说话的原因，专注模式里也要让人看到 */
  const warn = (s: string) => toast(s, undefined, true)
  let silent = 0, turn = 0
  /** 这句不要了，正在认的也不要 */
  function drop() { turn++; cancelHear(); state('') }
  /** 专注模式里没听成：话筒晃一下。麦克风连着两次没声音，多半是选错了，直接让他选 */
  function shake(r: Heard) { silent = r.silent ? silent + 1 : 0; bar.classList.remove('miss'); void bar.offsetWidth; bar.classList.add('miss'); if (silent > 1) { silent = 0; pickMic() } }
  /** 还没下载就先请他下载。能录了返回 true */
  async function ready() {
    if (!canHear) { warn(tr('这台设备的系统太旧，不能语音输入，可以打字')); return false }
    if (!navigator.mediaDevices) { warn(window.isSecureContext ? tr('这个浏览器用不了麦克风，可以打字') : tr('要用 https 地址打开才能用麦克风，可以先打字')); return false }
    if (have) return true
    if (have = await earReady()) return true
    offer ??= await earOffer(); if (!offer) { warn(tr('没有下载到语音识别，请检查网络，或先打字')); return false }
    const o = offer; sheet(`<h3>${tr('听你说英语')}</h3><p class="lead">${tr('先把语音识别下载到这台设备，只要一次，之后断网也能用。你的声音只在这台设备上处理，不会上传。')}</p><button class="act" data-ear>${icon('into')}${tr('下载')} · ${megabytes(o.bytes)}</button><p class="credit">TinyASR · Apache-2.0</p>`)
    const b = $<HTMLButtonElement>('[data-ear]')
    b.onclick = async () => {
      b.disabled = true; let at = 0; const tick = () => { b.textContent = `${tr('正在下载')} ${Math.round(at * 100)}%` }; tick()
      try { await start(o, () => { at = Math.max(at, doing.get('ear/en') ?? 0); tick() }); have = await earReady(); if (have) { if (b.isConnected) closeSheet(); draw(); toast(tr('好了，点话筒说一句英语')); void wake().catch(() => {}) } else { b.disabled = false; b.textContent = tr('下载') } } catch (e) { toast((e as Error).message); b.disabled = false; b.textContent = tr('下载') }
    }
    return false
  }
  /** 没听成是为什么，后面跟着换麦克风的按钮 */
  function missed(el: HTMLElement, r: Heard) {
    el.textContent = r.silent ? tr('「{0}」没有声音，可能选错了麦克风', r.mic || tr('麦克风')) : tr('没听清，靠近一点再说一次')
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pick-mic'; b.innerHTML = `${icon('mic')}${tr('选麦克风')}`; b.onclick = (e) => { e.stopPropagation(); pickMic() }; el.append(b)
  }
  async function listen() {
    if (hearing()) { finish(); return }
    if (bar.dataset.state || !await ready()) return
    const me = ++turn
    try {
      said.hidden = true; state('hear'); show(); const got = await hear({ level: (n) => bar.style.setProperty('--level', n.toFixed(2)), thinking: () => state('think') }); if (me !== turn) return; state('')
      if (!got || !on && !h.quiet()) return
      if (!got.text) h.log({ k: 'miss', ok: 0, say: got.silent ? 'silent' : '' })
      if (got.text) { silent = 0; obey(got.text, 'voice') } else if (h.quiet()) shake(got); else { said.hidden = false; missed(said, got); show(); h.layout() }
    } catch (e) { if (me === turn) warn((e as Error).message) } finally { if (me === turn) state('') }
  }
  /** 跟读词卡上的例句，或者只念单词 */
  async function read(t: Thing, card: HTMLElement) {
    if (hearing()) { finish(); return }
    if (reading || !await ready()) return
    const b = card.querySelector<HTMLElement>('[data-do=repeat]'), ex = card.querySelector<HTMLElement>('.ex [lang=en]'), note = card.querySelector<HTMLElement>('.heard'); if (!b || !ex || !note) return
    const label = b.querySelector('small')!, tell = (s: string, ok = false) => { note.hidden = !s; note.textContent = s; note.classList.toggle('good', ok); h.layout() }
    reading = true; ex.textContent = t.def.example.en; b.classList.add('on'); label.textContent = tr('说完了'); tell(tr('请念例句，或者只念单词'))
    try {
      const got = await hear({ level: (n) => b.style.setProperty('--level', n.toFixed(2)), thinking: () => { label.textContent = tr('在认…') } }); if (!got || !b.isConnected) return
      const heard = got.text, en = t.def.example.en, count = (s: string) => plain(s).split(' ').length
      if (!heard) h.log({ k: 'miss', ok: 0, say: got.silent ? 'silent' : '' })
      if (!heard) { note.hidden = false; missed(note, got); h.layout(); return }
      if (count(heard) <= count(t.def.word) + 1 && count(en) > count(t.def.word) + 2) { const ok = judge(heard, t.def.word).every((x) => x.ok); h.log({ k: 'read', en: t.def.word, say: tidy(heard), w: t.def.word, zh: t.def.zh, ok: ok ? 1 : 0 }); return tell(ok ? tr('单词念对了，再试试整句') : tr('听成了 {0}。单个词容易认错，念整句更准', tidy(heard).replace(/[.!?]+$/, '')), ok) }
      const words = judge(heard, en), bad = words.filter((x) => !x.ok).length; h.log({ k: 'read', en, say: tidy(heard), w: t.def.word, zh: t.def.zh, ok: bad ? 0 : 1 }); ex.innerHTML = words.map((x) => x.ok ? esc(x.text) : `<u>${esc(x.text)}</u>`).join(' ')
      tell(!bad ? tr('每个词都听清了') : bad === words.length ? tr('没听出这句话，先听一遍再念') : tr('标红的没听清，再念一遍'), !bad)
    } catch (e) { tell(''); toast((e as Error).message) } finally { reading = false; b.classList.remove('on'); label.textContent = tr('跟读') }
  }

  bar.onsubmit = (e) => { e.preventDefault(); const text = input.value.trim(); if (text && !hearing()) { input.value = ''; draw(); if (matchMedia('(pointer: coarse)').matches) input.blur(); obey(text, 'type') } else if (voice()) void listen() }
  input.oninput = draw; for (const k of ['focus', 'blur']) input.addEventListener(k, () => bar.querySelector('.line')!.classList.toggle('typing', k === 'focus'))
  bar.onclick = (e) => { const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (d?.talk === 'close') close(); else if (d?.talk === 'end') finish(); else if (d?.talk === 'cancel') drop(); else if (d?.try) obey(d.try, 'try') }
  function close() { on = false; drop(); said.hidden = true; show(); h.layout() }
  // 手机键盘弹出来时，把输入条顶上去
  const view = window.visualViewport; if (view) { const lift = () => document.documentElement.style.setProperty('--kb', document.activeElement === input ? `${Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))}px` : '0px'); view.addEventListener('resize', lift); view.addEventListener('scroll', lift); input.addEventListener('blur', lift) }
  void check(); draw()
  return {
    get on() { return on && !bar.hidden },
    /** 打开输入条。装好了语音识别就直接开始听 */
    open() { if (h.quiet()) return void listen(); if (!on) { on = true; said.hidden = true; show(); h.layout() } if (have) void listen(); else if (matchMedia('(pointer: fine)').matches) input.focus() },
    close, read, sync: show,
    redraw: draw,
    /** 进出专注模式 */
    quiet() { drop(); input.value = ''; said.hidden = true; draw(); show() },
    /** 换了词卡，正在跟读的就停下 */
    hush() { if (reading) cancelHear() },
  }
}
