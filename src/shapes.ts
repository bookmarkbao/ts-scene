// 做细节用的形状：轮廓拉伸、截面放样、粗细可变的管子、弯曲的贴图。
import * as THREE from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Part, Vec3 } from './types'

const mesh = (pos: number[], idx: number[], crease: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return toCreasedNormals(g, crease) }

/** 轮廓点 → 光滑曲线。点的第三个数写 1 表示这里是尖角 */
function outline(pts: number[][], smooth?: boolean): THREE.Vector2[] {
  const v = (p: number[]) => new THREE.Vector3(p[0], p[1], 0), flat = (l: THREE.Vector3[]) => l.map((p) => new THREE.Vector2(p.x, p.y))
  if (!smooth) return pts.map((p) => new THREE.Vector2(p[0], p[1]))
  const first = pts.findIndex((p) => p[2]); if (first < 0) return flat(new THREE.CatmullRomCurve3(pts.map(v), true).getPoints(pts.length * 6)).slice(0, -1)
  const ring = [...pts.slice(first), ...pts.slice(0, first), pts[first]], out: THREE.Vector2[] = []; let run = [ring[0]]
  for (const p of ring.slice(1)) { run.push(p); if (!p[2]) continue; out.push(...flat(run.length > 2 ? new THREE.CatmullRomCurve3(run.map(v)).getPoints((run.length - 1) * 6) : run.map(v)).slice(0, -1)); run = [p] }
  return out
}
/** 正面轮廓加厚度，边缘可以倒圆：带提手的瓶子、衣服、吹风机、支架 */
export function extrude(p: Part): THREE.BufferGeometry {
  const d = p.depth ?? 0.02, b = Math.min(p.bevel ?? 0, d / 2 - 1e-4), shape = new THREE.Shape(outline(p.outline!, p.smooth)); for (const h of p.holes ?? []) shape.holes.push(new THREE.Path(outline(h, p.smooth)))
  const g = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 12 }).translate(0, 0, b - d / 2)
  g.deleteAttribute('uv'); return toCreasedNormals(g, 0.75)
}
/** 一圈圈截面从下往上连起来：浴缸、马桶、沙发、坐垫。圈 = [高度, 宽, 深, 偏 x, 偏 z, 圆度]，圆度 1 是椭圆，0.2 接近方形 */
export function loft(p: Part): THREE.BufferGeometry {
  let rings = p.rings!.map((r) => [r[0], r[1], r[2], r[3] ?? 0, r[4] ?? 0, r[5] ?? 1])
  if (p.smooth && rings.length > 2) { const src = rings, n = (src.length - 1) * 5, at = (i: number) => src[Math.max(0, Math.min(src.length - 1, i))]; rings = Array.from({ length: n + 1 }, (_, k) => { const t = k / 5, i = Math.min(src.length - 2, Math.floor(t)), f = t - i, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; return b.map((_, q) => { const v = 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f); return q === 1 || q === 2 ? Math.max(0, v) : q === 5 ? Math.max(0.1, Math.min(1, v)) : q === 0 ? Math.max(Math.min(b[0], c[0]), Math.min(Math.max(b[0], c[0]), v)) : v }) }) }
  const open = !!p.open; if (p.wall) { const w = p.wall, y0 = rings[0][0]; rings = [...rings, ...[...rings].reverse().filter((r) => r[0] >= y0 + w).map(([y, a, b, x, z, e]) => [y, Math.max(0, a - 2 * w), Math.max(0, b - 2 * w), x, z, e])] }
  const S = 40, pos: number[] = [], idx: number[] = [], pow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e
  for (const [y, w, d, x, z, e] of rings) for (let j = 0; j < S; j++) { const a = j / S * Math.PI * 2; pos.push(x + pow(Math.cos(a), e) * w / 2, y, z + pow(Math.sin(a), e) * d / 2) }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S; idx.push(a, a + S, b + S, a, b + S, b) }
  const cap = (i: number, up: boolean) => { const [y, , , x, z] = rings[i], c = pos.length / 3; pos.push(x, y, z); for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S; idx.push(c, up ? b : a, up ? a : b) } }
  if (!open) { cap(0, false); cap(rings.length - 1, true) }
  return mesh(pos, idx, p.smooth ? 1.1 : 0.6)
}
/** 管子：thick 可以写一串数，从头到尾变粗细；两头自动是圆的 */
export function tube(p: Part): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(p.points!.map((v) => new THREE.Vector3(...v)), !!p.closed), th = Array.isArray(p.thick) ? p.thick : [p.thick ?? 0.01], N = Math.max(12, p.points!.length * 8), R = 12
  const { normals, binormals } = curve.computeFrenetFrames(N, !!p.closed), pos: number[] = [], idx: number[] = [], rad = (u: number) => { const t = u * (th.length - 1), i = Math.min(th.length - 1, Math.floor(t)); return (th[i] + ((th[i + 1] ?? th[i]) - th[i]) * (t - i)) / 2 }; let rows = 0
  const row = (c: THREE.Vector3, i: number, r: number) => { rows++; for (let j = 0; j < R; j++) { const a = j / R * Math.PI * 2, s = Math.sin(a) * r, q = -Math.cos(a) * r; pos.push(c.x + q * normals[i].x + s * binormals[i].x, c.y + q * normals[i].y + s * binormals[i].y, c.z + q * normals[i].z + s * binormals[i].z) } }
  const end = (u: number, i: number, dir: number, order: number[]) => { const c = curve.getPointAt(u), t = curve.getTangentAt(u), r = rad(u); for (const k of order) row(c.clone().addScaledVector(t, dir * Math.sin(k) * r), i, Math.max(1e-5, Math.cos(k) * r)) }
  if (!p.closed) end(0, 0, -1, [Math.PI / 2, 1, 0.5]); for (let i = 0; i <= N; i++) row(curve.getPointAt(i / N), i, rad(i / N)); if (!p.closed) end(1, N, 1, [0.5, 1, Math.PI / 2])
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R; idx.push(a, a + R, b + R, a, b + R, b) }
  return mesh(pos, idx, 1.2)
}
/** 旋转体；smooth 把轮廓变光滑 */
export function lathe(p: Part): THREE.BufferGeometry { const v = p.profile!.map(([x, y]) => new THREE.Vector2(x, y)); return new THREE.LatheGeometry(p.smooth ? new THREE.SplineCurve(v).getPoints(v.length * 5).map((q) => (q.x = Math.max(0, q.x), q)) : v, p.seg ?? 36) }
/** 贴图；bend 是弯曲半径，贴在圆瓶子上用 */
export function picture(w: number, h: number, bend?: number): THREE.BufferGeometry { if (!bend) return new THREE.PlaneGeometry(w, h); const g = new THREE.PlaneGeometry(w, h, 20, 1), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i) / bend; a.setXYZ(i, Math.sin(x) * bend, a.getY(i), Math.cos(x) * bend - bend) } g.computeVertexNormals(); return g }

/** 镜像和重复：一个部件变成几份，每份给出翻转、绕竖轴的转角和位移 */
export function copies(p: Part): { flip: Vec3; turn: number; shift: Vec3 }[] {
  const { n = 1, step = [0, 0, 0], turn = 0 } = p.repeat ?? {}, out = []
  for (let i = 0; i < n; i++) for (const f of p.mirror ? [1, -1] : [1]) out.push({ flip: [p.mirror === 'x' ? f : 1, 1, p.mirror === 'z' ? f : 1] as Vec3, turn: turn * i, shift: step.map((v) => v * i) as Vec3 })
  return out
}
