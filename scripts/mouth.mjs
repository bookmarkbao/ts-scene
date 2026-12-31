// 离线发音：mili-tts，在浏览器里把英语念出来，不联网。没有配音、配音服务没开时用它，再不行才是系统朗读。
// 模型不进版本库：npm run mouth 下载到 .models/mouth/；运行程序在 vendor/mili/（原因见那里的 README）。
// 打包时合成一个 mouth/en.pack，由自己的服务发给设备。版本固定，都核对指纹。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { join } from '../server/bin.mjs'

const MODEL = 'https://huggingface.co/kevinzhow/mili-tts/resolve/0ec52ade9702862e980d4bb3e08169532c56e899/mili-tts-zh-en/mili-tts-zh-en-v0.3.0-'
/** [存成什么名字, 指纹, 包里的名字]。声音的名字和 src/mouth.ts 的 MINIS 一致 */
const FILES = [
  ['trunk-pn1p0-q8_0.gguf', '7d906c8c849f80d1bec8a5b61e368c3bcbd0ac3d2d1cdcf8dfcf5fe550d3b5a6', 'model'],
  ['linxi-pn1p0-q8_0.film.gguf', '7165b0314f631c36df56e6b89367e212087c939e13638d444d749d0fd1bae85b', 'linxi'],
  ['suqing-pn1p0-q8_0.film.gguf', '0bda8bbb64a0ef5a8d24eca13f08332145273f5da3faa57625a42e9263547c08', 'suqing'],
  ['luchuan-pn1p0-q8_0.film.gguf', '6e58988e787758a763e47332b47d80ca2c78d8492eabbaed4d6e4835bc118df6', 'luchuan'],
]
const WASM = '612e7b20b9ad53610a1c6014bef34e302521157c023c0b659241133bf08544e1'
const dir = (root) => path.join(root, '.models/mouth'), own = (root, f) => path.join(root, 'vendor/mili', f), hash = (b) => createHash('sha256').update(b).digest('hex')
export async function download(root) {
  fs.mkdirSync(dir(root), { recursive: true })
  await Promise.all(FILES.map(async ([name, sha]) => {
    const f = path.join(dir(root), name); if (fs.existsSync(f) && hash(fs.readFileSync(f)) === sha) return
    const r = await fetch(MODEL + name); if (!r.ok) throw new Error(`${name} 没下载成（${r.status}）`)
    const b = Buffer.from(await r.arrayBuffer()); if (hash(b) !== sha) throw new Error(`${name} 和记下的指纹对不上，没有存`)
    fs.writeFileSync(`${f}.tmp`, b); fs.renameSync(`${f}.tmp`, f); console.log(`${name}  ${(b.length / 1e6).toFixed(1)} MB`)
  }))
}
export function runtime(root) { const b = gunzipSync(fs.readFileSync(own(root, 'mili.wasm.gz'))); if (hash(b) !== WASM) throw new Error('vendor/mili/mili.wasm.gz 和记下的指纹对不上'); return b }
const have = (root) => FILES.every(([name]) => fs.existsSync(path.join(dir(root), name))) && fs.existsSync(own(root, 'mili.wasm.gz'))
export const LICENSE = (root) => have(root) ? ['mili-tts: https://github.com/kevinzhow/mili-tts (Apache-2.0)\nModels: https://huggingface.co/kevinzhow/mili-tts (Apache-2.0)', ...['NOTICE', 'en_frontend-NOTICE', 'LICENSE'].map((f) => fs.readFileSync(own(root, f), 'utf8'))].join('\n\n----\n\n') : null
let kept = null
export function mouthPack(root) { if (!have(root)) return null; return kept ??= join({ kind: 'mouth', id: 'en', name: 'mili-tts', author: 'Kevin Zhou, Apache-2.0' }, [['wasm', runtime(root)], ...FILES.map(([name, , as]) => [as, fs.readFileSync(path.join(dir(root), name))])], true) }
export const mouthList = (root) => { const b = mouthPack(root); return b ? [{ id: 'en', name: 'mili-tts', bytes: b.length, v: hash(Buffer.from([WASM, ...FILES.map(([, sha]) => sha)].join())).slice(0, 8) }] : [] }
