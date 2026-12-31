import type { Thing } from './build'

type Point = Pick<PointerEvent, 'pointerType' | 'clientX' | 'clientY' | 'timeStamp'>
export function switchable(t: Thing) {
  const type = t.def.action?.type
  return type === 'open' || type === 'toggle'
}

/** 只配对同一实例上的相邻两次轻点，同名的两个柜子也要分开。 */
export function isDoubleTap(first: Point, next: Point, target: Thing, other: Thing) {
  const elapsed = next.timeStamp - first.timeStamp
  return target === other && first.pointerType === next.pointerType && elapsed >= 0 && elapsed <= TAP_MS &&
    Math.hypot(first.clientX - next.clientX, first.clientY - next.clientY) <= (next.pointerType === 'touch' ? 28 : 12)
}

const TAP_MS = 330

/** 第一下即时高亮，等第二下的窗口结束再弹卡，避免手指第二下点到卡片或移动后的场景。 */
export function createTapPair(single: (t: Thing) => void, double: (t: Thing) => void) {
  let pending: { thing: Thing; point: Point; timer: number } | null = null
  function cancel() {
    if (!pending) return false
    clearTimeout(pending.timer)
    pending = null
    return true
  }
  function hit(thing: Thing, point: Point) {
    const pair = pending && isDoubleTap(pending.point, point, pending.thing, thing)
    cancel()
    if (pair) return double(thing)
    const timer = window.setTimeout(() => { pending = null; single(thing) }, TAP_MS)
    pending = { thing, point, timer }
  }
  return { hit, cancel }
}
