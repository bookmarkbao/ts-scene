import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { fitter, pictures, type Pack } from './content'
import { copies, extrude, lathe, loft, picture, tube } from './shapes'
import type { ObjectDef, Part, SceneDef, SceneItem } from './types'

const RAD = Math.PI / 180
const mats = new Map<string, THREE.MeshStandardMaterial>()
const loader = new THREE.TextureLoader()
let shine: THREE.Texture | null = null
/** 环境反光：只给金属和有光泽的东西用 */
export const setShine = (t: THREE.Texture) => { shine = t }

/** 网格用的材质：颜色和花纹编号都在顶点里，木纹、瓷砖、砖墙这些由着色器现算，不用贴图 */
const PATTERN = `
float th(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float tn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(th(i),th(i+vec2(1,0)),f.x),mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x),f.y);}
float tg(vec2 p){float w=tn(vec2(p.x*1.3,p.y*7.))*2.2;return .5*tn(vec2(p.x*2.,p.y*46.+w))+.5*tn(vec2(p.x*5.,p.y*95.+w));}
vec3 pattern(vec3 c,int m,vec3 P,vec3 O,vec3 a,float far){
if(m>=1&&m<=3){vec2 q=m==1?vec2(O.x,a.y>.5?O.z:O.y):m==2?vec2(O.z,a.y>.5?O.x:O.y):vec2(O.y,a.x>.5?O.z:O.x);c*=mix(.93,.80+.3*tg(q),.35+.65*far);}
else if(m==4){float W=.4,H=.2,cx=floor(P.x/W),fx=fract(P.x/W),dir=mod(cx,2.)<.5?1.:-1.,yy=P.z+dir*(fx-.5)*W*.72,cy=floor(yy/H),fy=fract(yy/H),r=th(vec2(cx*1.7+3.,cy*.91+7.));c*=.93+.12*r;c*=.97+.06*tg(vec2(yy*.3+fx*W,P.x*.7+P.z*.2+r*9.))*far;float e=min(min(fy,1.-fy)*H,min(fx,1.-fx)*W);c*=mix(1.,.82,(1.-smoothstep(.002,.008+.004*(1.-far),e))*(.2+.8*far));}
else if(m==5){vec2 q=P.xz/.36,i=floor(q),f=fract(q);c*=.965+.05*th(i)+.03*tn(P.xz*6.);vec2 d=min(f,1.-f)*.36;c*=mix(1.,.88,(1.-smoothstep(.003,.011,min(d.x,d.y)))*(.45+.55*far));}
else if(m==6){vec2 q=vec2(a.x>.5?P.z:P.x,P.y);float ro=floor(q.y/.1);q.x+=mod(ro,2.)*.14;vec2 i=vec2(floor(q.x/.28),ro),f=vec2(fract(q.x/.28)*.28,fract(q.y/.1)*.1);float e=min(min(f.x,.28-f.x),min(f.y,.1-f.y));c*=.96+.06*th(i);c*=mix(1.,.84,1.-smoothstep(.002,.007,e));}
else if(m==7){vec2 q=vec2(a.x>.5?P.z:P.x,P.y);c*=.965+.05*tn(q*.9)+.02*tn(q*7.);}
else if(m==8){vec2 q=P.zx;float ro=floor(q.y/.3);q.x+=mod(ro,2.)*.3;vec2 i=vec2(floor(q.x/.6),ro),f=vec2(fract(q.x/.6)*.6,fract(q.y/.3)*.3);c*=mix(vec3(.97,.98,.95),vec3(1.02,1.,.98),th(i));float e=min(min(f.x,.6-f.x),min(f.y,.3-f.y));c*=mix(1.,.88,1.-smoothstep(.003,.01,e));}
else if(m==9){c*=.86+.22*tn(P.xz*1.5)+.12*tn(P.xz*9.);}
else if(m==11){c*=.95+.09*tn(vec2(O.y*90.,(O.x+O.z)*2.));}
else if(m==12){c*=.965+.05*tn(O.xz*60.+O.y*70.);}
else if(m==13){c*=.78+.3*tn(O.xy*7.+O.zz*3.)+.24*tn(O.zy*15.+O.xx*6.);}
return c;}`
let baked: THREE.MeshStandardMaterial | null = null
function bakedMaterial() {
  if (baked) return baked
  const m = baked = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float mat;varying vec3 vWP,vOP,vWN;flat varying int vMat;').replace('#include <project_vertex>', '#include <project_vertex>\nvOP=position;vWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=mat3(modelMatrix)*objectNormal;vMat=int(mat+.5);')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP,vOP,vWN;flat varying int vMat;${PATTERN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb=pow(clamp(pattern(diffuseColor.rgb,vMat,vWP,vOP,abs(normalize(vWN)),clamp(1.-length(cameraPosition-vWP)*.03,0.,1.)),0.,1.),vec3(2.2))*.92;
if(vMat==10){totalEmissiveRadiance=diffuseColor.rgb;diffuseColor.rgb=vec3(0.);}`)
      // 有些面的绕向是反的：一律让法线朝着镜头
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);if(dot(normal,vViewPosition)<0.)normal=-normal;')
  }
  return m
}
function bakedGeometry(p: Part, def: ObjectDef, bin: ArrayBuffer) {
  const { v, i, scale, at = 0 } = def.mesh!, [v0, vn] = p.v!, [i0, n] = p.i!, g = new THREE.BufferGeometry(), q = new Int16Array(bin, at + v0 * 6, vn * 3), pos = new Float32Array(vn * 3), rest = at + v * 6 + i * 2
  for (let k = 0; k < pos.length; k++) pos[k] = q[k] * scale
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, rest + v0 * 3, vn * 3), 3, true))
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(bin, rest + v * 3 + v0 * 3, vn * 3), 3, true)); g.setAttribute('mat', new THREE.BufferAttribute(new Uint8Array(bin, rest + v * 6 + v0, vn), 1))
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, at + v * 6 + i0 * 2, n), 1)); return g
}
function material(p: Part, base: string, redraw: () => void) {
  if (p.shape === 'mesh') return bakedMaterial()
  const key = [p.color, p.metal, p.opacity, p.glow, p.gloss, p.tex, p.tex && p.grain, p.src && base + p.src].join('|')
  let m = mats.get(key)
  if (m) return m
  m = new THREE.MeshStandardMaterial({ color: p.color ?? '#ffffff', roughness: p.gloss !== undefined ? 0.85 - 0.75 * p.gloss : p.metal ? 0.35 : 0.82, metalness: p.metal ?? 0 })
  if (shine && ((p.metal ?? 0) > 0.2 || (p.gloss ?? 0) > 0.3)) { m.envMap = shine; m.envMapIntensity = p.metal ? 0.6 : 0.2 }
  if (p.tex) {
    // 跟网格用同一套花纹，只是编号固定
    const n = p.tex === 'wood' ? { x: 1, y: 3, z: 2 }[p.grain ?? 'x'] : { brushed: 11, fabric: 12, leaf: 13 }[p.tex]
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP,vOP,vON;').replace('#include <project_vertex>', '#include <project_vertex>\nvOP=position;vON=objectNormal;vWP=(modelMatrix*vec4(transformed,1.)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP,vOP,vON;${PATTERN}`).replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb*=pow(clamp(pattern(vec3(1.),${n},vWP,vOP,abs(normalize(vON)),clamp(1.-length(cameraPosition-vWP)*.03,0.,1.)),0.,1.2),vec3(2.2));`)
    }
    m.customProgramCacheKey = () => `tex${n}`
  }
  if (p.shape === 'extrude' || p.shape === 'loft') m.side = THREE.DoubleSide
  if (p.opacity !== undefined && p.opacity < 1) { m.transparent = true; m.opacity = p.opacity }
  if (p.glow) { m.emissive = new THREE.Color(p.color); m.emissiveIntensity = p.glow }
  if (p.shape === 'image') {
    m.map = loader.load(pictures.get(base + p.src) ?? base + p.src, redraw)
    m.map.colorSpace = THREE.SRGBColorSpace
    m.map.anisotropy = 4
    m.transparent = true
    m.alphaTest = 0.05
    m.side = THREE.DoubleSide
  }
  mats.set(key, m)
  return m
}
function geometry(p: Part, def: ObjectDef, bin: ArrayBuffer | null): THREE.BufferGeometry {
  const [w, h, d] = p.size ?? [0, 0, 0]
  switch (p.shape) {
    case 'mesh': return bakedGeometry(p, def, bin!)
    case 'box': return new THREE.BoxGeometry(w, h, d)
    case 'rbox': return new RoundedBoxGeometry(w, h, d, 3, Math.min(p.r ?? 0.02, w / 2, h / 2, d / 2))
    case 'cyl': return new THREE.CylinderGeometry((p.top ?? 1) / 2, 0.5, 1, p.seg ?? 28).scale(w, h, d)
    case 'sphere': return new THREE.SphereGeometry(0.5, p.seg ?? 24, 16).scale(w, h, d)
    case 'torus': return new THREE.TorusGeometry((w - h) / 2, h / 2, 10, p.seg ?? 36).rotateX(Math.PI / 2)
    case 'image': return picture(w, h, p.bend)
    case 'extrude': return extrude(p)
    case 'loft': return loft(p)
    case 'lathe': return lathe(p)
    case 'tube': return tube(p)
    default: return new THREE.BufferGeometry()
  }
}

/** 场景里的一件东西：模型 + 状态 */
export interface Thing { item?: SceneItem; key: string; id: string; def: ObjectDef; group: THREE.Group; meshes: THREE.Mesh[]; on: boolean; t: number; pivots: { part: string; node: THREE.Group; rot: THREE.Vector3; slide: THREE.Vector3; base: THREE.Vector3; spin?: [number, number, number]; with?: string; /** 模型自带部件原来的朝向 */ rest?: THREE.Quaternion }[]; states: THREE.Mesh[] }

export function buildThing(id: string, key: string, def: ObjectDef, pack: Pick<Pack, 'bin' | 'base' | 'models'>, redraw: () => void): Thing {
  const group = new THREE.Group(), thing: Thing = { key, id, def, group, meshes: [], on: false, t: 0, pivots: [], states: [] }
  const movers = new Map<string, THREE.Group>()
  const own = new Set(def.parts.map((p) => p.name)), moves = def.action?.move ?? def.moves ?? []
  for (const m of moves.filter((q) => own.has(q.part))) {
    const node = new THREE.Group(), base = new THREE.Vector3(...(m.pivot ?? [0, 0, 0]))
    node.position.copy(base); group.add(node); movers.set(m.part, node)
    thing.pivots.push({ part: m.part, node, base, rot: new THREE.Vector3(...(m.rot ?? [0, 0, 0])).multiplyScalar(RAD), slide: new THREE.Vector3(...(m.slide ?? [0, 0, 0])), spin: m.spin, with: m.with })
  }
  const OWN = ['lathe', 'tube', 'mesh', 'extrude', 'loft'], add = (mesh: THREE.Mesh, p: Part, node: THREE.Object3D) => {
    mesh.receiveShadow = true; mesh.userData.thing = thing; mesh.userData.when = p.when; mesh.userData.show = p.show ?? def.show; mesh.userData.face = p.face ?? def.face
    if (p.when) thing.states.push(mesh); thing.meshes.push(mesh); const mover = p.name ? movers.get(p.name) : undefined; if (node.parent) return
    if (mover) { node.position.sub(mover.position); mover.add(node) } else group.add(node)
  }
  for (const p of def.parts) {
    const at = p.shape === 'mesh' ? [0, 0, 0] : p.at ?? [0, 0, 0]
    if (p.shape === 'model') {
      const src = pack.models.get(p.src!); if (!src || !fitter) continue; const one = fitter(src, p), up = p.size![1] / 2; let g = one
      // 和别的部件一样绕中心转
      if (p.rot) { g = new THREE.Group(); one.position.y = -up; g.add(one); g.rotation.set(p.rot[0] * RAD, p.rot[1] * RAD, p.rot[2] * RAD) }
      g.position.set(at[0], at[1] + (p.rot ? up : 0), at[2])
      // 模型自带的门、盖子：按名字找到，绕它自己的合页转
      for (const q of moves) { const node = own.has(q.part) ? null : g.getObjectByName(q.part); if (node) thing.pivots.push({ part: q.part, node: node as THREE.Group, base: node.position.clone(), rot: new THREE.Vector3(...(q.rot ?? [0, 0, 0])).multiplyScalar(RAD), slide: new THREE.Vector3(...(q.slide ?? [0, 0, 0])), rest: node.quaternion.clone() }) }
      g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = true; for (const q of [m.material].flat() as THREE.MeshStandardMaterial[]) { if (!q.isMeshStandardMaterial || q.userData.tuned) continue; q.userData.tuned = true; q.roughness = Math.max(q.roughness, 0.6); q.color.multiplyScalar(0.86); if (q.metalness > 0.4) { q.metalness = 0.4; if (shine) { q.envMap = shine; q.envMapIntensity = 0.4 } } } add(m, p, g) }); continue
    }
    const geo = geometry(p, def, pack.bin), mat = material(p, pack.base, redraw)
    for (const c of copies(p)) {
      const mesh = new THREE.Mesh(geo, mat), lift = OWN.includes(p.shape) ? 0 : p.size![1] / 2; mesh.position.set(at[0], at[1] + lift, at[2])
      if (p.rot) mesh.rotation.set(p.rot[0] * RAD, p.rot[1] * RAD, p.rot[2] * RAD); mesh.castShadow = !p.glow && p.shape !== 'image' && p.shadow !== false && !p.face
      if (!p.mirror && !p.repeat) { add(mesh, p, mesh); continue }
      const hold = new THREE.Group(); hold.position.set(...c.shift); hold.rotation.y = c.turn * RAD; hold.scale.set(...c.flip); hold.add(mesh); add(mesh, p, hold)
    }
  }
  return thing
}

/** 地板和墙。墙从背面看时自动隐藏，转到哪边都能看见屋里。 */
export function buildRoom(def: SceneDef) {
  const { w, d, h, windows = [], wall: wallColor = '#efe4d2', wainscot = '#b98d6a' } = def.room, root = new THREE.Group(), walls: { mesh: THREE.Group; normal: THREE.Vector3; point: THREE.Vector3 }[] = []
  const std = (color: string, map?: THREE.Texture) => new THREE.MeshStandardMaterial({ color, map: map ?? null, roughness: 0.9 })
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.12, d + 0.3), [std('#d8d2c4'), std('#d8d2c4'), std('#ffffff', floorTexture(def.room.floor ?? 'wood', w + 0.3, d + 0.3)), std('#d8d2c4'), std('#d8d2c4'), std('#d8d2c4')])
  floor.position.set(w / 2, -0.06, d / 2); floor.receiveShadow = true; root.add(floor)
  const wall = (len: number, holes: { at: number; w: number; h: number; y: number }[]) => {
    const g = new THREE.Group(), T = 0.12
    const add = (x0: number, x1: number, y0: number, y1: number, z: number, t: number, color: string) => { if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) return; const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, t), std(color)); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); m.receiveShadow = true; g.add(m) }
    const band = (y0: number, y1: number, z: number, t: number, color: string) => {
      let x = 0
      for (const o of [...holes].sort((a, b) => a.at - b.at)) { const a = o.at - o.w / 2, b = o.at + o.w / 2; if (o.y >= y1 || o.y + o.h <= y0) continue; add(x, a, y0, y1, z, t, color); add(a, b, y0, Math.min(y1, o.y), z, t, color); add(a, b, Math.max(y0, o.y + o.h), y1, z, t, color); x = b }
      add(x, len, y0, y1, z, t, color)
    }
    band(0, 0.92, -T / 2, T, wainscot); band(0.92, h, -T / 2, T, wallColor); band(0.9, 0.95, 0.012, 0.024, '#fbfaf6'); band(0, 0.1, 0.01, 0.02, '#fbfaf6')
    add(-T, len, h, h + 0.05, -T / 2, T, '#fffefa')
    for (const o of holes) {
      const x0 = o.at - o.w / 2, x1 = o.at + o.w / 2, y1 = o.y + o.h, f = 0.06
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), new THREE.MeshBasicMaterial({ color: '#d5e9f3' })); glass.position.set(o.at, o.y + o.h / 2, -T * 0.7); g.add(glass)
      for (const [a, b, c, e] of [[x0 - f, x0, o.y - f, y1 + f], [x1, x1 + f, o.y - f, y1 + f], [x0, x1, y1, y1 + f], [x0 - 0.05, x1 + 0.05, o.y - f, o.y], [o.at - 0.02, o.at + 0.02, o.y, y1], [x0, x1, o.y + o.h * 0.6 - 0.015, o.y + o.h * 0.6 + 0.015]]) add(a, b, c, e, 0.015, 0.05, '#ffffff')
    }
    return g
  }
  const put = (g: THREE.Group, x: number, z: number, ry: number, n: [number, number, number]) => { g.position.set(x, 0, z); g.rotation.y = ry; root.add(g); walls.push({ mesh: g, normal: new THREE.Vector3(...n), point: new THREE.Vector3(x, 0, z) }) }
  put(wall(w, windows.filter((o) => o.wall === 'back')), 0, 0, 0, [0, 0, 1])
  put(wall(d, windows.filter((o) => o.wall === 'left').map((o) => ({ ...o, at: d - o.at }))), 0, d, Math.PI / 2, [1, 0, 0])
  put(wall(d, []), w, 0, -Math.PI / 2, [-1, 0, 0])
  put(wall(w, []), w, d, Math.PI, [0, 0, -1])
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#eceeea' })); ceiling.position.set(w / 2, h, d / 2); ceiling.visible = false; root.add(ceiling)
  return { root, walls, ceiling }
}
function floorTexture(kind: 'wood' | 'tile', w: number, d: number) {
  const c = document.createElement('canvas'), S = 512; c.width = c.height = S
  const g = c.getContext('2d')!, rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647 })()
  if (kind === 'tile') { g.fillStyle = '#b9ae98'; g.fillRect(0, 0, S, S); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const k = 206 + rnd() * 12; g.fillStyle = `rgb(${k + 8},${k - 2},${k - 22})`; g.fillRect(i * 128 + 1.5, j * 128 + 1.5, 125, 125) } } else {
    for (let i = 0; i < 8; i++) { let y = -rnd() * 200; while (y < S) { const len = 170 + rnd() * 160, k = rnd() * 26; g.fillStyle = `rgb(${214 - k},${170 - k},${118 - k})`; g.fillRect(i * 64, y, 63, len - 1.5); g.strokeStyle = 'rgba(120,80,40,.10)'; for (let q = 0; q < 5; q++) { const x = i * 64 + 6 + rnd() * 52; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 4 - 2, y + len); g.stroke() } y += len } }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 1.6, d / 1.6); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
