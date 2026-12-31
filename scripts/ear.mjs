// 语音识别：TinyASR，在浏览器里把说的英语变成文字，不联网，声音不离开设备。
// 文件大，不进版本库：npm run ear 下载到 .models/ear/，打包时合成一个 ear/en.pack，由自己的服务发给设备，见 src/store/。
// 版本固定，下载后核对指纹。升级就换下面的地址和指纹，再用 scripts/english.test.mjs 里的句子试一遍。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { join } from '../server/bin.mjs'

const MODEL = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models', CODE = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84'
/** [存成什么名字, 从哪下载, 指纹, 包里的名字]。带英语的模型里，这个在官方的准确率表上有数 */
const FILES = [
  ['en-ru-uk.tzf.gz', `${MODEL}/en-ru-uk.tzf.gz`, '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53', 'model'],
  ['silero_vad.onnx.gz', `${MODEL}/silero_vad.onnx.gz`, '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13', 'vad'],
  ['tinyasr.wasm', `${CODE}/web/tinyasr.wasm`, 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7', 'wasm'],
  ['LICENSE', `${CODE}/LICENSE`, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30', ''],
]
const dir = (root) => path.join(root, '.models/ear'), hash = (b) => createHash('sha256').update(b).digest('hex')
export async function download(root) {
  fs.mkdirSync(dir(root), { recursive: true })
  await Promise.all(FILES.map(async ([name, url, sha]) => {
    const f = path.join(dir(root), name); if (fs.existsSync(f) && hash(fs.readFileSync(f)) === sha) return
    const r = await fetch(url); if (!r.ok) throw new Error(`${name} 没下载成（${r.status}）`)
    const b = Buffer.from(await r.arrayBuffer()); if (hash(b) !== sha) throw new Error(`${name} 和记下的指纹对不上，没有存`)
    fs.writeFileSync(`${f}.tmp`, b); fs.renameSync(`${f}.tmp`, f); console.log(`${name}  ${(b.length / 1e6).toFixed(1)} MB`)
  }))
}
const have = (root) => FILES.every(([name]) => fs.existsSync(path.join(dir(root), name)))
export const LICENSE = (root) => have(root) ? `TinyASR: https://github.com/dkaraush/tinyasr\nModels: https://huggingface.co/TelegramMessenger/TinyASR (Apache-2.0), trained primarily on YODAS v3 (ESPnet, CC BY 3.0).\nVoice activity detection: Silero VAD, https://github.com/snakers4/silero-vad (MIT).\n\n${fs.readFileSync(path.join(dir(root), 'LICENSE'), 'utf8')}` : null
let kept = null
/** 解压后再合成一个包，设备上存的就是能直接用的 */
export function earPack(root) { if (!have(root)) return null; return kept ??= join({ kind: 'ear', id: 'en', name: 'TinyASR', author: 'TinyASR, Apache-2.0' }, FILES.filter(([, , , as]) => as).map(([name, , , as]) => { const b = fs.readFileSync(path.join(dir(root), name)); return [as, name.endsWith('.gz') ? gunzipSync(b) : b] }), true) }
export const earList = (root) => { const b = earPack(root); return b ? [{ id: 'en', name: 'TinyASR', bytes: b.length, v: hash(Buffer.from(FILES.map(([, , sha]) => sha).join())).slice(0, 8) }] : [] }
