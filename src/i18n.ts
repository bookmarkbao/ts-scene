// 界面文字和内容的译文。界面的原文是中文，tr 有译文就用译文。
// 这里不碰浏览器，打包和后台列小课堂的句子时也会用到；选语言、下载语言文件在 lang.ts。
import type { ObjectDef, SceneDef, Mission, Lang } from './types'

/** 正在用的语言，zh 是中文 */
export let lang = 'zh'
let ui: Record<string, string> = {}
export function useLang(id: string, texts: Record<string, string>) { lang = id; ui = texts }

/** 韩语的助词看前一个字有没有收音 */
const closed = (s: string) => { const c = s.replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}]+$/u, '').slice(-1), n = c.charCodeAt(0); return n >= 0xac00 && n <= 0xd7a3 ? (n - 0xac00) % 28 > 0 : /[013678lmn]/i.test(c) }
/** 界面上的字。{0} 填第一个参数，{0:은/는} 是韩语助词。scripts/lang.mjs 靠 tr 和 tk 后面的单引号找出要翻译的，里面只能直接写字 */
export const tr = (zh: string, ...args: (string | number)[]) => (ui[zh] || zh).replace(/\{(\d)(?::([^/}]*)\/([^}]*))?\}/g, (_, i: string, a?: string, b?: string) => { const v = String(args[+i] ?? ''); return a === undefined ? v : v + (closed(v) ? a : b) })
/** 只是标上「这句要翻译」，用的时候再 tr */
export const tk = (zh: string) => zh

/** 换成正在用的语言。没有译文就留空，不拿中文顶替；返回还缺不缺 */
const pick = <K extends string>(o: { lang?: Lang<K> }, k: K) => o.lang?.[lang]?.[k] ?? ''
export function localize(s: SceneDef & { objects: Record<string, ObjectDef>; missions?: Mission[] }) {
  if (lang === 'zh') return false
  let lack = false; const get = <K extends string>(o: { lang?: Lang<K> }, k: K) => { const v = pick(o, k); if (!v) lack = true; return v }
  s.zh = get(s, 'title'); for (const r of s.rooms ?? []) r.zh = get(r, 'title'); for (const t of s.talks ?? []) t.zh = get(t, 'title'); for (const p of s.plays ?? []) { p.zh = get(p, 'title'); for (const a of p.asks ?? []) a.zh = get(a, 'ask') }
  for (const o of Object.values(s.objects)) if (!o.fixed) { o.zh = get(o, 'word'); o.example = { ...o.example, zh: get(o, 'example') } }
  for (const m of s.missions ?? []) { m.zh = get(m, 'title'); for (const x of m.steps) { x.zh = get(x, 'say'); x.doneZh = get(x, 'done') } }
  return lack
}
export const localTitle = <T extends { zh: string; lang?: Lang<'title'> }>(e: T): T => lang === 'zh' ? e : { ...e, zh: pick(e, 'title') }
