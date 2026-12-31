// 自带的配音：content/voices/<编号>/，voice.json 是音色说明，其余是每句一个 mp3，文件名由句子算出来（server/text.mjs）。
// 放进配音页导出的配音包：npm run voice -- 配音包.zip。再放一次就换掉；想留好几套，后面加编号和「适合谁」
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { keyOf } from '../server/text.mjs'
import { unzip } from '../server/zip.mjs'
import { ROOT } from './lib.mjs'
import { sceneLines } from './pack.mjs'

export const wantedKeys = (root) => new Set(sceneLines(root).lines.map((l) => l.key))

export function importVoice(root, zip, id = 'my-voice', fit = '') {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(id)) throw new Error('编号用小写英文，中间加短横线，例如 warm-teacher')
  const files = unzip(zip), at = [...files.keys()].find((n) => /(^|\/)dub\.json$/.test(n) && !n.startsWith('__MACOSX')); if (!at) throw new Error('这不是配音页导出的配音包')
  const base = at.slice(0, -'dub.json'.length), info = JSON.parse(files.get(at)().toString('utf8')), want = wantedKeys(root), dir = path.join(root, 'content/voices', id), sounds = []
  // 只拿场景里用得到的，旧音色的不要。原声（voice.wav）不带出来，别人不能拿它再去克隆
  for (const l of info.lines) { const key = keyOf(l.text), mp3 = !l.old && want.has(key) && files.get((base + l.file).normalize('NFC'))?.(); if (mp3) sounds.push([key, Buffer.from(mp3)]) }
  if (!sounds.length) throw new Error('这个配音包里没有场景用得到的句子')
  const old = fs.existsSync(path.join(dir, 'voice.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'voice.json'), 'utf8')) : {}
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify({ order: 100, ...old, name: info.voice.name || info.name, zh: info.name || info.voice.zh, about: info.voice.tagline ?? '', fit: fit || old.fit || '' }, null, 2) + '\n')
  for (const [key, mp3] of sounds) fs.writeFileSync(path.join(dir, `${key}.mp3`), mp3)
  return { count: sounds.length, total: want.size }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [zip, id, fit] = process.argv.slice(2)
  try { if (!zip) throw new Error('用法：npm run voice -- 配音包.zip'); const r = importVoice(ROOT, fs.readFileSync(zip), id, fit); console.log(`已放进 content/voices/${id ?? 'my-voice'}：${r.count} 句，场景里一共要念 ${r.total} 句${r.count < r.total ? '，没有的会用系统朗读' : ''}`) } catch (e) { console.log(e.message); process.exitCode = 1 }
}
