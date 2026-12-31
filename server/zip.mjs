// 读写 zip。配音包和场景包就是普通 zip：解压出来能直接听、直接看，改完重新压缩也能导入。
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

/** small：压一压，场景里的文字和模型能小一半；mp3 压不动，不用 */
export function zip(files, small = false) {
  const parts = [], dir = []; let at = 0
  for (const [name, full] of files) {
    const tight = small && !/\.(mp3|jpe?g|png|webp)$/i.test(name) ? deflateRawSync(full) : null, packed = !!tight && tight.length < full.length, data = packed ? tight : full
    const n = Buffer.from(name), crc = crc32(full), h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(packed ? 8 : 0, 8); h.writeUInt32LE(0x21 << 16, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(full.length, 22); h.writeUInt16LE(n.length, 26)
    // 3 是 Unix：不标的话，有的解压工具会把中文文件名按老编码转坏
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(3 << 8 | 20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(at, 42)
    parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, d, end])
}
/** 返回 名字 → 取内容的函数；用到才解压 */
export function unzip(buf, limit = 10_000_000) {
  const bad = () => new Error('这个文件打不开，可能不是导出的包，或者没下载完整')
  let end = buf.length - 22; const stop = Math.max(0, end - 65536); while (end >= stop && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < stop || end < 0) throw bad()
  const out = new Map(); let at = buf.readUInt32LE(end + 16)
  try {
    for (let k = buf.readUInt16LE(end + 10); k; k--) {
      if (buf.readUInt32LE(at) !== 0x02014b50) throw bad()
      const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), crc = buf.readUInt32LE(at + 16), full = buf.readUInt32LE(at + 24), n = buf.readUInt16LE(at + 28), start = buf.readUInt32LE(at + 42), name = buf.toString('utf8', at + 46, at + 46 + n).normalize('NFC')
      out.set(name, () => {
        if (full > limit || (method !== 0 && method !== 8)) throw bad()
        const from = start + 30 + buf.readUInt16LE(start + 26) + buf.readUInt16LE(start + 28), raw = buf.subarray(from, from + size)
        let d; try { d = method ? inflateRawSync(raw, { maxOutputLength: limit }) : raw } catch { throw bad() }
        if (crc32(d) !== crc) throw bad()
        return d
      })
      at += 46 + n + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
    }
  } catch (e) { throw e instanceof RangeError ? bad() : e }
  return out
}
