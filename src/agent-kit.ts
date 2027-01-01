// 和 Agent 有关、场景页和后台都要用的：任务长什么样、日志怎么画、有哪些 Agent 能接。
import claude from './logos/claude.svg'
import codex from './logos/codex.svg'
import cursor from './logos/cursor.svg'
import workbuddy from './logos/workbuddy.svg'
import { copyText, esc, icon, sheet, toast, $ } from './ui'

export type TaskKind = 'words' | 'edit' | 'new' | 'remodel' | 'lang' | 'play'
export interface Log { at: number; kind: 'info' | 'say' | 'ok' | 'warn' | 'shot' | 'done'; text: string; img?: string; object?: string }
export interface Task { id: string; kind: TaskKind; scene: string | null; zh: string; brief?: string; pics?: string[]; words: { word: string; state: 'todo' | 'doing' | 'placed' | 'failed'; object?: string; as?: string; note?: string }[]; state: 'waiting' | 'done' | 'cancelled'; client: string | null; message: string; log: Log[]; createdAt: number; touchedAt: number; finishedAt?: number; run?: { pid: number; by: string; ended?: boolean } }
/** running：由页面直接调起的 Agent 还在跑；canRun：这台电脑能直接调起哪个，空的就是不能 */
export interface Info { task: Task | null; running: boolean; canRun?: string; prompt: string; clients: { name: string; at: number }[]; connect: Record<string, { snippet: string; config?: boolean; file?: string }>; options: Record<string, string>; todo: { word: string; scene: string | null }[] }

export const AGENTS = [['claude-code', 'Claude Code', claude, /claude-code/i], ['codex', 'Codex', codex, /codex/i], ['workbuddy', 'WorkBuddy', workbuddy, /workbuddy|codebuddy/i], ['claude-desktop', 'Claude Desktop', claude, /claude-ai|claude desktop/i], ['cursor', 'Cursor', cursor, /cursor/i], ['other', '其他 Agent', '', null]] as const
export const HINT: Record<string, string> = { action: '开关、打开、拿起来', check: '不像就自己重做', art: '招牌、屏幕、书封', detail: '更像，但更慢', web: '找不到才自己画', play: '像在那里过日子那样练' }
/** 打包后没有这个接口，返回 null */
export const getInfo = async (): Promise<Info | null> => { try { const r = await fetch('/api/agent'); return r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() as Info : null } catch { return null } }
export async function post<T = Record<string, never>>(op: string, args: object): Promise<T | null> {
  const r = await fetch('/api/do', { method: 'POST', body: JSON.stringify({ op, ...args }) }).then((x) => x.json()).catch(() => ({ error: '开发服务器没有响应' }))
  if (r.error) { toast(r.error); return null } return r
}

export const agentsRow = (info: Info) => `<div class="agents">${AGENTS.map(([k, l, logo, re]) => `<button type="button" data-agent="${k}"><span>${logo ? `<img src="${logo}" alt="">` : icon('plus')}${re && info.clients.some((c) => re.test(c.name)) ? '<em></em>' : ''}</span>${l}</button>`).join('')}</div>`
export const manual = (text: string) => { sheet(`<h3>浏览器不让自动复制，请手动复制</h3><textarea rows="12" readonly>${esc(text)}</textarea>`); $<HTMLTextAreaElement>('.panel textarea').select() }
/** 复制某个 Agent 的接入命令 */
export async function copyConnect(info: Info, id: string) {
  const c = info.connect[id], name = AGENTS.find((a) => a[0] === id)![1]
  if (await copyText(c.snippet)) toast(c.config ? `已复制 ${name} 的接入配置，合并进它的 MCP 设置${c.file ? `（${c.file}）` : ''}` : `已复制 ${name} 的接入命令，在终端运行一次就行`); else manual(c.snippet)
}

const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
/** [样式, 一句话, 小字] */
export function status(t: Task, running: boolean): [string, string, string] {
  if (t.state === 'done') return ['done', '做好了', `用时 ${clock((t.finishedAt ?? t.touchedAt) - t.createdAt)}`]; if (t.state === 'cancelled') return ['off', '已结束', '做好的都保留着']
  if (running) return ['wait', `${t.run?.by ?? 'Agent'} 正在做`, clock(Date.now() - t.createdAt)]; if (t.run?.ended) return ['idle', `${t.run.by} 停下了`, '做好的都在，可以接着做']
  if (!t.client) return ['wait', '等你粘贴给 Agent', `任务已建好 · ${clock(Date.now() - t.createdAt)}`]
  const idle = Date.now() - t.touchedAt; return idle > 180000 ? ['idle', `${t.client} 有一会儿没动静了`, `${Math.floor(idle / 60000)} 分钟前还在，去它那边看看是不是在等你确认`] : ['wait', `${t.client} 正在做`, clock(Date.now() - t.createdAt)]
}
export const wordRow = (t: Task) => t.words.length ? `<div class="wordrow"><small>${t.words.filter((w) => w.state === 'placed').length}/${t.words.length}</small>${t.words.map((w) => `<button class="${w.state}" ${w.object && w.state === 'placed' ? `data-show="${esc(w.object)}"` : 'disabled'} title="${esc(w.note ?? '')}">${esc(w.as && w.as !== w.word ? `${w.word} ${w.as}` : w.word)}</button>`).join('')}</div>` : ''
export const logRows = (t: Task) => `<ol class="logs" role="log">${t.log.map((l) => `<li class="${l.kind}"><time>${new Date(l.at).toTimeString().slice(0, 5)}</time><div>${esc(l.text)}${l.img ? `<a href="/${esc(l.img)}" target="_blank" rel="noopener"><img src="/${esc(l.img)}" alt="截图"></a>` : ''}</div></li>`).join('')}${t.state === 'waiting' && !t.run?.ended ? '<li class="typing"><time></time><div><span></span><span></span><span></span></div></li>' : ''}</ol>`
/** 换上新的日志：本来就在最下面的，继续跟到最下面 */
export function keepScroll(box: HTMLElement, draw: () => void) {
  const old = box.querySelector('.logs'), stick = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 60, top = old?.scrollTop ?? 0; draw()
  const now = box.querySelector('.logs'); if (!now) return; now.scrollTop = stick ? now.scrollHeight : top; now.querySelectorAll('img').forEach((i) => { i.onload = () => { if (stick) now.scrollTop = now.scrollHeight } })
}
