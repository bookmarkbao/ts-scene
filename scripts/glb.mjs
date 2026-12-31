// 读 .glb：不解出网格，只看清单，算出尺寸、面数，提前发现页面打不开的文件。命令行和页面都用，所以只用 Uint8Array 有的方法。
export class GlbError extends Error {}
const mul = (a, b) => Array.from({ length: 16 }, (_, n) => { const i = n >> 2, j = n & 3; return a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3] })
function local(n) {
  if (n.matrix) return n.matrix
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [p, q, r] = n.translation ?? [0, 0, 0]
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1]
}
export function readGlb(buf) {
  if (buf.length < 20 || String.fromCharCode(...buf.subarray(0, 4)) !== 'glTF') throw new GlbError('这不是 .glb 文件。下载时请选 GLB 格式；.skp、.max、.fbx、.obj 要先转成 .glb')
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); if (view.getUint32(4, true) !== 2) throw new GlbError('这个 .glb 版本太旧，要 glTF 2.0'); const len = view.getUint32(12, true); let j; try { j = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) } catch { throw new GlbError('文件不完整，请重新下载') }
  const need = j.extensionsRequired ?? []; if (need.includes('KHR_draco_mesh_compression')) throw new GlbError('这个文件用了 Draco 压缩，暂时打不开。请下载没压缩的版本，或用 gltf.report 重新导出')
  if (need.includes('KHR_texture_basisu')) throw new GlbError('这个文件的贴图是 KTX2 格式，暂时打不开。请换一个版本')
  if ([...(j.buffers ?? []), ...(j.images ?? [])].some((x) => x.uri && !x.uri.startsWith('data:'))) throw new GlbError('这个文件还依赖别的文件，请下载单个的 .glb')
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], norm = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }; let triangles = 0, steps = 0
  const visit = (i, m, depth) => {
    const n = j.nodes?.[i]; if (!n || depth > 64) return; if (++steps > 50_000) throw new GlbError('这个文件的结构太复杂，打不开'); const w = mul(m, local(n))
    for (const p of j.meshes?.[n.mesh]?.primitives ?? []) {
      const a = j.accessors?.[p.attributes?.POSITION]; if (!a?.min || !a.max) continue; triangles += Math.floor((p.indices === undefined ? a.count : j.accessors[p.indices].count) / 3); const k = a.normalized ? norm[a.componentType] ?? 1 : 1
      for (let c = 0; c < 8; c++) { const v = [0, 1, 2].map((q) => (c >> q & 1 ? a.max[q] : a.min[q]) / k); for (let q = 0; q < 3; q++) { const e = w[q] * v[0] + w[4 + q] * v[1] + w[8 + q] * v[2] + w[12 + q]; min[q] = Math.min(min[q], e); max[q] = Math.max(max[q], e) } }
    }
    for (const c of n.children ?? []) visit(c, w, depth + 1)
  }
  for (const r of j.scenes?.[j.scene ?? 0]?.nodes ?? []) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0)
  // 名字里带 door、lid 的单独部件：合页就是它的原点，看它往哪边伸就知道怎么开
  const kids = new Set((j.nodes ?? []).flatMap((n) => n.children ?? [])), doors = (j.nodes ?? []).flatMap((n, i) => {
    if (!kids.has(i) || n.mesh === undefined || !/door|lid|drawer/i.test(n.name ?? '')) return []; const a = j.accessors[j.meshes[n.mesh].primitives[0].attributes.POSITION], w = a.max.map((v, q) => v - a.min[q]), edge = (v, q) => Math.abs(v) < w[q] * 0.15
    if (/drawer/i.test(n.name)) return [{ part: n.name, slide: [0, 0, +(w[2] * 0.6).toFixed(3)] }]
    const rot = edge(a.max[0], 0) ? [0, 108, 0] : edge(a.min[0], 0) ? [0, -108, 0] : edge(a.min[1], 1) ? [82, 0, 0] : edge(a.max[1], 1) ? [-82, 0, 0] : null; return rot ? [{ part: n.name, rot }] : []
  })
  const size = max.map((v, i) => v - min[i]); if (!triangles || !size.every(Number.isFinite) || Math.max(...size) <= 0) throw new GlbError('文件里没有模型')
  return { size, triangles, bytes: buf.length, doors, nodes: (j.nodes ?? []).map((n) => n.name).filter(Boolean) }
}
/** 等比缩放放进目标尺寸；长边方向不一致时先转 90° */
export function fit(size, target) {
  const wide = (a, b) => a > b * 1.15, turn = (wide(size[0], size[2]) && wide(target[2], target[0])) || (wide(size[2], size[0]) && wide(target[0], target[2])) ? 90 : 0, s = turn ? [size[2], size[1], size[0]] : size
  const k = Math.min(...s.map((v, i) => (v > 0 ? target[i] / v : Infinity))); return { turn, size: s.map((v) => Math.max(0.001, v * k)) }
}
