// 选语言：自己选过的，没选过就看浏览器设的是什么。content/lang/ 里有哪几个文件就能选哪几种，用到才下载。
import { useLang } from './i18n.ts'

const files = import.meta.glob<{ default: Record<string, string> }>('../content/lang/*.json'), KEY = 'ts-scene.lang'
export const LANGS = ['zh', ...Object.keys(files).map((f) => f.replace(/^.*\/|\.json$/g, ''))]
/** 用它自己的文字写：日本語、한국어 */
export const nameOf = (id: string) => { try { return new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id } catch { return id } }
function chosen() {
  const kept = localStorage.getItem(KEY); if (kept && LANGS.includes(kept)) return kept
  return (navigator.languages ?? [navigator.language]).map((l) => l.split('-')[0]).find((l) => LANGS.includes(l)) ?? 'zh'
}
/** 要在别的代码之前跑完：各处的文字是载入时就写好的 */
export async function startLang() {
  const id = chosen(); if (id === 'zh') return
  try { useLang(id, (await files[`../content/lang/${id}.json`]()).default); document.documentElement.lang = id } catch (e) { console.warn('语言没有下载下来', e) }
}
export function setLang(id: string) { localStorage.setItem(KEY, id); location.reload() }
