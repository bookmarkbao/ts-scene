import type { Group } from 'three'
import { localize, localTitle, tr } from './i18n.ts'
import { applyEdits } from './store/edits'
import type { Lang, Mission, ObjectDef, SceneDef } from './types'

/** 场景目录里的一条，只有标题和词数 */
export interface Entry { title: string; zh: string; lang?: Lang<'title'>; hidden?: boolean; count: number; v?: string }
/** 一个场景的全部内容：布置、自己的模型、网格数据 */
export interface Pack extends SceneDef { id: string; objects: Record<string, ObjectDef>; bin: ArrayBuffer | null; base: string; missions?: Mission[]; /** 导入的模型，按 src 查 */ models: Map<string, Group>; /** 有旧模型可以换回的物件，开发时才有 */ old?: string[]; /** 正在用的语言还缺译文 */ lack?: boolean }

const BASE = `${import.meta.env.BASE_URL}scenes/`
const need = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(tr('{0} 读取失败（{1}）', url, r.status)); return r }
export const loadCatalog = async (): Promise<Record<string, Entry>> => Object.fromEntries(Object.entries(await (await need(`${BASE}index.json`)).json() as Record<string, Entry>).map(([k, e]) => [k, localTitle(e)]))

/** 坏掉一个模型不影响整个场景 */
async function models(objects: Record<string, ObjectDef>, base: string, q: string, own: Map<string, ArrayBuffer>) {
  const srcs = [...new Set(Object.values(objects).flatMap((o) => o.parts.filter((p) => p.shape === 'model').map((p) => p.src!)))], out = new Map<string, Group>(); if (!srcs.length) return out
  const m = await import('./models'); fitter = m.fitModel; await Promise.all(srcs.map((s) => (s.startsWith('lib:') ? m.parseModel(own.get(s.slice(4))!) : m.loadModel(base + s + q)).then((g) => { out.set(s, g) }, (e) => console.error(`模型 ${s} 打不开`, e)))); return out
}
export let fitter: typeof import('./models').fitModel | null = null

const cache = new Map<string, Promise<Pack>>()
/** 只加载这一个场景；看过的留在内存里，再切回来不用重下 */
export function loadScene(id: string, v = ''): Promise<Pack> {
  let p = cache.get(id)
  if (!p) {
    const q = v ? `?v=${v}` : ''
    p = need(`${BASE}${id}.json${q}`).then((r) => r.json()).then(async (s) => {
      const lack = localize(s), own = await applyEdits(id, s) // 在这台设备上换过的模型、加的单词
      return { ...s, id, lack, base: `${BASE}${id}/`, models: await models(s.objects, `${BASE}${id}/`, q, own), bin: Object.values(s.objects as Record<string, ObjectDef>).some((o) => o.mesh) ? await (await need(`${BASE}${id}.bin${q}`)).arrayBuffer() : null }
    })
    p.catch(() => cache.delete(id)); cache.set(id, p)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
  }
  return p
}
export const forget = (ids: string[]) => ids.forEach((id) => cache.delete(id))
