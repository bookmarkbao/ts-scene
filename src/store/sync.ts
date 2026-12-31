// 和后台对一遍：改动两边合起来，每一条都是后改的算数；自己导入的模型，两边都留一份。没有后台（在线体验版）或没有网时什么也不做。
import { tr } from '../i18n.ts'
import { SERVER } from '../speak'
import { download, file, installed, markSent, saveMine, uninstall } from './device'
import { readEdits, writeEdits, type Edits } from './edits'
import { pack, unpack, type Model } from './unpack'

const get = async <T>(url: string, init?: RequestInit): Promise<T> => { const r = await fetch(url, init), v = await r.json(); if (!r.ok) throw Object.assign(new Error(v?.error || tr('没有成功')), { status: r.status }); return v }

/** 返回这台设备上的改动有没有变 */
export async function syncEdits(): Promise<boolean> {
  if (!SERVER) return false
  try {
    const mine = readEdits(), { edits } = await get<{ edits: Edits }>('api/models/edits', { method: 'POST', body: JSON.stringify({ edits: mine }) })
    // 等回复的时候可能又改了，这边更新的留着
    const now = readEdits(), next: Edits = { ...now }; let changed = false
    for (const [k, e] of Object.entries(edits)) if (!(now[k]?.at >= e.at)) { next[k] = e; changed = true }
    if (changed) writeEdits(next); return changed
  } catch { return false }
}
let running: Promise<boolean> | null = null
/** 自己导入的模型：这边没有的拿过来，后台没有的传上去。返回有没有变 */
export function syncMine(): Promise<boolean> {
  if (!SERVER) return Promise.resolve(false)
  return running ??= (async () => {
    let changed = false
    try {
      const { mine, gone } = await get<{ mine: Model[]; gone: string[] }>('api/models'), here = (await installed()).filter((p) => p.kind === 'mine')
      for (const p of here) {
        if (gone.includes(p.id)) { await uninstall(p); changed = true } else if (!mine.some((m) => m.id === p.key)) await send(p.id).then(() => { changed = true }, (e) => console.error('没有传上去', e)); else if (!p.sent) { await markSent(p); changed = true }
      }
      for (const m of mine) if (!here.some((p) => p.key === m.id)) { const { files } = await unpack(await download(`api/models/${m.id}`)), f = new Map(files); await saveMine(m, f.get('model.glb')!, f.get('thumb.png') ?? null, true); changed = true }
    } catch { /* 没有网，下次再对 */ }
    return changed
  })().finally(() => { running = null })
}
export async function send(id: string) {
  const p = (await installed()).find((x) => x.key === `mine/${id}`), glb = await file(`m:mine/${id}.glb`), thumb = await file(`m:mine/${id}.png`); if (!p || !glb) return
  await get(`api/models/mine/${id}`, { method: 'PUT', body: pack({ kind: 'mine', model: p.models![0] }, [['model.glb', glb], ...(thumb ? [['thumb.png', thumb] as [string, ArrayBuffer]] : [])]) }); await markSent(p)
}
/** 全家共用的，删掉就都没了；没有网时只能删这边的，会再同步回来，所以先让后台删 */
export async function removeMine(id: string) { const p = (await installed()).find((x) => x.key === `mine/${id}`); if (!p) return; if (SERVER && p.sent) await get(`api/models/mine/${id}`, { method: 'DELETE' }).catch((e) => { throw e.status ? e : new Error(tr('要连上网才能删，不然会再同步回来')) }); await uninstall(p) }
