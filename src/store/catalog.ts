// 模型中心里有哪些包能下载。3D 模型页、换模型的弹层共用。
import { SERVER } from '../speak'
import { install, installed, type Installed, type Offer } from './device'

export interface PackInfo { id: string; zh: string; name: string; author: string; page: string; count: number; bytes: number; v: string; covers: string[]; names: string[] }
export interface VoiceOffer { id: string; name: string; note: string; bytes: number; count: number; v: string; url: string; avatar: string }
let kept: PackInfo[] | null = null
/** 没有网时返回空的，下载过的照样能用 */
export async function packs(): Promise<PackInfo[]> { if (kept) return kept; try { const r = await fetch('packs/index.json'); if (r.ok && r.headers.get('content-type')?.includes('json')) kept = await r.json() } catch { /* 没有网 */ } return kept ?? [] }
export async function voiceOffers(): Promise<VoiceOffer[]> {
  const get = async <T>(url: string, none: T): Promise<T> => { try { const r = await fetch(url); return r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() : none } catch { return none } }
  const [shipped, own] = await Promise.all([get<{ id: string; zh: string; about: string; bytes: number; have: string; v: string }[]>('voices/index.json', []), SERVER ? get<{ sets: { id: string; name: string; voice: string; avatar: boolean; rev: number; count: number; bytes: number; v: string }[] }>('api/dub/device', { sets: [] }) : { sets: [] }])
  return [...own.sets.map((s) => ({ id: s.id, name: s.name, note: s.voice, bytes: s.bytes, count: s.count, v: s.v, url: `api/dub/sets/${s.id}/device`, avatar: s.avatar ? `api/dub/sets/${s.id}/avatar?v=${s.rev}` : '' })), ...shipped.map((s) => ({ id: s.id, name: s.zh, note: s.about, bytes: s.bytes, count: s.have.length / 8, v: s.v, url: `voices/${s.id}.pack`, avatar: '' }))]
}
/** 语音识别（听你说英语）和离线发音。没放进来就是空的 */
const only = async (kind: 'ear' | 'mouth'): Promise<Offer | null> => { try { const r = await fetch(`${kind}/index.json`), [e] = r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() as { id: string; name: string; bytes: number; v: string }[] : []; return e ? { kind, id: e.id, name: e.name, note: '', v: e.v, bytes: e.bytes, url: `${kind}/${e.id}.pack` } : null } catch { return null } }
export const earOffer = () => only('ear')
export const mouthOffer = () => only('mouth')
export const packOffer = (p: PackInfo): Offer => ({ kind: 'model', id: p.id, name: p.zh, note: p.author, v: p.v, bytes: p.bytes, url: `packs/${p.id}.pack` })
export const voiceOffer = (v: VoiceOffer): Offer => ({ kind: 'voice', id: v.id, name: v.name, note: v.note, v: v.v, bytes: v.bytes, url: v.url })

/** 正在下载的：编号 → 进度。一个一个来，手机上同时下几个反而慢 */
export const doing = new Map<string, number>()
const stops = new Map<string, AbortController>()
let line: Promise<unknown> = Promise.resolve()
export function start(o: Offer, tick: () => void): Promise<void> {
  const key = `${o.kind}/${o.id}`; if (doing.has(key)) return Promise.resolve()
  const stop = new AbortController(); stops.set(key, stop); doing.set(key, 0); tick()
  const run = line.then(async () => { if (stop.signal.aborted) return; try { await install(o, (n) => { doing.set(key, n); tick() }, stop.signal) } catch (e) { if ((e as Error).name !== 'AbortError') throw e } }).finally(() => { doing.delete(key); stops.delete(key); tick() })
  line = run.catch(() => {}); return run
}
export function cancel(key: string) { stops.get(key)?.abort(); doing.delete(key) }
/** 下载好的模型，自己导入的排前面 */
export const ownModels = (list: Installed[]) => [...list].sort((a, b) => Number(b.kind === 'mine') - Number(a.kind === 'mine') || b.at - a.at).flatMap((p) => p.models ?? [])
export { installed }
