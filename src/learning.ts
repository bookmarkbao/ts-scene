import type { Thing } from './build'

/** 同一个词可能对应几件物品。先按房间筛选再去重，保留本房间那一件。 */
export const wid = (t: Thing) => t.def.word.toLowerCase().replace(/[^a-z0-9]+/g, '-')
export function distinct(items: Thing[]) {
  const ids = new Set<string>()
  return items.filter(t => {
    const id = wid(t)
    if (ids.has(id)) return false
    ids.add(id)
    return true
  })
}

export function shuffle<T>(items: T[]) {
  const list = [...items]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

/** 跟学优先新词，直接测验优先复习和已看过的词。 */
export function sample(items: Thing[], seen: Set<string>, review: Set<string>, study: boolean) {
  const rank = (t: Thing) => study ? Number(seen.has(wid(t))) : review.has(wid(t)) ? 0 : seen.has(wid(t)) ? 1 : 2
  return distinct(shuffle(items)).sort((a, b) => rank(a) - rank(b)).slice(0, 5)
}

export class Round {
  index = 0
  answered = false
  missed = new Set<string>()
  hinted = false
  /** 题卡上展开了意思和例句 */
  detail = false
  items: Thing[]
  constructor(items: Thing[]) { this.items = items }
  get target() { return this.items[this.index] }
  get last() { return this.index === this.items.length - 1 }
  get retry() { return this.items.filter(t => this.missed.has(wid(t))) }
  mark() { this.missed.add(wid(this.target)) }
  answer(t: Thing) {
    if (this.answered) return
    if (wid(t) !== wid(this.target)) { this.mark(); return false }
    this.answered = true
    return true
  }
  next() {
    if (!this.answered || this.last) return false
    this.index++
    this.hinted = this.answered = this.detail = false
    return true
  }
}
