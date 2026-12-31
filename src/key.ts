// 一句话对应哪个声音文件，和 server/text.mjs 的 keyOf 算出来一样（scripts/voices.test.mjs 会查）。
// 浏览器自带的 SHA-1 在局域网的 http 地址下用不了，所以自己算。
export const spoken = (text: string) => { const s = text.replace(/\s+/g, ' ').trim(); return s && s[0].toUpperCase() + s.slice(1) + (/[.!?…]$/.test(s) ? '' : '.') }
const left = (x: number, n: number) => x << n | x >>> 32 - n
export function keyOf(text: string) {
  const b = new TextEncoder().encode(spoken(text)), size = (b.length + 9 >> 6) + 1 << 6, d = new DataView(new ArrayBuffer(size)), w = new Int32Array(80)
  b.forEach((v, i) => d.setUint8(i, v)); d.setUint8(b.length, 0x80); d.setUint32(size - 4, b.length * 8)
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0]
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? d.getInt32(at + i * 4) : left(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    let [a, p, q, r, e] = h
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [p & q | ~p & r, 0x5a827999] : i < 40 ? [p ^ q ^ r, 0x6ed9eba1] : i < 60 ? [p & q | p & r | q & r, 0x8f1bbcdc] : [p ^ q ^ r, 0xca62c1d6]
      const t = left(a, 5) + f + e + k + w[i] | 0; e = r; r = q; q = left(p, 30); p = a; a = t
    }
    ;[a, p, q, r, e].forEach((v, i) => { h[i] = h[i] + v | 0 })
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('').slice(0, 16)
}
