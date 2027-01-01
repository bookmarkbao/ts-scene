// 发音：先用选中的那套配音。下载到这台设备上的（模型中心）直接放；没下载的，自带的（content/voices）取文件，自己配的向后台要，没配过的由后台现配。
// 配音用不了时，用物件自带的录音，再用离线发音（src/mouth.ts），最后才是系统朗读。
import { tr } from './i18n.ts'
import { keyOf } from './key'
import { fetchMini, mini, miniOffered, miniReady, MINIS, setMini, utter } from './mouth'
import { download, file, installed, voiceClip } from './store/device'
import { unpack } from './store/unpack'
import type { ObjectDef } from './types'
import { toast } from './ui'

export interface Dub { using: string; sets: { id: string; name: string; voice: string; avatar: boolean; rev: number }[]; builtin: Voice[]; /** 离线发音的声音，编号前面带 mini: */ minis: { id: string; name: string; about: string }[] }
/** 自带的一套。about 是什么样的声音，fit 适合谁，have 是配好的句子（每 8 位一个） */
export interface Voice { id: string; name: string; zh: string; about: string; fit: string; v: string; have: string }
/** 有没有后台（配音、场景管理）。在线体验版是纯静态页面，用 vite build --mode static 打包，没有后台 */
export const SERVER = import.meta.env.MODE !== 'static'
/** 用哪套配音，空的是系统朗读 */
let using = ''
let builtin: Voice[] | null = null
const packs = new Map<string, { v: string; have: Set<string> }>()
async function loadVoices() {
  if (builtin) return builtin
  const r = await fetch(`${import.meta.env.BASE_URL}voices/index.json`); if (!r.ok) return []
  builtin = await r.json() as Voice[]
  for (const { id, v, have } of builtin) packs.set(id, { v, have: new Set(have.match(/.{8}/g) ?? []) })
  return builtin
}
/** 下载到这台设备上的 */
let here = new Map<string, { v: string; name: string; note: string; keys: Set<string> }>()
export async function loadHere() { here = new Map((await installed()).filter((p) => p.kind === 'voice').map((p) => [p.id, { v: p.v, name: p.name, note: p.note, keys: new Set(p.keys) }])) }
/** 后台那套换过音色，这边存的是旧的：有网时先用新的 */
let stale = new Set<string>()
/** 选了哪一套也记在浏览器里：没有后台，或者没有网时用 */
const CHOICE = 'ts-scene.voice'
export async function loadDub(): Promise<Dub | null> {
  const own = async () => {
    if (!SERVER) return null
    const r = await fetch('api/dub/using'); return r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() as Dub : null
  }
  const [mine, voices, , small] = await Promise.all([own().catch(() => null), loadVoices().catch(() => []), loadHere(), miniOffered()])
  stale = new Set([...(mine?.sets ?? []).filter((s) => here.has(s.id) && here.get(s.id)!.v.split('-')[0] !== String(s.rev)).map((s) => s.id), ...voices.filter((s) => here.has(s.id) && here.get(s.id)!.v !== s.v).map((s) => s.id)])
  // 没有网：只有下载过的能用
  const sets = mine?.sets ?? [...here].filter(([id]) => !packs.has(id)).map(([id, h]) => ({ id, name: h.name, voice: h.note, avatar: false, rev: 0 }))
  if (!mine && !voices.length && !sets.length && !small) return null
  const kept = localStorage.getItem(CHOICE), now = mine?.using ?? (kept === 'system' || packs.has(kept ?? '') || here.has(kept ?? '') ? kept! : (voices[0] ?? sets[0])?.id ?? 'system')
  using = now === 'system' ? '' : now; if (mine) localStorage.setItem(CHOICE, now)
  return { using: now === 'system' && small && mini() !== 'off' ? `mini:${mini()}` : now, sets, builtin: voices, minis: small ? MINIS.map((m) => ({ id: `mini:${m.id}`, name: tr(m.name), about: tr(m.about) })) : [] }
}
export async function useDub(id: string) {
  // 离线发音选哪个声音只记在这台设备上，对后台来说就是没选配音。选回配音后，配音用不了时仍由它接着
  if (id.startsWith('mini:')) { setMini(id.slice(5)); void fetchMini(); id = 'system' } else if (id === 'system') setMini('off'); else if (mini() === 'off') setMini(MINIS[0].id)
  const pick = () => { localStorage.setItem(CHOICE, id); using = id === 'system' ? '' : id }
  if (!SERVER) return pick()
  const r = await fetch('api/dub/using', { method: 'POST', body: JSON.stringify({ id }) }).catch(() => null)
  if (!r) { if (id === 'system' || here.has(id)) return pick(); throw new Error(tr('没有网，只能换成下载过的')) }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tr('没换成，请再试一次'))
  pick()
}

/** 从场景广场装的场景可能带着作者的配音，在这个场景里先用它 */
let theirs: { id: string; name: string; keys: Set<string> } | null = null
const THEIRS = 'ts-scene.scene-voice'
export const sceneVoiceOn = () => localStorage.getItem(THEIRS) !== 'off'
export const setSceneVoice = (on: boolean) => localStorage.setItem(THEIRS, on ? 'on' : 'off')
export const sceneVoice = () => theirs?.name ?? null
export async function useScene(id: string) { const p = (await installed()).find((x) => x.kind === 'scene' && x.id === id); theirs = p?.keys?.length ? { id, name: p.scene?.card.voice?.name || p.note, keys: new Set(p.keys) } : null }
/** 分享场景时能带上哪套配音：场景自己带的，或者正在用的那套 */
export async function voiceToShare(): Promise<{ name: string; clips: (keys: Set<string>) => Promise<{ name: string; clips: Map<string, Uint8Array> } | null> } | null> {
  const v = await loadDub(), set = v && [...v.sets, ...v.builtin.map((b) => ({ id: b.id, name: b.zh }))].find((s) => s.id === v.using), mine = theirs, name = mine?.name || set?.name; if (!name) return null
  return { name, async clips(keys) {
    const out = new Map<string, Uint8Array>(); if (mine) for (const k of keys) if (mine.keys.has(k)) { const b = await file(`s:${mine.id}/voice/${k}`); if (b) out.set(k, new Uint8Array(b)) }
    if (!mine && set) { const kept = here.get(set.id); if (kept) { for (const k of keys) if (kept.keys.has(k)) { const b = await voiceClip(set.id, k); if (b) out.set(k, new Uint8Array(b)) } } else for (const [k, b] of (await unpack(await download(packs.has(set.id) ? `voices/${set.id}.pack` : `api/dub/sets/${set.id}/device`))).files) if (keys.has(k)) out.set(k, new Uint8Array(b)) }
    return out.size ? { name, clips: out } : null
  } }
}

// 一直用同一个播放器：iPhone 上点过一次之后，它才能在没有点击时接着出声
const player = new Audio()
let turn = 0, /** 放完了叫谁 */ ended: (() => void) | null = null, clip = '', /** 配音服务上次没回应是什么时候 */ slow = 0
export function silence() {
  turn++
  player.pause(); if (clip) { URL.revokeObjectURL(clip); clip = '' }
  if ('speechSynthesis' in window) speechSynthesis.cancel()
  const e = ended; ended = null; e?.()
}
function tts(text: string, done = () => {}) {
  if (!('speechSynthesis' in window)) return done(), toast(SERVER ? tr('这里不能朗读，请到「…」里的「配音」配一套') : tr('这个浏览器不能朗读，请换 Chrome、Edge 或 Safari 打开'))
  const n = turn, u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'; u.rate = 0.9
  u.onend = done
  u.onerror = e => {
    done()
    if (n !== turn || e.error === 'canceled' || e.error === 'interrupted') return
    toast(e.error === 'not-allowed' ? tr('点喇叭播放英语') : tr('朗读失败，请检查设备的英语语音设置'))
  }
  speechSynthesis.speak(u)
}
/** 放一个声音文件；放不出来就换 next。切换单词后忽略旧请求 */
function play(url: string, next: () => void, wait = 7000, done: (() => void) | null = null) {
  const n = turn; let over = false
  const fail = (e?: unknown) => {
    if (over || n !== turn) return
    over = true; clearTimeout(timer); player.pause()
    if ((e as Error)?.name === 'NotAllowedError') { toast(tr('点喇叭播放英语')); done?.() } else next()
  }
  // 现配一句不到一秒，等太久就别等了
  const timer = window.setTimeout(fail, wait)
  player.onplaying = () => clearTimeout(timer)
  player.onended = done
  player.onerror = () => fail()
  player.src = url
  player.play().catch(fail)
}
function say(text: string, audio?: string, then: (() => void) | null = null) {
  silence(); const m = turn, end = () => { if (m === turn) { const e = ended; ended = null; e?.() } }; ended = then
  const system = () => tts(text, end)
  const small = () => { const n = turn; void utter(text).then((b) => { if (n !== turn) return; if (!b) return system(); clip = URL.createObjectURL(b); play(clip, system, 7000, end) }) }
  const own = audio ? () => play(import.meta.env.BASE_URL + audio, small, 7000, end) : small
  const pack = packs.get(using), author = sceneVoiceOn() ? theirs : null, key = using || author ? keyOf(text) : ''
  // 没录进去的（钟点、算式这类组合太多）直接往下走，不用去试
  const net = () => { if (pack) { if (pack.have.has(key.slice(0, 8))) play(`${import.meta.env.BASE_URL}voices/${using}/${key}.mp3?v=${pack.v}`, own, 7000, end); else own() } else if (using) play(`api/dub/sets/${using}/say?t=${encodeURIComponent(text)}`, () => { slow = Date.now(); own() }, miniReady() ? Date.now() - slow < 60_000 ? 1000 : 2500 : 7000, end); else own() }
  const n = turn, mine = !!author?.keys.has(key); if (!mine && !here.get(using)?.keys.has(key)) return net()
  const local = (next: () => void) => void (mine ? file(`s:${author!.id}/voice/${key}`) : voiceClip(using, key)).then((b) => { if (n !== turn) return; if (!b) return next(); clip = URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' })); play(clip, next, 7000, end) })
  if (!mine && stale.has(using) && navigator.onLine) net(); else local(net)
}
/** 聊天时放一句，放完或者被打断了才返回。没有声音就在这台设备上念 */
export function voice(text: string, mp3: Blob | null): Promise<void> {
  silence(); const n = turn
  return new Promise((ok) => {
    // 有的浏览器念完了不说一声，到点就当念完了
    const late = window.setTimeout(() => done(), 9000 + text.length * 250)
    ended = () => { clearTimeout(late); ok() }; const done = () => { if (n === turn) { const e = ended; ended = null; e?.() } }, system = () => tts(text, done)
    const from = (b: Blob, next: () => void) => { if (clip) URL.revokeObjectURL(clip); clip = URL.createObjectURL(b); play(clip, next, 7000, done) }
    const small = () => void utter(text).then((b) => { if (n !== turn) return; if (b) from(b, system); else system() })
    if (mp3) from(mp3, small); else small()
  })
}
/** iPhone 上要在点按里先放过一次，后面才能自己出声 */
let opened = false
export function unlock() { if (opened || !player.paused) return; opened = true; player.src = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=='; player.onended = player.onerror = null; player.play().catch(() => { opened = false }) }
export const speakWord = (def: ObjectDef) => say(def.word, def.audio)
export const speak = (text: string) => say(text)
/** 念一个单词，念完或者被打断了才返回：接着要听人说话，别把自己念的录进去 */
export const speakWordThen = (def: ObjectDef) => new Promise<void>((ok) => { const late = window.setTimeout(ok, 6000); say(def.word, def.audio, () => { clearTimeout(late); ok() }) })
