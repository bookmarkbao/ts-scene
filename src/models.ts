// 导入的 .glb 模型：用到时才加载这一份代码。
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { Part } from './types'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
export async function loadModel(url: string): Promise<THREE.Group> { return (await loader.loadAsync(url)).scene }
/** 存在本地的模型 */
export async function parseModel(data: ArrayBuffer): Promise<THREE.Group> { return (await loader.parseAsync(data, '')).scene }
/** 摆正：转到 turn，等比缩放到 size，底面中心放在原点 */
export function fitModel(src: THREE.Group, p: Part): THREE.Group {
  const inner = src.clone(true); inner.rotation.y += (p.turn ?? 0) * Math.PI / 180; inner.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(inner), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), k = Math.max(...p.size!) / Math.max(size.x, size.y, size.z), g = new THREE.Group()
  g.add(inner); if (p.stretch) g.scale.set(p.size![0] / size.x, p.size![1] / size.y, p.size![2] / size.z); else g.scale.setScalar(k); inner.position.sub(new THREE.Vector3(c.x, box.min.y, c.z)); return g
}
