// 发音：先用选中的那套配音。下载到这台设备上的（模型中心）直接放；没下载的，自带的（content/voices）取文件，自己配的向后台要，没配过的由后台现配。
// 配音用不了时，用物件自带的录音，再不行才用系统朗读。
import { tr } from './i18n.ts'
import { keyOf } from './key'
import { installed, voiceClip } from './store/device'
import type { ObjectDef } from './types'
import { toast } from './ui'

export interface Dub { using: string; sets: { id: string; name: string; voice: string; avatar: boolean; rev: number }[]; builtin: Voice[] }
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
  const [mine, voices] = await Promise.all([own().catch(() => null), loadVoices().catch(() => []), loadHere()])
  stale = new Set([...(mine?.sets ?? []).filter((s) => here.has(s.id) && here.get(s.id)!.v.split('-')[0] !== String(s.rev)).map((s) => s.id), ...voices.filter((s) => here.has(s.id) && here.get(s.id)!.v !== s.v).map((s) => s.id)])
  // 没有网：只有下载过的能用
  const sets = mine?.sets ?? [...here].filter(([id]) => !packs.has(id)).map(([id, h]) => ({ id, name: h.name, voice: h.note, avatar: false, rev: 0 }))
  if (!mine && !voices.length && !sets.length) return null
  const kept = localStorage.getItem(CHOICE), now = mine?.using ?? (kept === 'system' || packs.has(kept ?? '') || here.has(kept ?? '') ? kept! : (voices[0] ?? sets[0]).id)
  using = now === 'system' ? '' : now; if (mine) localStorage.setItem(CHOICE, now)
  return { using: now, sets, builtin: voices }
}
export async function useDub(id: string) {
  const pick = () => { localStorage.setItem(CHOICE, id); using = id === 'system' ? '' : id }
  if (!SERVER) return pick()
  const r = await fetch('api/dub/using', { method: 'POST', body: JSON.stringify({ id }) }).catch(() => null)
  if (!r) { if (id === 'system' || here.has(id)) return pick(); throw new Error(tr('没有网，只能换成下载过的')) }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tr('没换成，请再试一次'))
  pick()
}

// 一直用同一个播放器：iPhone 上点过一次之后，它才能在没有点击时接着出声
const player = new Audio()
let turn = 0, clip = ''
export function silence() {
  turn++
  player.pause(); if (clip) { URL.revokeObjectURL(clip); clip = '' }
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
function tts(text: string) {
  if (!('speechSynthesis' in window)) return toast(SERVER ? tr('这里不能朗读，请到「…」里的「配音」配一套') : tr('这个浏览器不能朗读，请换 Chrome、Edge 或 Safari 打开'))
  const n = turn, u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'; u.rate = 0.9
  u.onerror = e => {
    if (n !== turn || e.error === 'canceled' || e.error === 'interrupted') return
    toast(e.error === 'not-allowed' ? tr('点喇叭播放英语') : tr('朗读失败，请检查设备的英语语音设置'))
  }
  speechSynthesis.speak(u)
}
/** 放一个声音文件；放不出来就换 next。切换单词后忽略旧请求 */
function play(url: string, next: () => void) {
  const n = turn; let over = false
  const fail = (e?: unknown) => {
    if (over || n !== turn) return
    over = true; clearTimeout(timer); player.pause()
    if ((e as Error)?.name === 'NotAllowedError') toast(tr('点喇叭播放英语')); else next()
  }
  // 现配一句不到一秒，等太久就别等了
  const timer = window.setTimeout(fail, 7000)
  player.onplaying = () => clearTimeout(timer)
  player.onerror = () => fail()
  player.src = url
  player.play().catch(fail)
}
function say(text: string, audio?: string) {
  silence()
  const system = () => tts(text), own = audio ? () => play(import.meta.env.BASE_URL + audio, system) : system
  const pack = packs.get(using), key = using ? keyOf(text) : ''
  // 没录进去的（钟点、算式这类组合太多）直接往下走，不用去试
  const net = () => { if (pack) { if (pack.have.has(key.slice(0, 8))) play(`${import.meta.env.BASE_URL}voices/${using}/${key}.mp3?v=${pack.v}`, own); else own() } else if (using) play(`api/dub/sets/${using}/say?t=${encodeURIComponent(text)}`, own); else own() }
  if (!here.get(using)?.keys.has(key)) return net()
  const n = turn, local = (next: () => void) => void voiceClip(using, key).then((b) => { if (n !== turn) return; if (!b) return next(); clip = URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' })); play(clip, next) })
  if (stale.has(using) && navigator.onLine) net(); else local(net)
}
export const speakWord = (def: ObjectDef) => say(def.word, def.audio)
export const speak = (text: string) => say(text)
