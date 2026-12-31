// 语音识别在这个线程里跑，不卡画面。用的是 TinyASR（Apache-2.0），接口见它的 include/tinyasr.h。
interface Asr {
  memory: WebAssembly.Memory
  tinyasr_alloc(n: number): number; tinyasr_dealloc(p: number, n: number): void
  tinyasr_load(asr: number, n: number, vad: number, m: number, err: number, len: number): number
  tinyasr_file_new(model: number, lang: number, beam: number, err: number, len: number): number
  tinyasr_file_push(f: number, pcm: number, n: number): void; tinyasr_file_finish(f: number): void; tinyasr_file_next(f: number): number; tinyasr_file_free(f: number): void
}
const port = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage(m: unknown): void }
let x: Asr, model = 0, lang = 0
const put = (b: Uint8Array) => { const p = x.tinyasr_alloc(b.length); new Uint8Array(x.memory.buffer, p, b.length).set(b); return p }
const text = (p: number) => { const m = new Uint8Array(x.memory.buffer); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)) }
function attempt(f: (err: number) => number) { const err = x.tinyasr_alloc(512); new Uint8Array(x.memory.buffer)[err] = 0; const p = f(err), why = text(err); x.tinyasr_dealloc(err, 512); if (!p) throw new Error(why || '语音识别打不开'); return p }

function load(m: { wasm: ArrayBuffer; model: ArrayBuffer; vad: ArrayBuffer }) {
  x = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now: () => performance.now() / 1000 } }).exports as unknown as Asr
  const a = new Uint8Array(m.model), v = new Uint8Array(m.vad), pa = put(a), pv = put(v)
  model = attempt((err) => x.tinyasr_load(pa, a.length, pv, v.length, err, 512)); x.tinyasr_dealloc(pa, a.length); x.tinyasr_dealloc(pv, v.length); lang = put(new TextEncoder().encode('en\0'))
}
/** pcm 是 16000 Hz 单声道，前后各留半秒安静，不然开头的词会漏掉 */
function hear(pcm: Float32Array) {
  const f = attempt((err) => x.tinyasr_file_new(model, lang, 0, err, 512)), p = x.tinyasr_alloc(pcm.length * 4), words: string[] = []
  try { new Float32Array(x.memory.buffer, p, pcm.length).set(pcm); x.tinyasr_file_push(f, p, pcm.length); x.tinyasr_file_finish(f); for (let r; (r = x.tinyasr_file_next(f));) words.push(...(JSON.parse(text(r)) as { text: string }[]).map((w) => w.text)) } finally { x.tinyasr_dealloc(p, pcm.length * 4); x.tinyasr_file_free(f) }
  // 没听清时偶尔会编出一长串，人说不了这么快
  return words.length > 3 + pcm.length / 16000 * 4 ? '' : words.join(' ').replace(/\s*(?:\.\.\.|…)$/, '')
}
port.onmessage = (e) => { const { id, ...m } = e.data; try { port.postMessage({ id, text: m.pcm ? hear(m.pcm) : (load(m), '') }) } catch (x) { port.postMessage({ id, error: (x as Error).message || String(x) }) } }
export {}
