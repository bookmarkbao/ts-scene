import type { Group } from 'three'
import type { Mission, ObjectDef, SceneDef } from './types'

/** 场景目录里的一条，只有标题和词数 */
export interface Entry { title: string; zh: string; hidden?: boolean; count: number; v?: string }
/** 一个场景的全部内容：布置、自己的模型、网格数据 */
export interface Pack extends SceneDef { id: string; objects: Record<string, ObjectDef>; bin: ArrayBuffer | null; base: string; missions?: Mission[]; /** 导入的模型，按 src 查 */ models: Map<string, Group>; /** 有旧模型可以换回的物件，开发时才有 */ old?: string[] }

const BASE = `${import.meta.env.BASE_URL}scenes/`
const need = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} 读取失败（${r.status}）`); return r }
export const loadCatalog = async (): Promise<Record<string, Entry>> => (await need(`${BASE}index.json`)).json()

/** 坏掉一个模型不影响整个场景 */
async function models(objects: Record<string, ObjectDef>, base: string, q: string) {
  const srcs = [...new Set(Object.values(objects).flatMap((o) => o.parts.filter((p) => p.shape === 'model').map((p) => p.src!)))], out = new Map<string, Group>(); if (!srcs.length) return out
  const m = await import('./models'); fitter = m.fitModel; await Promise.all(srcs.map((s) => m.loadModel(base + s + q).then((g) => { out.set(s, g) }, (e) => console.error(`模型 ${s} 打不开`, e)))); return out
}
export let fitter: typeof import('./models').fitModel | null = null

const cache = new Map<string, Promise<Pack>>()
/** 只加载这一个场景；看过的留在内存里，再切回来不用重下 */
export function loadScene(id: string, v = ''): Promise<Pack> {
  let p = cache.get(id)
  if (!p) {
    const q = v ? `?v=${v}` : ''
    p = need(`${BASE}${id}.json${q}`).then((r) => r.json()).then(async (s) => ({ ...s, id, base: `${BASE}${id}/`, models: await models(s.objects, `${BASE}${id}/`, q), bin: Object.values(s.objects as Record<string, ObjectDef>).some((o) => o.mesh) ? await (await need(`${BASE}${id}.bin${q}`)).arrayBuffer() : null }))
    p.catch(() => cache.delete(id)); cache.set(id, p)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
  }
  return p
}
export const forget = (ids: string[]) => ids.forEach((id) => cache.delete(id))
