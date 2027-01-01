// 学习记录：说过的、点过的、跟读、答题，不管对错都记一条，只记文字，不留录音。
// 先存在这台设备的浏览器里，断网也记；有后台时再存一份到后台，几台设备合在一起（server/diary.mjs）。
import { SERVER } from './speak'

/** say 指挥场景 · miss 没听清 · read 跟读 · tap 动手 · word 看单词 · find 听音找物 · task 情景任务 · lesson 小课堂 · chat 聊天 · play 玩一玩 */
export type Kind = 'say' | 'miss' | 'read' | 'tap' | 'word' | 'find' | 'task' | 'lesson' | 'chat' | 'play'
export interface Entry {
  /** 按时间排的编号 */
  id: string; at: number; k: Kind
  /** 说了什么；答题时是题目 */
  en?: string
  /** 场景怎么回答；答题时是答成了什么 */
  say?: string
  /** 说的是哪个单词 */
  w?: string; zh?: string
  ok?: 0 | 1; by?: 'voice' | 'type' | 'try'
  /** 专注模式里的 */
  q?: 1
  /** 哪个场景 */
  s?: string
}
type Row = Entry | { id: string; at: number; k: 'clear' }

let opening: Promise<IDBDatabase> | null = null
const db = () => opening ??= new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('ts-scene-diary', 1)
  // log：每一条 · out：还没送到后台的 · meta：和后台对到哪了
  r.onupgradeneeded = () => { r.result.createObjectStore('log', { keyPath: 'id' }); r.result.createObjectStore('out'); r.result.createObjectStore('meta') }
  r.onsuccess = () => { r.result.onclose = () => { opening = null }; r.result.onversionchange = () => { r.result.close(); opening = null }; ok(r.result) }; r.onerror = () => no(r.error)
}).catch((e) => { opening = null; throw e })
const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
async function change(f: (s: (n: string) => IDBObjectStore) => void) { const t = (await db()).transaction(['log', 'out', 'meta'], 'readwrite'); f((n) => t.objectStore(n)); await new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error) }) }
const stamp = (at: number) => at.toString(36).padStart(9, '0')

/** 打开页面以后的，浏览器存不了时也看得到 */
const recent: Entry[] = []
let last = 0, timer = 0
export function log(e: Omit<Entry, 'id' | 'at'>) {
  const at = last = Math.max(Date.now(), last + 1), one: Entry = { id: stamp(at) + Math.random().toString(36).slice(2, 8).padEnd(6, '0'), at, ...e }; recent.push(one)
  void change((s) => { s('log').put(one); s('out').put(1, one.id) }).then(() => { if (SERVER) { clearTimeout(timer); timer = window.setTimeout(() => void sync(), 2500) } }).catch(() => {})
}
export const since = (at: number) => recent.filter((e) => e.at >= at)
/** 从 from 到 to 之间的，新的在前 */
export async function read(from: number, to = Infinity): Promise<Entry[]> {
  let list: Entry[] = []; try { list = await wait((await db()).transaction('log').objectStore('log').getAll(IDBKeyRange.bound(stamp(from), to === Infinity ? '~' : stamp(to), false, true))) } catch { list = recent.filter((e) => e.at >= from && e.at < to) }
  return list.reverse()
}
/** 比这更早的最近一条是什么时候，没有就是 0 */
export async function before(at: number) { try { const c = await wait((await db()).transaction('log').objectStore('log').openCursor(IDBKeyRange.upperBound(stamp(at), true), 'prev')); return (c?.value as Entry | undefined)?.at ?? 0 } catch { return 0 } }

interface Reply { book: string; entries: Row[]; last: number; more: boolean }
async function talk(method: string, body: object): Promise<Reply> { const r = await fetch('api/diary', { method, body: JSON.stringify(body) }); if (!r.ok) throw new Error(String(r.status)); return r.json() }
/** 收下后台给的。返回有没有新的 */
async function take(v: Reply, sent: string[]) {
  const known = new Set(sent), wipe = Math.max(0, ...v.entries.filter((r) => r.k === 'clear').map((r) => r.at))
  await change((s) => {
    for (const id of sent) s('out').delete(id)
    if (wipe) { const old = IDBKeyRange.upperBound(stamp(wipe + 1), true); s('log').delete(old); s('out').delete(old) }
    for (const r of v.entries) if (r.k !== 'clear' && r.at > wipe) s('log').put(r)
    s('meta').put({ book: v.book, after: v.last }, 'at')
  })
  if (wipe) recent.splice(0, recent.length, ...recent.filter((e) => e.at > wipe))
  return v.entries.some((r) => !known.has(r.id))
}
let running: Promise<boolean> | null = null
/** 和后台对一遍。没有后台、没有网时什么也不做，下次再送。返回有没有别的设备来的 */
export function sync(): Promise<boolean> {
  if (!SERVER) return Promise.resolve(false)
  return running ??= (async () => {
    let fresh = false
    try {
      for (let k = 0; k < 200; k++) {
        const t = (await db()).transaction(['log', 'out', 'meta']), at = await wait(t.objectStore('meta').get('at')) as { book: string; after: number } | undefined, ids = await wait(t.objectStore('out').getAllKeys(null, 500)) as string[]
        const entries = (await Promise.all(ids.map((id) => wait(t.objectStore('log').get(id))))).filter(Boolean), v = await talk('POST', { ...at, entries })
        // 后台换了一本（重装过）：这边有的全部再送一遍
        if (at && at.book !== v.book) { const all = await wait((await db()).transaction('log').objectStore('log').getAllKeys()); await change((s) => { for (const id of all) s('out').put(1, id) }) }
        fresh = await take(v, at && at.book !== v.book ? [] : ids) || fresh; if (!v.more && ids.length < 500 && (!at || at.book === v.book)) break
      }
    } catch { /* 下次再送 */ }
    return fresh
  })().finally(() => { running = null })
}
/** 全部清空。有后台时要连得上，不然会再同步回来 */
export async function clear() {
  if (SERVER) { await running; await take(await talk('DELETE', { at: Date.now() }), []) }
  await change((s) => { s('log').clear(); s('out').clear() }); recent.length = 0
}
addEventListener('online', () => void sync())
