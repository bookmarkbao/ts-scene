// 离线发音在这个线程里跑，不卡画面。用的是 mili-tts（Apache-2.0），接口见它的 web/wasm/src/lib.rs。
// 它是 wasm-bindgen 编出来的，这里只接用得到的几个函数；升级 vendor/mili/ 时要对一遍。
type Two = [number, number]
interface Mili {
  memory: WebAssembly.Memory; __wbindgen_externrefs: WebAssembly.Table; __wbindgen_start(): void
  __wbindgen_malloc(n: number, align: number): number; __wbindgen_free(p: number, n: number, align: number): void; __externref_table_alloc(): number; __externref_table_dealloc(i: number): void
  /** 返回值最后两个是 [错误, 有没有错] */
  reserve(n: number): [number, number, number]; mili_new(): number; mili_load_trunk(m: number): Two; mili_load_adapter(m: number): [number, number, number]; mili_read(m: number, p: number, n: number): [number, number, number, number]
  mili_speak(m: number, p: number, n: number, tones: number, k: number, voice: number, speed: number, pitch: number, seed: number): [number, number, number]; speech_audio(s: number): Two; __wbg_speech_free(s: number, x: number): void
}
const port = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage(m: unknown, move?: Transferable[]): void }
const RATE = 24000, voices = new Map<string, number>()
let x: Mili, mili = 0
const bytes = () => new Uint8Array(x.memory.buffer), str = (p: number, n: number) => new TextDecoder().decode(bytes().slice(p, p + n))
const put = (b: Uint8Array) => { const p = x.__wbindgen_malloc(b.length, 1) >>> 0; bytes().set(b, p); return p }
function check(bad: number, why: number) { if (!bad) return; const e = x.__wbindgen_externrefs.get(why); x.__externref_table_dealloc(why); throw e instanceof Error ? e : new Error(String(e)) }

/** 它要的几个函数，名字后面带着编译时的编号，按前面认 */
const NEEDS: [RegExp, (...a: number[]) => unknown][] = [
  [/_init_externref_table$/, () => { const t = x.__wbindgen_externrefs; t.set(0, undefined); t.set(1024, undefined); t.set(1025, null); t.set(1026, true); t.set(1027, false) }],
  [/_string_get_/, (out, v) => { const s = v as unknown, b = typeof s === 'string' ? new TextEncoder().encode(s) : null, p = b ? put(b) : 0; new DataView(x.memory.buffer).setInt32(out + 4, b?.length ?? 0, true); new DataView(x.memory.buffer).setInt32(out, p, true) }],
  [/_throw_/, (p, n) => { throw new Error(str(p, n)) }], [/_Error_/, (p, n) => new Error(str(p, n))], [/_memory_/, () => x.memory], [/_generic_/, (p, n) => str(p, n)],
]
function load(m: { wasm: ArrayBuffer; model: ArrayBuffer }) {
  const mod = new WebAssembly.Module(m.wasm), env: Record<string, Record<string, (...a: number[]) => unknown>> = {}
  for (const { module, name } of WebAssembly.Module.imports(mod)) (env[module] ??= {})[name] = NEEDS.find(([k]) => k.test(name))?.[1] ?? (() => { throw new Error(name) })
  x = new WebAssembly.Instance(mod, env as WebAssembly.Imports).exports as unknown as Mili; x.__wbindgen_start(); mili = x.mili_new()
  give(m.model); const [why, bad] = x.mili_load_trunk(mili); check(bad, why)
}
function give(b: ArrayBuffer) { const [p, why, bad] = x.reserve(b.byteLength); check(bad, why); bytes().set(new Uint8Array(b), p >>> 0) }
function addVoice(name: string, b: ArrayBuffer) { give(b); const [n, why, bad] = x.mili_load_adapter(mili); check(bad, why); voices.set(name, n) }

function say(text: string, voice: string) {
  const who = voices.get(voice); if (who === undefined) throw new Error(`没有这个声音：${voice}`)
  const t = new TextEncoder().encode(text), [p, n, why, bad] = x.mili_read(mili, put(t), t.length); check(bad, why); const plan = JSON.parse(str(p, n)) as { symbols: string[]; tones: number[]; default_speed?: number }[]; x.__wbindgen_free(p, n, 1)
  const parts: Float32Array[] = []
  for (const s of plan) {
    const at = x.__wbindgen_malloc(s.symbols.length * 4, 4) >>> 0
    s.symbols.forEach((v, i) => { const k = x.__externref_table_alloc(); x.__wbindgen_externrefs.set(k, v); new DataView(x.memory.buffer).setUint32(at + i * 4, k, true) })
    const [r, why, bad] = x.mili_speak(mili, at, s.symbols.length, put(Uint8Array.from(s.tones)), s.tones.length, who, s.default_speed ?? 1, 0, 0); check(bad, why)
    // 两句之间停一下
    if (parts.length) parts.push(new Float32Array(RATE * 0.15)); const [a, len] = x.speech_audio(r); parts.push(new Float32Array(x.memory.buffer, a >>> 0, len).slice()); x.__wbindgen_free(a, len * 4, 4); x.__wbg_speech_free(r, 0)
  }
  return wav(parts)
}
/** 存成 wav，用原来的播放器放 */
function wav(parts: Float32Array[]) {
  const n = parts.reduce((k, p) => k + p.length, 0), d = new DataView(new ArrayBuffer(44 + n * 2)), tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) d.setUint8(at + i, s.charCodeAt(i)) }; let at = 44
  tag(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); tag(8, 'WAVE'); tag(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, RATE, true); d.setUint32(28, RATE * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); tag(36, 'data'); d.setUint32(40, n * 2, true)
  for (const p of parts) for (const v of p) { d.setInt16(at, Math.max(-1, Math.min(1, v)) * 32767, true); at += 2 } return d.buffer
}
port.onmessage = ({ data: { id, ...m } }) => {
  try {
    if (m.wasm) { load(m); return port.postMessage({ id }) }
    if (m.data) { addVoice(m.voice, m.data); return port.postMessage({ id }) }
    const b = say(m.text, m.voice); port.postMessage({ id, wav: b.byteLength > 44 ? b : null }, [b])
  } catch (e) { port.postMessage({ id, error: (e as Error).message || String(e) }) }
}
export {}
