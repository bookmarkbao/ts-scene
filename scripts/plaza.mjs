// 场景广场的静态仓库：一个文件夹，里面是 index.json、场景包（.zip）和预览图，放到任何能用网址打开的地方就能逛。
//   npm run plaza -- <文件夹>   给一个装着 .zip 的文件夹写好清单和预览图
//   npm run plaza -- shots [场景]   给自带的场景重新拍预览图
// 这个项目自己的在 content/plaza/（大家投稿的 .zip），打包时和自带的场景一起生成 plaza/。
import fs from 'node:fs'
import path from 'node:path'
import { cardOf, index } from '../server/plaza.mjs'
import { readMissions, readScene, sceneDir, sceneIds, toId } from './lib.mjs'
import { describe } from './share.mjs'

const shotsOf = (root, id) => { const d = path.join(sceneDir(root, id), 'shots'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /^\d\.jpg$/.test(f)).sort().map((f) => [f, fs.readFileSync(path.join(d, f))]) : [] }
/** 自带的场景：介绍在 about.json，图在 shots/ */
export function builtins(root) {
  return sceneIds(root).flatMap((id) => {
    const { objects, ...scene } = readScene(root, id); if (scene.hidden) return []; const f = path.join(sceneDir(root, id), 'about.json'), about = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}, shots = shotsOf(root, id)
    return [{ card: { id, ...describe({ scene, objects, missions: readMissions(root, id), about: about.about, author: about.author ?? '' }), shots: shots.map(([n, b]) => `${id}/${n}?v=${b.length.toString(36)}`), bytes: 0, v: '', at: scene.created ?? 0, builtin: true }, shots }]
  })
}
/** 文件夹里的场景包。坏的说清楚是哪个 */
export function packsIn(dir) {
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith('.zip')).sort().map((f) => {
    const file = path.join(dir, f), buf = fs.readFileSync(file), id = toId(f.slice(0, -4).normalize('NFC')) || 'scene'; try { return { ...cardOf(id, buf, Math.round(fs.statSync(file).mtimeMs)), buf } } catch (e) { throw new Error(`${f}：${e.message}`) }
  })
}
/** 这个项目的仓库，返回 [文件名, 内容] */
export function plazaFiles(root) {
  const own = builtins(root), more = packsIn(path.join(root, 'content/plaza'))
  return [['index.json', JSON.stringify(index('图舌场景', [...more, ...own].map((x) => x.card)))], ...[...own, ...more].flatMap(({ card, shots, buf }) => [...shots.map(([n, b]) => [`${card.id}/${n}`, b]), ...(buf ? [[`${card.id}.zip`, buf]] : [])])]
}
/** 给任意一个文件夹写清单 */
export function build(dir) {
  const list = packsIn(dir); if (!list.length) throw new Error('文件夹里没有场景包（.zip）')
  for (const { card, shots } of list) { fs.rmSync(path.join(dir, card.id), { recursive: true, force: true }); for (const [n, b] of shots) { fs.mkdirSync(path.join(dir, card.id), { recursive: true }); fs.writeFileSync(path.join(dir, card.id, n), b) } }
  // 文件名是中文或带空格时，清单里写它真正的名字
  const names = fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).sort(); fs.writeFileSync(path.join(dir, 'index.json'), `${JSON.stringify(index(path.basename(path.resolve(dir)), list.map(({ card }, k) => ({ ...card, url: encodeURIComponent(names[k]) }))), null, 1)}\n`); return list.map((x) => x.card)
}
