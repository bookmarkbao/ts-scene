// 拉近看一件东西时，镜头放哪里。最想要的是正前方；被挡住了，才小幅偏一点、抬高一点、靠近一点。
/** 角度都是度。yaw 是从哪一侧看（0 是 +z），pitch 是抬多高，near 是距离打几折，cost 是离理想有多远 */
export interface Look { yaw: number; pitch: number; near: number; cost: number }

const SIDE: [number, number][] = [[0, 0], [18, .04], [36, .1], [60, .22], [90, .38], [135, .6], [180, .7]]
const NEAR: [number, number][] = [[1, 0], [.72, .1], [.5, .34]]
/** size 以它自己的正面为准：宽、高、深；low 是底面离地多高 */
export function pitchOf([w, h, d]: number[], low: number) {
  if (h < Math.min(w, d) * .35) return 55 // 平放的：书、盘子、地毯，要从上往下看
  return low > .5 && d < .2 && h > d * 1.5 ? 8 : 20 // 挂在墙上的几乎平视
}
/** 从偏 turn 度看过去只剩一条窄边的要扣分：挂在衣柜里的衣服、立着的书 */
const narrow = (turn: number, w: number, d: number) => { const r = turn * Math.PI / 180; return Math.max(0, .45 - (Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * d) / Math.max(w, d)) * 1.3 }
/** 按好坏排好的看法。front 是正面朝向，不知道就给 null，从现在这一侧 now 开始找 */
export function looks(front: number | null, now: number, pitch: number, [w, , d]: number[] = [1, 1, 1]): Look[] {
  const out: Look[] = [], easy = front === null ? .25 : 1
  const rise: [number, number][] = pitch > 40 ? [[0, 0], [-18, .06], [18, .08]] : [[0, 0], [14, .05], [28, .14], [45, .28], [58, .4]]
  for (const [turn, a] of SIDE) for (const [up, b] of rise) for (const [near, c] of NEAR) for (const s of turn && turn < 180 ? [1, -1] : [1]) {
    // 两侧一样好时，挑离现在近的那一侧
    const yaw = (front ?? now) + turn * s, far = Math.abs(((yaw - now) % 360 + 540) % 360 - 180) / 180
    out.push({ yaw, pitch: Math.min(82, pitch + up), near, cost: a * easy + b + c + far * .01 + (front === null || pitch > 40 ? 0 : narrow(turn, w, d)) })
  }
  return out.sort((p, q) => p.cost - q.cost)
}
/** 依次试，看得见的比例减去代价最高的赢；后面的不可能更好就停。need 是要超过多少才算更好 */
export function choose<T extends { cost: number }>(list: T[], seen: (l: T, need: number) => number): { look: T; score: number; seen: number; tries: number } | null {
  let best: { look: T; score: number; seen: number; tries: number } | null = null, tries = 0
  for (const look of list) {
    if (best && best.score >= 1 - look.cost) break
    tries++; const s = seen(look, best ? best.score + look.cost : -1); if (!best || s - look.cost > best.score) best = { look, score: s - look.cost, seen: s, tries }
  }
  if (best) best.tries = tries
  return best
}
