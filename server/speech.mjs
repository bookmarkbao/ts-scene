// 语音合成：Qwen3-TTS，地址由 platform.mjs 给。
import { platform } from './platform.mjs'

/** 合成服务连不上。配音队列看到它就先停下，别的错误只算那一句没配好 */
export class Offline extends Error {}

let last = null, reading = null
const discover = () => platform.ttsUrl().catch((e) => { throw new Offline(e.message) })
/** 记一分钟；连不上的结果只记几秒，服务一开就能用 */
async function address(fresh = false) {
  if (!fresh && last && Date.now() - last.at < (last.url ? 60_000 : 8000)) { if (last.url) return last.url; throw last.error }
  reading ??= discover().then((url) => { last = { at: Date.now(), url }; return url }, (error) => { last = { at: Date.now(), error }; throw error }).finally(() => { reading = null })
  return reading
}
export const status = () => address().then(() => ({ ok: true }), (e) => ({ ok: false, message: e.message }))

async function call(route, form, ms, limit, stop) {
  const send = async (url) => {
    const res = await fetch(url + route, { method: 'POST', body: form, redirect: 'error', signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) })
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`语音合成没有成功（HTTP ${res.status}）`) }
    const data = Buffer.from(await res.arrayBuffer()); if (data.length > limit) throw new Error('语音合成返回的文件过大'); return data
  }
  const url = await address()
  try { return await send(url) } catch (e) {
    if (stop?.aborted) throw e
    if (e.name === 'TimeoutError') throw new Error('这一句合成太久没有返回')
    if (e.message.startsWith('语音合成')) throw e
    // 连不上：可能刚重启或换了地址，重新读一次
    const again = await address(true); if (again !== url) return send(again)
    throw new Offline('连不上语音合成服务')
  }
}

/** 从一段录音提取音色 */
export async function clone(wav) {
  const form = new FormData(); form.set('ref_audio', new Blob([wav], { type: 'audio/wav' }), 'reference.wav')
  const data = await call('/v1/audio/voice-clone/pt', form, 30_000, 1_000_000)
  if (data.length < 128 || data.toString('latin1', 0, 2) !== 'PK') throw new Error('这个音色没有做成，请换一个')
  return data
}
/** mp3 有多长：一帧一帧数。开头的信息帧码率和后面不一样，不能用大小去除 */
export function seconds(mp3) {
  let at = 0, sec = 0
  if (mp3.toString('latin1', 0, 3) === 'ID3') at = 10 + ((mp3[6] & 127) << 21 | (mp3[7] & 127) << 14 | (mp3[8] & 127) << 7 | mp3[9] & 127)
  while (at + 4 <= mp3.length) {
    if (mp3[at] !== 0xff || (mp3[at + 1] & 0xe0) !== 0xe0) { at++; continue }
    const v = mp3[at + 1] >> 3 & 3, v1 = v === 3, kbps = (v1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[mp3[at + 2] >> 4], hz = [44100, 48000, 32000][mp3[at + 2] >> 2 & 3] / (v1 ? 1 : v === 2 ? 2 : 4)
    if (!kbps || !hz) { at++; continue }
    const size = Math.floor((v1 ? 144000 : 72000) * kbps / hz) + (mp3[at + 2] >> 1 & 1)
    if (mp3.toString('latin1', at, Math.min(mp3.length, at + 60)).search(/Xing|Info/) < 0) sec += (v1 ? 1152 : 576) / hz
    at += size
  }
  return Math.round(sec * 1000) / 1000
}
/** 一句话正常能念多长。短得离谱是没念出来，长得离谱是停不下来 */
export const plausible = (text, sec) => sec >= 0.3 && sec <= 2 + (text.length + (text.match(/\p{Script=Han}|[\u3040-\u30ff\uac00-\ud7a3]/gu)?.length ?? 0)) * 0.16

/** 念一句，返回 mp3。偶尔会卡住或念坏，自动重来 */
export async function speak(text, voice, tries = 3, stop) {
  let problem
  for (let i = 0; i < tries; i++) {
    const form = new FormData()
    for (const [k, v] of Object.entries({ model: 'tts-1', input: text, response_format: 'mp3', voice: 'dynamic' })) form.set(k, v)
    form.set('voice_clone_pt', new Blob([voice]), 'speaker.pt')
    try {
      const mp3 = await call('/v1/audio/speech', form, 8000, 4_000_000, stop), sec = seconds(mp3)
      if (plausible(text, sec)) return { mp3, sec }
      problem = new Error('念出来的长度不对')
    } catch (e) { if (e instanceof Offline || stop?.aborted) throw e; problem = e }
  }
  throw problem
}
