// 下载到设备上的包（.pack）：3D 模型包和语音包都用这一种。一个文件装下全部，手机一次下完，有进度，存进本地后按名字取。
//   'TSP1' · 清单长度（4 字节，小端）· 清单 JSON，files 是 名字 → [从哪开始, 多长] · 所有文件接在一起
// 模型能压到三分之一，整个再 gzip 一次；mp3 压不动，不压。拆包在 src/store/unpack.ts。
import { gunzipSync, gzipSync } from 'node:zlib'

export function join(info, files, small = false) {
  let at = 0; const list = {}; for (const [name, b] of files) { list[name] = [at, b.length]; at += b.length }
  const head = Buffer.from(JSON.stringify({ ...info, files: list })), size = Buffer.alloc(8); size.write('TSP1', 'latin1'); size.writeUInt32LE(head.length, 4)
  const all = Buffer.concat([size, head, ...files.map(([, b]) => b)]); return small ? gzipSync(all, { level: 9 }) : all
}
export function split(buf, limit = 200_000_000) {
  const b = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf, { maxOutputLength: limit }) : buf, bad = () => new Error('这个包打不开，可能没下载完整')
  if (b.length < 8 || b.toString('latin1', 0, 4) !== 'TSP1') throw bad(); const from = 8 + b.readUInt32LE(4); let info; try { info = JSON.parse(b.toString('utf8', 8, from)) } catch { throw bad() }
  const { files, ...rest } = info ?? {}, get = (name) => { const f = files && Object.hasOwn(files, name) && files[name]; if (!f) return null; const [at, n] = f; if (!(Number.isInteger(at) && Number.isInteger(n) && at >= 0 && n >= 0) || from + at + n > b.length) throw bad(); return b.subarray(from + at, from + at + n) }
  return { info: rest, names: Object.keys(files ?? {}), get }
}
