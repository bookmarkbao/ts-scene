// 听你说英语：录一句，说完停一下就自动结束，在这台设备上变成文字。声音不上传，也不留。
// 用的模型在模型中心下载（src/store/），打包和来源见 scripts/ear.mjs。
import Run from './ear-worker.ts?worker&inline'
import { tr } from './i18n.ts'
import { hangUp, micName, openMic } from './mic'
import { canSimd } from './simd'
import { silence } from './speak'
import { file, installed } from './store/device'

export const canRecord = 'AudioWorkletNode' in window
export const canHear = canSimd && 'AudioWorkletNode' in window
export const earReady = async () => (await installed()).some((p) => p.kind === 'ear')

let worker: Worker | null = null, loading: Promise<unknown> | null = null, count = 0, rest = 0
const waits = new Map<number, { ok: (s: string) => void; no: (e: Error) => void }>()
function ask(m: object, move: Transferable[]) { return new Promise<string>((ok, no) => { waits.set(++count, { ok, no }); worker!.postMessage({ id: count, ...m }, move) }) }
function close() { worker?.terminate(); worker = loading = null; for (const w of waits.values()) w.no(new Error(tr('没听成，请再说一次'))); waits.clear() }
/** 把模型放进内存，约 120 MB。几分钟不用就放掉 */
export function wake() {
  clearTimeout(rest); rest = window.setTimeout(close, 180_000)
  return loading ??= (async () => {
    const [wasm, model, vad] = await Promise.all(['wasm', 'model', 'vad'].map((n) => file(`e:en/${n}`))); if (!wasm || !model || !vad) throw new Error(tr('语音识别没有下载完整，请到模型中心删掉重新下载'))
    worker = new Run(); worker.onmessage = ({ data: d }) => { const w = waits.get(d.id); waits.delete(d.id); if (d.error) w?.no(new Error(d.error)); else w?.ok(d.text) }; worker.onerror = () => close()
    await ask({ wasm, model, vad }, [wasm, model, vad])
  })().catch((e) => { close(); throw e })
}

/** 听到的话。没听清是空的；silent 是麦克风根本没有声音 */
export interface Heard { text: string; silent: boolean; mic: string; /** raw 时的录音，base64 的 wav；没说话就没有 */ wav?: string; /** 改在这台设备上认 */ local?: () => Promise<string> }
export interface Hearing { /** 声音大小，0 到 1 */ level?: (n: number) => void; /** 录完了，正在认 */ thinking?: () => void; /** 只要录音，不在这台设备上认 */ raw?: boolean; /** 还按着：不自己停 */ held?: () => boolean; /** 对方正在说：不打断它，声音够大才算我开口 */ over?: () => boolean; /** 开口了 */ onset?: () => void }
let now: { end: () => void; cancel: () => void } | null = null
export const hearing = () => !!now
/** 说完了，马上认 */
export const finish = () => now?.end()
export const cancelHear = () => now?.cancel()
const TAP = 'registerProcessor("tap",class extends AudioWorkletProcessor{process([[c]]){if(c)this.port.postMessage(c.slice());return true}})'
const LONGEST = 12, WAIT = 6, QUIET = 0.9, /** 聊天：直接说、按住说最长多久，等多久没开口就算了，停多久算说完 */ CHAT = { free: 25, held: 50, wait: 12, quiet: 0.7 }

/** 听一句。取消了是 null */
export async function hear(h: Hearing = {}): Promise<Heard | null> {
  now?.cancel(); if (!h.over) silence(); let over = false, stop!: (keep: boolean) => void, fail!: (e: Error) => void
  const done = new Promise<boolean>((ok, no) => { stop = (keep) => { over = true; ok(keep) }; fail = (e) => { over = true; no(e) } }), me = now = { end: () => stop(true), cancel: () => stop(false) }
  let stream: MediaStream | null = null, audio: AudioContext | null = null, rate = 0, mic = ''; const parts: Float32Array[] = []
  const release = () => { hangUp(stream); stream = null; if (audio && audio.state !== 'closed') void audio.close(); audio = null }
  try {
    // 点一下就要建好，iPhone 上等到权限回来再建会没有声音
    audio = new AudioContext(); void audio.resume(); const ready = h.raw ? null : wake(); ready?.catch(() => {})
    stream = await openMic(); if (over) return null; void audio.resume()
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })); try { await audio.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
    if (over) return null
    rate = audio.sampleRate; const tap = new AudioWorkletNode(audio, 'tap', { numberOfOutputs: 0 })
    // 每 40 毫秒量一次大小。周围有多吵按最安静的时候算，比它响出一截才是在说话
    let sum = 0, n = 0, total = 0, top = 0, floor = 0.02, spoke = 0, quiet = 0, waited = 0, begun = false, pressed = false
    tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (over) return; parts.push(data); total += data.length; for (const v of data) sum += v * v; n += data.length; if (n < rate * 0.04) return
      const loud = Math.sqrt(sum / n), sec = n / rate, theirs = !begun && !!h.over?.(), talking = loud > (theirs ? Math.max(0.02, floor * 4.5) : Math.max(0.004, floor * 2.5)); sum = n = 0; top = Math.max(top, loud); if (!theirs) floor = loud < floor ? loud * 0.5 + floor * 0.5 : Math.min(0.05, floor * 1.01); h.level?.(Math.min(1, loud * 9))
      if (talking) { spoke += sec; quiet = 0 } else { quiet += sec; if (spoke < 0.12) spoke = 0 }
      waited = theirs ? 0 : waited + sec; if (spoke >= 0.12 && !begun) { begun = true; h.onset?.() }
      // 开口以前的只留半秒，免得把等的时间也送过去
      if (h.raw && !spoke) while (parts.length && total - parts[0].length > rate * 0.5) total -= parts.shift()!.length
      if (h.held?.()) { pressed = true; if (total / rate > (h.raw ? CHAT.held : LONGEST)) stop(true); return }
      if (total / rate > (h.raw ? CHAT.free : LONGEST) || (spoke ? quiet > (h.raw ? CHAT.quiet : QUIET) : waited > (h.raw ? CHAT.wait : WAIT))) stop(true)
    }
    const join = (s: MediaStream, plain = false) => {
      stream = s; mic = micName(s); audio!.createMediaStreamSource(s).connect(tap)
      // 有的设备开着降噪、消回声，一打开就断，不要这些再开一次
      s.getAudioTracks()[0].onended = () => { if (over) return; if (plain) fail(new Error(tr('麦克风断开了，换一个试试'))); else openMic(true).then((x) => { if (over) hangUp(x); else join(x, true) }).catch(fail) }
    }
    done.catch(() => {}); join(stream); if (!await done) return null
    release(); h.level?.(0); h.thinking?.(); const silent = top < 0.001; if (silent || total < rate * 0.2) return { text: '', silent, mic }
    if (h.raw) return begun || pressed && top > 0.01 ? { text: '', silent, mic, wav: wav24(await resample(parts, total, rate, 24000, 0.06, 0.6)), local: async () => { await wake(); const pcm = await resample(parts, total, rate); return ask({ pcm }, [pcm.buffer as ArrayBuffer]) } } : { text: '', silent, mic }
    const pcm = await resample(parts, total, rate); await ready; return { text: await ask({ pcm }, [pcm.buffer as ArrayBuffer]), silent, mic }
  } finally { over = true; release(); if (now === me) now = null }
}
/** 换成 16000 Hz，前后各补半秒安静 */
async function resample(parts: Float32Array[], total: number, rate: number, hz = 16000, before = 0.5, after = 0.5) {
  const o = new OfflineAudioContext(1, Math.ceil((total / rate + before + after) * hz), hz), b = o.createBuffer(1, total, rate), c = b.getChannelData(0); let at = 0; for (const p of parts) { c.set(p, at); at += p.length }
  const s = o.createBufferSource(); s.buffer = b; s.connect(o.destination); s.start(before); return (await o.startRendering()).getChannelData(0).slice()
}
function wav24(pcm: Float32Array) {
  const b = new Uint8Array(44 + pcm.length * 2), d = new DataView(b.buffer), put = (at: number, s: string) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0) })
  put(0, 'RIFF'); d.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 24000, true); d.setUint32(28, 48000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); put(36, 'data'); d.setUint32(40, pcm.length * 2, true)
  pcm.forEach((v, i) => d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true)); let s = ''; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s
}
addEventListener('pagehide', () => cancelHear())
