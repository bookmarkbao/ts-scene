// 给选中的物件描边。先把它单独画成一张剪影，再沿剪影外沿描一圈，所以被别的东西挡住时轮廓也看得见。
import * as THREE from 'three'

const DIRS = 12
export class Outline {
  private scene = new THREE.Scene()
  private flat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
  private target = new THREE.WebGLRenderTarget(1, 1, { samples: 4 })
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private eye = new THREE.Camera()
  constructor() {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { mask: { value: this.target.texture }, px: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // 里圈品牌橙，外圈白色：放在木头、白墙、深色家具上都分得开
      fragmentShader: `uniform sampler2D mask; uniform vec2 px; varying vec2 at;
        void main() {
          float inside = texture2D(mask, at).a, near = inside, wide = inside;
          for (int i = 0; i < ${DIRS}; i++) { float a = float(i) * ${(Math.PI * 2 / DIRS).toFixed(6)}; vec2 d = vec2(cos(a), sin(a)) * px; near = max(near, max(texture2D(mask, at + d * 3.0).a, texture2D(mask, at + d * 1.5).a)); wide = max(wide, texture2D(mask, at + d * 4.6).a); }
          float show = max(near, wide * 0.9) * (1.0 - inside); if (show < 0.01) discard;
          gl_FragColor = vec4(mix(vec3(1.0), vec3(1.0, 0.333, 0.0), near), show);
        }`,
    }))
    this.quad.frustumCulled = false
  }
  set(meshes: THREE.Mesh[]) {
    this.scene.clear()
    for (const m of meshes) { const o = new THREE.Mesh(m.geometry, this.flat); o.matrixAutoUpdate = false; o.matrix.copy(m.matrixWorld); this.scene.add(o) }
  }
  /** 在画好的场景上面补描边 */
  render(r: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (!this.scene.children.length) return
    const size = r.getDrawingBufferSize(new THREE.Vector2()), k = r.getPixelRatio(), auto = r.autoClear, color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha()
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y)
    this.quad.material.uniforms.px.value.set(k / size.x, k / size.y)
    r.setRenderTarget(this.target); r.setClearColor(0, 0); r.clear(); r.render(this.scene, camera)
    r.setRenderTarget(null); r.setClearColor(color, alpha); r.autoClear = false; r.render(this.quad, this.eye); r.autoClear = auto
  }
  dispose() { this.target.dispose(); this.flat.dispose(); this.quad.geometry.dispose(); this.quad.material.dispose() }
}
