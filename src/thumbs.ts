// 模型的缩略图：scripts/thumbs.mjs 给模型库批量拍，模型中心给自己导入的拍一张。
import * as THREE from 'three'
import { fitModel, loadModel, parseModel } from './models'

function studio() {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(200, 160); r.setPixelRatio(1); const cam = new THREE.PerspectiveCamera(30, 200 / 160, 0.01, 20)
  return { r, shoot(model: THREE.Group) {
    const s = new THREE.Scene(); s.background = new THREE.Color('#f7f4f0'); const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(2, 4, 3); s.add(new THREE.HemisphereLight('#ffffff', '#cbc7be', 2.2), sun)
    const g = fitModel(model, { shape: 'model', size: [1, 1, 1] }); s.add(g); const b = new THREE.Box3().setFromObject(g).getBoundingSphere(new THREE.Sphere()); cam.position.copy(b.center).add(new THREE.Vector3(0.6, 0.55, 1).normalize().multiplyScalar(b.radius / Math.sin(15 * Math.PI / 180) * 0.98)); cam.lookAt(b.center); r.render(s, cam)
  } }
}
export async function snap(ids: string[]) {
  const { r, shoot } = studio(), out: (string | null)[] = []
  for (const id of ids) try { shoot(await loadModel(`/models/lib/${id}.glb`)); out.push(r.domElement.toDataURL('image/png')) } catch { out.push(null) }
  r.dispose(); return out
}
/** 拍不出来说明页面打不开这个模型，抛错 */
export async function snapOne(glb: ArrayBuffer): Promise<ArrayBuffer | null> {
  const model = await parseModel(glb), { r, shoot } = studio()
  try { shoot(model); const b = await new Promise<Blob | null>((ok) => r.domElement.toBlob(ok, 'image/png')); return b ? await new Response(b).arrayBuffer() : null } finally { r.dispose(); r.forceContextLoss() }
}
