// 说英语：打字或者说一句，场景照着做，再用英语回答。听不听得懂由 src/english.ts 的规则决定，录音和识别在 src/ear.ts，都不联网。
// 两处用它：底部的输入条（指挥场景、答任务），词卡上的「跟读」。
import type { Thing } from './build'
import { createChat } from './chat'
import { cancelHear, canHear, canRecord, earReady, finish, hear, hearing, wake, type Heard } from './ear'
import { already, askWhere, judge, phrase, plain, roomIs, TALK, thisIs, tidy, understand, whereIs, wrongWay, type Known } from './english.ts'
import { tr } from './i18n.ts'
import { cap, voiceName } from './keys'
import type { Entry } from './diary'
import { distinct, shuffle, wid } from './learning'
import { pickMic } from './mic'
import { speak, unlock } from './speak'
import { doing, earOffer, start } from './store/catalog'
import { megabytes, type Offer } from './store/device'
import type { Area, Mission, Talk } from './types'
import { $, closeSheet, esc, icon, sheet, toast, VOICE } from './ui'

export interface TalkHost {
  /** 场景里能学的东西，隐藏的不算 */
  things(): Thing[]
  area(): string
  rooms(): Area[]
  current(): Thing | null
  held(): Thing | null
  /** 每件东西放在谁上面 */
  rests(list: Thing[]): Map<Thing, Thing>
  /** 关着的柜子、冰箱：东西在里面时返回最外面那一个 */
  box(t: Thing): Thing | null
  perform(t: Thing, want?: 'on' | 'off'): { ok: boolean; say: string }
  goRoom(r: Area): void
  setView(to: 'walk' | 'orbit'): void
  /** 现在是哪个场景，走进去了没有，这个场景能聊什么 */
  scene(): { title: string; walk: boolean; talks: Talk[]; missions: Mission[] }
  /** 亮出这件东西，动手，打开词卡。run 返回要说的话；mute 是只做不说，聊天时话由对方说 */
  present(t: Thing, run: () => string, closeUp?: boolean, mute?: boolean): void
  /** 正在做情景任务时，说到的东西就当作点了它 */
  quest: { readonly active: boolean; tap(t: Thing): void }
  /** 在玩一玩里，说的话都交给它 */
  play: { readonly active: boolean; said(text: string, by: Entry['by']): void }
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
  <div class="line"><button type="button" class="round" data-talk="topics" aria-label="${tr('聊什么')}">${icon('chat')}</button><button type="button" class="round" data-talk="close" aria-label="${tr('关闭')}">${icon('close')}</button><input lang="en" maxlength="120" enterkeyhint="send" autocapitalize="sentences" autocorrect="off" spellcheck="false" aria-label="${tr('用英语说你想做什么')}"><button class="round main" data-talk="go"></button></div>
  <div class="capsule"><button type="button" class="now" data-talk="end"><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><b role="status"></b></button><button type="button" data-talk="cancel" aria-label="${tr('取消')}">${icon('close')}</button></div></form>`

export function createTalk(h: TalkHost) {
  const bar = $<HTMLFormElement>('.talk'), input = bar.querySelector('input')!, go = bar.querySelector<HTMLButtonElement>('[data-talk=go]')!, said = bar.querySelector<HTMLElement>('.said')!, tries = bar.querySelector<HTMLElement>('.tries')!
  let on = false, /** 正在替搭房间听的是第几次，0 就是没有 */ solo = 0, offer: Offer | null = null, have = false, reading = false
  const known = (t: Thing): Known => ({ word: t.def.word, aliases: t.def.aliases, type: t.def.action?.type, label: t.def.action?.label })
  const isOn = (t: Thing) => t.def.action?.type === 'pick' ? h.held() === t : t.on
  /** 离得近的在前：打开着词卡的、这个房间的、别处的 */
  const sorted = () => { const c = h.current(), rank = (t: Thing) => t === c ? 0 : t === h.held() ? 1 : t.item?.room === h.area() ? 2 : 3; return h.things().filter((t) => t.group.visible || t === h.held() || h.box(t)).sort((a, b) => rank(a) - rank(b)) }

  /** 能不能说。旧设备不行，没放语音识别也不行，那就只留打字 */
  const voice = () => canHear && (have || !!offer) || chats()
  async function check() { void chat.check(); if (!canHear) return; have = await earReady(); if (!have) offer = await earOffer(); draw() }
  function draw() {
    const busy = bar.dataset.state, send = !h.quiet() && (!!input.value.trim() || !voice())
    go.innerHTML = (busy === 'hear' && !grip ? icon('stop') : send ? icon('send') : VOICE) + (send || h.quiet() ? '' : cap(tr(voiceName()))); go.setAttribute('aria-label', busy === 'hear' ? tr('说完了') : send ? tr('发送') : tr('说英语'))
    input.placeholder = busy === 'hear' ? tr('在听，说完停一下…') : busy === 'think' ? tr('在认你说的话…') : voice() ? tr('点话筒说，或者打字') : tr('打一句英语')
    bar.querySelector('.now b')!.textContent = busy === 'think' ? tr('思考中') : grip && bar.dataset.hold !== undefined ? bar.dataset.slid !== undefined ? tr('松开取消') : tr('松开发送') : tr('直接说'); bar.querySelector('.now')!.setAttribute('aria-label', busy === 'think' ? tr('思考中') : tr('直接说，说完了点这里'))
    document.body.classList.toggle('hears', voice()); document.body.classList.toggle('chats', chat.offered)
  }
  const state = (s: '' | 'hear' | 'think' | 'say') => { bar.dataset.state = s; draw() }
  function show() {
    const yes = (on || solo || h.quiet()) && !h.busy(); bar.classList.toggle('solo', solo > 0); if (bar.hidden === yes) { bar.hidden = !yes; $('#app').classList.toggle('talking', yes); if (!yes) cancelHear() }
    if (yes) { const list = h.quest.active || h.play.active || h.quiet() ? [] : suggest(); tries.hidden = !list.length; tries.innerHTML = list.map((s) => `<button type="button" lang="en" data-try="${esc(s)}">${esc(s)}</button>`).join('') }
    document.documentElement.style.setProperty('--talk', yes && !solo ? `${bar.offsetHeight + 10}px` : '0px')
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
    if (h.play.active) { reply(text); h.play.said(text, by); show(); h.layout(); return }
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
    else if (w.do === 'view') { h.setView(w.to); done(w.to === 'walk' ? TALK.walk : TALK.above) }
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
  function drop() { turn++; cancelHear(); chat.stop(); state('') }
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
    if (chats()) return converse()
    if (hearing()) { finish(); return }
    if (bar.dataset.state || !await ready()) return
    const me = ++turn
    try {
      said.hidden = true; state('hear'); show(); const got = await hear({ level, held, thinking: () => state('think') }); if (me !== turn) return; state('')
      if (!got || !on && !h.quiet()) return
      if (!got.text) h.log({ k: 'miss', ok: 0, say: got.silent ? 'silent' : '' })
      if (got.text) { silent = 0; obey(got.text, 'voice') } else if (h.quiet()) shake(got); else { said.hidden = false; missed(said, got); show(); h.layout() }
    } catch (e) { if (me === turn) warn((e as Error).message) } finally { if (me === turn) state('') }
  }
  /* ---------- 聊天 ---------- */
  const level = (n: number) => bar.style.setProperty('--level', n.toFixed(2))
  /** 正按着话筒。按得短就算点一下，接着直接说 */
  let grip: { at: number; y: number } | null = null, /** 刚松开的这句是按住说的 */ once = 0
  const held = () => !!grip, TAP = 350
  /** 只在专注模式里聊；平时照旧说一句做一句 */
  const chats = () => h.quiet() && canRecord && chat.on()
  /** 说一句，等它说完。直接说的，接着听下一句，像打电话；按住说的，说完就停 */
  async function converse(open?: Parameters<typeof chat.turn>[0]) {
    if (hearing() && bar.dataset.state === 'hear') { finish(); return }
    if (bar.dataset.state === 'think') return
    chat.stop(); cancelHear(); const me = ++turn; let next: Promise<Heard | null> | null = null, ask = open ?? null, missed = 0, free = !open
    try {
      if (!navigator.mediaDevices && !ask) { warn(tr('要用 https 地址打开才能用麦克风，可以先打字')); return }
      for (;;) {
        let got: Heard | null = null
        if (!ask) {
          state('hear'); got = await (next ?? hear({ raw: true, level, held })); next = null; if (me !== turn) return
          // 按着说完松手的，说完这句就停
          if (once) { free = false; once = 0 } else free = true
          if (!got) return
          if (!got.wav) { if (got.silent || !free) shake(got); return }
          ask = { audio: got.wav }
        }
        state('think')
        const end = await chat.turn(ask, () => { if (me !== turn) return; state('say'); if (free) { next = hear({ raw: true, level, held, over: () => chat.speaking, onset: () => chat.stop() }); next.catch(() => {}) } }); if (me !== turn) return
        ask = null
        if (end === 'fail') { cancelHear(); if (got?.local && have) { state('think'); const text = await got.local().catch(() => ''); if (me !== turn) return; if (text) { state(''); obey(text, 'voice'); return } } warn(tr('聊天模型没有回应，先用这台设备听指令')); return }
        if (end === 'miss' && ++missed > 1) { shake(got!); return }
        if (end === 'bye' || !free || !chats()) { cancelHear(); return }
      }
    } catch (e) { if (me === turn) warn((e as Error).message) } finally { if (me === turn) state('') }
  }
  /** 照着一句指令动场景，不出声。sure 是用户自己说的，要是明明白白的指令才动 */
  function act(text: string, sure = false): boolean {
    const s = text.trim().replace(/^view walk\w*$/i, 'walk mode').replace(/^view \w+$/i, 'overview').replace(/^show (?!me)/i, 'show me ')
    const all = sorted(), things = distinct(all), rooms = h.rooms(), c = h.current(), w = understand(s, things.map(known), rooms.map((r) => r.title), c ? things.findIndex((t) => wid(t) === wid(c)) : -1), t = 'i' in w ? things[w.i] : null
    if (w.do === 'view') { h.setView(w.to); return true }
    if (w.do === 'go') { h.goRoom(rooms[w.room]); return true }
    if (w.do === 'drop') { const x = h.held(); if (x) h.present(x, () => h.perform(x, 'off').say, false, true); return !!x }
    if (w.do === 'stand') { const x = h.things().find((y) => y.def.action?.type === 'sit' && y.on); if (x) h.present(x, () => h.perform(x, 'off').say, false, true); return !!x }
    if (t && w.do === 'act') {
      const one = all.filter((x) => wid(x) === wid(t)).find((x) => (x === c || x.item?.room === t.item?.room) && isOn(x) !== (w.want === 'on')) ?? t
      if (known(one).type !== 'do' && isOn(one) === (w.want === 'on')) h.present(one, () => '', true, true); else h.present(one, () => h.perform(one, w.want).say, false, true); return true
    }
    if (t && (w.do === 'find' || !sure && w.do === 'name')) { h.present(t, () => '', true, true); return true }
    return false
  }
  const chat = createChat({
    act, talks: () => h.scene().talks, missions: () => h.scene().missions, changed: () => { draw(); show() },
    words: () => distinct(h.things().filter((t) => t.group.visible && !t.def.far && !h.box(t) && (!h.area() || t.item?.room === h.area()))).map((t) => t.def.word),
    // 模型记不住太多，也会变慢：先是正看着的，再是这个房间里能动的
    place() {
      const s = h.scene(), room = h.rooms().find((r) => r.id === h.area()), k = (t: Thing) => t.def.action?.type, seen = sorted().filter((t) => !t.def.far && !h.box(t) && (!room || t.item?.room === room.id)), rests = h.rests(seen)
      const spot = (t: Thing) => { const b = t.def.home?.on && seen.find((x) => x.id === t.def.home!.on), o = rests.get(t); return b && k(b) === 'open' && b.on ? `in ${b.def.word}` : o ? `on ${o.def.word}` : '' }
      const name = (t: Thing) => { const more = [k(t) === 'open' ? t.on ? 'open' : 'closed' : k(t) === 'toggle' ? t.on ? 'on' : 'off' : '', t === h.held() ? '' : spot(t)].filter(Boolean).join(', '); return more ? `${t.def.word} (${more})` : t.def.word }
      const near = distinct(seen).sort((a, b) => Number(!!k(b)) - Number(!!k(a))), c = h.current(), x = h.held()
      return { scene: s.title, room: room?.title ?? '', view: s.walk ? 'walk' : 'overview', current: c ? name(c) : '', held: x?.def.word ?? '', rooms: h.rooms().map((r) => r.title), here: near.slice(0, 22).map(name) }
    },
    log: (en, say) => h.log({ k: 'chat', en: tidy(en).slice(0, 300), say: say.slice(0, 300), by: 'voice' }),
    start: () => void converse({ cue: 'open' }),
  })
  /** 按下去就开始录，松手再看是按住说还是点一下 */
  function press(y: number) {
    if (h.busy()) return false; grip = { at: performance.now(), y }; once = 0; delete bar.dataset.slid; bar.dataset.press = ''
    window.setTimeout(() => { if (grip) { bar.dataset.hold = ''; draw() } }, TAP)
    if (bar.dataset.state === 'say') { turn++; chat.stop(); cancelHear(); state('') }
    void listen(); return true
  }
  function release(send = true) {
    if (!grip) return; const long = performance.now() - grip.at > TAP, away = bar.dataset.slid !== undefined; grip = null; delete bar.dataset.press; delete bar.dataset.hold; delete bar.dataset.slid
    if (away) drop(); else if (long && send) { once = 1; finish() } draw()
  }

  /** 给「搭房间」用：听一句，只出现那个带声波的胶囊，听完就收起来。没下载语音识别就先请他下载，用不了返回 undefined；取消了是 null */
  async function hearOne(o: { thinking: () => void }): Promise<Heard | null | undefined> { 
    if (!await ready()) return undefined
    const me = solo = ++turn; said.hidden = true; state('hear'); show(); h.layout()
    try { return await hear({ level, held, thinking: () => { state('think'); o.thinking() } }) } finally { if (solo === me) { solo = 0; if (me === turn) state(''); show(); h.layout() } }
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

  // 按住话筒说。录起来以后按钮会藏起来，所以松手、上滑都在整个窗口上听
  let swallow = 0
  go.addEventListener('pointerdown', (e) => { swallow = 0; if (e.button || hearing() && bar.dataset.state !== 'say' || bar.dataset.state === 'think' || !voice() || !h.quiet() && input.value.trim()) return; try { go.setPointerCapture(e.pointerId) } catch { /* 已经松开了 */ } swallow = press(e.clientY) ? Infinity : 0 })
  go.addEventListener('contextmenu', (e) => e.preventDefault())
  addEventListener('pointermove', (e) => { if (!grip || !swallow) return; const away = grip.y - e.clientY > 70; if (away !== (bar.dataset.slid !== undefined)) { if (away) bar.dataset.slid = ''; else delete bar.dataset.slid; draw() } })
  addEventListener('pointerup', () => { if (!grip || !swallow) return; swallow = performance.now(); unlock(); release() }); addEventListener('pointercancel', () => { if (!grip || !swallow) return; swallow = performance.now(); release(false) })
  // 松手后浏览器还会补一次点击，手机上会落在刚冒出来的胶囊上，等于马上按了「说完了」
  bar.addEventListener('click', (e) => { if (!swallow) return; const late = performance.now() - swallow > 500; swallow = 0; if (!late) { e.preventDefault(); e.stopPropagation() } }, true)
  bar.onsubmit = (e) => { e.preventDefault(); const text = input.value.trim(); if (text && !hearing()) { input.value = ''; draw(); if (matchMedia('(pointer: coarse)').matches) input.blur(); obey(text, 'type') } else if (voice()) void listen() }
  input.oninput = draw; for (const k of ['focus', 'blur']) input.addEventListener(k, () => bar.querySelector('.line')!.classList.toggle('typing', k === 'focus'))
  bar.onclick = (e) => { const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (d?.talk === 'close') close(); else if (d?.talk === 'topics') { unlock(); void chat.open() } else if (d?.talk === 'end') finish(); else if (d?.talk === 'cancel') drop(); else if (d?.try) obey(d.try, 'try') }
  function close() { on = false; drop(); said.hidden = true; show(); h.layout() }
  // 手机键盘弹出来时，把输入条顶上去
  const view = window.visualViewport; if (view) { const lift = () => document.documentElement.style.setProperty('--kb', document.activeElement === input ? `${Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))}px` : '0px'); view.addEventListener('resize', lift); view.addEventListener('scroll', lift); input.addEventListener('blur', lift) }
  void check(); draw()
  return {
    get on() { return on && !bar.hidden },
    /** 打开输入条。装好了语音识别就直接开始听 */
    open() { if (h.quiet()) return void listen(); if (!on) { on = true; said.hidden = true; show(); h.layout() } if (have) void listen(); else if (matchMedia('(pointer: fine)').matches) input.focus() },
    /** 只把输入条亮出来，不开始听：别把自己念的题录进去 */
    show() { if (!on) { on = true; said.hidden = true; show(); h.layout() } },
    close, read, sync: show, listen: hearOne,
    redraw: draw,
    /** 键盘上的语音键：按下、松开，和按话筒一样 */
    press: () => { if (h.quiet() ? voice() : have) { if (hearing() && bar.dataset.state !== 'say') { finish(); return true } if (bar.dataset.state === 'think') return true; if (!h.quiet() && !on) { on = true; said.hidden = true; show(); h.layout() } return press(0) } return false },
    release: () => release(),
    /** 专注模式里点了一件东西：在「点哪件讲哪件」里，就讲讲它。返回 true 就不用再念单词 */
    tapped(t: Thing) { if (!chats() || !chat.taps) return false; cancelHear(); state(''); void converse({ cue: 'tap', thing: t.def.word }); return true },
    /** 进专注模式，挑个话题聊 */
    topics: () => void chat.open(),
    newScene() { drop(); chat.reset() },
    /** 进出专注模式 */
    quiet() { drop(); if (h.quiet()) void chat.check(); input.value = ''; said.hidden = true; draw(); show() },
    /** 换了词卡，正在跟读的就停下 */
    hush() { if (reading) cancelHear() },
  }
}
