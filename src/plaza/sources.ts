// 广场的东西从哪来：这个网站自带的、同一个后台上大家放的、公共仓库，和自己加的别人的仓库。
// 仓库就是一个能打开的网址，指向 index.json（格式见 server/schema.mjs 的 PLAZA，怎么做见 scripts/plaza.mjs）。
import { CARD, PLAZA } from '../../server/schema.mjs'
import type { Card } from '../../scripts/share.mjs'
import { tr } from '../i18n.ts'
import { SERVER } from '../speak'

/** src 是清单的地址，of 是在那个仓库里的编号 */
export interface Listed extends Card { src: string; of: string }
export interface Source { url: string; name: string; mine?: boolean; error?: string; count: number }
/** 这个项目的公共仓库，投稿见 CONTRIBUTING.md */
const PUBLIC = 'https://bookmarkbao.github.io/ts-scene/plaza/index.json', KEY = 'ts-scene.plazas'
const HOME = new URL(`${import.meta.env.BASE_URL}plaza/index.json`, location.href).href, SHARED = new URL('api/plaza/index.json', location.href).href
export const shared = (c: { src: string }) => c.src === SHARED
export const readOwn = (): { url: string; name: string }[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x?.url === 'string') : [] } catch { return [] } }
const writeOwn = (v: { url: string; name: string }[]) => localStorage.setItem(KEY, JSON.stringify(v))
export const dropSource = (url: string) => writeOwn(readOwn().filter((x) => x.url !== url))

export const local = (url: string) => new URL(url).origin === location.origin
/** 别的网站：不带登录信息，也不告诉它从哪来 */
export async function get(url: string, signal?: AbortSignal) {
  let r: Response
  try { r = await fetch(url, local(url) ? { signal } : { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' }) } catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new Error(local(url) || !navigator.onLine ? tr('连不上，请检查网络') : tr('这个网址不让别的网页读取，或者连不上。可以先下载成文件，再用「从文件导入」')) }
  if (!r.ok) throw new Error(tr('没有打开（{0}）', r.status)); return r
}
const http = (u: string, base: string) => { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href : '' } catch { return '' } }
export function readList(v: unknown, src: string): { name: string; cards: Listed[] } {
  const p = PLAZA.safeParse(v); if (!p.success) throw new Error(tr('这个网址不是场景仓库，也不是场景包'))
  // 某一条写坏了只跳过它
  const cards = p.data.scenes.flatMap((x: unknown) => { const c = CARD.safeParse(x); if (!c.success) return []; const d = c.data as Card; return [{ ...d, of: d.id, src, shots: d.shots.map((s) => http(s, src)).filter(Boolean), url: d.url && http(d.url, src) } as Listed] })
  return { name: p.data.name || new URL(src).hostname, cards }
}
async function load(url: string) { const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12_000); try { return readList(await (await get(url, stop.signal)).json(), url) } catch (e) { throw (e as Error).name === 'AbortError' ? new Error(tr('太久没有回应')) : e instanceof SyntaxError ? new Error(tr('这个网址不是场景仓库，也不是场景包')) : e } finally { clearTimeout(t) } }

/** 逐个仓库读，读到一个就给一个，坏掉一个不影响别的 */
export async function browse(found: (cards: Listed[], sources: Source[]) => void) {
  const own = readOwn(), urls = [...new Set([HOME, ...(SERVER ? [SHARED] : []), ...(HOME === PUBLIC ? [] : [PUBLIC]), ...own.map((x) => x.url)])], cards = new Map<string, Listed[]>(), sources = new Map<string, Source>()
  const tell = () => found(urls.flatMap((u) => cards.get(u) ?? []), urls.flatMap((u) => sources.get(u) ?? []))
  await Promise.all(urls.map(async (url) => {
    const mine = own.find((x) => x.url === url), name = mine?.name || (url === SHARED ? tr('同一个后台') : tr('公共广场'))
    // 自带的场景每个地方都有，只列自己这边的
    try { const r = await load(url), list = r.cards.filter((c) => url === HOME || !c.builtin); cards.set(url, list); if (url !== HOME || HOME === PUBLIC) sources.set(url, { url, name, mine: !!mine, count: list.filter((c) => !c.builtin).length }) } catch (e) { if (url !== HOME) sources.set(url, { url, name, mine: !!mine, count: 0, error: (e as Error).message }) }
    tell()
  }))
}
/** 贴进来的网址：场景包返回内容，仓库就记下来 */
export async function open(text: string): Promise<{ pack: Uint8Array; url: string } | { added: string; count: number }> {
  const url = http(text.trim(), 'https://x.invalid/'); if (!url || new URL(url).hostname === 'x.invalid') throw new Error(tr('请贴一个完整的网址，以 https:// 开头'))
  const r = await get(url), b = new Uint8Array(await r.arrayBuffer()); if (b[0] === 0x50 && b[1] === 0x4b) return { pack: b, url }
  let v: unknown; try { v = JSON.parse(new TextDecoder().decode(b)) } catch { throw new Error(tr('这个网址不是场景仓库，也不是场景包')) }
  const { name, cards } = readList(v, url); writeOwn([...readOwn().filter((x) => x.url !== url), { url, name: name.slice(0, 40) }]); return { added: name, count: cards.length }
}
