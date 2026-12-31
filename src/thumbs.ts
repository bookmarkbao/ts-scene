// 模型库缩略图，只给 scripts/thumbs.mjs 用
import * as THREE from 'three'
import { fitModel, loadModel } from './models'

export async function snap(ids: string[]) {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(200, 160); r.setPixelRatio(1); const cam = new THREE.PerspectiveCamera(30, 200 / 160, 0.01, 20), out: (string | null)[] = []
  for (const id of ids) {
    try {
      const s = new THREE.Scene(); s.background = new THREE.Color('#f7f4f0'); const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(2, 4, 3); s.add(new THREE.HemisphereLight('#ffffff', '#cbc7be', 2.2), sun)
      const g = fitModel(await loadModel(`/models/lib/${id}.glb`), { shape: 'model', size: [1, 1, 1] }); s.add(g); const b = new THREE.Box3().setFromObject(g).getBoundingSphere(new THREE.Sphere()); cam.position.copy(b.center).add(new THREE.Vector3(0.6, 0.55, 1).normalize().multiplyScalar(b.radius / Math.sin(15 * Math.PI / 180) * 0.98)); cam.lookAt(b.center); r.render(s, cam); out.push(r.domElement.toDataURL('image/png'))
    } catch { out.push(null) }
  }
  r.dispose(); return out
}
