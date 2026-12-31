// 本地模型库（命令行入口在 models-cli.mjs）：npm run models 下载几套 CC0 模型，统一成 .glb，建索引和缩略图。全部放在 .models/，不进版本库。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { gltfToGlb, objToGlb } from './convert.mjs'
import { readGlb } from './glb.mjs'
import { ROOT, toId } from './lib.mjs'

const OGA = 'https://opengameart.org/sites/default/files/', kay = (r) => ({ github: `KayKit-Game-Assets/${r}`, only: /Assets\/gltf\//, author: 'Kay Lousberg' })
const tiny = (id, name) => ({ id: `tiny-${id}`, name: `Tiny Treats ${name}`, page: `https://github.com/TinyTreats-Game-Assets/Tiny-Treats-${name.replace(' ', '-')}-1.0`, github: `TinyTreats-Game-Assets/Tiny-Treats-${name.replace(' ', '-')}-1.0`, only: /(^|\/)gltf\//i, author: 'Isa Lousberg', use: /\.gltf$/ })
/** 只收作者写明 CC0 的整套模型。加新的就在这里加一条，再跑 npm run models */
export const SOURCES = [
  { id: 'tiny-kitchen', name: 'Tiny Treats Charming Kitchen', author: 'Isa Lousberg', page: 'https://opengameart.org/content/tiny-treats-charming-kitchen-set', zip: `${OGA}tiny_treats_charming_kitchen_1.0.zip`, use: /\.gltf$/ },
  tiny('bathroom', 'Bubbly Bathroom'), tiny('house', 'Homely House'), tiny('baked', 'Baked Goods'), tiny('park', 'Pretty Park'),
  { id: 'quaternius-house', name: 'Quaternius Ultimate House Interior Pack', author: 'Quaternius', page: 'https://opengameart.org/content/lowpoly-house-interior-pack', zip: `${OGA}ultimate_house_interior_pack_-_june_2020.zip`, use: /\.obj$/, linear: true, gain: 1.6 },
  // 这个网站不让程序直接下载：在浏览器里打开 page，点 Download GLTF，把压缩包放到 .models/zip/
  { id: 'trio-household', name: 'Household Props 001', author: 'CreativeTrio', page: 'https://poly.pizza/bundle/Household-Props-001-KsNBhP96PT', byHand: 'Household Props 001-glb.zip', use: /\.glb$/ },
  { id: 'kaykit-restaurant', name: 'KayKit Restaurant Bits', page: 'https://github.com/KayKit-Game-Assets/KayKit-Restaurant-Bits-1.0', ...kay('KayKit-Restaurant-Bits-1.0'), use: /\.gltf$/ },
  { id: 'kaykit-furniture', name: 'KayKit Furniture Bits', page: 'https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0', ...kay('KayKit-Furniture-Bits-1.0'), use: /\.gltf$/ },
  { id: 'kenney-food', name: 'Kenney Food Kit', author: 'Kenney', page: 'https://opengameart.org/content/food-kit', zip: `${OGA}kenney_food-kit.zip`, use: /\.glb$/ },
  { id: 'kenney-furniture', name: 'Kenney Furniture Kit', author: 'Kenney', page: 'https://opengameart.org/content/furniture-kit', zip: `${OGA}kenney_furniturePack.zip`, use: /\.obj$/ },
  { id: 'quaternius-food', name: 'Quaternius Ultimate Food Pack', author: 'Quaternius', page: 'https://opengameart.org/content/low-poly-food-pack', zip: `${OGA}ultimate_food_pack_by_quaternius.zip`, use: /\.obj$/, linear: true, gain: 1.6 },
]
const DIR = (root) => path.join(root, '.models')
export function library(root = ROOT) { try { return JSON.parse(fs.readFileSync(path.join(DIR(root), 'index.json'), 'utf8')) } catch { return [] } }
export const modelFile = (root, id) => { const m = library(root).find((x) => x.id === id); return m ? { ...m, file: path.join(DIR(root), 'lib', `${id}.glb`), thumb: path.join(DIR(root), 'thumbs', `${id}.png`) } : null }

/* ---------- 搜索 ---------- */
const SAME = [['sofa', 'couch', 'lounge'], ['armchair', 'loungechair'], ['trash can', 'trashcan', 'bin', 'trash'], ['stovetop', 'stove', 'cooktop'], ['fridge', 'refrigerator'], ['television', 'tv'], ['range hood', 'extractorhood', 'extractor', 'hood'], ['frying pan', 'pan', 'fryingpan'], ['saucepan', 'pot', 'cooking pot'], ['cutting board', 'cuttingboard', 'choppingboard'], ['countertop', 'counter', 'countertop'], ['kitchen cabinet', 'cabinet', 'kitchencabinet'], ['rug', 'carpet'], ['picture', 'painting', 'pictureframe', 'frame'], ['desk lamp', 'lamp', 'lamptable'], ['potatoes', 'potato'], ['tomato sauce', 'sauce', 'jar'], ['cookies', 'cookie'], ['eggs', 'egg'], ['strawberries', 'strawberry'], ['mugs', 'mug', 'cup'], ['mug', 'cup'], ['glass', 'glass', 'cup'], ['bell pepper', 'paprika', 'bellpepper', 'pepper'], ['spatula', 'spatula', 'turner'], ['dish towel', 'towel'], ['laptop', 'computer'], ['bookcase', 'bookshelf', 'shelf'], ['nightstand', 'cabinetbed', 'sidetable'], ['wardrobe', 'closet'], ['spray bottle', 'bottle'], ['oil', 'bottle oil'], ['microwave', 'microwave'], ['lid', 'lid'], ['soda', 'soda', 'can'], ['can', 'can'], ['baguette', 'baguette', 'loafbaguette'], ['bread', 'bread', 'loaf'], ['salt', 'shaker salt', 'shaker'], ['pepper', 'shaker pepper', 'shaker'], ['stool', 'stool'], ['plant', 'plant', 'cactus'], ['bed', 'bed'], ['washing machine', 'washer'], ['bathtub', 'bathtub'], ['toilet', 'toilet'], ['bathroom sink', 'bathroomsink', 'sink'], ['dresser', 'drawer', 'cabinet'], ['wardrobe', 'closet'], ['tv stand', 'cabinettelevision', 'tvstand'], ['photo frame', 'pictureframe standing', 'pictureframe'], ['cushion', 'pillow'], ['coffee table', 'table low', 'tablecoffee'], ['footstool', 'ottoman', 'stool'], ['curtains', 'curtain'], ['books', 'book set', 'book'], ['office chair', 'chairdesk', 'officechair'], ['computer', 'computerscreen', 'monitor'], ['ceiling light', 'ceilinglight', 'lightceiling'], ['envelope', 'letter'], ['kitchen sink', 'kitchensink', 'sink']]
const one = (w) => w.replace(/ies$/, 'y').replace(/(sh|ch|x|o)es$/, '$1').replace(/([^s])s$/, '$1')
/** 名字拆成词：kitchenFridgeLarge、food_ingredient_carrot 都能搜到 */
export const tokens = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1).map(one)
export function searchModels(root, query, limit = 12) {
  const q = query.trim().toLowerCase(), wants = [q, ...SAME.filter((l) => l[0] === q || l[0] === one(q)).flatMap((l) => l.slice(1))].map((w) => ({ flat: tokens(w).join(''), t: tokens(w) }))
  return library(root).map((m) => {
    const t = tokens(m.name), flat = t.join(''); let best = 0
    wants.forEach((w, i) => { if (!w.t.length) return; const hit = w.t.filter((x) => t.includes(x)).length / w.t.length, s = flat === w.flat ? 10 : flat.startsWith(w.flat) || flat.endsWith(w.flat) ? 7 : hit === 1 ? 6 : flat.includes(w.flat) && w.flat.length > 3 ? 5 : hit > 0.4 && i === 0 ? 2 : 0; best = Math.max(best, s && s - i * 0.4 - t.length * 0.15) }); return { ...m, score: best }
  }).filter((m) => m.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
}

/** 物件里写 src: "lib:<编号>" 的部件：把模型复制进场景，补上尺寸和署名 */
export function takeModels(root, dirs, def) {
  const credits = new Set((def.credit ?? '').split('；').filter(Boolean))
  for (const p of def.parts ?? []) {
    if (p?.shape !== 'model' || !String(p.src).startsWith('lib:')) continue; const m = modelFile(root, p.src.slice(4)); if (!m) throw new Error(`模型库里没有 ${p.src.slice(4)}，先用 scene_model_search 搜`)
    const src = `models/${m.id.replace('/', '-')}.glb`; for (const d of dirs) { const to = path.join(d, src); if (!fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(m.file, to) } }
    p.src = src; credits.add(m.credit); const s = (p.turn ?? 0) % 180 ? [m.size[2], m.size[1], m.size[0]] : m.size
    // 尺寸可以只写一个数：最长边多少米
    if (typeof p.size === 'number') { const k = p.size / Math.max(...s); p.size = s.map((v) => +(v * k).toFixed(4)) } else if (Array.isArray(p.size) && !p.stretch) { const k = Math.min(...s.map((v, i) => p.size[i] / v)); p.size = s.map((v) => +(v * k).toFixed(4)) }
  }
  if (credits.size) def.credit = [...credits].join('；'); return def
}

/* ---------- 下载和整理 ---------- */
/** 连接卡住就换一条重来，最多 4 次 */
async function get(url, wait = 15000) {
  for (let n = 1; ; n++) try { const r = await fetch(url, { signal: AbortSignal.timeout(wait) }); if (!r.ok) throw Object.assign(new Error(`${url} 下载失败（${r.status}）`), { stop: r.status < 500 }); return Buffer.from(await r.arrayBuffer()) } catch (e) { if (e.stop || n >= 4) throw new Error(e.stop ? e.message : `${url} 下载超时，再运行一次会接着下`) }
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isSymbolicLink() ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
async function fetchPack(s, raw) {
  if (fs.existsSync(raw)) return; const tmp = `${raw}.part`; fs.mkdirSync(tmp, { recursive: true })
  if (s.byHand) { const zip = path.join(DIR(ROOT), 'zip', s.byHand); if (!fs.existsSync(zip)) throw new Error(`要手动下载：打开 ${s.page}，把 ${s.byHand} 放到 .models/zip/`); execFileSync('unzip', ['-qo', zip, '-d', tmp]) } else if (s.zip) { const zip = path.join(DIR(ROOT), 'zip', path.basename(s.zip)); if (!fs.existsSync(zip)) { console.log(`下载 ${s.zip}`); fs.mkdirSync(path.dirname(zip), { recursive: true }); fs.writeFileSync(zip, await get(s.zip, 60000)) } execFileSync('unzip', ['-qo', zip, '-d', tmp]) } else {
    console.log(`下载 ${s.page}`); const tree = JSON.parse(await get(`https://api.github.com/repos/${s.github}/git/trees/HEAD?recursive=1`)).tree.filter((x) => x.type === 'blob' && (s.only.test(x.path) || x.path === 'LICENSE.txt'))
    for (let i = 0; i < tree.length; i += 12) await Promise.all(tree.slice(i, i + 12).map(async (x) => { const to = path.join(tmp, path.basename(x.path)); if (!fs.existsSync(to)) fs.writeFileSync(to, await get(`https://raw.githubusercontent.com/${s.github}/HEAD/${x.path.split('/').map(encodeURIComponent).join('/')}`)) }))
  }
  fs.renameSync(tmp, raw)
}
export async function build() {
  const index = [], lib = path.join(DIR(ROOT), 'lib')
  const rawOf = (s) => path.join(DIR(ROOT), 'raw', s.id); fs.mkdirSync(path.join(DIR(ROOT), 'raw'), { recursive: true }); const got = await Promise.allSettled(SOURCES.map((s) => fetchPack(s, rawOf(s)))); got.forEach((g, i) => { if (g.status === 'rejected') console.log(`${SOURCES[i].name} 这次没下成：${g.reason.message}`) })
  for (const s of SOURCES.filter((_, i) => got[i].status === 'fulfilled')) {
    const raw = rawOf(s); let ok = 0; const bad = []
    for (const f of walk(raw).filter((x) => s.use.test(x)).sort()) {
      const name = path.basename(f).replace(/\.[^.]+$/, ''), id = `${s.id}/${toId(name.replace(/_/g, '-'))}`; if (index.some((x) => x.id === id)) continue
      try { const b = /\.obj$/i.test(f) ? objToGlb(f, s) : gltfToGlb(f, raw), i = readGlb(b), out = path.join(lib, `${id}.glb`); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, b); index.push({ id, name, pack: s.name, credit: `${s.author}, ${s.name}, CC0`, page: s.page, triangles: i.triangles, bytes: b.length, size: i.size.map((v) => +v.toFixed(3)), ...(i.doors.length ? { doors: i.doors } : {}) }); ok++ } catch (e) { bad.push(`${name}：${e.message}`) }
    }
    console.log(`${s.name}：${ok} 个${bad.length ? `，${bad.length} 个转不了（${bad.slice(0, 3).join('；')}）` : ''}`)
  }
  fs.writeFileSync(path.join(DIR(ROOT), 'index.json'), JSON.stringify(index)); return index
}
