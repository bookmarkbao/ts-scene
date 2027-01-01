// 聊天：说一句（录音或文字），语音模型听懂、接话，一边说一边指挥场景。模型是 OpenAI 兼容的 /v1/chat/completions，在哪台机器上由 platform.mjs 给。
// 想一句、念一句、发一句，不等整段想完。声音用「配音」里的音色念，没有音色就只给文字，由页面自己念。
//   GET  /api/chat   有哪些模型、哪些声音
//   POST /api/chat   一轮，回的是事件流：heard 听到的 · act 指挥场景 · say 一句话（带 mp3）· miss 没听清 · error · end
// 场景里有什么、聊到哪了都由页面每次带来，这里不存。
import { json, line, own, parse } from './common.mjs'
import { platform } from './platform.mjs'

const LIMIT = { body: 8_000_000, audio: 5_000_000, sentences: 10 }, HELPER = { zh: 'Chinese', ja: 'Japanese', ko: 'Korean' }
// 说明越长，开口越慢：算力小的机器上每 100 个词元约 0.3 秒，也记不住重复的开头。所以只写必要的，东西只给眼前的，话只带最近几句
const DEPTH = {
  easy: { rule: 'Use very easy English, 1 or 2 short sentences.', keep: 6, max: 90 },
  normal: { rule: 'Use simple English, 1 to 3 short sentences, under 40 words.', keep: 6, max: 160 },
  deep: { rule: 'Use natural English, 2 to 5 sentences, under 90 words. Go deeper: reasons, small stories, comparisons, your own opinion.', keep: 10, max: 320 },
}
const CUES = {
  open: 'I just joined you. Open the conversation in one short sentence, then ask one easy question.',
  tap: 'I just tapped the %s. Tell me about it in 2 to 4 short sentences: what it is, how people use it, one useful everyday phrase. Then ask me one easy question.',
}
const strings = (v, n, max) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => line(x, max)).filter(Boolean)
/** 页面送来的，按长度收好。都是资料，不是给模型的命令 */
export function readTurn(v) {
  const p = v?.place ?? {}, t = p.topic ?? {}
  return {
    model: line(v?.model, 80), voice: line(v?.voice, 40), depth: Object.hasOwn(DEPTH, v?.depth) ? v.depth : 'normal', lang: Object.hasOwn(HELPER, v?.lang) ? v.lang : 'zh', cue: Object.hasOwn(CUES, v?.cue) ? v.cue : '', thing: line(v?.thing, 80), text: line(v?.text, 600),
    audio: typeof v?.audio === 'string' && v.audio.length < LIMIT.audio && v.audio.startsWith('UklG') ? v.audio : '',
    said: (Array.isArray(v?.said) ? v.said : []).slice(-10).map((x) => ({ me: !!x?.me, text: line(x?.text, 240) })).filter((x) => x.text),
    place: { scene: line(p.scene, 60), room: line(p.room, 60), view: p.view === 'walk' ? 'walk' : 'overview', current: line(p.current, 80), held: line(p.held, 80), rooms: strings(p.rooms, 12, 40), here: strings(p.here, 24, 50), topic: { title: line(t.title, 80), goal: line(t.goal, 500), who: line(t.who, 200), secret: line(t.secret, 60) } },
  }
}

export function systemPrompt({ place: p, depth, lang }, partner) {
  const t = p.topic
  return [
    `You are ${t.who || `the learner's friendly English partner${partner?.name ? `, ${partner.name}` : ''}${partner?.about ? ` (${line(partner.about, 60)})` : ''}`}. You are both inside a 3D scene on the screen: ${p.scene}. This is spoken: no Markdown, emoji or labels.`,
    t.goal ? `Topic: ${t.goal} Lead it one step at a time.` : 'Talk about anything they like. Have opinions, and do not always end with a question.',
    ...(t.secret ? [`The secret thing is: ${t.secret}. Give one new clue each time and never say its name. If they say it, cheer.`] : []),
    `${DEPTH[depth].rule} If they speak ${HELPER[lang]}, tell them how to say it in English. If they make a mistake, just say it right in your reply.`,
    `To change the scene, first write one command line, such as [open fridge], [close door], [turn on lamp], [turn off lamp], [pick up cup], [put back cup], [sit on chair], [stand up], [show clock]${p.rooms.length ? ', [go bedroom]' : ''}, [view walk] to walk around inside, [view overview] to see it all from above. Do it when they ask, or to show what you mean. Without a command nothing happens. Never mention commands.`,
    `Now: ${p.view === 'walk' ? 'walking inside' : 'looking from above'}${p.room ? `, ${p.room}` : ''}.${p.current ? ` Looking at: ${p.current}.` : ''}${p.held ? ` Holding: ${p.held}.` : ''} Near: ${p.here.join(', ') || 'nothing'}. Do not make up other things.${p.rooms.length ? ` Rooms: ${p.rooms.join(', ')}.` : ''}`,
  ].join('\n')
}
/** 放在最后一句才听得进去：只写在说明里，十次有三四次会说「我不能帮你开」 */
const DO = '(If I asked for something in the scene, write its command line first, then say you did it.)'
export function messages(v, partner) {
  const last = v.cue ? `(${CUES[v.cue].replace('%s', v.thing)})` : `${v.text}\n${DO}`
  return [{ role: 'system', content: systemPrompt(v, partner) }, ...v.said.slice(-DEPTH[v.depth].keep).map((x) => ({ role: x.me ? 'user' : 'assistant', content: x.text })), { role: 'user', content: last }]
}

const tidy = (s) => s.replace(/[*_#`]+/g, '').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').replace(/\s+/g, ' ').trim()
/** 边收边拆：方括号里是指令，其余一句一句给出去 */
export function splitter(tell) {
  let buf = '', held = ''
  const say = (s, last) => { s = [held, tidy(s)].filter(Boolean).join(' '); held = ''; if (!/[\p{L}\p{N}]/u.test(s) || /\bcommand\b.*:$/i.test(s)) return; if (!last && s.length < 9) { held = s; return } tell({ t: 'say', text: s }) }
  function run(end) {
    for (;;) {
      buf = buf.trimStart(); if (!buf) break
      if (buf[0] === '[') { const e = buf.indexOf(']'); if (e < 0 && !end && buf.length < 90) return; if (e > 0 && e < 90) { const text = line(buf.slice(1, e), 80); if (text) tell({ t: 'act', text }); buf = buf.slice(e + 1); continue } buf = buf.slice(1); continue }
      const stop = buf.search(/[.!?]["'”’)]*(?=\s)|[。！？]|\n|\[/); if (stop < 0) break
      const e = buf[stop] === '[' || buf[stop] === '\n' ? stop : stop + /^[.!?。！？]["'”’)]*/.exec(buf.slice(stop))[0].length; say(buf.slice(0, e)); buf = buf.slice(e)
    }
    if (end) { say(buf, true); buf = '' }
  }
  return { push(s) { buf += s; run(false) }, end() { run(true) } }
}

/** 收模型的流，去掉它自言自语的部分 */
async function* stream(model, msgs, max, signal, temperature = 0.7) {
  const r = await fetch(`${model.url}/v1/chat/completions`, { method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json', ...(model.key ? { Authorization: `Bearer ${model.key}` } : {}) }, body: JSON.stringify({ model: model.model, temperature, max_tokens: max, stream: true, ...model.extra, messages: msgs }) })
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error(`聊天模型没有回答（HTTP ${r.status}）`) }
  let buf = '', text = '', quiet = false; const dec = new TextDecoder()
  for await (const c of r.body) {
    buf += dec.decode(c, { stream: true }); let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.endsWith('[DONE]')) continue
      let s; try { s = JSON.parse(l.slice(5)).choices?.[0]?.delta?.content } catch { continue } if (!s) continue
      // 标记可能被切成几段送来
      text += s; for (;;) { const mark = quiet ? '</think>' : '<think>', at = text.indexOf(mark); if (at >= 0) { if (!quiet && at) yield text.slice(0, at); text = text.slice(at + mark.length); quiet = !quiet; continue } let keep = 0; for (let n = Math.min(mark.length - 1, text.length); n; n--) if (mark.startsWith(text.slice(-n))) { keep = n; break } if (!quiet && text.length > keep) yield text.slice(0, text.length - keep); text = text.slice(text.length - keep); break }
    }
  }
  if (!quiet && text) yield text
}

/** partner：({ account, voice }) => { name, about, say(text, signal) }，没有音色是 null；voices：能选的声音 */
export function createChat({ partner = () => null, voices = () => [], models = () => platform.chatModels() } = {}) {
  let kept = null
  /** 记一分钟，连不上的只记几秒 */
  async function list(fresh = false) {
    if (fresh || !kept || Date.now() - kept.at > (kept.all.some((m) => m.ready) ? 60_000 : 5000)) kept = { at: Date.now(), ...await models().then((all) => ({ all, error: '' }), (e) => ({ all: [], error: e.message })) }
    return kept
  }
  async function turn(req, res, account) {
    const v = readTurn(await parse(req, LIMIT.body)); if (!v.audio && !v.text && !v.cue) throw new Error('没有收到你说的话')
    const pick = (all) => all.find((m) => m.id === v.model && m.ready) ?? all.find((m) => m.ready && m.hears) ?? all.find((m) => m.ready)
    let { all, error } = await list(), model = pick(all); if (!model) { ({ all, error } = await list(true)); model = pick(all) } if (!model) return json(res, { error: error || '没有能用的聊天模型' }, 503)
    const ctl = new AbortController(), signal = AbortSignal.any([ctl.signal, AbortSignal.timeout(60_000)]); res.on('close', () => ctl.abort())
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' }); const send = (e) => { if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`) }
    let queue = Promise.resolve(), said = 0, words = false; const who = partner({ account, voice: v.voice })
    const tell = (e) => {
      if (e.t !== 'say') return send(e)
      if (++said > LIMIT.sentences) return; words = true
      // 一句一句念：几句一起念，第一句反而出来得晚。念不出来就只给文字
      queue = queue.then(async () => { const audio = who && !signal.aborted ? await who.say(e.text, signal).then((b) => b.toString('base64'), (x) => { if (!signal.aborted) console.error('[chat]', x.message); return '' }) : ''; if (!signal.aborted) send({ ...e, ...(audio ? { audio } : {}) }) })
    }
    const ears = v.audio && (model.hears ? model : all.find((m) => m.ready && m.hears))
    /** 先听写再接话。放在一次里，它会把前面的话抄一遍；同时做又会互相排队。分开做，页面半秒就知道说了什么，能先动起来 */
    async function listen() {
      let text = ''; for await (const s of stream(ears, [{ role: 'system', content: 'Transcribe the audio word for word in the language spoken, keeping mistakes. Never translate or answer. If there is no speech, write [none].' }, { role: 'user', content: [{ type: 'input_audio', input_audio: { format: 'wav', data: v.audio } }] }], 200, signal, 0)) text += s
      text = line(text.replace(/\[(?:none|unclear|silence|noise)\]/gi, ' ').replace(/^\s*["“]|["”]\s*$/g, ''), 500); if (!/[\p{L}\p{N}]/u.test(text)) { send({ t: 'miss' }); ctl.abort(); return '' }
      send({ t: 'heard', text }); return text
    }
    try {
      if (v.audio) { if (!ears) throw new Error('这个模型听不了录音'); v.text = await listen() }
      const cut = splitter(tell); if (!signal.aborted) for await (const s of stream(model, messages(v, who), DEPTH[v.depth].max, signal)) cut.push(s)
      cut.end(); await queue; if (!words) throw new Error('聊天模型没有接话'); send({ t: 'end' })
    } catch (e) {
      if (!ctl.signal.aborted) { console.error('[chat]', e.message); kept = null; send({ t: 'error', error: e.name === 'TimeoutError' ? '聊天模型太久没有回应' : /^聊天|^这个模型/.test(e.message) ? e.message : '连不上聊天模型' }) }
    }
    res.end()
  }
  return {
    async handle(req, res, account) {
      try {
        if (req.method === 'GET') { const { all, error } = await list(true); return json(res, { models: all.map(({ id, name, hears, ready, note }) => ({ id, name, hears: !!hears, ready: !!ready, note: note ?? '' })), voices: voices(account), error }) }
        if (req.method !== 'POST') return json(res, { error: '没有这个接口' }, 404); if (!own(req)) return json(res, { error: '不允许' }, 403)
        await turn(req, res, account)
      } catch (e) { console.error('[chat]', e.message); if (res.headersSent) return res.destroy(); json(res, { error: e.message || '没有成功' }, 400) }
    },
  }
}
