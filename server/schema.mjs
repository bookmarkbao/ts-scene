// 场景包里允许有什么。包可能是别人做的：没列在这里的字段一律丢掉，类型不对就不收。
// src/types.ts 加了新字段，这里也要加，不然导出再导入会丢（scripts/scenes.test.mjs 会查）。
import { z } from 'zod'

const n = z.number().min(-1e5).max(1e5), small = z.number().min(-1e3).max(1e3), whole = z.number().int().min(0).max(1e7)
const vec = z.tuple([small, small, small]), pair = z.tuple([small, small]), four = z.tuple([small, small, small, small])
const text = (max) => z.string().max(max), name = text(80), say = text(300), color = z.string().regex(/^#[0-9a-f]{6}$/i), flag = z.boolean()
const list = (t, max) => z.array(t).max(max), opt = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.optional()]))
const key = z.string().regex(/^[a-z0-9\u4e00-\u9fff-]{1,80}$/i).refine((v) => v !== 'constructor')
/** 译文：{ ja: { word, example } } */
const lang = (...keys) => z.record(z.string().regex(/^[a-z]{2,3}$/), z.object(opt(Object.fromEntries(keys.map((k) => [k, say])))))
const show = z.enum(['walk', 'over']), points = list(z.array(small).min(2).max(6), 600)
const move = z.object({ part: name, ...opt({ pivot: vec, rot: vec, slide: vec, spin: vec, with: name }) })

const part = z.object({
  shape: z.enum(['box', 'rbox', 'cyl', 'sphere', 'torus', 'lathe', 'tube', 'image', 'extrude', 'loft', 'mesh', 'model']),
  ...opt({
    size: vec, at: vec, rot: vec, color, r: small, top: small, seg: z.number().int().min(3).max(96), profile: list(pair, 400), points: list(vec, 400), thick: z.union([small, list(small, 400)]), closed: flag,
    outline: points, holes: list(points, 40), depth: small, bevel: small, rings: points, wall: small, open: flag, smooth: flag, bend: small, gloss: small, tex: z.enum(['wood', 'brushed', 'fabric', 'leaf']), grain: z.enum(['x', 'y', 'z']),
    mirror: z.enum(['x', 'z']), repeat: z.object({ n: z.number().int().min(1).max(60), ...opt({ step: vec, turn: small }) }), turn: small, stretch: flag, src: text(200), name, metal: small, opacity: small, glow: small, when: z.enum(['on', 'off']), show, face: four, shadow: flag, v: z.tuple([whole, whole]), i: z.tuple([whole, whole]),
  }),
})
export const OBJECT = z.object({
  word: name.min(1), zh: name.min(1), ipa: name, example: z.object({ en: say, zh: say }), place: z.object({ on: list(name, 8), ...opt({ height: small, turn: small }) }), parts: list(part, 600).min(1),
  ...opt({
    lang: lang('word', 'example'), aliases: list(name, 20), scenes: list(name, 50), surfaces: list(z.object({ kind: name, y: small, x: pair, z: pair, clear: small.optional() }), 60),
    action: z.object({ type: z.enum(['toggle', 'open', 'pick', 'do', 'sit']), ...opt({ label: list(name, 2), say: list(say, 2), move: list(move, 60), start: flag, need: name, eye: vec, yaw: small, pitch: small }) }),
    lesson: name, mesh: z.object({ v: whole, i: whole, scale: n }), moves: list(move, 60), fixed: flag, far: flag, show, thru: flag, holds: flag,
    home: z.object({ at: vec, ...opt({ ry: small, on: key, part: name }) }), face: four, credit: text(1000),
  }),
})
const zones = list(four, 200)
/** 练习主题，见 src/play-rules.ts */
export const PLAYS = list(z.object({ id: key, title: name, zh: name, level: z.enum(['kid', 'teen', 'adult']), game: z.enum(['pop', 'find', 'ask', 'say']), words: list(name, 12), ...opt({ asks: list(z.object({ word: name, en: say, zh: say, lang: lang('ask').optional() }), 12), lang: lang('title') }) }), 60)
export const SCENE = z.object({
  title: text(40).min(1), zh: text(40).min(1),
  room: z.object({ w: small, d: small, h: small, ...opt({ floor: z.enum(['wood', 'tile']), wall: color, wainscot: color, shell: flag, sun: small, zones, walls: list(z.tuple([small, small, small, small, small]), 200), windows: list(z.object({ wall: z.enum(['left', 'back']), at: small, w: small, h: small, y: small }), 40) }) }),
  items: list(z.object({ object: key, at: vec, ...opt({ ry: small, pin: flag, hidden: flag, room: key, plain: flag }) }), 3000),
  ...opt({ lang: lang('title'), rooms: list(z.object({ id: key, title: name, zh: name, center: pair, size: small, walk: four, zones, lang: lang('title').optional() }), 40), view: z.object({ dir: vec, target: vec, fit: small }), talks: list(z.object({ id: key, title: name, zh: name, goal: text(900), ...opt({ who: say, lang: lang('title') }) }), 40), plays: PLAYS }),
})
export const MISSIONS = list(z.object({ id: key, title: name, zh: name, lang: lang('title').optional(), steps: list(z.object({ word: name, do: z.enum(['on', 'off']).optional(), say, zh: say, done: say, doneZh: say, lang: lang('say', 'done').optional() }), 40) }), 300)

/* ---------- 场景广场 ---------- */
const both = z.object({ zh: text(600).catch(''), en: text(600).catch('') }), link = text(2000), count = z.number().int().min(0).max(1e6)
/** 分享时写的介绍，在场景包的 pack.json 里。老的包没有，写错了也不影响导入 */
export const ABOUT = z.object({ about: both.catch({ zh: '', en: '' }), author: text(40).catch(''), from: z.object({ title: name, zh: name.catch(''), author: name.catch('') }).nullable().catch(null), shots: z.number().int().min(0).max(8).catch(0) })
/** 广场上的一条。清单可能来自别人的网站，多的字段丢掉 */
export const CARD = z.object({
  id: z.string().regex(/^[a-z0-9\u4e00-\u9fff-]{1,80}$/i), title: text(40).min(1), zh: text(40), about: both.catch({ zh: '', en: '' }), author: text(40).catch(''), from: ABOUT.shape.from,
  words: list(z.object({ w: name, zh: name, r: key.optional().catch(undefined) }), 1500), rooms: list(z.object({ id: key, title: name, zh: name }), 40).catch([]), missions: list(z.object({ title: name, zh: name }), 300).catch([]),
  acts: count.catch(0), lessons: count.catch(0), credits: list(text(1000), 600).catch([]), voice: z.object({ name, count }).nullable().catch(null),
  shots: list(link, 8).catch([]), url: link.optional(), bytes: z.number().min(0).max(1e10).catch(0), v: text(60).catch(''), at: z.number().catch(0), builtin: flag.optional().catch(undefined), mine: flag.optional().catch(undefined),
})
/** 仓库的清单 index.json */
export const PLAZA = z.object({ format: z.literal('ts-scene-plaza'), version: z.literal(1), name: text(60).catch(''), scenes: z.array(z.unknown()).max(5000) })

/** 按规矩读一份；不合规矩时说清楚是哪个文件的哪一处 */
export function read(schema, buf, where) {
  let v; try { v = JSON.parse(typeof buf === 'string' ? buf : new TextDecoder().decode(buf)) } catch { throw new Error(`场景包里的 ${where} 读不出来`) }
  const r = schema.safeParse(v); if (r.success) return r.data
  throw new Error(`场景包里的 ${where} 内容不对：${r.error.issues[0]?.path.join('.') || '格式'}`)
}
