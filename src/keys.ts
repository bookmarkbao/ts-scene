// 快捷键。学一个词的循环是：听 → 懂 → 听例句 → 动手 → 下一个，卡住了要提示。
// 同一个键在自由看、跟学、听音找物、任务、小课堂里意思都一样；W A S D 和方向键留给走动。
export type Command = 'hear' | 'example' | 'detail' | 'act' | 'hint' | 'next' | 'prev' | 'study' | 'find' | 'tasks' | 'book' | 'view' | 'help'
type Key = Pick<KeyboardEvent, 'code' | 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'isComposing'>

const CODES: Record<string, Command> = {
  Space: 'hear', KeyE: 'example', KeyI: 'detail', KeyF: 'act', KeyH: 'hint', Enter: 'next', NumpadEnter: 'next', ArrowRight: 'next', ArrowLeft: 'prev',
  Digit1: 'study', Digit2: 'find', Digit3: 'tasks', Numpad1: 'study', Numpad2: 'find', Numpad3: 'tasks', KeyV: 'view',
}
/** 认键的位置而不是打出来的字，开着中文输入法也能用 */
export function commandOf(e: Key, walking = false): Command | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return null
  if (e.code === 'Slash') return e.shiftKey ? 'help' : 'book'
  if (walking && e.code.startsWith('Arrow')) return null
  return CODES[e.code] ?? null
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
export const kbd = (k: string) => `<kbd aria-hidden="true">${k}</kbd>`
const HELP: [string, [string[], string][]][] = [
  ['学单词', [[['空格'], '再听一遍'], [['E'], '听例句'], [['I'], '看意思，开关词卡'], [['F'], '动手：打开、拿起、坐下'], [['H'], '提示位置，拉近看'], [['回车', '→'], '下一个、下一步'], [['←'], '上一个']]],
  ['开始练', [[['1'], '学 5 个词'], [['2'], '听音找物'], [['3'], '任务与课堂'], [['/'], '单词本，搜完按回车打开']]],
  ['其他', [[['V'], '走进去、回到俯视'], [['WASD'], '走动，方向键也行'], [['Esc'], '关闭、退出'], [['?'], '这张表']]],
]
export const helpHtml = () => `<div class="shortcuts"><h3>快捷键</h3><p class="lead">没打开词卡时，鼠标指着哪个物件，空格、E、I、F 就对哪个起作用。听音找物和任务里，指着它按回车就算找到；按 H 定位后直接按回车也行。</p>${HELP.map(([title, rows]) => `<section><h4>${title}</h4><dl>${rows.map(([ks, zh]) => `<div><dt>${ks.map(kbd).join('')}</dt><dd>${zh}</dd></div>`).join('')}</dl></section>`).join('')}</div>`
