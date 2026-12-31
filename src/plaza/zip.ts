// 在浏览器里读写 zip。规矩和 server/zip.mjs 一样：文件名一律按 UTF-8，每个文件核对大小和校验码。
import { inflateSync, zipSync } from 'three/addons/libs/fflate.module.js'
import { tr } from '../i18n.ts'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n })
export function crc32(b: Uint8Array) { let c = -1; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ c >>> 8; return (c ^ -1) >>> 0 }
const LIMIT = 60_000_000
/** 返回 名字 → 取内容的函数；用到才解压 */
export function unzip(b: Uint8Array): Map<string, () => Uint8Array> {
  const bad = () => new Error(tr('这个文件打不开，可能不是场景包，或者没下载完整')), d = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map<string, () => Uint8Array>()
  let end = b.length - 22; const stop = Math.max(0, end - 65536); while (end >= stop && end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--; if (end < stop || end < 0) throw bad()
  try {
    let at = d.getUint32(end + 16, true)
    for (let k = d.getUint16(end + 10, true); k; k--) {
      if (d.getUint32(at, true) !== 0x02014b50) throw bad()
      const method = d.getUint16(at + 10, true), crc = d.getUint32(at + 16, true), size = d.getUint32(at + 20, true), full = d.getUint32(at + 24, true), n = d.getUint16(at + 28, true), start = d.getUint32(at + 42, true)
      out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + n)).normalize('NFC'), () => {
        if (full > LIMIT || (method !== 0 && method !== 8)) throw bad()
        try {
          const from = start + 30 + d.getUint16(start + 26, true) + d.getUint16(start + 28, true), raw = b.subarray(from, from + size), v = method ? inflateSync(raw, { out: new Uint8Array(full) }) : raw
          if (v.length !== full || crc32(v) !== crc) throw bad(); return v
        } catch { throw bad() }
      })
      at += 46 + n + d.getUint16(at + 30, true) + d.getUint16(at + 32, true)
    }
  } catch { throw bad() }
  return out
}
/** 声音和照片压不动，原样放 */
export const zip = (files: [string, Uint8Array | string][]) => zipSync(Object.fromEntries(files.map(([n, v]) => [n, [typeof v === 'string' ? new TextEncoder().encode(v) : v, { level: /\.(mp3|jpe?g|png|webp)$/i.test(n) ? 0 : 6 }]] as const))) as Uint8Array<ArrayBuffer>
