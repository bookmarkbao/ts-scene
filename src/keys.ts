// 快捷键。学一个词的循环是：听 → 懂 → 听例句 → 动手 → 下一个，卡住了要提示。
// 同一个键在自由看、跟学、听音找物、任务、小课堂里意思都一样；W A S D 和方向键留给走动。
import { tk, tr } from './i18n.ts'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export type Command = 'hear' | 'example' | 'detail' | 'act' | 'hint' | 'next' | 'prev' | 'study' | 'find' | 'tasks' | 'book' | 'view' | 'help' | 'talk' | 'repeat' | 'quiet' | 'diary' | 'play' | 'ways'
type Key = Pick<KeyboardEvent, 'code' | 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'isComposing'>

const CODES: Record<string, Command> = {
  Space: 'hear', KeyE: 'example', KeyI: 'detail', KeyF: 'act', KeyH: 'hint', Enter: 'next', NumpadEnter: 'next', ArrowRight: 'next', ArrowLeft: 'prev',
  Digit1: 'study', Digit2: 'find', Digit3: 'tasks', Numpad1: 'study', Numpad2: 'find', Numpad3: 'tasks', Digit4: 'talk', Numpad4: 'talk', Digit5: 'play', Numpad5: 'play', KeyR: 'repeat', KeyV: 'view', KeyZ: 'quiet', KeyL: 'diary', KeyM: 'ways',
}
/** 认键的位置而不是打出来的字，开着中文输入法也能用 */
export function commandOf(e: Key, walking = false): Command | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return null
  if (e.code === 'Slash') return e.shiftKey ? 'help' : 'book'
  if (walking && e.code.startsWith('Arrow')) return null
  return CODES[e.code] ?? null
}
/* 语音输入的键：按一下开始说，再按一下说完。平时是 4，专注模式里空格也行，还可以自己定一个 */
const OWN = 'ts-scene.voice-key'
export interface VoiceKey { code: string; name: string }
export const voiceKey = (): VoiceKey | null => { try { const k = JSON.parse(localStorage.getItem(OWN) || 'null'); return k?.code && k.name ? k : null } catch { return null } }
export const setVoiceKey = (k: VoiceKey | null) => { if (k) localStorage.setItem(OWN, JSON.stringify(k)); else localStorage.removeItem(OWN) }
export const voiceName = () => voiceKey()?.name ?? '4'
export const isVoiceKey = (e: Key, quiet: boolean, own = voiceKey()) => !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.isComposing) && (e.code === own?.code || quiet && e.code === 'Space')
/** 能不能拿来当语音键。null 是还没按完（只按了 Shift 这类），空的是这个键不能用 */
export function asVoiceKey(e: Key): VoiceKey | '' | null {
  if (/^(Shift|Control|Alt|Meta|OS|CapsLock|Fn)/.test(e.code) || e.repeat) return null
  // 走动、翻页、关闭，还有浏览器自己要用的
  if (!e.code || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || /^(Key[WASD]|Arrow.*|Enter|NumpadEnter|Escape|Tab|Backspace|Delete|F\d+|Home|End|Page.*|Audio.*|Media.*)$/.test(e.code)) return ''
  const name = e.code === 'Space' ? tk('空格') : /^(Key|Digit)(.)$/.exec(e.code)?.[2] ?? (e.key.length === 1 && e.key.trim() ? e.key.toUpperCase() : e.code.replace('Numpad', 'Num '))
  return { code: e.code, name }
}
/** 小课堂的数字键盘：直接敲数字和加减乘除 */
export function padKey(key: string): string | null {
  if (/^[0-9=+]$/.test(key)) return key
  return ({ '-': '−', '*': '×', x: '×', '/': '÷', Backspace: 'C', Delete: 'C', c: 'C' } as Record<string, string>)[key] ?? null
}
/** 小课堂里这个键该点哪个按钮 */
export function lessonButton(root: Element, e: Key): HTMLElement | null {
  const find = (s: string) => root.querySelector<HTMLElement>(s), c = commandOf(e), pad = !e.metaKey && !e.ctrlKey && !e.altKey && padKey(e.key)
  if (pad) { const b = find(`[data-k="${pad}"]`); if (b) return b }
  if (c === 'hear') return find('[data-say]')
  if (c !== 'next') return null
  const main = find('.ls-foot .act:not(.plain)'), equals = e.code === 'ArrowRight' ? null : find('.eq')
  // 答题时答对了才有主按钮；没答完，回车就是「确定」。自己按着玩时，回车是等号
  return find('[data-mode="try"][aria-selected="true"]') ? main ?? equals : equals ?? main
}

/** 按钮上标的键，只在有鼠标的设备上显示 */
export const cap = (k: string) => `<kbd aria-hidden="true">${esc(k)}</kbd>`
/** 被拿去当语音键的就不标了 */
export const kbd = (k: string) => { const own = voiceKey(); return own && tr(own.name) === k ? '' : cap(k) }
const HELP: [string, [string[], string][]][] = [
  [tk('学单词'), [[[tk('空格')], tk('再听一遍')], [['E'], tk('听例句')], [['I'], tk('看意思，开关词卡')], [['F'], tk('动手：打开、拿起、坐下')], [['R'], tk('跟读例句，念完自动认')], [['H'], tk('提示位置，拉近看')], [[tk('回车'), '→'], tk('下一个、下一步')], [['←'], tk('上一个')]]],
  [tk('开始练'), [[['1'], tk('学 5 个词')], [['2'], tk('听音找物')], [['3'], tk('任务与课堂')], [['4'], tk('说英语或打字，让场景照着做')], [['5'], tk('玩一玩：搭房间、问答、下指令')], [['/'], tk('单词本，搜完按回车打开')]]],
  [tk('搭房间'), [[['M'], tk('换搭法和难度')], [[tk('回车')], tk('帮我放')], [['H'], tk('提示')]]],
  [tk('其他'), [[['V'], tk('走进去、回到俯视')], [['Z'], tk('专注模式：不显示文字，空格就是语音键')], [['L'], tk('学习记录')], [['WASD'], tk('走动，方向键也行')], [['Esc'], tk('关闭、退出')], [['?'], tk('这张表')]]],
]
/** 这个键原来是做什么的 */
export const usedFor = (name: string) => HELP.flatMap(([, rows]) => rows).find(([ks]) => ks.includes(name) && name !== '4')?.[1] ?? ''
const voiceRow = () => `<div class="voice-key"><p><b>${tr('语音输入')}</b><small>${tr('按一下开始说，再按一下说完')}</small></p><kbd>${esc(tr(voiceName()))}</kbd><button data-key="set">${tr('改按键')}</button>${voiceKey() ? `<button data-key="reset">${tr('恢复默认')}</button>` : ''}</div>`
export const helpHtml = () => `<div class="shortcuts"><h3>${tr('快捷键')}</h3><p class="lead">${tr('没打开词卡时，鼠标指着哪个物件，空格、E、I、F 就对哪个起作用。听音找物和任务里，指着它按回车就算找到；按 H 定位后直接按回车也行。')}</p>${voiceRow()}${HELP.map(([title, rows]) => `<section><h4>${tr(title)}</h4><dl>${rows.filter(([ks]) => ks.some((k) => k !== voiceKey()?.name)).map(([ks, zh]) => `<div><dt>${ks.map((k) => kbd(tr(k))).join('')}</dt><dd>${tr(zh)}</dd></div>`).join('')}</dl></section>`).join('')}</div>`
