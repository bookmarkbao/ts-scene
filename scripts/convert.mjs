// 把 .gltf（带外部文件）、.glb（带外部贴图）、.obj + .mtl 统一成单个 .glb
import fs from 'node:fs'
import path from 'node:path'

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }
export function writeGlb(j, bin) {
  let s = JSON.stringify(j); while (Buffer.byteLength(s) % 4) s += ' '; const t = Buffer.from(s), pad = (4 - bin.length % 4) % 4, b = Buffer.concat([bin, Buffer.alloc(pad)]), h = Buffer.alloc(20), c = Buffer.alloc(8)
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + b.length, 8); h.writeUInt32LE(t.length, 12); h.write('JSON', 16); c.writeUInt32LE(b.length, 0); c.write('BIN\0', 4); return Buffer.concat([h, t, c, b])
}
/** 只读模型自己目录下的文件，不跟着路径跑出去 */
function near(dir, uri, root) { const f = path.resolve(dir, decodeURIComponent(uri)); if (!f.startsWith(path.resolve(root) + path.sep)) throw new Error(`引用了目录外的文件 ${uri}`); return fs.readFileSync(f) }
export function gltfToGlb(file, root = path.dirname(file)) {
  const raw = fs.readFileSync(file), dir = path.dirname(file); let j, own = null
  if (raw.toString('latin1', 0, 4) === 'glTF') { const n = raw.readUInt32LE(12); j = JSON.parse(raw.toString('utf8', 20, 20 + n)); if (raw.length > 20 + n + 8) own = raw.subarray(28 + n, 28 + n + raw.readUInt32LE(20 + n)) } else j = JSON.parse(raw.toString('utf8'))
  const out = [], starts = []; let at = 0; const push = (b) => { const s = at; out.push(b); at += b.length; const p = (4 - at % 4) % 4; if (p) { out.push(Buffer.alloc(p)); at += p } return s }, data = (uri) => uri.startsWith('data:') ? Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64') : near(dir, uri, root)
  for (const b of j.buffers ?? []) starts.push(push(b.uri ? data(b.uri) : own)); for (const v of j.bufferViews ?? []) { v.byteOffset = (v.byteOffset ?? 0) + starts[v.buffer]; v.buffer = 0 }
  for (const i of j.images ?? []) if (i.uri) { const b = data(i.uri), type = i.uri.startsWith('data:') ? i.uri.slice(5, i.uri.indexOf(';')) : MIME[path.extname(i.uri).toLowerCase()]; (j.bufferViews ??= []).push({ buffer: 0, byteOffset: push(b), byteLength: b.length }); delete i.uri; i.bufferView = j.bufferViews.length - 1; i.mimeType = type }
  delete j.animations; j.buffers = [{ byteLength: at }]; return writeGlb(j, Buffer.concat(out))
}
export function objToGlb(file, { linear = false, gain = 1 } = {}) {
  const dir = path.dirname(file), V = [], N = [], groups = new Map(), mats = {}; let cur = 'default'
  const mtl = file.replace(/\.obj$/i, '.mtl'); if (fs.existsSync(mtl)) { let m; for (const l of fs.readFileSync(mtl, 'utf8').split(/\r?\n/)) { const [k, ...v] = l.trim().split(/\s+/); if (k === 'newmtl') m = mats[v.join(' ')] = { kd: [0.8, 0.8, 0.8], d: 1 }; else if (m && k === 'Kd') m.kd = v.map(Number); else if (m && k === 'd') m.d = +v[0] } } void dir
  for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [k, ...v] = l.trim().split(/\s+/); if (k === 'v') V.push(v.slice(0, 3).map(Number)); else if (k === 'vn') N.push(v.map(Number)); else if (k === 'usemtl') cur = v.join(' ')
    else if (k === 'f') { const g = groups.get(cur) ?? groups.set(cur, []).get(cur), p = v.map((s) => { const [a, , c] = s.split('/').map((x) => x ? +x : 0); return [a < 0 ? V.length + a : a - 1, c ? (c < 0 ? N.length + c : c - 1) : -1] }); for (let i = 1; i < p.length - 1; i++) g.push(p[0], p[i], p[i + 1]) }
  }
  const j = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [] }], materials: [], accessors: [], bufferViews: [], buffers: [] }, bufs = []; let at = 0
  const view = (arr) => { const b = Buffer.from(arr.buffer); j.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }); bufs.push(b); at += b.length; const p = (4 - at % 4) % 4; if (p) { bufs.push(Buffer.alloc(p)); at += p } return j.bufferViews.length - 1 }
  for (const [name, f] of groups) {
    if (!f.length) continue; const pos = [], nor = [], idx = [], seen = new Map()
    for (let i = 0; i < f.length; i += 3) { const [a, b, c] = [f[i], f[i + 1], f[i + 2]].map((q) => V[q[0]]), u = b.map((x, q) => x - a[q]), w = c.map((x, q) => x - a[q]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1; for (const [vi, ni] of [f[i], f[i + 1], f[i + 2]]) { const m = ni >= 0 ? N[ni] : n.map((x) => x / l), key = ni >= 0 ? `${vi}/${ni}` : `${vi}/${i}`; let e = seen.get(key); if (e === undefined) { e = pos.length / 3; seen.set(key, e); pos.push(...V[vi]); nor.push(...m) } idx.push(e) } }
    const min = [0, 1, 2].map((q) => pos.reduce((m, v, i) => i % 3 === q ? Math.min(m, v) : m, Infinity)), max = [0, 1, 2].map((q) => pos.reduce((m, v, i) => i % 3 === q ? Math.max(m, v) : m, -Infinity)), big = pos.length / 3 > 65535
    const k = j.accessors.length; j.accessors.push({ bufferView: view(new Float32Array(pos)), componentType: 5126, count: pos.length / 3, type: 'VEC3', min: min.map(Math.fround), max: max.map(Math.fround) }, { bufferView: view(new Float32Array(nor)), componentType: 5126, count: nor.length / 3, type: 'VEC3' }, { bufferView: view(big ? new Uint32Array(idx) : new Uint16Array(idx)), componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' })
    // glTF 的颜色要线性的；有的 .mtl 是 sRGB，从 Blender 出来的本来就是线性
    const m = mats[name] ?? { kd: [0.8, 0.8, 0.8], d: 1 }; j.materials.push({ name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...m.kd.map((x) => Math.min(1, (linear ? x : x ** 2.2) * gain)), m.d], metallicFactor: 0, roughnessFactor: 0.8 }, ...(m.d < 1 ? { alphaMode: 'BLEND' } : {}) }); j.meshes[0].primitives.push({ attributes: { POSITION: k, NORMAL: k + 1 }, indices: k + 2, material: j.materials.length - 1 })
  }
  j.buffers = [{ byteLength: at }]; return writeGlb(j, Buffer.concat(bufs))
}
