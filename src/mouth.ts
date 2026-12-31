// 离线发音：没有配音、配音服务没开时，在这台设备上把英语念出来。第一次用到时在后台下载，之后断网也能用。
// 模型和来源见 scripts/mouth.mjs，念的部分在 src/mouth-worker.ts。
import { tk } from './i18n.ts'
import Run from './mouth-worker.ts?worker&inline'
import { canSimd } from './simd'
import { file, installed } from './store/device'

/** 三个声音，都是 AI 设计出来的，不是真人 */
export const MINIS = [{ id: 'linxi', name: tk('林溪'), about: tk('女声，清脆') }, { id: 'suqing', name: tk('苏晴'), about: tk('女声，温和') }, { id: 'luchuan', name: tk('陆川'), about: tk('男声，沉稳') }]
const CHOICE = 'ts-scene.mini', KEY = 'mouth/en'
/** 用哪个声音；off 是不用，直接系统朗读 */
export const mini = () => { const v = localStorage.getItem(CHOICE); return v === 'off' || MINIS.some((m) => m.id === v) ? v! : MINIS[0].id }
export const setMini = (id: string) => localStorage.setItem(CHOICE, id)

let ready: boolean | null = null, worker: Worker | null = null, loading: Promise<unknown> | null = null, count = 0, rest = 0, broken = !canSimd
const waits = new Map<number, { ok: (b: ArrayBuffer | null) => void; no: (e: Error) => void }>(), given = new Map<string, Promise<unknown>>()
/** 这台设备上现在能不能念 */
export const miniReady = () => !broken && ready === true && mini() !== 'off'
export async function checkMini() { ready = (await installed()).some((p) => p.key === KEY); return ready }
/** 能用就是 true：已经下载，或者这里能下载 */
export async function miniOffered() { if (broken) return false; if (await checkMini()) return true; const { mouthOffer } = await import('./store/catalog'); return !!await mouthOffer() }

let fetching: Promise<boolean> | null = null
/** 下载。auto 是自动的：开了省流量，或者用着手机流量，就先不下 */
export function fetchMini(auto = false): Promise<boolean> {
  const net = (navigator as unknown as { connection?: { saveData?: boolean; type?: string } }).connection
  if (broken || !navigator.onLine || auto && (net?.saveData || net?.type === 'cellular')) return Promise.resolve(false)
  return fetching ??= (async () => {
    if (await checkMini()) return true
    const { mouthOffer, start } = await import('./store/catalog'), o = await mouthOffer(); if (!o) return false
    await start(o, () => {}); return checkMini()
  })().catch(() => false).then((ok) => { if (ok) fetching = null; else window.setTimeout(() => { fetching = null }, 60_000); return ok })
}

function ask(m: object, move: Transferable[] = []) { return new Promise<ArrayBuffer | null>((ok, no) => { waits.set(++count, { ok, no }); worker!.postMessage({ id: count, ...m }, move) }) }
function close() { clearTimeout(rest); worker?.terminate(); worker = loading = null; given.clear(); for (const w of waits.values()) w.no(new Error('closed')); waits.clear() }
/** 放进内存，约 80 MB。几分钟不用就放掉 */
function wake() {
  clearTimeout(rest); rest = window.setTimeout(close, 180_000)
  return loading ??= (async () => {
    const [wasm, model] = await Promise.all([file(`o:en/wasm`), file(`o:en/model`)]); if (!wasm || !model) { ready = false; throw new Error('missing') }
    worker = new Run(); worker.onmessage = ({ data: d }) => { const w = waits.get(d.id); waits.delete(d.id); if (d.error) w?.no(new Error(d.error)); else w?.ok(d.wav ?? null) }; worker.onerror = () => close()
    // 下载是完整的还是打不开，就是这个浏览器不行，这次不再试
    await ask({ wasm, model }, [wasm, model]).catch((e) => { if ((e as Error).message !== 'closed') broken = true; throw e })
  })().catch((e) => { close(); throw e })
}
/** 念一句，返回 wav。念不了是空的，由系统朗读接着 */
export async function utter(text: string): Promise<Blob | null> {
  const v = mini(); if (broken || v === 'off') return null
  try {
    if (!(ready ?? await checkMini())) { void fetchMini(true); return null }
    // 第一句要先把模型放进内存。太慢就先让系统朗读，下一句再用
    const b = await Promise.race([(async () => {
      await wake(); if (!given.has(v)) given.set(v, file(`o:en/${v}`).then((data) => { if (!data) throw new Error('missing'); return ask({ voice: v, data }, [data]) }).catch((e) => { given.delete(v); throw e }))
      await given.get(v); return ask({ voice: v, text })
    })(), new Promise<null>((ok) => window.setTimeout(ok, 5000, null))])
    return b && new Blob([b], { type: 'audio/wav' })
  } catch { return null }
}
