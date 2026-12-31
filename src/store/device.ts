// 存在这台设备上的模型和语音，用浏览器自带的数据库（IndexedDB）。手机用局域网 http 地址打开时也能用。
//   packs：下载了哪些包（只有清单） · files：模型、缩略图、声音、语音识别，一个文件一条
import { tr } from '../i18n.ts'
import type { Card } from '../../scripts/share.mjs'
import type { Model } from './unpack'
import { unpack, type Info } from './unpack'

export interface Installed { /** 「model/包」「voice/编号」「ear/en」「mouth/en」「mine/编号」「scene/编号」 */ key: string; kind: Info['kind']; id: string; name: string; note: string; v: string; bytes: number; count: number; at: number; models?: Model[]; /** 语音包里有哪些句子 */ keys?: string[]; /** 自己导入的，后台存好了没有 */ sent?: boolean; /** 从场景广场装的 */ scene?: SceneNote }
/** card 是介绍；src 是从哪个仓库装的，自己导入的文件没有 */
export interface SceneNote { card: Card; src?: string; of?: string }

let opening: Promise<IDBDatabase> | null = null
function db() {
  return opening ??= new Promise<IDBDatabase>((ok, no) => {
    if (typeof indexedDB === 'undefined') return no(new Error(tr('这个浏览器存不了文件，请换一个，或关掉无痕模式')))
    const r = indexedDB.open('ts-scene', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('packs', { keyPath: 'key' }); r.result.createObjectStore('files') }
    r.onsuccess = () => { r.result.onclose = () => { opening = null }; r.result.onversionchange = () => { r.result.close(); opening = null }; ok(r.result) }
    r.onerror = () => no(new Error(tr('这个浏览器存不了文件，请关掉无痕模式再试')))
  }).catch((e) => { opening = null; throw e })
}
const ask = async <T>(store: 'packs' | 'files', f: (s: IDBObjectStore) => IDBRequest<T>) => { const s = (await db()).transaction(store).objectStore(store); return new Promise<T>((ok, no) => { const r = f(s); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }) }
/** 一次改完，中途出错就当没发生 */
async function change(f: (packs: IDBObjectStore, files: IDBObjectStore) => void) {
  const t = (await db()).transaction(['packs', 'files'], 'readwrite')
  await new Promise<void>((ok, no) => {
    const fail = () => no(t.error?.name === 'QuotaExceededError' ? new Error(tr('这台设备的空间不够，先删掉一些再下载')) : new Error(tr('没有存下来，请再试一次')))
    t.oncomplete = () => ok(); t.onabort = fail; t.onerror = fail; f(t.objectStore('packs'), t.objectStore('files'))
  })
}
const under = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`)
const place = (kind: Info['kind'], id: string) => `${kind === 'scene' ? 's' : kind === 'voice' ? 'v' : kind === 'ear' ? 'e' : kind === 'mouth' ? 'o' : 'm'}:${id}/`

export const installed = async () => { try { return await ask<Installed[]>('packs', (s) => s.getAll()) } catch { return [] } }
export const file = async (key: string) => { try { return await ask<ArrayBuffer | undefined>('files', (s) => s.get(key)) ?? null } catch { return null } }
export const voiceClip = (id: string, key: string) => file(`v:${id}/${key}`)

/** 下载并存好。progress 是 0 到 1 */
export async function download(url: string, progress?: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  let r: Response; try { r = await fetch(url, { signal, cache: 'no-store' }) } catch (e) { throw (e as Error).name === 'AbortError' ? e : new Error(tr('连不上，请检查网络')) }
  if (!r.ok) throw new Error(tr('下载没有成功（{0}）', r.status))
  const total = Number(r.headers.get('content-length')) || 0, body = r.body?.getReader(); if (!body) return new Uint8Array(await r.arrayBuffer())
  const parts: Uint8Array[] = []; let n = 0
  try { for (;;) { const { done, value } = await body.read(); if (done) break; parts.push(value); n += value.length; if (total) progress?.(Math.min(1, n / total)) } } catch (e) { throw (e as Error).name === 'AbortError' ? e : new Error(tr('下载断了，请再试一次')) }
  const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length } return all
}
export interface Offer { kind: 'model' | 'voice' | 'ear' | 'mouth'; id: string; name: string; note: string; v: string; bytes: number; url: string }
export async function install(o: Offer, progress?: (n: number) => void, signal?: AbortSignal) {
  const { info, files } = await unpack(await download(o.url, progress, signal)), root = place(o.kind, o.id)
  const entry: Installed = { key: `${o.kind}/${o.id}`, kind: o.kind, id: o.id, name: o.name, note: o.note, v: o.v, bytes: files.reduce((n, [, f]) => n + f.byteLength, 0), count: info.models?.length ?? files.length, at: Date.now(), ...(info.models ? { models: info.models } : { keys: files.map(([k]) => k) }) }
  await change((packs, store) => { store.delete(under(root)); for (const [name, f] of files) store.put(f, root + name); packs.put(entry) }); keep()
}
export async function uninstall(p: Installed) { await change((packs, files) => { packs.delete(p.key); if (p.kind === 'mine') { files.delete(`m:mine/${p.id}.glb`); files.delete(`m:mine/${p.id}.png`) } else files.delete(under(place(p.kind, p.id))) }) }

/** 自己导入的模型 */
export async function saveMine(model: Model, glb: ArrayBuffer, thumb: ArrayBuffer | null, sent = false) {
  const id = model.id.slice(5)
  await change((packs, files) => { files.put(glb, `m:${model.id}.glb`); if (thumb) files.put(thumb, `m:${model.id}.png`); packs.put({ key: model.id, kind: 'mine', id, name: model.name, note: model.credit, v: '1', bytes: glb.byteLength, count: 1, at: model.at ?? Date.now(), models: [model], sent } as Installed) }); keep()
}
export const markSent = (p: Installed) => change((packs) => { packs.put({ ...p, sent: true }) })
/** 整个场景：files 里是 json、bin、图片、模型、预览图和配音 */
export async function saveScene(entry: Omit<Installed, 'key' | 'kind' | 'bytes' | 'at'>, files: [string, Uint8Array | string][]) {
  const list = files.map(([k, b]) => { const u = typeof b === 'string' ? new TextEncoder().encode(b) : b; return [k, u.buffer.byteLength === u.byteLength ? u.buffer : u.slice().buffer] as const }), root = place('scene', entry.id)
  await change((packs, store) => { store.delete(under(root)); for (const [k, b] of list) store.put(b, root + k); packs.put({ ...entry, key: `scene/${entry.id}`, kind: 'scene', bytes: list.reduce((n, [, b]) => n + b.byteLength, 0), at: Date.now() } as Installed) }); keep()
}
/** 场景里用到的模型另留一份，删掉整包也不影响 */
export const keepUsed = (id: string, glb: ArrayBuffer) => change((_, files) => { files.put(glb, `u:${id}`) })
export async function dropUnused(ids: Set<string>) { const keys = await ask('files', (s) => s.getAllKeys(under('u:'))), old = keys.filter((k) => !ids.has(String(k).slice(2))); if (old.length) await change((_, files) => { for (const k of old) files.delete(k) }) }

/** 请浏览器别在空间紧张时自动清掉。不答应也能用，只是没有保证 */
function keep() { void navigator.storage?.persist?.().catch(() => false) }
export const room = async () => { try { const e = await navigator.storage.estimate(); return (e.quota ?? 0) - (e.usage ?? 0) } catch { return 0 } }
export const megabytes = (n: number) => n < 1e5 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
