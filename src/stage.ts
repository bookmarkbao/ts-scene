import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildRoom, buildThing, setShine, type Thing } from './build'
import type { Pack } from './content'
import { Hand } from './hand'
import { Light } from './light'
import { Outline } from './outline'
import { Spot, type Shot } from './spot'
import type { Area } from './types'
import { choose, looks, pitchOf, type Look } from './view'

export interface StageOptions { onTap: (t: Thing | null, event: PointerEvent) => void; onCancelTap?: () => void; onCamera?: () => void; onHover?: (t: Thing | null) => void; /** 走动时进了另一个房间 */ onRoom?: (id: string) => void; /** 开始迈步 */ onStep?: () => void }
type Rect = [number, number, number, number]
const UP = new THREE.Vector3(0, 1, 0), RAD = Math.PI / 180
/** 看得见多少，按这些点抽查：中间密，四周疏 */
const SPOTS = [[0, 0], [-.35, 0], [.35, 0], [0, .35], [0, -.35], [-.4, .5], [.4, .5], [-.4, -.5], [.4, -.5], [-.75, 0], [.75, 0], [0, .8], [0, -.8]]
const EYE = 1.6, KEYS: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] }

/**
 * 场景舞台：不依赖任何前端框架，给一个 DOM 元素就能用。
 * 两种看法：俯视环绕（orbit）和第一人称走动（walk）。画面不动时不渲染，手机省电。
 */
export class Stage {
  things: Thing[] = []
  mode: 'orbit' | 'walk' = 'orbit'
  /** 手机摇杆，-1 到 1 */
  joy = { x: 0, y: 0 }
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60)
  private controls: OrbitControls
  private walls: ReturnType<typeof buildRoom>['walls'] = []
  private ceiling: THREE.Mesh | null = null
  private faces: THREE.Mesh[] = []
  private sky = new THREE.HemisphereLight('#ffffff', '#d9cdb8', 2.0)
  private sun = new THREE.DirectionalLight('#fff4e0', 2.1)
  private ray = new THREE.Raycaster()
  private queued = false
  private offset = { x: 0, y: 0 }
  private cameraState = new THREE.Matrix4()
  private projection = new THREE.Matrix4()
  private last = 0
  private fly: { a: THREE.Spherical; b: THREE.Spherical; from: THREE.Vector3; to: THREE.Vector3; k: number; low: boolean } | null = null
  private home = { pos: new THREE.Vector3(), target: new THREE.Vector3() }
  private picked: Thing | null = null
  private pulse: { thing: Thing; until: number } | null = null
  /** 物件本身变亮：指着的、选中的、提示的都有。描边可以关，这个一直在 */
  private light = new Light()
  private outline = new Outline()
  private highlightOn = true
  private spot = new Spot()
  private hand = new Hand()
  /** 亮出来的位置：东西还没放，只有一层橙色的影子和描边 */
  private wanted: Thing[] = []
  private ghosts = new THREE.Group()
  private ghostly = new THREE.MeshBasicMaterial({ color: '#ff7a2e', transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  /** 正在往下落的：原来多高、什么时候开始 */
  private falling = new Map<Thing, { y: number; at: number; high: number }>()
  private resizer: ResizeObserver
  private def: Pick<Pack, 'room' | 'rooms' | 'view'> = { room: { w: 5, d: 4, h: 2.6 } }
  private zones: { r: Rect; id?: string }[] = []
  private solids: Rect[] = []
  private keys = new Set<string>()
  /** 走动：now 是现在，goal 是要去的，每帧靠过去 */
  private me = { now: { x: 0, y: EYE, z: 0, yaw: 0, pit: 0, zoom: 1 }, goal: { x: 0, y: EYE, z: 0, yaw: 0, pit: 0, zoom: 1 }, room: '', seat: null as { x: number; z: number; pit: number } | null }

  constructor(private el: HTMLElement, private opts: StageOptions) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: import.meta.env.DEV })
    this.renderer.shadowMap.enabled = true
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
    el.append(this.renderer.domElement)
    const shiny = () => { const pm = new THREE.PMREMGenerator(this.renderer), t = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); setShine(t); return t }; let shine = shiny()
    // 平板显存不够时，系统会把画面收走，画布就停在那里不动了。还回来以后降低清晰度重新画
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      const old = shine; shine = shiny(); this.scene.traverse((o) => { for (const m of [(o as THREE.Mesh).material].flat() as THREE.MeshStandardMaterial[]) if (m && m.envMap === old) m.envMap = shine })
      this.renderer.setPixelRatio(1); this.sun.shadow.needsUpdate = true; this.resize(); this.draw()
    })
    this.scene.background = new THREE.Color('#f0ece6')
    this.scene.add(this.sky, this.sun, this.sun.target, this.light.group, this.ghosts)
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02; this.sun.shadow.autoUpdate = false
    const c = this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    c.enableDamping = true; c.dampingFactor = 0.12; c.minPolarAngle = 0.05; c.maxPolarAngle = 1.5; c.minDistance = 0.45
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
    c.addEventListener('change', () => this.draw()); c.addEventListener('start', () => { this.fly = null })
    this.bindPointer(); this.bindKeys()
    this.resizer = new ResizeObserver(() => this.resize()); this.resizer.observe(el)
  }

  /** keep：内容更新时用，不动视角 */
  load(pack: Pack, keep = false) {
    this.select(null); this.pulse = null; this.light.clear(); this.spot.stop(); this.hand.stop(); this.wanted = []; this.ghosts.clear(); this.falling.clear()
    for (const o of [...this.scene.children]) if (o.userData.world) { this.scene.remove(o); o.traverse((m) => (m as THREE.Mesh).geometry?.dispose()) }
    const world = new THREE.Group(), { w, d } = pack.room; world.userData.world = true; this.def = pack; this.walls = []; this.ceiling = null
    if (!pack.room.shell) { const r = buildRoom(pack); world.add(r.root); this.walls = r.walls; this.ceiling = r.ceiling }
    this.things = pack.items.filter((i) => pack.objects[i.object]).map((it, n) => {
      const t = buildThing(it.object, `${it.object}-${n}`, pack.objects[it.object], pack, () => this.draw()); t.item = it
      t.group.position.set(...it.at); t.group.rotation.y = (it.ry ?? 0) * Math.PI / 180; world.add(t.group); return t
    })
    // 在初始姿态下保留世界坐标，把独立可点的配件挂到运动部件上。
    // 门把手随门板旋转，抽屉里的东西随抽屉平移。
    for (const t of this.things) {
      const home = t.def.home
      if (!home?.on || !home.part) continue
      const parent = this.things.find(o => o !== t && o.id === home.on)
      const pivot = parent?.pivots.find(p => p.part === home.part)
      pivot?.node.attach(t.group)
    }
    for (const t of this.things) if (t.def.action?.start) { t.on = true; t.t = 1; this.pose(t) }
    // 整套公寓里墙多，天光亮一点、中性一点，阳光弱一点，白色才干净
    const shell = !!pack.room.shell; this.sky.intensity = shell ? 2.2 : 2; this.sky.groundColor.set(shell ? '#cbc7be' : '#d9cdb8'); this.sun.intensity = shell ? 1.15 : 2.1
    this.scene.add(world); world.updateMatrixWorld(true)
    this.faces = this.things.flatMap((t) => t.meshes.filter((m) => m.userData.face))
    this.zones = pack.rooms ? pack.rooms.flatMap((r) => r.zones.map((z) => ({ r: z, id: r.id }))) : [{ r: [0.3, 0.3, w - 0.3, d - 0.3] }]
    this.solids = this.things.filter((t) => !t.def.fixed && !t.def.far && !t.def.thru && !t.def.show).map((t) => new THREE.Box3().setFromObject(t.group)).filter((b) => b.min.y < 0.5 && b.max.y > 0.3 && (b.max.x - b.min.x) * (b.max.z - b.min.z) > 0.05).map((b) => [b.min.x - 0.16, b.min.z - 0.16, b.max.x + 0.16, b.max.z + 0.16])
    const R = Math.hypot(w, d) * 0.62, s = this.sun.shadow.camera
    this.sun.position.set(w * 0.5 + 2.2, 6.5, d * 0.5 + 3.4); this.sun.target.position.set(w / 2, 0, d / 2)
    Object.assign(s, { left: -R, right: R, top: R, bottom: -R, near: -R, far: 14 + R }); s.updateProjectionMatrix(); this.sun.shadow.needsUpdate = true
    this.home.target.set(...(pack.view?.target ?? [w * 0.5, 0.75, d * 0.42])); this.level()
    if (!keep) { this.me.room = ''; this.me.seat = null; this.mode = 'orbit'; this.apply() } else this.apply()
    this.resize(); if (!keep) this.reset(false)
  }

  /* ---------- 俯视 ---------- */
  /** 回到能看见整间屋子的位置；竖屏会自动退远 */
  reset(animate = true) {
    if (this.mode === 'walk') return
    const v = this.def.view, { w, d } = this.def.room, dist = this.fit(v?.fit ?? Math.hypot(w, d) * 0.5)
    this.controls.maxDistance = dist * 1.5
    this.home.pos.copy(this.home.target).add(new THREE.Vector3(...(v?.dir ?? [0.5, 0.62, 1])).normalize().multiplyScalar(dist))
    if (animate) this.flyTo(this.home.pos, this.home.target); else { this.fly = null; this.level(); this.camera.position.copy(this.home.pos); this.controls.target.copy(this.home.target); this.controls.update(); this.draw() }
  }
  /** 给场景拍照用：在能看见整间屋子的位置上再转一点、走近或退远一点 */
  peek(near: number, turn = 0) {
    this.reset(false); const t = this.controls.target, v = this.camera.position.clone().sub(t).multiplyScalar(near).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn)
    this.camera.position.copy(t).add(v); this.camera.lookAt(t); this.camera.updateMatrixWorld()
  }
  /** 俯视整间屋子时，镜头不能压得太低 */
  private level() { this.controls.maxPolarAngle = this.def.room.shell ? 1.25 : 1.5 }
  private fit(size: number) { const half = Math.tan(38 * Math.PI / 360); return Math.max(size / (half * this.camera.aspect) * (this.def.view ? 1.12 : 0.89), size / half * 0.96) }
  /** 正面朝哪（度，0 是 +z），不知道就是 null */
  private front(t: Thing) { return t.item?.front ?? (t.def.mesh ? null : t.item?.ry ?? 0) }
  /** 从 pos 看过去，t 露出来多少（0 到 1）。放在它上面的东西不算挡。最多也到不了 need 就不往下查了 */
  private seen(t: Thing, box: THREE.Box3, pos: THREE.Vector3, others: THREE.Mesh[], need: number) {
    const c = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), ahead = c.clone().sub(pos).normalize(), right = new THREE.Vector3().crossVectors(ahead, UP).normalize(), up = new THREE.Vector3().crossVectors(right, ahead)
    const reach = (v: THREE.Vector3) => Math.abs(v.x) * half.x + Math.abs(v.y) * half.y + Math.abs(v.z) * half.z, w = reach(right), h = reach(up), own = t.meshes.filter((m) => this.drawn(m, pos)); let all = 0, open = 0
    const wall = others.filter((m) => this.drawn(m, pos))
    for (const [n, [x, y]] of SPOTS.entries()) {
      const left = SPOTS.length - n; if ((open + left) / (all + left) <= need) return (open + left) / (all + left)
      this.ray.set(pos, c.clone().addScaledVector(right, x * w).addScaledVector(up, y * h).sub(pos).normalize())
      const hit = this.ray.intersectObjects(own, false)[0]; if (!hit) continue; all++
      const k = wall.findIndex((m) => this.ray.intersectObject(m, false).some((q) => q.distance < hit.distance - 0.004))
      // 挡住一条线的多半也挡住下一条，提到最前面先查
      if (k < 0) open++; else if (k) wall.unshift(...wall.splice(k, 1))
    }
    return all ? open / all : 0
  }
  /** 镜头在 pos 时这一块画不画：俯视时背对镜头的外墙会藏起来 */
  private drawn(m: THREE.Mesh, pos: THREE.Vector3) {
    const t = m.userData.thing as Thing, f = m.userData.face as Rect | undefined; if (m.userData.when && (m.userData.when === 'on') !== t.on) return false
    if (this.mode === 'walk') return m.userData.show !== 'over'; if (m.userData.show === 'walk') return false
    return !f || (pos.x - t.item!.at[0] - f[0]) * f[2] + (pos.z - t.item!.at[2] - f[1]) * f[3] > 0
  }
  /** 离得近、可能挡住的 */
  private around(t: Thing, box: THREE.Box3, r: number) {
    const zone = box.clone().expandByScalar(r), b = new THREE.Box3()
    return this.things.filter((o) => o !== t && o.group.visible && o.def.home?.on !== t.id && b.setFromObject(o.group).intersectsBox(zone)).flatMap((o) => o.meshes)
  }
  /** 拉近看一件东西：转到它正前方，小的靠得更近；被挡住就找最接近正面又看得清的角度。走动时走到它跟前 */
  focus(t: Thing) {
    if (this.mode === 'orbit' && t.def.show === 'walk') this.setMode('walk')
    // 抽屉、柜门可能正在打开：先摆到打开后的样子再取景，算完放回去接着动
    const moving = this.things.filter((o) => o.pivots.length && o.t !== +o.on).map((o) => [o, o.t] as const)
    for (const [o] of moving) { o.t = +o.on; this.pose(o) }
    this.scene.updateMatrixWorld(true)
    try { return this.frameUp(t) } finally { if (moving.length) { for (const [o, was] of moving) { o.t = was; this.pose(o) } this.scene.updateMatrixWorld(true) } }
  }
  private frameUp(t: Thing) {
    const box = new THREE.Box3().setFromObject(t.group), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()), size = s.length()
    if (this.mode === 'walk') return this.approach(c, t, box)
    const front = this.front(t), turn = front !== null && Math.abs(Math.sin(front * RAD)) > 0.7, v = this.camera.position.clone().sub(this.controls.target), now = Math.atan2(v.x, v.z) / RAD, dims = turn ? [s.z, s.y, s.x] : [s.x, s.y, s.z]
    const distance = Math.max(0.7, size * 2) * Math.max(1, 0.8 / this.camera.aspect), others = this.around(t, box, distance)
    const at = (l: Look) => c.clone().add(new THREE.Vector3(Math.sin(l.yaw * RAD) * Math.cos(l.pitch * RAD), Math.sin(l.pitch * RAD), Math.cos(l.yaw * RAD) * Math.cos(l.pitch * RAD)).multiplyScalar(Math.max(0.46, distance * l.near)))
    const best = choose(looks(front, now, pitchOf(dims, box.min.y), dims), (l, need) => this.seen(t, box, at(l), others, need))!
    this.flyTo(at(best.look), c, true)
    return best
  }
  /** 截图用：从正面稍微偏一点、偏高一点拍，刚好装满画面 */
  portrait(t: Thing) {
    const s = new THREE.Box3().setFromObject(t.group).getBoundingSphere(new THREE.Sphere()), a = t.group.rotation.y + 0.42, dir = new THREE.Vector3(Math.sin(a), 0.42, Math.cos(a)).normalize()
    this.fly = null; this.controls.target.copy(s.center); this.camera.position.copy(s.center).addScaledVector(dir, Math.max(0.45, s.radius / Math.sin(19 * Math.PI / 180) * 0.95)); this.controls.maxPolarAngle = 1.5; this.controls.update(); this.draw()
  }
/** 绕着目标转过去，不从物件中间穿过 */
  private flyTo(to: THREE.Vector3, target: THREE.Vector3, low = false) {
    // 拉近看墙上的东西要压得比平时低；飞回去的路上也先不限，免得一开始就跳一下
    this.controls.maxPolarAngle = 1.5
    const a = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target)), b = new THREE.Spherical().setFromVector3(to.clone().sub(target)); b.theta += Math.round((a.theta - b.theta) / (Math.PI * 2)) * Math.PI * 2
    this.fly = { a, b, from: this.controls.target.clone(), to: target.clone(), k: 0, low }; this.draw()
  }

  /* ---------- 走动 ---------- */
  setMode(mode: 'orbit' | 'walk') {
    if (mode === this.mode) return; this.mode = mode; this.fly = null
    if (mode === 'walk') { if (!this.me.room) this.enter(this.def.rooms?.find((r) => r.id === 'hall') ?? this.def.rooms?.[0]); this.notice() } else { this.stand(); this.camera.position.copy(this.home.pos); this.controls.target.copy(this.home.target) }
    this.apply(); this.resize(); if (mode === 'orbit') this.reset(false)
  }
  /** 去某个房间：俯视时镜头飞过去，走动时直接站进去 */
  goRoom(r: Area, animate = true) {
    if (this.mode === 'walk') { this.stand(); this.enter(r); this.notice(); this.draw(); return }
    const target = new THREE.Vector3(r.center[0], 0.52, r.center[1])
    const pos = target.clone().add(new THREE.Vector3(0.18, 1.25, 1).normalize().multiplyScalar(this.fit(r.size * 0.48)))
    if (animate) this.flyTo(pos, target)
    else { this.fly = null; this.level(); this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); this.draw() }
  }
  private enter(r?: Area) {
    const { w, d } = this.def.room; let at: number[] = r ? [...r.walk] : [w * 0.5, d - 0.6, 0, -0.12]
    if (!r) for (let q = 0; q < 200 && this.blocked(at[0], at[1]); q++) at = [0.4 + ((q * 0.37) % (w - 0.8)), d - 0.5 - Math.floor(q / 12) * 0.25, 0, -0.12]
    Object.assign(this.me.goal, { x: at[0], y: EYE, z: at[1], yaw: at[2], pit: at[3], zoom: 1 }); Object.assign(this.me.now, this.me.goal); this.me.room = r?.id ?? '-'
  }
  private approach(c: THREE.Vector3, t: Thing, box: THREE.Box3) {
    this.stand(); const far = t.def.far; if (far) this.enter(this.def.rooms?.find((r) => r.id === t.item?.room)) // 窗外的东西，走到阳台上看
    const g = this.me.goal, spots: { x: number; z: number; cost: number }[] = [], front = this.front(t), away = Math.max(0.9, Math.min(2.2, box.getSize(new THREE.Vector3()).length() * 0.95))
    // 站在正面、远近合适的地方；front 不知道时只看远近
    if (!far) for (const { r, id } of this.zones) for (let x = r[0]; x <= r[2]; x += 0.2) for (let z = r[1]; z <= r[3]; z += 0.2) { const e = Math.hypot(x - c.x, z - c.z); if (e > 3.2 || this.blocked(x, z)) continue; const side = front === null || e < 0.05 ? 0 : 1 - (Math.sin(front * RAD) * (x - c.x) + Math.cos(front * RAD) * (z - c.z)) / e; spots.push({ x, z, cost: Math.abs(e - away) * 0.35 + side * 0.4 + (t.item?.room && id !== t.item.room ? 1.5 : 0) }) }
    const others = spots.length ? this.around(t, box, 3.2) : [], best = choose(spots.sort((p, q) => p.cost - q.cost).slice(0, 60), (p, need) => this.seen(t, box, new THREE.Vector3(p.x, g.y, p.z), others, need))
    if (best) { g.x = best.look.x; g.z = best.look.z }
    const dx = c.x - g.x, dz = c.z - g.z; g.yaw = this.near(Math.atan2(dx, -dz)); g.pit = Math.max(-1.2, Math.min(1.2, Math.atan2(c.y - g.y, Math.hypot(dx, dz)))); Object.assign(this.me.now, { x: g.x, z: g.z }); this.notice(); this.draw(); return best
  }
  /** 角度换成离现在最近的一圈，免得转一大圈 */
  private near(a: number) { const n = this.me.now.yaw; return a + Math.round((n - a) / (Math.PI * 2)) * Math.PI * 2 }
  sit(t: Thing) {
    if (this.mode === 'orbit') { const r = this.def.rooms?.find((q) => q.id === t.item?.room); this.setMode('walk'); if (r) this.enter(r) }
    const a = t.def.action!, g = this.me.goal, e = new THREE.Vector3(...a.eye!).applyMatrix4(t.group.matrixWorld)
    this.me.seat ??= { x: g.x, z: g.z, pit: g.pit }
    Object.assign(g, { x: e.x, y: e.y, z: e.z, yaw: this.near(a.yaw! - t.group.rotation.y), pit: a.pitch ?? -0.1, zoom: 1 })
    this.notice(); this.draw()
  }
  stand() {
    const s = this.me.seat
    if (!s) return
    this.me.seat = null
    Object.assign(this.me.goal, s, { y: EYE })
    for (const t of this.things) if (t.def.action?.type === 'sit') t.on = false
    this.notice(); this.draw()
  }
  private inside(x: number, z: number) { return this.zones.find(({ r }) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) }
  private blocked(x: number, z: number) { return this.solids.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]) }
  private notice() { const id = this.inside(this.me.goal.x, this.me.goal.z)?.id; if (id && id !== this.me.room) this.me.room = id; if (id) this.opts.onRoom?.(id) }
  private walk(dt: number) {
    let s = this.joy.x, f = -this.joy.y; for (const k of this.keys) if (KEYS[k]) { s += KEYS[k][0]; f += KEYS[k][1] }
    const g = this.me.goal, n = this.me.now, go = Math.hypot(s, f) > 0.05
    if (go) {
      if (this.me.seat) { this.stand(); Object.assign(n, { x: g.x, z: g.z }) } this.opts.onStep?.()
      const L = Math.max(1, Math.hypot(s, f)), v = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4.2 : 2.3) * dt / L, sy = Math.sin(g.yaw), cy = -Math.cos(g.yaw), x = g.x + (sy * f - cy * s) * v, z = g.z + (cy * f + sy * s) * v, free = !this.blocked(g.x, g.z), room = this.me.room
      if (this.inside(x, g.z) && !(free && this.blocked(x, g.z))) g.x = x; if (this.inside(g.x, z) && !(free && this.blocked(g.x, z))) g.z = z
      const id = this.inside(g.x, g.z)?.id; if (id && id !== room) { this.me.room = id; this.opts.onRoom?.(id) }
    }
    let moving = go; const k = 1 - Math.exp(-dt * (go ? 16 : 9))
    for (const q of ['x', 'y', 'z', 'yaw', 'pit', 'zoom'] as const) { const e = g[q] - n[q]; if (Math.abs(e) > 1e-4) { n[q] += e * k; moving = true } else n[q] = g[q] }
    const c = this.camera; c.position.set(n.x, n.y, n.z); c.lookAt(n.x + Math.sin(n.yaw) * Math.cos(n.pit), n.y + Math.sin(n.pit), n.z - Math.cos(n.yaw) * Math.cos(n.pit))
    const fov = 2 * Math.atan(Math.tan(31 * Math.PI / 180) / n.zoom) * 180 / Math.PI; if (Math.abs(fov - c.fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix() }
    return moving
  }
  private bindKeys() {
    const typing = (e: KeyboardEvent) => /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName ?? '') || e.metaKey || e.ctrlKey
    addEventListener('keydown', (e) => { if (this.mode !== 'walk' || typing(e) || !(KEYS[e.code] || e.key === 'Shift') || document.querySelector('.sheet:not([hidden])')) return; if (KEYS[e.code]) e.preventDefault(); this.keys.add(e.code); this.draw() })
    addEventListener('keyup', (e) => { this.keys.delete(e.code) }); addEventListener('blur', () => this.keys.clear())
  }

  /* ---------- 显示、状态 ---------- */
  /** 按开关状态和看法决定每个部件显不显示 */
  private apply(only?: Thing) {
    const hide = this.mode === 'walk' ? 'over' : 'walk'
    for (const t of only ? [only] : this.things) for (const m of t.meshes) m.visible = m.userData.show !== hide && (!m.userData.when || (m.userData.when === 'on') === t.on)
    if (only) return
    if (this.ceiling) this.ceiling.visible = this.mode === 'walk'
    this.controls.enabled = this.mode === 'orbit'; (this.scene.background as THREE.Color).set(this.mode === 'walk' ? '#c9deed' : '#f0ece6'); this.keys.clear(); this.joy = { x: 0, y: 0 }; this.rebuildHalo()
  }
  private pose(t: Thing) { for (const p of t.pivots) { if (p.spin) continue; p.node.rotation.set(p.rot.x * t.t, p.rot.y * t.t, p.rot.z * t.t); if (p.rest) p.node.quaternion.premultiply(p.rest); p.node.position.copy(p.base).addScaledVector(p.slide, t.t) } }
  setHighlight(on: boolean) { if (this.highlightOn === on) return; this.highlightOn = on; this.rebuildHalo(); this.draw() }
  select(t: Thing | null) { this.pulse = null; this.picked = t; this.light.pick(t); this.rebuildHalo(); this.draw() }
  /** 找物件提示：闪几下 */
  flash(t: Thing) { this.pulse = { thing: t, until: performance.now() + 2400 }; this.rebuildHalo(); this.draw() }
  private rebuildHalo() {
    this.light.hint(this.pulse?.thing ?? null); this.outline.set([]); this.ghosts.clear()
    if (this.wanted.length) {
      const parts = this.wanted.flatMap((w) => { w.group.updateWorldMatrix(true, true); return w.meshes.filter((m) => m.visible) }); this.outline.set(parts)
      for (const m of parts) { const g = new THREE.Mesh(m.geometry, this.ghostly); g.matrixAutoUpdate = false; g.matrix.copy(m.matrixWorld); g.raycast = () => {}; this.ghosts.add(g) } return
    }
    const t = this.pulse?.thing ?? (this.highlightOn ? this.picked : null); if (!t) return
    t.group.updateWorldMatrix(true, true)
    this.outline.set(t.meshes.filter((m) => m.visible))
  }
  private hover(t: Thing | null) { if (this.light.hover(t)) this.draw() }
  setOn(t: Thing, on: boolean) { t.on = on; this.apply(t); this.rebuildHalo(); this.draw() }
  /** 拿起 / 放回：拿起的东西从场景里消失 */
  setHeld(t: Thing, held: boolean) { t.group.visible = !held; this.sun.shadow.needsUpdate = true; if (held) this.select(null); this.draw() }
  /* ---------- 玩一玩用的：只改显示，不动内容 ---------- */
  /** 摆给人看的样子：哪些部件、正面朝哪、往前倾多少。平放的倾得多一点 */
  private show(t: Thing) {
    const hide = this.mode === 'walk' ? 'over' : 'walk', box = new THREE.Box3().setFromObject(t.group), s = box.getSize(new THREE.Vector3()), face = this.front(t), turn = face !== null && Math.abs(Math.sin(face * RAD)) > 0.7
    // front 是在场景里的朝向，减掉它自己转的角度才是相对它自己的
    return [t.meshes.filter((m) => m.userData.show !== hide && (!m.userData.when || (m.userData.when === 'on') === t.on)), t.group, face === null ? 0 : face * RAD - t.group.rotation.y, pitchOf(turn ? [s.z, s.y, s.x] : [s.x, s.y, s.z], 0) > 40 ? 0.95 : 0.3] as const
  }
  /* 搭房间：亮出位置、飞过去、跟着手走 */
  /** 亮出这几件东西原来的位置，空的就是不亮 */
  want(list: Thing[]) { this.wanted = list; this.rebuildHalo(); this.draw() }
  /** 先到屏幕上的 mid 给人看清楚，再飞回原来的位置。from 是从哪里出来；hold 是 Infinity 就一直停在中间，等 release */
  bring(t: Thing, o: { from?: { x: number; y: number }; mid: { x: number; y: number; size: number }; hold: number; high: number }, done: () => void) { this.hold(t); this.hand.fly(o.from ?? null, o.mid, o.hold, o.high, done); this.draw() }
  /** 跟着手走。size 是画多大，屏幕像素 */
  carry(t: Thing, x: number, y: number, size: number) { if (this.hand.thing !== t || !this.hand.held) this.hold(t); this.hand.carry(x, y, size); this.draw() }
  /** 松手：放进 to 的位置，或者退回屏幕上的一点 */
  release(to: { x: number; y: number } | null, high: number, done: () => void, ms?: number) { this.hand.release(to, high, done, ms); this.draw() }
  get carrying() { return this.hand.held }
  /** 不等动画了，马上做完 */
  landNow() { this.hand.finish(); this.draw() }
  dropHand() { this.hand.stop(); this.want([]) }
  private hold(t: Thing) { const [meshes, , , tilt] = this.show(t), c = new THREE.Box3().setFromObject(t.group).getCenter(new THREE.Vector3()), f = this.front(t); this.hand.take(t, meshes, c, f === null ? 0 : f * RAD, tilt) }
  /** 一件东西在屏幕上的位置和大小，没显示出来的也算 */
  spotOf(t: Thing) {
    const s = new THREE.Box3().setFromObject(t.group).getBoundingSphere(new THREE.Sphere()), h = this.el.clientHeight, p = this.project(t), far = this.camera.position.distanceTo(s.center)
    return { x: p.x, y: p.y, size: Math.min(h, s.radius * 2 / (2 * Math.tan(this.camera.fov * RAD / 2) * Math.max(0.1, far)) * h) }
  }
  /** 单词跳出来：飞到屏幕中间转一圈再回去。from 不写就是它自己的位置 */
  pop(t: Thing, shot: Partial<Shot> = {}) { const at = this.spotOf(t); this.spot.start(...this.show(t), { from: at, to: at, ...shot }); this.draw() }
  skipPop() { this.spot.skip(); this.draw() }
  stopPop() { this.spot.stop(); this.draw() }
  photos(list: Thing[], size: number, paper: string) { const out = list.map((t) => this.spot.photo(this.renderer, ...this.show(t), size, paper)); this.draw(); return out }
  /** 收起来、摆回去 */
  put(list: Thing[], on: boolean) { for (const t of list) { this.settle(t); t.group.visible = on } this.sun.shadow.needsUpdate = true; this.rebuildHalo(); this.draw() }
  /** 从上面 high 米落到原来的位置，弹一下 */
  drop(t: Thing, high = 0.9) { this.settle(t); t.group.visible = true; if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.falling.set(t, { y: t.group.position.y, at: performance.now(), high }); this.sun.shadow.needsUpdate = true; this.draw() }
  private settle(t: Thing) { const f = this.falling.get(t); if (!f) return; t.group.position.y = f.y; t.group.scale.setScalar(1); this.falling.delete(t) }
  private fall(now: number) {
    for (const [t, f] of this.falling) {
      const k = (now - f.at) / 680; if (k >= 1) { this.settle(t); this.sun.shadow.needsUpdate = true; continue }
      // 先落下来，再压扁弹两下
      const q = Math.max(0, k), down = Math.min(1, q / 0.42), after = Math.max(0, (q - 0.42) / 0.58), squash = after ? Math.sin(after * Math.PI * 3) * (1 - after) * 0.16 : 0
      t.group.position.y = f.y + (1 - down * down) * f.high; t.group.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6); this.sun.shadow.needsUpdate = true
    }
    return this.falling.size > 0
  }

  /** a 是不是在 b 里面（放在 b 顶上的不算） */
  /** 每件东西放在谁上面：正好在它上半截、又落在它的范围里。几件都算就取最小的那件 */
  rests(list: Thing[]) {
    const all = list.map((t) => ({ t, b: new THREE.Box3().setFromObject(t.group) })), area = (b: THREE.Box3) => (b.max.x - b.min.x) * (b.max.z - b.min.z), out = new Map<Thing, Thing>()
    for (const { t, b } of all) {
      const hangs = (o: Thing) => { for (let k: string | undefined = o.def.home?.on, n = 0; k && n < 5; n++) { if (k === t.id) return true; k = list.find((q) => q.id === k)?.def.home?.on } return false } // 挂在它上面的，不能反过来垫着它
      const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2
      const under = all.filter(({ t: o, b: u }) => o !== t && !o.def.fixed && !hangs(o) && area(u) > area(b) && x > u.min.x && x < u.max.x && z > u.min.z && z < u.max.z && b.min.y > 0.1 && b.min.y > (u.min.y + u.max.y) / 2 && b.min.y < u.max.y + 0.05).sort((p, q) => area(p.b) - area(q.b))[0]
      if (under) out.set(t, under.t)
    }
    return out
  }
  within(a: Thing, b: Thing) { return new THREE.Box3().setFromObject(b.group).containsPoint(new THREE.Box3().setFromObject(a.group).getCenter(new THREE.Vector3())) }
  /** 现在能不能看到这一类东西（窗外的只有走动时才有） */
  shown(t: Thing) { return t.group.visible && !(t.def.show && (t.def.show === 'walk') !== (this.mode === 'walk')) }

  private bindPointer() {
    const el = this.renderer.domElement, pts = new Map<number, { x: number; y: number }>(); let x = 0, y = 0, moved = false, pinch = 0
    el.style.touchAction = 'none'
    const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }, zoom = (f: number) => { this.me.goal.zoom = Math.max(1, Math.min(4, this.me.goal.zoom * f)); this.draw() }
    el.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); x = e.clientX; y = e.clientY; moved = pts.size > 1 || e.button !== 0; if (moved) this.opts.onCancelTap?.(); if (pts.size === 2) pinch = gap(); if (this.mode === 'walk') el.setPointerCapture(e.pointerId) })
    el.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId)
      if (!p) { if (e.pointerType !== 'touch') { const t = this.pick(e.clientX, e.clientY, 0); el.style.cursor = t ? 'pointer' : 'grab'; this.hover(t); this.opts.onHover?.(t) } return }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (!moved && Math.hypot(e.clientX - x, e.clientY - y) > (e.pointerType === 'touch' ? 10 : 5)) {
        moved = true; this.opts.onCancelTap?.()
      }
      if (this.mode !== 'walk') return
      if (pts.size === 2) { const g = gap(); zoom(Math.sqrt(g / pinch)); pinch = g; return }
      if (moved) { const g = this.me.goal, q = 0.0036 / g.zoom; g.yaw -= dx * q; g.pit = Math.max(-1.3, Math.min(1.3, g.pit + dy * q)); this.opts.onHover?.(null); this.draw() }
    })
    el.addEventListener('pointerleave', () => this.hover(null))
    el.addEventListener('pointerup', (e) => { if (pts.delete(e.pointerId) && !moved && !pts.size) this.opts.onTap(this.pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 16 : 5), e) })
    el.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); moved = true; this.opts.onCancelTap?.() })
    el.addEventListener('wheel', (e) => { this.opts.onCancelTap?.(); if (this.mode === 'walk') { e.preventDefault(); zoom(Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0025)) } }, { passive: false })
  }
  /** 手指比鼠标粗：点空了会在周围再找，优先选小的东西。墙会挡住后面的东西 */
  pick(cx: number, cy: number, slack: number): Thing | null {
    const r = this.renderer.domElement.getBoundingClientRect(), meshes = this.things.filter((t) => t.group.visible).flatMap((t) => t.meshes.filter((m) => m.visible))
    const at = (dx: number, dy: number) => { this.ray.setFromCamera(new THREE.Vector2(((cx + dx - r.left) / r.width) * 2 - 1, 1 - ((cy + dy - r.top) / r.height) * 2), this.camera); const t = this.ray.intersectObjects(meshes, false)[0]?.object.userData.thing as Thing | undefined; return t && !t.def.fixed ? t : null }
    const direct = at(0, 0), bulk = (t: Thing) => new THREE.Box3().setFromObject(t.group).getSize(new THREE.Vector3()).length()
    if (!slack || (direct && bulk(direct) < 0.6)) return direct
    let best = direct
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, t = at(Math.cos(a) * slack, Math.sin(a) * slack); if (t && (!best || bulk(t) < Math.min(0.6, bulk(best)))) best = t }
    return best
  }
  /** 把镜头中心挪到卡片以外的可用区域，射线拾取使用同一个投影。 */
  frameOffset(x: number, y: number) {
    if (x === this.offset.x && y === this.offset.y) return
    this.offset = { x, y }
    this.shift(); this.draw()
  }
  private shift() {
    const { clientWidth: w, clientHeight: h } = this.el
    if (w && h) this.camera.setViewOffset(w, h, this.offset.x, this.offset.y, w, h)
  }
  /** 只在视角停稳后计算少量标注，坐标相对画布。 */
  project(t: Thing) {
    const bounds = new THREE.Box3().setFromObject(t.group)
    const center = bounds.getCenter(new THREE.Vector3()).project(this.camera)
    const w = this.el.clientWidth, h = this.el.clientHeight
    return { x: (center.x + 1) * w / 2, y: (1 - center.y) * h / 2, visible: Math.abs(center.z) < 1,
      size: bounds.getSize(new THREE.Vector3()).length() }
  }
  resize() { const { clientWidth: w, clientHeight: h } = this.el; if (!w || !h) return; const c = this.camera; c.aspect = w / h; if (this.mode === 'orbit') { c.fov = 38; c.far = 90 } else { c.near = 0.05; c.far = 140 } this.shift(); this.renderer.setSize(w, h); this.draw() }
  /** 拍一张 jpg，大小按给的来；aim 是拍之前把镜头摆好。同一轮里画完就取，不用一直留着画面 */
  snap(w: number, h: number, aim?: () => void): Promise<Blob | null> {
    const c = this.camera, ratio = this.renderer.getPixelRatio(); this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); c.clearViewOffset(); c.aspect = w / h; c.updateProjectionMatrix(); aim?.(); this.frame(performance.now())
    return new Promise((ok) => { this.renderer.domElement.toBlob(ok, 'image/jpeg', 0.86); this.renderer.setPixelRatio(ratio); this.resize() })
  }
  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame((t) => this.frame(t)) } }
  private frame(now: number) {
    this.queued = false; const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016); this.last = now; let again = false
    if (this.fly) { const f = this.fly; f.k = Math.min(1, f.k + dt * 1.9); const e = 1 - Math.pow(1 - f.k, 3); const { a, b } = f, mix = (p: number, q: number) => p + (q - p) * e; this.controls.target.lerpVectors(f.from, f.to, e); this.camera.position.setFromSphericalCoords(mix(a.radius, b.radius), mix(a.phi, b.phi), mix(a.theta, b.theta)).add(this.controls.target); if (f.k >= 1) { this.fly = null; if (!f.low) this.level() } again = true }
    for (const t of this.things) {
      if (!t.pivots.length) continue; const goal = t.on ? 1 : 0, selected = this.pulse?.thing ?? this.picked
      const halo = t === selected || (selected?.def.home?.on === t.id && selected.def.home.part)
      if (t.t !== goal) { t.t = Math.abs(goal - t.t) < 0.005 ? goal : t.t + (goal - t.t) * (1 - Math.exp(-dt * 8)); this.pose(t); this.sun.shadow.needsUpdate = true; if (halo) this.rebuildHalo(); again = true }
      for (const p of t.pivots) if (p.spin && (p.with ? this.things.some((o) => o.def.word === p.with && o.on) : t.on)) { p.node.rotation.x += p.spin[0] * dt; p.node.rotation.y += p.spin[1] * dt; p.node.rotation.z += p.spin[2] * dt; if (halo) this.rebuildHalo(); again = true }
    }
    if (this.falling.size && this.fall(now)) again = true
    // 柜门正在开，里面的影子跟着挪
    if (this.wanted.length && this.things.some((t) => t.pivots.length && t.t !== (t.on ? 1 : 0))) this.rebuildHalo()
    if (this.pulse) { if (now > this.pulse.until) { this.pulse = null; this.rebuildHalo() } again = true }
    const c = this.camera
    if (this.mode === 'walk') { if (this.walk(dt)) again = true } else { if (this.controls.update()) again = true; const near = Math.max(0.05, c.position.distanceTo(this.controls.target) * 0.08); if (Math.abs(near - c.near) > near * 0.1) { c.near = near; c.updateProjectionMatrix() } }
    // 俯视时相机留在房间上方，墙从背面看就藏起来；走动时都显示
    const walk = this.mode === 'walk'; for (const w of this.walls) w.mesh.visible = walk || c.position.clone().sub(w.point).dot(w.normal) > 0
    // face 相对于布置时的坐标；挂到合页后 group.position 已是局部坐标。
    if (!walk) for (const m of this.faces) {
      const f = m.userData.face as Rect, t = m.userData.thing as Thing, [x, , z] = t.item!.at
      m.visible = m.userData.show !== 'walk' && (!m.userData.when || (m.userData.when === 'on') === t.on) && (c.position.x - x - f[0]) * f[2] + (c.position.z - z - f[1]) * f[3] > 0
    }
    if (this.light.update(now, dt)) again = true
    this.renderer.render(this.scene, c); this.outline.render(this.renderer, c); if (this.spot.busy && this.spot.render(this.renderer, this.el.clientWidth, this.el.clientHeight, now)) again = true
    if (this.hand.busy && this.hand.render(this.renderer, c, this.el.clientWidth, this.el.clientHeight, now)) again = true
    // 持续旋转的风扇会让场景一直重绘，忽略相机矩阵里的浮点抖动。
    if (c.matrixWorld.elements.some((v, i) => Math.abs(v - this.cameraState.elements[i]) > 1e-5) || !this.projection.equals(c.projectionMatrix)) {
      this.cameraState.copy(c.matrixWorld); this.projection.copy(c.projectionMatrix); this.opts.onCamera?.()
    }
    if (again) this.draw()
  }
  dispose() { this.resizer.disconnect(); this.controls.dispose(); this.outline.dispose(); this.light.dispose(); this.spot.dispose(); this.hand.stop(); this.ghostly.dispose(); this.renderer.dispose(); this.renderer.domElement.remove() }
}
