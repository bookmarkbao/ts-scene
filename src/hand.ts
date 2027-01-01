// 手里的东西：搭房间时从右边飞到中间给人看清楚，再飞回原来的位置；或者跟着手指、鼠标走。
// 画的是场景里那件东西本身，按场景的镜头算，所以飞到位的那一刻和放好的样子完全重合。不变暗，也不放光。
import * as THREE from 'three'
import type { Thing } from './build'
import { studio } from './spot'

type At = { x: number; y: number }
const IN = 380, OUT = 460, calm = matchMedia('(prefers-reduced-motion: reduce)')
const clamp = (v: number) => Math.max(0, Math.min(1, v)), ease = (k: number) => k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, out3 = (k: number) => 1 - (1 - k) ** 3
const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, -1)

interface Pose { p: THREE.Vector3; q: THREE.Quaternion; s: number }
export class Hand {
  private scene = new THREE.Scene()
  private holder = new THREE.Group()
  private inner = new THREE.Group()
  thing: Thing | null = null
  private c = new THREE.Vector3()
  private front = 0
  private tilt = 0.3
  private radius = 1
  /** fly 自己飞：进来、停一会儿、走；carry 跟着手；go 从现在的样子走掉 */
  private act: { kind: 'fly'; from: At | null; mid: At & { size: number }; hold: number; at: number } | { kind: 'carry'; x: number; y: number; size: number } | { kind: 'go'; from: Pose; to: At | null; at: number; ms: number } | null = null
  private high = 0
  private done: (() => void) | null = null
  constructor() { studio(this.scene); this.holder.add(this.inner); this.scene.add(this.holder) }
  get busy() { return !!this.act }
  get held() { return this.act?.kind === 'carry' }
  /** front 是正面在场景里朝哪（弧度），tilt 是给人看时往前倾多少 */
  take(t: Thing, meshes: readonly THREE.Mesh[], c: THREE.Vector3, front: number, tilt: number) {
    this.finish(); this.inner.clear(); t.group.updateWorldMatrix(true, true); this.thing = t; this.c.copy(c); this.front = front; this.tilt = tilt
    for (const m of meshes) { const o = new THREE.Mesh(m.geometry, m.material); o.matrixAutoUpdate = false; o.matrix.copy(m.matrixWorld); o.frustumCulled = false; this.inner.add(o) }
    this.radius = Math.max(0.005, new THREE.Box3().setFromObject(t.group).getSize(new THREE.Vector3()).length() / 2); this.inner.position.copy(c).multiplyScalar(-1)
  }
  fly(from: At | null, mid: At & { size: number }, hold: number, high: number, done: () => void) { this.high = high; this.done = done; const stay = hold === Infinity; if (calm.matches && !stay) { this.end(); return } this.act = { kind: 'fly', from, mid, hold, at: performance.now() - (calm.matches ? IN : 0) } }
  carry(x: number, y: number, size: number) { this.act = { kind: 'carry', x, y, size } }
  release(to: At | null, high: number, done: () => void, ms = to ? 240 : 260) { this.high = high; this.done = done; if (calm.matches) { this.end(); return } this.act = { kind: 'go', from: this.now(), to, at: performance.now(), ms } }
  /** 马上做完：该放的放下 */
  finish() { if (this.act) this.end() }
  stop() { this.act = null; this.done = null; this.thing = null; this.inner.clear() }
  private end() { const f = this.done; this.stop(); f?.() }
  private now = (): Pose => ({ p: this.holder.position.clone(), q: this.holder.quaternion.clone(), s: this.holder.scale.x })

  /** 返回要不要接着画 */
  render(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, w: number, h: number, now: number) {
    const a = this.act; if (!a) return false
    const z = this.c.clone().project(camera).z, depth = Math.abs(z) < 1 ? z : camera.position.clone().addScaledVector(AHEAD.clone().applyQuaternion(camera.quaternion), 2.5).project(camera).z
    // 屏幕上的一点，放到和原来位置一样远的地方
    const at = (p: At) => new THREE.Vector3(p.x / w * 2 - 1, 1 - p.y / h * 2, depth).unproject(camera), far = (p: THREE.Vector3) => Math.max(0.1, AHEAD.clone().applyQuaternion(camera.quaternion).dot(p.clone().sub(camera.position)))
    const fit = (p: THREE.Vector3, size: number) => size / h * 2 * Math.tan(camera.fov / camera.zoom * Math.PI / 360) * far(p) / (this.radius * 2)
    /** 正面转向镜头，再往后仰，看着像平视 */
    const show = (p: THREE.Vector3) => {
      const v = camera.position.clone().sub(p), up = Math.atan2(v.y, Math.hypot(v.x, v.z))
      return new THREE.Quaternion().setFromAxisAngle(RIGHT.clone().applyQuaternion(camera.quaternion), this.tilt - up).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(v.x, v.z) - this.front - 0.42))
    }
    const put = ({ p, q, s }: Pose) => { this.holder.position.copy(p); this.holder.quaternion.copy(q); this.holder.scale.setScalar(Math.max(0.0001, s)) }
    const mix = (a: Pose, b: Pose, k: number): Pose => ({ p: a.p.clone().lerp(b.p, k), q: a.q.clone().slerp(b.q, k), s: a.s + (b.s - a.s) * k }), still = new THREE.Quaternion()
    const home: Pose = { p: this.c.clone().addScaledVector(UP, this.high), q: still, s: 1 }
    let more = true, over = false
    if (a.kind === 'carry') { const p = at(a); put({ p, q: still, s: fit(p, a.size) }); more = false }
    else if (a.kind === 'go') {
      const k = clamp((now - a.at) / a.ms), p = a.to && at(a.to); put(mix(a.from, p ? { p, q: still, s: fit(p, 20) } : home, ease(k))); over = k >= 1
    } else {
      const t = now - a.at, p = at(a.mid), big: Pose = { p, q: show(p), s: fit(p, a.mid.size) }, start = a.from ? at(a.from) : null
      if (t < IN) put(mix(start ? { p: start, q: big.q, s: fit(start, 34) } : { ...home, p: this.c.clone() }, big, out3(t / IN)))
      else if (a.hold === Infinity) { put(big); more = false }
      else { const k = clamp((t - IN - a.hold) / OUT); put(mix(big, home, ease(k))); over = k >= 1 }
    }
    if (over) { this.end(); return true }
    const auto = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(this.scene, camera); r.autoClear = auto; return more
  }
}
