// 场景包在浏览器里的两头：拆开装到这台设备上；把正在用的场景（带着自己的改动）重新打包，分享出去。
import { listLines } from '../../scripts/lines.mjs'
import { toId } from '../../scripts/place.mjs'
import { assemble, describe, openPack, photo, type About, type From, type Opened } from '../../scripts/share.mjs'
import { HERE, rawScene } from '../content'
import { tr } from '../i18n.ts'
import type { ObjectDef } from '../types'
import { installed, saveScene, uninstall, type Installed } from '../store/device'
import { readEdits, writeEdits } from '../store/edits'
import { crc32, unzip, zip } from './zip'

/** 拆开并查过，不对就说清楚哪里不对 */
export function openZip(b: Uint8Array): Opened { const files = unzip(b); return openPack([...files.keys()], (n) => files.get(n)?.() ?? null) }

/** 装上，返回编号。同一个仓库的同一个场景、同一个文件，再装就是换成新的 */
export async function install(o: Opened, data: Uint8Array, from?: { src: string; of: string; v: string }): Promise<string> {
  const v = from?.v || crc32(data).toString(16), old = (await installed()).find((p) => p.kind === 'scene' && (from ? p.scene?.src === from.src && p.scene.of === from.of : !p.scene?.src && p.v === v))
  const id = old?.id ?? `${HERE}${toId(o.scene.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).slice(0, 30) || 'scene'}-${[...crypto.getRandomValues(new Uint8Array(3))].map((x) => x.toString(16).padStart(2, '0')).join('')}`
  const { scene, bin } = assemble({ ...o.scene, objects: o.objects }, o.missions, (k) => o.files.get(`objects/${k}.bin`)!), about = describe(o)
  await saveScene({ id, name: o.scene.zh, note: o.author, v, count: about.words.length, keys: [...(o.voice?.clips.keys() ?? [])], scene: { card: { ...about, id, shots: o.shots.map((_, k) => `shots/${k + 1}`), bytes: data.length, v, at: Date.now() }, ...(from ? { src: from.src, of: from.of } : {}) } },
    [['json', JSON.stringify(scene)], ...(bin ? [['bin', bin] as [string, Uint8Array]] : []), ...[...o.files].filter(([f]) => !f.endsWith('.bin')), ...o.shots.map((b, k) => [`shots/${k + 1}`, b] as [string, Uint8Array]), ...[...(o.voice?.clips ?? [])].map(([k, b]) => [`voice/${k}`, b] as [string, Uint8Array])]); return id
}
/** 连同在它上面做的改动一起删 */
export async function remove(p: Installed) {
  await uninstall(p); const all = readEdits(), mine = Object.keys(all).filter((k) => k.startsWith(`${p.id}/`)); if (!mine.length) return
  for (const k of mine) all[k] = { gone: true, at: Math.max(Date.now(), all[k].at + 1) }; writeEdits(all)
}

export interface Draft { id: string; v?: string; title: string; zh: string; about: About; author: string; from: From | null; shots: Blob[]; /** 要带上的配音：给句子的编号，返回声音 */ voice?: (keys: Set<string>) => Promise<{ name: string; clips: Map<string, Uint8Array> } | null> }
/** 打成场景包。换过的模型、加的单词都放进去，对方不用另外下载 */
export async function make(d: Draft): Promise<Uint8Array<ArrayBuffer>> {
  const { scene, own, bin, get } = await rawScene(d.id, d.v), { objects, missions = [], hidden: _h, created: _c, old: _o, ...rest } = scene, files = new Map<string, Uint8Array | string>(), put = (n: string, v: unknown) => files.set(n, typeof v === 'string' || v instanceof Uint8Array ? v : JSON.stringify(v, null, 1))
  Object.assign(rest, { title: d.title, zh: d.zh }); rest.items = rest.items.map(({ front: _, ...i }) => i)
  for (const id of new Set(rest.items.map((i) => i.object))) {
    const o = objects[id]; if (!o) continue; const next: ObjectDef = { ...o, parts: o.parts.map((p) => p.src?.startsWith('lib:') ? { ...p, src: `models/own-${p.src.slice(4).replace(/[^a-z0-9]+/gi, '-')}.glb` } : p) }
    if (o.mesh) { const { at = 0, ...m } = o.mesh; next.mesh = m; put(`objects/${id}.bin`, new Uint8Array(bin!, at, m.v * 13 + m.i * 2)) }
    for (const [k, p] of o.parts.entries()) { const src = next.parts[k].src; if (p.src && src && !files.has(src)) put(src, new Uint8Array(p.src.startsWith('lib:') ? own.get(p.src.slice(4))! : await get(p.src))) }
    put(`objects/${id}.json`, next)
  }
  put('scene.json', rest); if (missions.length) put('missions.json', missions)
  const shots = await Promise.all(d.shots.map(async (b) => new Uint8Array(await b.arrayBuffer()))); shots.forEach((b, k) => { const ext = photo(b); if (!ext) throw new Error(tr('第 {0} 张图用不了，请换成 jpg 或 png', k + 1)); put(`shots/${k + 1}.${ext}`, b) })
  if (d.voice) {
    const lines = listLines([[d.id, { ...scene, title: d.title, zh: d.zh }]]).lines, v = await d.voice(new Set(lines.map((l) => l.key)))
    if (v?.clips.size) { const list = lines.filter((l) => v.clips.has(l.key)); for (const l of list) put(`voice/${l.key}.mp3`, v.clips.get(l.key)!); put('voice/voice.json', { format: 'ts-scene-voice', version: 1, name: v.name, lines: list.map((l) => ({ text: l.en, file: `${l.key}.mp3` })) }) }
  }
  put('pack.json', { format: 'ts-scene', version: 1, title: d.title, zh: d.zh, about: d.about, author: d.author, from: d.from, shots: shots.length })
  const data = zip([...files]); openZip(data); return data
}
