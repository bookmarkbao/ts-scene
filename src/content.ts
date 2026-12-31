import type { Group } from 'three'
import { localize, localTitle, tr } from './i18n.ts'
import { file, installed } from './store/device'
import { applyEdits } from './store/edits'
import type { Lang, Mission, ObjectDef, SceneDef } from './types'

/** 场景目录里的一条，只有标题和词数。here：从场景广场装到这台设备上的；author 是谁做的 */
export interface Entry { title: string; zh: string; lang?: Lang<'title'>; hidden?: boolean; created?: number; count: number; v?: string; here?: boolean; author?: string }
type Full = SceneDef & { objects: Record<string, ObjectDef>; missions?: Mission[]; old?: string[] }
/** 一个场景的全部内容：布置、自己的模型、网格数据 */
export interface Pack extends SceneDef { id: string; objects: Record<string, ObjectDef>; bin: ArrayBuffer | null; base: string; missions?: Mission[]; /** 导入的模型，按 src 查 */ models: Map<string, Group>; /** 有旧模型可以换回的物件，开发时才有 */ old?: string[]; /** 正在用的语言还缺译文 */ lack?: boolean }

const BASE = `${import.meta.env.BASE_URL}scenes/`
/** 装在设备上的场景，编号前面都带这个，不会和自带的重 */
export const HERE = 'p-'
const need = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(tr('{0} 读取失败（{1}）', url, r.status)); return r }
export async function loadCatalog(): Promise<Record<string, Entry>> {
  const mine = Object.fromEntries((await installed()).filter((p) => p.kind === 'scene' && p.scene).sort((a, b) => a.at - b.at).map((p) => [p.id, { title: p.scene!.card.title, zh: p.name, count: p.count, v: p.v, here: true, author: p.scene!.card.author } as Entry]))
  const own = await need(`${BASE}index.json`).then((r) => r.json() as Promise<Record<string, Entry>>).catch((e) => { if (Object.keys(mine).length) return {}; throw e })
  return { ...Object.fromEntries(Object.entries(own).map(([k, e]) => [k, localTitle(e)])), ...mine }
}

/** 装在设备上的图片：地址 → 能直接用的地址。见 build.ts */
export const pictures = new Map<string, string>()
const MIME: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }
const used = (objects: Record<string, ObjectDef>, shape: 'image' | 'model') => [...new Set(Object.values(objects).flatMap((o) => o.parts.filter((p) => p.shape === shape).map((p) => p.src!)))]
/** 从哪里拿这个场景的文件：设备上，或者服务器上 */
function source(id: string, v: string) {
  const q = v ? `?v=${v}` : ''
  if (!id.startsWith(HERE)) return { base: `${BASE}${id}/`, get: async (name: string) => (await need(name === 'json' || name === 'bin' ? `${BASE}${id}.${name}${q}` : `${BASE}${id}/${name}${q}`)).arrayBuffer() }
  return { base: `${HERE}${id}@${v}/`, get: async (name: string) => { const b = await file(`s:${id}/${name}`); if (!b) throw new Error(tr('这个场景没有存完整，请到场景广场重新装')); return b } }
}
/** 原样读一个场景，加上这台设备上的改动。own 是改动用到的模型 */
export async function rawScene(id: string, v = '') {
  const from = source(id, v), scene = JSON.parse(new TextDecoder().decode(await from.get('json'))) as Full, own = await applyEdits(id, scene)
  return { ...from, scene, own, bin: Object.values(scene.objects).some((o) => o.mesh) ? await from.get('bin') : null }
}

/** 坏掉一个模型不影响整个场景 */
async function models(objects: Record<string, ObjectDef>, get: (name: string) => Promise<ArrayBuffer>, own: Map<string, ArrayBuffer>) {
  const srcs = used(objects, 'model'), out = new Map<string, Group>(); if (!srcs.length) return out
  const m = await import('./models'); fitter = m.fitModel; await Promise.all(srcs.map(async (s) => { try { out.set(s, await m.parseModel(s.startsWith('lib:') ? own.get(s.slice(4))! : await get(s))) } catch (e) { console.error(`模型 ${s} 打不开`, e) } })); return out
}
export let fitter: typeof import('./models').fitModel | null = null

const cache = new Map<string, Promise<Pack>>()
/** 只加载这一个场景；看过的留在内存里，再切回来不用重下 */
export function loadScene(id: string, v = ''): Promise<Pack> {
  let p = cache.get(id)
  if (!p) {
    p = rawScene(id, v).then(async ({ scene, own, bin, base, get }) => {
      const lack = localize(scene)
      if (id.startsWith(HERE)) await Promise.all(used(scene.objects, 'image').filter((s) => !pictures.has(base + s)).map(async (s) => { pictures.set(base + s, URL.createObjectURL(new Blob([await get(s)], { type: MIME[s.split('.').pop()!.toLowerCase()] }))) }))
      return { ...scene, id, lack, base, bin, models: await models(scene.objects, get, own) }
    })
    p.catch(() => cache.delete(id)); cache.set(id, p)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
  }
  return p
}
export const forget = (ids: string[]) => ids.forEach((id) => cache.delete(id))
