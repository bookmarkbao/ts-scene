// 聊天：把说的话送到后台（server/chat.mjs），边收边放声音，边照着指挥场景。聊到哪了只记在这一页，关掉就没有；说过的另外记进学习记录。
import { tr, lang } from './i18n.ts'
import { levelNow } from './play'
import { SERVER, silence, voice } from './speak'
import { FREE, topicsOf, type Topic } from './topics'
import type { Mission, Talk } from './types'
import { $, closeSheet, esc, icon, sheet } from './ui'

export interface Model { id: string; name: string; hears: boolean; ready: boolean; note: string }
interface Info { models: Model[]; voices: { id: string; name: string; avatar: boolean }[]; error: string }
export interface Place { scene: string; room: string; view: 'walk' | 'overview'; current: string; held: string; rooms: string[]; here: string[] }
export interface ChatHost {
  place(): Place
  /** 照着一句指令动场景。sure 是用户自己说的话，只有明白是在下指令才动。返回有没有动 */
  act(text: string, sure?: boolean): boolean
  talks(): Talk[]
  missions(): Mission[]
  /** 这个房间里的单词 */
  words(): string[]
  log(me: string, reply: string): void
  /** 在弹层里选好了话题，让它先开口 */
  start(): void
  changed(): void
}
type Depth = 'easy' | 'normal' | 'deep'
interface Prefs { /** device 是只用这台设备 */ model?: string; voice?: string; depth?: Depth }
const KEPT = 'ts-scene.chat', DEVICE = 'device'
export type End = 'done' | 'cut' | 'miss' | 'bye' | 'fail'
const BYE = /(?:\b(?:good\s?bye|bye(?:[\s-]bye)?|see you(?: later| soon| tomorrow)?|talk to you later)|再见|拜拜)[\s.!?。！？]*$/i

export function createChat(h: ChatHost) {
  let info: Info | null = null, down = 0, topic: Topic = FREE, secret = '', run: AbortController | null = null, speaking = false
  /** 一共聊过什么，me 是用户说的 */
  let said: { me: boolean; text: string }[] = []
  const prefs: Prefs = (() => { try { return JSON.parse(localStorage.getItem(KEPT) || '{}') ?? {} } catch { return {} } })()
  /** 说得多深：自己选过的，没选过就看「玩一玩」里选的阶段 */
  const depth = (): Depth => prefs.depth ?? ({ kid: 'easy', teen: 'normal', adult: 'deep' } as const)[levelNow() ?? 'teen']
  const keep = () => localStorage.setItem(KEPT, JSON.stringify(prefs))
  const model = () => prefs.model === DEVICE ? undefined : info?.models.find((m) => m.id === prefs.model && m.ready) ?? info?.models.find((m) => m.ready && m.hears)
  /** 能不能聊。刚连不上就歇一会儿，先用这台设备听 */
  const on = () => !!model() && Date.now() > down
  async function check() {
    if (!SERVER) return
    try { const r = await fetch('api/chat'); info = r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() as Info : null; if (info) down = 0 } catch { info = null }
    h.changed()
  }
  const pickSecret = () => { const w = h.words(); secret = w[Math.floor(Math.random() * w.length)] ?? '' }
  function choose(t: Topic) { stop(); topic = t; said = []; secret = ''; if (t.guess) pickSecret(); h.changed() }
  function stop() { run?.abort(); run = null; if (speaking) silence(); speaking = false }

  /** 说一轮。first 在它开始出声时叫一次 */
  async function turn(ask: { audio?: string; text?: string; cue?: 'open' | 'tap'; thing?: string }, first: () => void = () => {}): Promise<End> {
    stop(); const me = run = new AbortController(), cut = () => me.signal.aborted, spoken: string[] = []
    let mine = ask.text ?? '', moved = !!mine && h.act(mine, true), chain = Promise.resolve(), started = false, end: End = 'fail'
    const sound = (text: string, audio?: string) => { chain = chain.then(async () => {
      if (cut()) return; if (!started) { started = true; speaking = true; first() }
      spoken.push(text); await voice(text, audio ? new Blob([Uint8Array.from(atob(audio), (c) => c.charCodeAt(0))], { type: 'audio/mpeg' }) : null)
    }) }
    try {
      const r = await fetch('api/chat', { method: 'POST', signal: me.signal, body: JSON.stringify({ ...ask, model: model()?.id, voice: prefs.voice, depth: depth(), lang, said: said.slice(-10), place: { ...h.place(), topic: { title: topic.title, goal: topic.goal, who: topic.who, secret } } }) })
      if (!r.ok || !r.body || !r.headers.get('content-type')?.includes('event-stream')) throw new Error(String(r.status))
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = ''
      for (;;) {
        const { done, value } = await reader.read(); if (done || cut()) break; buf += dec.decode(value, { stream: true }); let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const e = JSON.parse(buf.slice(6, i)) as { t: string; text?: string; audio?: string; error?: string }; buf = buf.slice(i + 2)
          // 自己说的指令马上照做；它给的指令，做过了就不再做
          if (e.t === 'heard') { mine = e.text!; moved = h.act(mine, true) } else if (e.t === 'act') { if (!moved) h.act(e.text!) } else if (e.t === 'say') { end = 'done'; sound(e.text!, e.audio) } else if (e.t === 'miss') end = 'miss'
          else if (e.t === 'error') { console.error('[chat]', e.error); if (end !== 'done') end = 'fail' }
        }
      }
      await chain
    } catch (e) { if (!cut()) console.error('[chat]', e); await chain }
    if (run === me) { run = null; speaking = false }
    const reply = spoken.join(' '); if (mine && end !== 'fail') said.push({ me: true, text: mine }); if (reply) said.push({ me: false, text: reply })
    if (mine && end !== 'miss' && end !== 'fail') h.log(mine, reply)
    // 猜中了就换一个
    if (secret && mine.toLowerCase().includes(secret.toLowerCase())) { h.act(`show ${secret}`); pickSecret() }
    if (cut()) return 'cut'; if (end === 'fail') { down = Date.now() + 20_000; window.setTimeout(() => void check(), 20_500); h.changed() }
    return end === 'done' && BYE.test(mine) ? 'bye' : end
  }

  /** 聊什么、用什么聊。平时不显示，点开才看得到 */
  async function open() {
    const row = (t: Topic, zh: string) => `<button data-topic="${esc(t.id)}" aria-pressed="${t.id === topic.id}"><span><b lang="en">${esc(t.title)}</b><small>${esc(zh)}</small></span>${t.id === topic.id ? icon('check') : ''}</button>`
    const { common, scene, tasks } = topicsOf(h.talks(), h.missions(), new Set(h.words())), all = [...common, ...scene, ...tasks]; let more = false
    function draw() {
      const shown = !$('.sheet').hidden && !!document.querySelector<HTMLDetailsElement>('.chatting .log')?.open
      const now = model(), chips = <T extends string>(name: string, list: [T, string][], at?: T) => `<div class="filters">${list.map(([k, t]) => `<button data-${name}="${esc(k)}" aria-pressed="${k === at}">${esc(t)}</button>`).join('')}</div>`
      const models = info?.models ?? [], voices = info?.voices ?? []
      sheet(`<h3>${tr('聊一聊')}</h3><div class="chatting">${said.length ? `<details class="log" ${shown ? 'open' : ''}><summary>${tr('刚才聊的')}</summary>${said.map((x) => `<p class="${x.me ? 'me' : ''}" lang="en">${esc(x.text)}</p>`).join('')}</details>` : ''}
        ${now ? `<h4>${tr('聊什么')}</h4><div class="menu">${common.map((t) => row(t, tr(t.zh))).join('')}${scene.map((t) => row(t, t.zh)).join('')}${(more ? tasks : tasks.slice(0, 4)).map((t) => row(t, t.zh)).join('')}</div>${!more && tasks.length > 4 ? `<button class="act plain" data-more>${tr('更多主题')}</button>` : ''}
        <h4>${tr('说得多深')}</h4>${chips('depth', [['easy', tr('简单')], ['normal', tr('平常')], ['deep', tr('深入')]], depth())}
        ${voices.length > 1 ? `<h4>${tr('谁的声音')}</h4>${chips('voice', [['', tr('正在用的配音')], ...voices.map((v) => [v.id, v.name] as [string, string])], voices.some((v) => v.id === prefs.voice) ? prefs.voice! : '')}` : ''}` : ''}
        <h4>${tr('用什么聊')}</h4><div class="menu"><button data-model="${DEVICE}" aria-pressed="${!now}"><span><b>${tr('这台设备')}</b><small>${tr('只听指令，断网也能用')}</small></span>${now ? '' : icon('check')}</button>${models.map((m) => `<button data-model="${esc(m.id)}" aria-pressed="${m === now}" ${m.ready ? '' : 'disabled'}><span><b>${esc(m.name)}</b><small>${m.ready ? tr('能聊天，也能指挥场景') : esc(m.note) || tr('没有启动')}</small></span>${m === now ? icon('check') : ''}</button>`).join('')}</div>
        ${models.length ? '' : `<p class="lead below">${esc(info?.error || tr('没有接上聊天模型，只能听指令。'))}</p>`}<p class="lead below">${tr('按住话筒说，松开就发，往上滑取消。点一下是直接说，你来我往，它说话时开口就能打断。')}</p></div>`, true)
      // 弹层每画一次都会清掉点击，要跟着接上
      $('.panel').onclick = click
    }
    draw(); void check().then(() => { if (!$('.sheet').hidden && document.querySelector('.chatting')) draw() })
    function click(e: MouseEvent) {
      const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return
      if (d.topic) { const t = all.find((x) => x.id === d.topic); if (!t) return; choose(t); closeSheet(); h.start(); return }
      if (d.more !== undefined) more = true; else if (d.depth) prefs.depth = d.depth as Depth; else if (d.voice !== undefined) prefs.voice = d.voice; else if (d.model) { stop(); prefs.model = d.model; down = 0 } else return
      keep(); const at = $('.panel').scrollTop; draw(); $('.panel').scrollTop = at; h.changed()
    }
  }
  return {
    on, check, turn, stop, open, get speaking() { return speaking }, get busy() { return !!run },
    /** 有没有后台能聊，决定显不显示「聊什么」 */
    get offered() { return !!info?.models.length },
    /** 点了一件东西，要不要讲讲它 */
    get taps() { return on() && !!topic.taps },
    /** 换了场景，从头聊 */
    reset() { choose(FREE) },
  }
}
