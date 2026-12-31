// 听你说英语：录一句，说完停一下就自动结束，在这台设备上变成文字。声音不上传，也不留。
// 用的模型在模型中心下载（src/store/），打包和来源见 scripts/ear.mjs。
import Run from './ear-worker.ts?worker&inline'
import { tr } from './i18n.ts'
import { hangUp, micName, openMic } from './mic'
import { silence } from './speak'
import { file, installed } from './store/device'

/** 一小段用到 SIMD 的程序，跑不了就是太旧：iPadOS 16.4、Chrome 91 起才有 */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
export const canHear = (() => { try { return WebAssembly.validate(SIMD) && 'AudioWorkletNode' in window } catch { return false } })()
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
export interface Heard { text: string; silent: boolean; mic: string }
export interface Hearing { /** 声音大小，0 到 1 */ level?: (n: number) => void; /** 录完了，正在认 */ thinking?: () => void }
let now: { end: () => void; cancel: () => void } | null = null
export const hearing = () => !!now
/** 说完了，马上认 */
export const finish = () => now?.end()
export const cancelHear = () => now?.cancel()
const TAP = 'registerProcessor("tap",class extends AudioWorkletProcessor{process([[c]]){if(c)this.port.postMessage(c.slice());return true}})'
const LONGEST = 12, WAIT = 6, QUIET = 0.9

/** 听一句。取消了是 null */
export async function hear(h: Hearing = {}): Promise<Heard | null> {
  now?.cancel(); silence(); let over = false, stop!: (keep: boolean) => void, fail!: (e: Error) => void
  const done = new Promise<boolean>((ok, no) => { stop = (keep) => { over = true; ok(keep) }; fail = (e) => { over = true; no(e) } }), me = now = { end: () => stop(true), cancel: () => stop(false) }
  let stream: MediaStream | null = null, audio: AudioContext | null = null, rate = 0, mic = ''; const parts: Float32Array[] = []
  const release = () => { hangUp(stream); stream = null; if (audio && audio.state !== 'closed') void audio.close(); audio = null }
  try {
    // 点一下就要建好，iPhone 上等到权限回来再建会没有声音
    audio = new AudioContext(); void audio.resume(); const ready = wake(); ready.catch(() => {})
    stream = await openMic(); if (over) return null
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })); try { await audio.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
    if (over) return null
    rate = audio.sampleRate; const tap = new AudioWorkletNode(audio, 'tap', { numberOfOutputs: 0 })
    // 每 40 毫秒量一次大小。周围有多吵按最安静的时候算，比它响出一截才是在说话
    let sum = 0, n = 0, total = 0, top = 0, floor = 0.02, spoke = 0, quiet = 0
    tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (over) return; parts.push(data); total += data.length; for (const v of data) sum += v * v; n += data.length; if (n < rate * 0.04) return
      const loud = Math.sqrt(sum / n), sec = n / rate, talking = loud > Math.max(0.004, floor * 2.5); sum = n = 0; top = Math.max(top, loud); floor = loud < floor ? loud * 0.5 + floor * 0.5 : Math.min(0.05, floor * 1.01); h.level?.(Math.min(1, loud * 9))
      if (talking) { spoke += sec; quiet = 0 } else { quiet += sec; if (spoke < 0.12) spoke = 0 }
      if (total / rate > LONGEST || (spoke ? quiet > QUIET : total / rate > WAIT)) stop(true)
    }
    const join = (s: MediaStream, plain = false) => {
      stream = s; mic = micName(s); audio!.createMediaStreamSource(s).connect(tap)
      // 有的设备开着降噪、消回声，一打开就断，不要这些再开一次
      s.getAudioTracks()[0].onended = () => { if (over) return; if (plain) fail(new Error(tr('麦克风断开了，换一个试试'))); else openMic(true).then((x) => { if (over) hangUp(x); else join(x, true) }).catch(fail) }
    }
    done.catch(() => {}); join(stream); if (!await done) return null
    release(); h.level?.(0); h.thinking?.(); const silent = top < 0.001; if (silent || total < rate * 0.2) return { text: '', silent, mic }
    const pcm = await resample(parts, total, rate); await ready; return { text: await ask({ pcm }, [pcm.buffer as ArrayBuffer]), silent, mic }
  } finally { over = true; release(); if (now === me) now = null }
}
/** 换成 16000 Hz，前后各补半秒安静 */
async function resample(parts: Float32Array[], total: number, rate: number) {
  const o = new OfflineAudioContext(1, Math.ceil((total / rate + 1) * 16000), 16000), b = o.createBuffer(1, total, rate), c = b.getChannelData(0); let at = 0; for (const p of parts) { c.set(p, at); at += p.length }
  const s = o.createBufferSource(); s.buffer = b; s.connect(o.destination); s.start(0.5); return (await o.startRendering()).getChannelData(0).slice()
}
addEventListener('pagehide', () => cancelHear())
