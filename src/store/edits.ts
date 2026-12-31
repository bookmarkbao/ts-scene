// 在这台设备上换的模型、加的单词。只记「哪件东西换成了哪个模型」，打开场景时再算大小和位置，所以场景更新了也接得上。
import { tr } from '../i18n.ts'
import { findSpot, modelPart, newWord, reshape, sizeOf, toId, type Scene } from '../../scripts/place.mjs'
import type { ObjectDef, Vec3 } from '../types'
import { dropUnused, file, keepUsed } from './device'
import { unpack, type Model } from './unpack'

export interface Edit { at: number; gone?: boolean; kind?: 'swap' | 'add'; model?: Pick<Model, 'id' | 'name' | 'size' | 'credit' | 'doors'>; turn?: number; scale?: number; word?: string; zh?: string; ipa?: string; item?: { at: Vec3; ry: number; room?: string } }
export type Edits = Record<string, Edit>
const KEY = 'ts-scene.edits'
export const readEdits = (): Edits => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
export function writeEdits(all: Edits) { localStorage.setItem(KEY, JSON.stringify(all)); void dropUnused(new Set(Object.values(all).map((e) => e.model?.id ?? ''))).catch(() => {}) }
export const editOf = (scene: string, object: string): Edit | null => { const e = readEdits()[`${scene}/${object}`]; return e && !e.gone ? e : null }
/** 返回原来的样子，撤销时再传回来；没有就是 null */
export function setEdit(scene: string, object: string, e: Omit<Edit, 'at'> | null) {
  const all = readEdits(), key = `${scene}/${object}`, old = all[key] ?? null
  all[key] = { ...(e ?? { gone: true }), at: Math.max(Date.now(), (old?.at ?? 0) + 1) }; writeEdits(all); return old && !old.gone ? old : null
}

/** 模型文件：先找留着的那份，再找下载的包，都没有就向后台要这一个 */
export async function modelBytes(id: string): Promise<ArrayBuffer | null> {
  const kept = await file(`u:${id}`); if (kept) return kept
  let b = await file(`m:${id}.glb`)
  if (!b && import.meta.env.MODE !== 'static') try {
    const own = id.startsWith('mine/'), r = await fetch(own ? `api/models/${id}` : `api/models/pack/${id}`)
    if (r.ok) b = own ? (await unpack(new Uint8Array(await r.arrayBuffer()))).files.find(([n]) => n === 'model.glb')?.[1] ?? null : await r.arrayBuffer()
  } catch { /* 没有网，这件先显示原来的 */ }
  if (b) await keepUsed(id, b).catch(() => {}); return b
}

function part(e: Edit, target: Vec3) {
  const p = modelPart(`lib:${e.model!.id}`, e.model!.size, target), k = e.scale ?? 1
  if (e.turn) { p.turn = ((p.turn ?? 0) + e.turn) % 360; if (e.turn % 180) p.size = [p.size![2], p.size![1], p.size![0]] }
  p.size = p.size!.map((v) => Math.round(v * k * 1000) / 1000) as Vec3; return p
}
function wordDef(e: Edit): ObjectDef {
  const m = e.model!, d = newWord({ word: e.word!, zh: e.zh!, ipa: e.ipa, credit: m.credit, size: m.size }, `lib:${m.id}`)
  d.example.zh = tr('这是{0}。', d.zh); d.parts = [part(e, d.parts[0].size!)]; return d
}
/** 把改动加到刚读进来的场景上，返回用到的模型文件。拿不到文件的那件保持原样 */
export async function applyEdits(id: string, s: Scene): Promise<Map<string, ArrayBuffer>> {
  const mine = Object.entries(readEdits()).filter(([k, e]) => k.startsWith(`${id}/`) && !e.gone && e.model).map(([k, e]) => [k.slice(id.length + 1), e] as const), files = new Map<string, ArrayBuffer>()
  await Promise.all([...new Set(mine.map(([, e]) => e.model!.id))].map(async (m) => { const b = await modelBytes(m); if (b) files.set(m, b) }))
  // 先换家具，再放加上去的东西
  for (const [object, e] of mine.sort(([, a], [, b]) => Number(a.kind === 'add') - Number(b.kind === 'add'))) {
    if (!files.has(e.model!.id)) continue
    try {
      if (e.kind === 'swap') {
        const it = s.items.find((i) => i.object === object); if (!it || !s.objects[object] || s.objects[object].fixed) continue
        const { def, plan } = reshape(s, object, { parts: [part(e, sizeOf(s, it))], credit: e.model!.credit, rigid: true, doors: e.model!.doors }); s.objects[object] = def
        for (const q of plan) { q.it.at = q.at; q.it.ry = q.ry; delete q.it.front }
      } else {
        if (s.objects[object] || Object.values(s.objects).some((o) => o.word === e.word)) continue
        s.objects[object] = wordDef(e); s.items.push({ object, ...e.item!, pin: true })
      }
    } catch (x) { console.error(`「${object}」的改动没有用上`, x) }
  }
  return files
}
/** 给新单词找个空位：先在正看着的房间里找，没有再找全屋 */
export function spotFor(s: Scene, area: string, e: Omit<Edit, 'at'>): Edit['item'] {
  const word = toId(e.word!); if (!/[a-z]/.test(word)) throw new Error(tr('要写英文单词'))
  if (s.objects[word] || Object.values(s.objects).some((o) => toId(o.word) === word)) throw new Error(tr('这里已经有「{0}」了，点它就能换模型', e.word!))
  const def = wordDef({ ...e, at: 0 }), r = s.rooms?.find((x) => x.id === area), live = s.items.filter((i) => !i.hidden)
  const spot = (r && findSpot({ ...s, items: live.filter((i) => i.room === r.id), room: { ...s.room, zones: r.zones } }, def)) || findSpot({ ...s, items: live }, def); if (!spot) throw new Error(tr('这里没有放得下的空位，换个房间，或者先隐藏几件东西'))
  const at = spot.at, inside = s.rooms?.find((x) => x.zones.some((z) => at[0] >= z[0] && at[0] <= z[2] && at[2] >= z[1] && at[2] <= z[3]))
  return { at, ry: spot.ry ?? 0, ...(inside ? { room: inside.id } : {}) }
}
