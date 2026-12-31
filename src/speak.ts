// 发音：先用选中的那套配音，没配过的由后台现配；配音用不了时，用物件自带的录音，再不行才用系统朗读。
import type { ObjectDef } from './types'
import { toast } from './ui'

export interface Dub { using: string; sets: { id: string; name: string; voice: string; avatar: boolean; rev: number }[] }
/** 有没有后台（配音、场景管理）。在线体验版是纯静态页面，用 vite build --mode static 打包，没有后台 */
export const SERVER = import.meta.env.MODE !== 'static'
/** 用哪套配音，空的是系统朗读 */
let using = ''
export async function loadDub(): Promise<Dub | null> {
  if (!SERVER) return null
  try {
    const r = await fetch('api/dub/using'); if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null
    const v = await r.json() as Dub; using = v.using === 'system' ? '' : v.using; return v
  } catch { return null }
}
export async function useDub(id: string) {
  const r = await fetch('api/dub/using', { method: 'POST', body: JSON.stringify({ id }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '没换成，请再试一次')
  using = id === 'system' ? '' : id
}

// 一直用同一个播放器：iPhone 上点过一次之后，它才能在没有点击时接着出声
const player = new Audio()
let turn = 0
export function silence() {
  turn++
  player.pause()
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
function tts(text: string) {
  if (!('speechSynthesis' in window)) return toast(SERVER ? '这里不能朗读，请到「…」里的「配音」配一套' : '这个浏览器不能朗读，请换 Chrome、Edge 或 Safari 打开')
  const n = turn, u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'; u.rate = 0.9
  u.onerror = e => {
    if (n !== turn || e.error === 'canceled' || e.error === 'interrupted') return
    toast(e.error === 'not-allowed' ? '点喇叭播放英语' : '朗读失败，请检查设备的英语语音设置')
  }
  speechSynthesis.speak(u)
}
/** 放一个声音文件；放不出来就换 next。切换单词后忽略旧请求 */
function play(url: string, next: () => void) {
  const n = turn; let over = false
  const fail = (e?: unknown) => {
    if (over || n !== turn) return
    over = true; clearTimeout(timer); player.pause()
    if ((e as Error)?.name === 'NotAllowedError') toast('点喇叭播放英语'); else next()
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
  if (using) play(`api/dub/sets/${using}/say?t=${encodeURIComponent(text)}`, own); else own()
}
export const speakWord = (def: ObjectDef) => say(def.word, def.audio)
export const speak = (text: string) => say(text)
