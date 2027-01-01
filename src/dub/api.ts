export interface VoiceInfo { name: string; zh: string; tagline: string; category: string }
/** left 是还在排队的，old 是换音色前配的，error 是队列为什么停下了 */
export interface DubSet { id: string; name: string; voice: VoiceInfo; rev: number; at: number; avatar: boolean; done: number; old: number; total: number; failed: number; left: number; error: string }
export interface Overview { sets: DubSet[]; using: string; speech: { ok: boolean; message?: string } }
/** have：句子 → [几秒, 是不是现在的音色, 什么时候配的] */
export interface Progress { set: DubSet; have: Record<string, [number, 0 | 1, number]>; failed: Record<string, string>; /** 太长时不带，按配好的自己减 */ queue: string[] | null }
export type Kind = 'word' | 'example' | 'task' | 'find' | 'action' | 'lesson' | 'talk' | 'play'
export interface Line { key: string; en: string; zh: string; kind: Kind; scenes: string[] }
export interface Lines { scenes: Record<string, string>; lines: Line[] }

export async function call<T>(method: string, path = '', body?: unknown): Promise<T> {
  let r: Response
  try { r = await fetch(`api/dub${path}`, { method, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) }) } catch { throw new Error('连不上图舌场景，请检查网络') }
  const v = await r.json().catch(() => null)
  if (!r.ok || !v) throw new Error(v?.error || `没有成功（HTTP ${r.status}）`)
  return v as T
}
export const loadLines = async (): Promise<Lines> => { const r = await fetch('scenes/lines.json'); if (!r.ok) throw new Error('读不到要配音的内容'); return r.json() }
