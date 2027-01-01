// 音效：对、错、落下、跳出来、一轮做完。默认现场合成，不用下载文件，断网也有。
// 放了自己的声音文件（.models/sfx/<名字>.mp3，见 scripts/sfx.mjs）就用文件。单词和句子走 speak.ts，这里不念话。
export type Cue = 'tap' | 'pop' | 'put' | 'right' | 'wrong' | 'star' | 'win' | 'best'
const KEY = 'ts-scene.sfx', base = import.meta.env.BASE_URL
let ctx: AudioContext | null = null, bus: GainNode | null = null, on = localStorage.getItem(KEY) !== 'off'
const files = new Map<Cue, AudioBuffer>()
let asked = false

export const sfxOn = () => on
export function setSfx(v: boolean) { on = v; localStorage.setItem(KEY, v ? 'on' : 'off'); if (v) sfx('right') }
function audio() {
  if (!ctx) { try { ctx = new AudioContext() } catch { return null } const soft = ctx.createDynamicsCompressor(); bus = ctx.createGain(); bus.gain.value = 0.5; bus.connect(soft).connect(ctx.destination) }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {}); return ctx
}
/** 要在点按里叫一次：浏览器这时才让出声，顺便把自己放的声音文件取来 */
export function readySfx() {
  const ac = on && audio(); if (!ac || asked) return; asked = true
  void fetch(`${base}sfx/index.json`).then((r) => r.ok && r.headers.get('content-type')?.includes('json') ? r.json() as Promise<Record<string, string>> : {}).then((list) => Promise.all(Object.entries(list).map(async ([cue, v]) => { const r = await fetch(`${base}sfx/${cue}.mp3?v=${v}`); if (r.ok) files.set(cue as Cue, await ac.decodeAudioData(await r.arrayBuffer())) }))).catch(() => { /* 用合成的 */ })
}

/* ---------- 合成 ---------- */
const note = (n: number) => 440 * 2 ** ((n - 69) / 12)
function tone(ac: AudioContext, t: number, n: number, dur: number, vol: number, type: OscillatorType = 'triangle', to = n) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(note(n), t); if (to !== n) o.frequency.exponentialRampToValueAtTime(note(to), t + dur * 0.7)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(bus!); o.start(t); o.stop(t + dur + 0.05)
}
function rush(ac: AudioContext, t: number, dur: number, vol: number, from: number, to: number) {
  const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  s.buffer = b; f.type = 'bandpass'; f.Q.value = 1.6; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(bus!); s.start(t)
}
const glitter = (ac: AudioContext, t: number, n: number, span: number) => { for (let i = 0; i < n; i++) tone(ac, t + Math.random() * span, [84, 86, 88, 91, 93, 96, 98][Math.floor(Math.random() * 7)], 0.32, 0.05, 'sine') }
const run = (ac: AudioContext, t: number, notes: number[], gap: number, dur: number, vol: number) => notes.forEach((n, i) => tone(ac, t + i * gap, n, dur, vol))
/** step 是连着第几次做对，越连越高 */
const SYNTH: Record<Cue, (ac: AudioContext, t: number, step: number) => void> = {
  tap: (ac, t) => tone(ac, t, 84, 0.09, 0.16, 'sine'),
  pop: (ac, t) => { rush(ac, t, 0.34, 0.22, 500, 3800); run(ac, t + 0.2, [79, 84, 88], 0.055, 0.34, 0.16); glitter(ac, t + 0.3, 5, 0.4) },
  put: (ac, t) => { tone(ac, t, 50, 0.22, 0.7, 'sine', 36); tone(ac, t + 0.02, 74, 0.1, 0.16); tone(ac, t + 0.15, 81, 0.16, 0.12) },
  right: (ac, t, step) => { const up = Math.min(step, 5) * 2; run(ac, t, [76 + up, 83 + up], 0.085, 0.42, 0.24); glitter(ac, t + 0.1, 3, 0.25) },
  wrong: (ac, t) => { tone(ac, t, 58, 0.2, 0.22, 'triangle', 55); tone(ac, t + 0.16, 54, 0.28, 0.2, 'triangle', 50) },
  star: (ac, t, step) => { tone(ac, t, 88 + step * 3, 0.4, 0.2); tone(ac, t + 0.05, 95 + step * 3, 0.5, 0.12, 'sine') },
  win: (ac, t) => { run(ac, t, [72, 76, 79, 84], 0.09, 0.4, 0.2); for (const n of [60, 67, 72, 76, 79]) tone(ac, t + 0.4, n, 1.1, 0.09); glitter(ac, t + 0.4, 10, 0.9) },
  best: (ac, t) => { tone(ac, t, 48, 0.7, 0.6, 'sine', 36); run(ac, t, [72, 76, 79, 84, 88, 91], 0.08, 0.46, 0.2); for (const n of [55, 62, 67, 71, 74]) tone(ac, t + 0.55, n, 0.9, 0.08); for (const n of [60, 67, 72, 76, 79, 84]) tone(ac, t + 1.1, n, 1.8, 0.09); glitter(ac, t + 0.5, 22, 2) },
}
export function sfx(cue: Cue, step = 0) {
  if (!on) return; readySfx(); const ac = audio(); if (!ac) return; const b = files.get(cue)
  if (!b) return SYNTH[cue](ac, ac.currentTime + 0.01, step); const s = ac.createBufferSource(); s.buffer = b; s.connect(bus!); s.start()
}
