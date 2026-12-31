// 拆开 .pack，格式见 server/bin.mjs。
import { tr } from '../i18n.ts'
import type { Vec3, Move } from '../types'

/** 一个 3D 模型。id 是「包/名字」，自己导入的是「mine/编号」 */
export interface Model { id: string; name: string; credit: string; triangles: number; bytes: number; size: Vec3; doors?: Move[]; at?: number }
export interface Info { kind: 'model' | 'voice' | 'ear' | 'mouth' | 'mine' | 'scene'; id?: string; zh?: string; name?: string; author?: string; voice?: string; v?: string; count?: number; models?: Model[]; model?: Model }

export async function unpack(data: Uint8Array): Promise<{ info: Info; files: [string, ArrayBuffer][] }> {
  const bad = () => new Error(tr('没有下载完整，请再试一次'))
  // 浏览器自带的解压 iPadOS 16.4 才有，用 three 带的
  const b = data[0] === 0x1f && data[1] === 0x8b ? (await import('three/addons/libs/fflate.module.js')).gunzipSync(data) : data
  if (b.length < 8 || String.fromCharCode(...b.subarray(0, 4)) !== 'TSP1') throw bad()
  const from = 8 + new DataView(b.buffer, b.byteOffset).getUint32(4, true); if (from > b.length) throw bad()
  const { files, ...info } = JSON.parse(new TextDecoder().decode(b.subarray(8, from))) as Info & { files: Record<string, [number, number]> }
  return { info, files: Object.entries(files).map(([name, [at, n]]) => { if (from + at + n > b.length) throw bad(); return [name, b.slice(from + at, from + at + n).buffer as ArrayBuffer] }) }
}
/** 自己导入的模型打成包，传给后台存一份 */
export function pack(info: Info, files: [string, ArrayBuffer][]): Blob {
  let at = 0; const list: Record<string, [number, number]> = {}; for (const [name, f] of files) { list[name] = [at, f.byteLength]; at += f.byteLength }
  const head = new TextEncoder().encode(JSON.stringify({ ...info, files: list })), size = new Uint8Array(8); size.set([0x54, 0x53, 0x50, 0x31]); new DataView(size.buffer).setUint32(4, head.length, true)
  return new Blob([size, head, ...files.map(([, f]) => f)])
}
