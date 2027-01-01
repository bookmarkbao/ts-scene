// 单词跳出来：把场景里的一件东西单独再画一份，从它原来的位置飞到屏幕中间转一圈，背后放光，再飞回去。
// 只在这两秒里画，用场景自己的渲染器，原来的东西不动。文字、礼花在 cheer.ts。
import * as THREE from 'three'

export interface Shot { /** 从屏幕哪里来、到哪里去，相对画布的像素 */ from: { x: number; y: number }; to?: { x: number; y: number; size: number }; /** 停多久再走，毫秒 */ hold?: number; color?: string }
const IN = 560, OUT = 380, FAR = 10, FOV = 28
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const clamp = (v: number) => Math.max(0, Math.min(1, v)), out3 = (k: number) => 1 - Math.pow(1 - k, 3), back = (k: number) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2)

/** 单独画的东西用的灯。和场景里的一样多、也带影子，材质就不用重新编译，第一次弹出来不会卡 */
export function studio(scene: THREE.Scene) {
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2); sun.position.set(2.5, 5, 6); sun.castShadow = true; sun.shadow.mapSize.set(16, 16); sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true
  scene.add(new THREE.HemisphereLight('#ffffff', '#e6d8c6', 2.3), sun)
}

export class Spot {
  private scene = new THREE.Scene()
  /** 光单独画，先画：放在一起的话，透明的总排在最后，会盖住东西 */
  private back = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40)
  /** 位置和大小在 hold 上，转动在 turn 上 */
  private hold = new THREE.Group()
  private turn = new THREE.Group()
  private glow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private run: { shot: Shot; at: number; end: number } | null = null
  constructor() {
    this.camera.position.z = FAR; this.turn.rotation.order = 'XYZ'; this.hold.add(this.turn); this.scene.add(this.hold)
    studio(this.scene)
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 }, t: { value: 0 }, ring: { value: 0 }, wide: { value: 1 }, mid: { value: new THREE.Vector2(0.5, 0.5) }, tint: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: `uniform float k, t, ring, wide; uniform vec2 mid; uniform vec3 tint; varying vec2 at;
        void main() {
          vec2 p = (at - mid) * vec2(wide, 1.0); float r = length(p), a = atan(p.y, p.x);
          float rays = smoothstep(0.1, 0.5, sin(a * 11.0 + t * 0.5)) * 0.34 + smoothstep(0.3, 0.8, sin(a * 7.0 - t * 0.34)) * 0.2;
          float light = exp(-r * 4.6) * 0.95 + rays * exp(-r * 2.3);
          float w = ring * 0.95, burst = (1.0 - ring) * smoothstep(0.05, 0.0, abs(r - w));
          vec3 c = mix(vec3(0.13, 0.085, 0.06), tint, clamp(light, 0.0, 1.0)); c = mix(c, vec3(1.0, 0.95, 0.82), clamp(exp(-r * 9.0) * 0.5 + burst * 0.85, 0.0, 1.0));
          gl_FragColor = vec4(c, k * clamp(0.74 + light * 0.3 + burst, 0.0, 0.96));
        }`,
    }))
    this.glow.frustumCulled = false; this.back.add(this.glow)
  }
  get busy() { return !!this.run }
  /** 装上一件东西：缩成一样大、放到正中间。yaw 是正面朝哪，tilt 是往前倾多少 */
  private fill(meshes: THREE.Mesh[], group: THREE.Object3D, yaw: number, tilt: number) {
    this.turn.clear(); this.turn.rotation.set(0, 0, 0); group.updateWorldMatrix(true, true)
    const inner = new THREE.Group(), home = group.matrixWorld.clone().invert()
    for (const m of meshes) { const o = new THREE.Mesh(m.geometry, m.material); o.matrixAutoUpdate = false; o.matrix.multiplyMatrices(home, m.matrixWorld); o.frustumCulled = false; inner.add(o) }
    inner.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(inner), c = box.getCenter(new THREE.Vector3()), r = Math.max(0.001, box.getSize(new THREE.Vector3()).length() / 2)
    // 先挪到中心，再把正面转过来，最后才是倾斜和自转
    inner.position.copy(c).multiplyScalar(-1); const face = new THREE.Group(); face.rotation.y = -yaw; face.scale.setScalar(1 / r); face.add(inner); this.turn.add(face); this.tilt = tilt
  }
  private tilt = 0
  start(meshes: THREE.Mesh[], group: THREE.Object3D, yaw: number, tilt: number, shot: Shot) {
    this.fill(meshes, group, yaw, tilt); this.glow.material.uniforms.tint.value.set(shot.color ?? '#ff8a2b').convertLinearToSRGB(); const at = performance.now(); this.run = { shot, at, end: at + IN + (shot.hold ?? 1300) }
  }
  /** 不等了，现在就飞走 */
  skip() { if (this.run) this.run.end = Math.min(this.run.end, performance.now()) }
  stop() { this.run = null; this.turn.clear() }
  /** 每帧画在场景上面。返回要不要接着画 */
  render(r: THREE.WebGLRenderer, w: number, h: number, now: number) {
    const q = this.run; if (!q) return false
    const gone = now - q.end; if (gone > OUT) { this.stop(); return true }
    const unit = 2 * FAR * Math.tan(FOV * Math.PI / 360) / h, at = (p: { x: number; y: number }) => new THREE.Vector3((p.x - w / 2) * unit, (h / 2 - p.y) * unit, 0)
    const k = calm.matches ? 1 : clamp((now - q.at) / IN), leave = clamp(gone / OUT), mid = { x: w / 2, y: h * 0.42 }, big = Math.min(w * 0.36, h * 0.225) * unit, secs = (now - q.at) / 1000
    const p = at(q.shot.from).lerp(at(mid), out3(k)), to = q.shot.to ?? { ...q.shot.from, size: 0 }; if (leave) p.lerpVectors(at(mid), at(to), leave * leave)
    this.hold.position.copy(p); this.hold.scale.setScalar(Math.max(0.001, leave ? big + (to.size / 2 * unit - big) * leave * leave : big * (0.12 + 0.88 * back(k))))
    const sway = calm.matches ? 0 : Math.sin(Math.max(0, secs - 0.5) * 1.7) * 0.38; this.turn.rotation.set(this.tilt * (1 - leave), (1 - out3(k)) * -Math.PI * 1.5 + sway * (1 - leave) + (leave ? 0 : -0.3 * k), 0)
    const u = this.glow.material.uniforms; u.k.value = Math.min(1, k * 1.8) * (1 - leave); u.t.value = calm.matches ? 0 : secs; u.ring.value = calm.matches ? 1 : clamp((secs - 0.18) / 0.75); u.wide.value = w / h; u.mid.value.set(0.5, 1 - mid.y / h)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); const auto = r.autoClear; r.autoClear = false; r.render(this.back, this.camera); r.clearDepth(); r.render(this.scene, this.camera); r.autoClear = auto; return true
  }
  /** 拍一张小图，放在「搭房间」右边的格子里。画在画布角上再抄走，抄完场景会重画 */
  photo(r: THREE.WebGLRenderer, meshes: THREE.Mesh[], group: THREE.Object3D, yaw: number, tilt: number, size: number, paper: string): HTMLCanvasElement {
    const out = document.createElement('canvas'), dpr = r.getPixelRatio(), px = Math.floor(size * dpr), clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(), whole = r.getSize(new THREE.Vector2()); out.width = out.height = px
    this.fill(meshes, group, yaw, tilt); this.hold.position.set(0, 0, 0); this.hold.scale.setScalar(FAR * Math.tan(FOV * Math.PI / 360) * 0.98); this.turn.rotation.set(tilt, -0.5, 0); this.camera.aspect = 1; this.camera.updateProjectionMatrix()
    r.setViewport(0, whole.y - size, size, size); r.setScissor(0, whole.y - size, size, size); r.setScissorTest(true); r.setClearColor(paper, 1); r.clear(); const auto = r.autoClear; r.autoClear = false; r.render(this.scene, this.camera); r.autoClear = auto
    out.getContext('2d')!.drawImage(r.domElement, 0, 0, px, px, 0, 0, px, px)
    r.setScissorTest(false); r.setViewport(0, 0, whole.x, whole.y); r.setClearColor(clear, alpha); this.turn.clear(); return out
  }
  dispose() { this.stop(); this.glow.geometry.dispose(); this.glow.material.dispose() }
}
