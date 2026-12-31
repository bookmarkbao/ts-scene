// 物件本身变亮：鼠标指着的亮起来，选中的再缓缓起伏几下。在原来的画面上叠两层，花纹和颜色都还认得出：
// 一层按原来的颜色提亮，一层混进一点暖白，黑的、白的东西也看得出变化。
import * as THREE from 'three'
import type { Thing } from './build'

const BEAT = 1500, BEATS = 4
const calm = matchMedia('(prefers-reduced-motion: reduce)')
interface Lamp { layers: { of: THREE.Mesh; mesh: THREE.Mesh }[]; boost: THREE.MeshBasicMaterial[]; warm: THREE.MeshBasicMaterial[]; now: number }

/** 图片只亮画了东西的地方，透明的边角不算 */
function cutout(m: THREE.MeshBasicMaterial, map: THREE.Texture) {
  m.map = map
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'if (texture2D(map, vMapUv).a < 0.5) discard;') }
  m.customProgramCacheKey = () => 'light-cutout'
}
export class Light {
  readonly group = new THREE.Group()
  private lamps = new Map<Thing, Lamp>()
  private hovered: Thing | null = null
  private picked: Thing | null = null
  private since = 0
  private hinted: Thing | null = null
  hover(t: Thing | null) { if (t === this.hovered) return false; this.hovered = t; return true }
  pick(t: Thing | null) { if (t !== this.picked) this.since = performance.now(); this.picked = t }
  /** 找物件提示：闪得快一点、亮一点 */
  hint(t: Thing | null) { this.hinted = t }
  clear() { for (const t of [...this.lamps.keys()]) this.off(t); this.hovered = this.picked = this.hinted = null }

  private on(t: Thing) {
    const lamp: Lamp = { layers: [], boost: [], warm: [], now: 0 }
    for (const of of t.meshes) {
      const from = (Array.isArray(of.material) ? of.material[0] : of.material) as THREE.MeshStandardMaterial
      const base = { transparent: true, depthWrite: false, toneMapped: false, side: from.side, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }
      const boost = new THREE.MeshBasicMaterial({ ...base, color: 0, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor }), warm = new THREE.MeshBasicMaterial({ ...base, color: '#ffe8b0', opacity: 0 })
      lamp.boost.push(boost); lamp.warm.push(warm)
      for (const m of [boost, warm]) {
        if (from.alphaTest && from.map) cutout(m, from.map)
        const mesh = new THREE.Mesh(of.geometry, m); mesh.matrixAutoUpdate = false; mesh.raycast = () => {}; lamp.layers.push({ of, mesh }); this.group.add(mesh)
      }
    }
    this.lamps.set(t, lamp); return lamp
  }
  private off(t: Thing) { const l = this.lamps.get(t)!; for (const { mesh } of l.layers) this.group.remove(mesh); for (const m of [...l.boost, ...l.warm]) m.dispose(); this.lamps.delete(t) }
  /** 现在该多亮；moving 表示还在起伏，要接着画 */
  private level(t: Thing, now: number): [number, boolean] {
    if (t === this.hinted) return calm.matches ? [1.5, false] : [1.15 + 0.75 * Math.sin(now / 110), true]
    if (t === this.picked) { const at = now - this.since, end = BEAT * BEATS; return calm.matches || at >= end ? [1, false] : [1 - 0.7 * Math.sin(at / BEAT * Math.PI * 2 - Math.PI), true] }
    return [t === this.hovered ? 0.85 : 0, false]
  }
  /** 每帧调一次，返回要不要接着画。起伏几下就停在亮着的样子，不一直占着显卡 */
  update(now: number, dt: number) {
    for (const t of [this.hovered, this.picked, this.hinted]) if (t && !this.lamps.has(t)) this.on(t)
    let again = false
    for (const [t, l] of this.lamps) {
      const [goal, moving] = this.level(t, now); l.now += (goal - l.now) * (1 - Math.exp(-dt * 14)); if (moving) again = true
      if (Math.abs(goal - l.now) < 0.01) l.now = goal; else again = true
      if (!goal && !l.now) { this.off(t); continue }
      for (const m of l.boost) m.color.setRGB(0.3 * l.now, 0.25 * l.now, 0.15 * l.now, THREE.SRGBColorSpace)
      for (const m of l.warm) m.opacity = 0.12 * l.now
      t.group.updateWorldMatrix(true, true)
      for (const { of, mesh } of l.layers) { mesh.visible = t.group.visible && of.visible; mesh.matrix.copy(of.matrixWorld); mesh.matrixWorldNeedsUpdate = true }
    }
    return again
  }
  dispose() { this.clear() }
}
