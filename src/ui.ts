import { tr } from './i18n.ts'

const ICON: Record<string, string> = {
  star: '<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.050 5.900L12 16.900l-5.250 2.800 1.050-5.900-4.300-4.100 5.900-.8z" fill="currentColor"/>',
  tap: '<path d="M9 11.500V5a1.750 1.750 0 0 1 3.500 0v5.500l4.700.9a2.300 2.300 0 0 1 1.850 2.600l-.7 4.200a3 3 0 0 1-3 2.500h-3.100a4 4 0 0 1-3.200-1.600L5.400 14.500a1.600 1.600 0 0 1 2.400-2.100z"/><path d="M5.500 6.500a5.500 5.500 0 0 1 10.500 0"/>',
  hand: '<path d="M8 12.500V5.500a1.500 1.500 0 0 1 3 0V11M11 10.500V4a1.500 1.500 0 0 1 3 0v6.500M14 11V5.500a1.500 1.500 0 0 1 3 0v8.500a7 7 0 0 1-7 7c-2.200 0-3.600-.9-4.700-2.600L2.900 14.600a1.500 1.500 0 0 1 2.400-1.700L8 15.500"/>',
  blocks: '<rect x="3.500" y="12.500" width="8" height="8" rx="1.500"/><rect x="12.500" y="12.500" width="8" height="8" rx="1.500"/><rect x="8" y="3.500" width="8" height="8" rx="1.500"/>',
  ask: '<path d="M20 11.500a8 7.500 0 0 1-11.500 6.700L4 19.500l1.300-3.800A7.300 7.300 0 0 1 4 11.500a8 7.500 0 0 1 16 0z"/><path d="M10 9.500a2 2 0 1 1 2.900 1.800c-.6.3-.9.700-.9 1.300M12 14.700h.01"/>',
  sound: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  chat: '<path d="M14 4H5a2.5 2.5 0 0 0-2.5 2.5v5A2.5 2.5 0 0 0 5 14h1v3.5L10 14h4a2.5 2.5 0 0 0 2.5-2.5v-5A2.5 2.5 0 0 0 14 4z"/><path d="M19.5 9A2.5 2.5 0 0 1 21.5 11.5v4A2.5 2.5 0 0 1 19 18v3l-3.500-3h-3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3.500 6 3.500 9s-.5 6-3.500 9c-3-3-3.500-6-3.500-9S9 6 12 3z"/>',
  keys: '<rect x="2.5" y="6" width="19" height="12.5" rx="2.5"/><path d="M6.500 10h.01M10.200 10h.01M13.800 10h.01M17.500 10h.01M8 14.500h8"/>',
  send: '<path d="M12 19V5m-6.500 6.500L12 5l6.500 6.500"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>', play: '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.500" fill="currentColor"/>', pause: '<path d="M9 6v12M15 6v12" stroke-width="3"/>',
  moon: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>',
  redo: '<path d="M19.500 12a7.500 7.500 0 1 1-2.400-5.500L20 9M20 4v5h-5"/>', out: '<path d="M12 15V4m-4 4 4-4 4 4M5 14v5h14v-5"/>', into: '<path d="M12 4v11m-4-4 4 4 4-4M5 14v5h14v-5"/>', pen: '<path d="m5 19 1-4L16 5l3 3L9 18z"/>', cloud: '<path d="M7 18.500a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.500 1.500 3.800 3.800 0 0 1-.500 7.500z"/>',
  down: '<path d="m6 9 6 6 6-6"/>', next: '<path d="m9 5 7 7-7 7"/>', prev: '<path d="m15 5-7 7 7 7"/>',
  book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14"/>',
  listen: '<path d="M3 16v-4a9 9 0 0 1 18 0v4"/><rect x="3" y="12" width="5" height="8" rx="2"/><rect x="16" y="12" width="5" height="8" rx="2"/>',
  focus: '<path d="M8 3H4v4M16 3h4v4M8 21H4v-4M16 21h4v-4"/><circle cx="12" cy="12" r="4"/>',
  tag: '<path d="M3 4h10l8 8-9 9-9-9Z"/><circle cx="8" cy="9" r="1"/>',
  layers: '<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  speaker: '<path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18 6a9 9 0 0 1 0 12"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', home: '<path d="m4 11 8-7 8 7v9h-5v-6H9v6H4z"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', bulb: '<path d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.900.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4.500A1.500 1.500 0 0 1 3 13.500v-9A1.500 1.500 0 0 1 4.500 3h9A1.500 1.500 0 0 1 15 4.500V5"/>', check: '<path d="m5 12.5 4.500 4.500L19 7.500"/>', eyeoff: '<path d="M4 4l16 16M9.900 5.700A9 9 0 0 1 12 5.500c5 0 8.300 4.200 9 6.500a11 11 0 0 1-2.600 3.800M6.300 7.700A11 11 0 0 0 3 12c.7 2.300 4 6.500 9 6.500 1.500 0 2.900-.4 4.100-1M10 10a2.800 2.800 0 0 0 4 4"/>', trash: '<path d="M4 7h16M9.500 7V4.500h5V7M6.500 7l.8 12.5h9.400L17.500 7M10 11v5M14 11v5"/>', log: '<path d="M5 5h14v11H10l-5 4zM9 9h6M9 12h4"/>', cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>', flag: '<path d="M5 21V4h12.5l-2.5 4.25 2.5 4.25H5"/>', feet: '<ellipse cx="8" cy="8" rx="3" ry="5" transform="rotate(-15 8 8)"/><ellipse cx="17" cy="14" rx="3" ry="5" transform="rotate(15 17 14)"/><path d="m7 16 1 3m8 3 1-2"/>', above: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 12h18M12 3v18"/>', more: '<path d="M4 8h4m4 0h8M4 16h10m4 0h2"/><circle cx="10" cy="8" r="2"/><circle cx="16" cy="16" r="2"/>', frame: '<rect x="5.5" y="5.5" width="13" height="13" rx="2.5"/><path d="M2.5 7V4.5a2 2 0 0 1 2-2H7M17 2.5h2.5a2 2 0 0 1 2 2V7M21.5 17v2.5a2 2 0 0 1-2 2H17M7 21.5H4.5a2 2 0 0 1-2-2V17"/>',
}
/** 话筒加一颗星，和图舌Talk 的语音助手一样。底色由外面给 */
export const VOICE = '<svg class="voice" viewBox="0 0 48 48" aria-hidden="true"><rect x="17" y="11" width="11" height="17" rx="5.5"/><path class="arc" d="M12.5 23.500a10 10 0 0 0 20 0M22.5 33.500V38"/><path d="M35.250 8c.8 4.030 1.720 4.950 5.750 5.750-4.030.8-4.950 1.720-5.750 5.750-.8-4.030-1.720-4.950-5.750-5.750 4.030-.8 4.950-1.720 5.750-5.750z"/></svg>'
export const icon = (n: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`
export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** 单词、例句的译文；还没有的写明待补，不拿别的语言顶替 */
export const mean = (zh: string) => zh ? esc(zh) : `<em class="todo">${tr('译文待补')}</em>`
/** 跟在英文后面的（译文），没有就不写 */
export const aside = (zh: string) => zh ? tr('（{0}）', esc(zh)) : ''

/** 弹层和提示的外壳，每个页面放一份：头部固定，中间滚动 */
export const FRAME = `<div class="sheet" hidden><div class="dialog" role="dialog" tabindex="-1" aria-modal="true"><header class="sheet-head"><div class="sheet-title"></div><button class="round x" data-close aria-label="${tr('关闭')}">${icon('close')}</button></header><div class="sheet-sub" hidden></div><div class="panel"></div></div></div>
<div class="toast" role="status" hidden></div>`

let timer = 0
/** 浮层提示；给了 undo 就带「撤销」，也可以换成别的字。must 的在专注模式里也显示：不说就没法继续 */
export function toast(s: string, undo?: () => void, must = false, label = tr('撤销')) {
  const el = $('.toast'); el.classList.toggle('must', must); el.textContent = s; el.hidden = false; clearTimeout(timer); timer = window.setTimeout(() => { el.hidden = true }, undo ? 8000 : 4500)
  if (undo) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { el.hidden = true; undo() }; el.append(b) }
}
let opener: HTMLElement | null = null
/** side：电脑上从右边滑出的抽屉，手机上和别的一样是底部弹层 */
export function sheet(html: string, side = false) {
  const dialog = $('.dialog'), panel = $('.panel'), title = $('.sheet-title'), sub = $('.sheet-sub')
  if ($('.sheet').hidden) opener = document.activeElement as HTMLElement
  dialog.onclick = null; panel.onclick = null
  $('.sheet').classList.toggle('side', side)
  title.innerHTML = ''; sub.innerHTML = ''; sub.hidden = true
  panel.innerHTML = html
  const wh = panel.querySelector<HTMLElement>('.wordhead')
  if (wh) {
    const h3 = wh.querySelector('h3')
    if (h3) title.append(h3)
    sub.append(wh); sub.hidden = false
  } else if (panel.firstElementChild?.matches('.seg')) {
    title.append(panel.firstElementChild)
  } else {
    const h3 = panel.querySelector('h3')
    if (h3) title.append(h3)
  }
  $('.sheet').hidden = false
  panel.scrollTop = 0
  dialog.setAttribute('aria-label', title.querySelector('h3, [aria-selected=true]')?.textContent ?? tr('详情'))
  dialog.focus({ preventScroll: true })
}
/** Tab 键只在弹层里转 */
export function trapFocus(e: KeyboardEvent) {
  if ($('.sheet').hidden || e.key !== 'Tab') return
  const list = Array.from($('.dialog').querySelectorAll<HTMLElement>('button, input, a[href], textarea, select')).filter(el => el.offsetWidth && !el.matches(':disabled'))
  const first = list[0], last = list[list.length - 1]
  if (e.shiftKey && (document.activeElement === first || document.activeElement === $('.dialog'))) { e.preventDefault(); last?.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
}
export function closeSheet() {
  if ($('.sheet').hidden) return
  $('.sheet').hidden = true
  opener?.focus({ preventScroll: true })
  opener = null
}
/** 手机用局域网地址打开时没有 navigator.clipboard，退回老办法 */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { /* 换下面的办法 */ }
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy') } catch { ok = false } t.remove(); return ok
}
