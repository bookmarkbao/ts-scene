import type { Thing } from './build'
import type { Stage } from './stage'
import { tr } from './i18n.ts'
import { esc, icon } from './ui'

/** 视角停稳后再放标注。先投影再做遮挡检测，避免给柜子里、墙后面的东西贴标签。 */
export function createLabels(stage: Stage, layer: HTMLElement, candidates: () => Thing[], tap: (t: Thing) => void) {
  let timer = 0, hint: Thing | null = null
  function render() {
    const w = layer.clientWidth, h = layer.clientHeight
    const spots: { x: number; y: number; width: number }[] = []
    const list = hint ? [hint] : candidates()
    let tests = 0
    for (const t of list) {
      if (!stage.shown(t)) continue
      const { x, y, visible, size } = stage.project(t)
      const width = hint ? 48 : 44 + t.def.word.length * 8
      if (!visible || x < width / 2 + 4 || x > w - width / 2 - 4 || y < 64 || y > h - 10) continue
      if (!hint) {
        if (size > 3 || size < 0.09 || t.def.word.length > 14 || y < 165 || y > h - 120) continue
        if (spots.some(p => Math.abs(p.x - x) < (width + p.width) / 2 + 24 && Math.abs(p.y - y) < 102)) continue
        if (++tests > 18) break
        if (stage.pick(x, y, 0) !== t) continue
      }
      const b = document.createElement('button')
      b.className = hint ? 'pin hint' : 'pin'
      b.style.left = x + 'px'; b.style.top = y + 'px'
      b.innerHTML = hint ? icon('focus') : icon('speaker') + '<span lang="en">' + esc(t.def.word) + '</span>'
      b.setAttribute('aria-label', hint ? tr('点选提示的物件') : tr('听 {0}', t.def.word))
      b.onclick = () => tap(t)
      layer.append(b)
      spots.push({ x, y, width })
      if (spots.length >= (w > 700 ? 5 : 3)) break
    }
  }
  function refresh() {
    clearTimeout(timer)
    layer.replaceChildren()
    timer = window.setTimeout(render, 140)
  }
  return { refresh, mark(t: Thing | null) { hint = t; refresh() } }
}
