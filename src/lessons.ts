// 小课堂：先「看和听」随便点，再「试一试」做 5 道题。每一课只管画自己的画面，外壳、朗读和计分都在 openLesson。
import type { Entry } from './diary'
import { kbd } from './keys'
import './lessons.css'
import { tk, tr } from './i18n.ts'
import { cap, clockZh, COLORS, cz, DAYS, dz, LEVELS, MIXES, MONTHS, mz, numText, PARTS, pz, spotZh, SPOTS, timeText, timeZh } from './lesson-text'
import { LESSONS } from './missions'
import { speak } from './speak'
import { $, esc, icon, sheet } from './ui'

type Tell = (en: string, zh: string) => void
/** 一道题：draw 画出可以操作的画面，答完调 answer(对不对, 补充的英文, 中文) */
interface Ask { en: string; zh: string; draw: (el: HTMLElement, answer: (ok: boolean, en?: string, zh?: string) => void) => void }
interface Lesson { tip: string; look: (el: HTMLElement, tell: Tell) => void; round: () => Ask[] }
const rnd = (n: number) => Math.floor(Math.random() * n)
const mix = <T>(a: readonly T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = rnd(i + 1); [b[i], b[j]] = [b[j], b[i]] } return b }
const on = (el: HTMLElement, sel: string, fn: (d: DOMStringMap, b: HTMLElement) => void) => { el.onclick = (e) => { const b = (e.target as Element).closest<HTMLElement>(sel); if (b && el.contains(b)) fn(b.dataset, b) } }
/** 几选一 */
const choose = (en: string, zh: string, right: string, others: string[], full: string, fullZh: string): Ask => ({ en, zh, draw(el, answer) { el.innerHTML = `<div class="picks">${mix([right, ...mix(others).slice(0, 3)]).map((o) => `<button data-v="${esc(o)}" lang="en">${esc(o)}</button>`).join('')}</div>`; on(el, '[data-v]', (d, b) => { const ok = d.v === right; b.classList.add(ok ? 'yes' : 'no'); answer(ok, ok ? full : undefined, ok ? fullZh : undefined) }) } })

/* ---------- 认时间 ---------- */
function dial(el: HTMLElement, t: { h: number; m: number }, moved: () => void, end: () => void) {
  el.innerHTML = '<svg class="dial" viewBox="0 0 260 260" role="img" aria-label="' + tr('钟面，拖动指针') + '"></svg>'; const svg = el.querySelector('svg')!; let hand = ''
  const at = (deg: number, r: number) => `${130 + Math.sin(deg * Math.PI / 180) * r} ${130 - Math.cos(deg * Math.PI / 180) * r}`
  const draw = () => {
    const ha = (t.h % 12 + t.m / 60) * 30, ma = t.m * 6
    svg.innerHTML = `<circle cx="130" cy="130" r="118" fill="#fffdf6" stroke="#b98a4a" stroke-width="8"/>${Array.from({ length: 60 }, (_, i) => `<path d="M${at(i * 6, 110)}L${at(i * 6, i % 5 ? 107 : 102)}" stroke="#8b9a86" stroke-width="${i % 5 ? 1 : 2.5}"/>`).join('')}${Array.from({ length: 12 }, (_, i) => { const [x, y] = at((i + 1) * 30, 87).split(' ').map(Number); return `<g data-hour="${i + 1}"><circle cx="${x}" cy="${y}" r="16" fill="transparent"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-size="18" font-weight="650" fill="#2f4f41">${i + 1}</text></g>` }).join('')}
    <g data-hand="h" transform="rotate(${ha} 130 130)"><path d="M130 142V80" stroke="#3f6b52" stroke-width="10" stroke-linecap="round"/><path d="M130 142V72" stroke="transparent" stroke-width="34"/></g><g data-hand="m" transform="rotate(${ma} 130 130)"><path d="M130 146V48" stroke="#cf6f4e" stroke-width="6" stroke-linecap="round"/><path d="M130 76V36" stroke="transparent" stroke-width="36"/></g><circle cx="130" cy="130" r="7" fill="#c9a24a"/>`
  }
  svg.onpointerdown = (e) => { const g = (e.target as Element).closest<SVGElement>('[data-hand]'), n = (e.target as Element).closest<SVGElement>('[data-hour]'); if (g) { hand = g.dataset.hand!; svg.setPointerCapture(e.pointerId) } else if (n) { t.h = (+n.dataset.hour! % 12) + (t.h >= 12 ? 12 : 0); t.m = 0; draw(); moved(); end() } }
  svg.onpointermove = (e) => { if (!hand) return; const r = svg.getBoundingClientRect(); let a = Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) * 180 / Math.PI; if (a < 0) a += 360; if (hand === 'h') t.h = Math.round((a - t.m / 2) / 30 + 12) % 12 + (t.h >= 12 ? 12 : 0); else t.m = Math.round(a / 30) % 12 * 5; draw(); moved() }
  svg.onpointerup = svg.onpointercancel = () => { if (hand) { hand = ''; end() } }
  draw()
}
const time: Lesson = {
  tip: tk('拖动指针，或者点一个数字。'),
  look(el, tell) {
    const t = { h: 8, m: 0 }; el.innerHTML = '<div class="d"></div><div class="under"><b class="digital"></b><button class="chip" data-pm></button></div>'
    const show = () => { el.querySelector('.digital')!.textContent = `${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`; el.querySelector('[data-pm]')!.textContent = t.h < 12 ? tr('换成下午、晚上') : tr('换成上午') }, say = () => tell(timeText(t.h, t.m), timeZh(t.h, t.m))
    dial(el.querySelector('.d')!, t, show, say); el.querySelector<HTMLElement>('[data-pm]')!.onclick = () => { t.h = (t.h + 12) % 24; show(); say() }; show()
  },
  round: () => mix([0, 30, 15, 45, [10, 20, 40, 50, 5, 25, 35, 55][rnd(8)]]).map((m) => { const h = 1 + rnd(12); return { en: timeText(h, m, false).replace('It is', 'Set the clock:'), zh: tr('把钟拨到{0}。', clockZh(h, m, false)), draw(el, answer) { const t = { h: (h + 5) % 12, m: 0 }; dial(el, t, () => {}, () => { if (t.h % 12 === h % 12 && t.m === m) answer(true, timeText(h, m, false), timeZh(h, m, false)) }) } } }),
}

/* ---------- 星期和月份 ---------- */
const days: Lesson = {
  tip: tk('点一天，或者点一个月。'),
  look(el, tell) {
    const now = new Date(), d = now.getDay(), mo = now.getMonth()
    el.innerHTML = `<div class="week">${DAYS.map((x, i) => `<button data-d="${i}" class="${i === d ? 'now' : ''}" lang="en">${x.slice(0, 3)}</button>`).join('')}</div><div class="months">${MONTHS.map((x, i) => `<button data-m="${i}" class="${i === mo ? 'now' : ''}" lang="en">${x}</button>`).join('')}</div>`
    on(el, 'button', (q) => { if (q.d) { const i = +q.d; tell(i === d ? `Today is ${DAYS[i]}.` : i === (d + 1) % 7 ? `Tomorrow is ${DAYS[i]}.` : i === (d + 6) % 7 ? `Yesterday was ${DAYS[i]}.` : `${DAYS[i]}.`, i === d ? tr('今天是{0}。', dz(i)) : i === (d + 1) % 7 ? tr('明天是{0}。', dz(i)) : i === (d + 6) % 7 ? tr('昨天是{0}。', dz(i)) : tr('{0}。', dz(i))) } else { const i = +q.m!; tell(i === mo ? `It is ${MONTHS[i]} now.` : `${MONTHS[i]}.`, i === mo ? tr('现在是{0}。', mz(i)) : tr('{0}。', mz(i))) } })
  },
  round() {
    const day = mix([0, 1, 2, 3, 4, 5, 6]), mon = mix([...Array(12).keys()]), not = (a: string[], x: string, y: string) => a.filter((v) => v !== x && v !== y)
    const A = (i: number) => choose(`What day comes after ${DAYS[i]}?`, tr('{0}后面是哪天？', dz(i)), DAYS[(i + 1) % 7], not(DAYS, DAYS[(i + 1) % 7], DAYS[i]), `${DAYS[(i + 1) % 7]} comes after ${DAYS[i]}.`, tr('{0}后面是{1}。', dz(i), dz(i + 1)))
    const B = (i: number) => choose(`What day comes before ${DAYS[i]}?`, tr('{0}前面是哪天？', dz(i)), DAYS[(i + 6) % 7], not(DAYS, DAYS[(i + 6) % 7], DAYS[i]), `${DAYS[(i + 6) % 7]} comes before ${DAYS[i]}.`, tr('{0}前面是{1}。', dz(i), dz(i - 1)))
    const C = (i: number) => choose(`What month comes after ${MONTHS[i]}?`, tr('{0}后面是几月？', mz(i)), MONTHS[(i + 1) % 12], not(MONTHS, MONTHS[(i + 1) % 12], MONTHS[i]), `${MONTHS[(i + 1) % 12]} comes after ${MONTHS[i]}.`, tr('{0}后面是{1}。', mz(i), mz(i + 1)))
    return [A(day[0]), C(mon[0]), B(day[1]), C(mon[1]), A(day[2])]
  },
}

/* ---------- 颜色 ---------- */
const cx = (c: string) => COLORS.find((x) => x[0] === c)![2]
const paints = (list = COLORS) => `<div class="paints">${list.map(([n, , c]) => `<button data-c="${n}" aria-label="${tr('颜料')}" style="background:${c}"></button>`).join('')}</div>`
const colors: Lesson = {
  tip: tk('点一格颜料，或者点下面看两种颜色混在一起。'),
  look(el, tell) {
    el.innerHTML = `${paints()}<div class="mixes">${MIXES.map(([a, b, c], i) => `<button data-x="${i}" aria-label="${tr('混色')}"><i style="background:${cx(a)}"></i>+<i style="background:${cx(b)}"></i>=<i style="background:${cx(c)}"></i></button>`).join('')}</div>`
    on(el, 'button', (d) => { if (d.c) tell(`This is ${d.c}.`, tr('这是{0}。', cz(d.c))); else { const [a, b, c] = MIXES[+d.x!]; tell(`${cap(a)} and ${b} make ${c}.`, tr('{0}加{1}变成{2}。', cz(a), cz(b), cz(c))) } })
  },
  round() {
    const c = mix(COLORS), touch = ([n]: [string, string, string]): Ask => ({ en: `Touch the ${n} paint.`, zh: tr('点一下{0}颜料。', cz(n)), draw(el, answer) { el.innerHTML = paints(mix(COLORS)); on(el, '[data-c]', (d) => answer(d.c === n, d.c === n ? `Yes, this is ${n}.` : `No, that is ${d.c}.`, d.c === n ? tr('对，这是{0}。', cz(n)) : tr('不对，那是{0}。', cz(d.c!)))) } })
    const x = mix(MIXES).slice(0, 2).map(([a, b, r]): Ask => ({ en: `What do ${a} and ${b} make?`, zh: tr('{0}加{1}是什么颜色？', cz(a), cz(b)), draw(el, answer) { el.innerHTML = `<div class="sum"><i style="background:${cx(a)}"></i>+<i style="background:${cx(b)}"></i>= ?</div>${paints(mix(COLORS.filter((q) => q[0] !== a && q[0] !== b)))}`; on(el, '[data-c]', (d) => answer(d.c === r, d.c === r ? `${cap(a)} and ${b} make ${r}.` : `No, that is ${d.c}.`, d.c === r ? tr('{0}加{1}变成{2}。', cz(a), cz(b), cz(r)) : tr('不对，那是{0}。', cz(d.c!)))) } }))
    return [touch(c[0]), touch(c[1]), x[0], touch(c[2]), x[1]]
  },
}

/* ---------- 位置 ---------- */
function toyScene(at: number, marks = false) {
  const ball = (l: number) => at >= 0 && SPOTS[at][4] === l ? `<g transform="translate(${SPOTS[at][2]} ${SPOTS[at][3]})"><circle r="17" fill="#e0a22e"/><path d="M-17 0a17 17 0 0 0 34 0M0-17a26 26 0 0 1 0 34" fill="none" stroke="#fff7e2" stroke-width="3"/></g>` : ''
  return `<svg class="toys" viewBox="0 0 400 240"><path d="M0 222h400" stroke="#d9d3c0" stroke-width="3"/>${ball(0)}<path d="M104 78h92v50h-92z" fill="#3f7a73"/><path d="M104 78l-10-34h92l10 34z" fill="#5c938d"/>${ball(1)}<path d="M104 92h92v36h-92z" fill="#4e867f"/><path d="M104 92h92" stroke="#3a6c66" stroke-width="3"/><path d="M40 128h220v13H40z" fill="#d9ad72"/><path d="M52 141h12v81H52zM236 141h12v81h-12z" fill="#c4965a"/><path d="M292 176h80v11h-80z" fill="#cf6f4e"/><path d="M296 187h9v35h-9zM359 187h9v35h-9zM362 96h10v82h-10z" fill="#b98a4a"/><path d="M362 104h10v34h-10z" fill="#cf6f4e"/>${ball(2)}${marks ? SPOTS.map(([, , x, y], i) => `<circle class="spot" data-i="${i}" cx="${x}" cy="${y}" r="19"/>`).join('') : ''}</svg>`
}
const positions: Lesson = {
  tip: tk('点一个位置，看球跑到哪儿。'),
  look(el, tell) { el.innerHTML = `<div class="p">${toyScene(0)}</div><div class="chips">${SPOTS.map(([n], i) => `<button class="chip" data-i="${i}" lang="en">${n}</button>`).join('')}</div>`; on(el, '[data-i]', (d) => { const i = +d.i!; el.querySelector('.p')!.innerHTML = toyScene(i); tell(`The ball is ${SPOTS[i][0]}.`, tr('球{0}。', spotZh(i))) }) },
  round: () => mix([...SPOTS.keys()]).slice(0, 5).map((i) => ({ en: `Put the ball ${SPOTS[i][0]}.`, zh: tr('把球放{0}。', spotZh(i)), draw(el, answer) { el.innerHTML = toyScene(-1, true); on(el, '[data-i]', (d) => { const j = +d.i!; el.innerHTML = toyScene(j, j !== i); answer(j === i, `${j === i ? '' : 'No, now '}${j === i ? 'The' : 'the'} ball is ${SPOTS[j][0]}.`, j === i ? tr('球{0}。', spotZh(j)) : tr('不对，现在球{0}。', spotZh(j))) }) } })),
}

/* ---------- 多少 ---------- */
const level = (v: number) => LEVELS.find((l) => l[2](v))!
const glass = (v: number) => { const y = 176 - v * 1.5; return `<path d="M${34 + (176 - y) * -0.08} ${y}L34 176h72l${(176 - y) * 0.08} ${y - 176}z" fill="#8cc3e0" opacity=".85"/><path d="M20 16l14 164h72l14-164" fill="none" stroke="#7b919c" stroke-width="5" stroke-linejoin="round"/>` }
function pour(el: HTMLElement, v: number, end: (v: number) => void) {
  el.innerHTML = `<svg class="glass" viewBox="0 0 140 196" role="slider" tabindex="0" aria-label="${tr('水量')}" aria-valuemin="0" aria-valuemax="100"></svg>`; const s = el.querySelector('svg')!; let down = false
  const draw = () => { s.innerHTML = `<rect width="140" height="196" fill="transparent"/>${glass(v)}`; s.setAttribute('aria-valuenow', String(v)) }, set = (e: PointerEvent) => { const r = s.getBoundingClientRect(); v = Math.max(0, Math.min(100, Math.round((176 - (e.clientY - r.top) / r.height * 196) / 1.5))); if (v < 5) v = 0; if (v > 95) v = 100; draw() }
  s.onpointerdown = (e) => { down = true; s.setPointerCapture(e.pointerId); set(e) }; s.onpointermove = (e) => { if (down) set(e) }; s.onpointerup = s.onpointercancel = () => { if (down) { down = false; end(v) } }
  s.onkeydown = (e) => { const d = { ArrowUp: 10, ArrowDown: -10 }[e.key]; if (!d) return; e.preventDefault(); v = Math.max(0, Math.min(100, v + d)); draw(); end(v) }; draw()
}
const quantity: Lesson = {
  tip: tk('上下拖动，给杯子加水或倒水。'),
  look(el, tell) { pour(el, 50, (v) => tell(level(v)[3], tr(level(v)[4]))) },
  round() {
    const fill = (k: string, en: string, zh: string): Ask => ({ en, zh, draw(el, answer) { pour(el, k === 'empty' ? 70 : 0, (v) => { const l = level(v); answer(l[0] === k, l[3], tr(l[4])) }) } })
    const cmp = (more: boolean): Ask => ({ en: `Which glass has ${more ? 'more' : 'less'} water?`, zh: more ? tr('哪个杯子的水更多？') : tr('哪个杯子的水更少？'), draw(el, answer) { const a = 20 + rnd(25), b = 60 + rnd(30), v = mix([a, b]); el.innerHTML = `<div class="pair">${v.map((x) => `<button data-v="${x}" aria-label="${tr('杯子')}"><svg viewBox="0 0 140 196">${glass(x)}</svg></button>`).join('')}</div>`; on(el, '[data-v]', (d) => { const big = +d.v! === b; answer(big === more, `This glass has ${big ? 'more' : 'less'} water.`, big ? tr('这杯水更多。') : tr('这杯水更少。')) }) } })
    return [fill('full', 'Fill the glass.', tr('把杯子倒满。')), cmp(true), fill('half', 'Make the glass half full.', tr('把杯子倒成半满。')), cmp(false), fill('empty', 'Now make the glass empty.', tr('现在把杯子倒空。'))]
  },
}

/* ---------- 脸和身体 ---------- */
const SKIN = '#f0c39d', P = (n: string, d: string) => `<g data-p="${n}">${d}</g>`
const FACE = `<svg class="face" viewBox="0 0 220 250">${P('hair', '<path d="M32 120C22 40 70 14 110 14s88 26 78 106l-14 20H46z" fill="#5a3d30"/>')}${P('ear', '<ellipse cx="38" cy="136" rx="15" ry="21" fill="#e5b088"/><ellipse cx="182" cy="136" rx="15" ry="21" fill="#e5b088"/>')}${P('chin', `<path d="M44 110c0 76 32 122 66 122s66-46 66-122z" fill="${SKIN}"/>`)}${P('forehead', `<path d="M44 120C44 84 66 62 110 62s66 22 66 58z" fill="${SKIN}"/>`)}${P('hair', '<path d="M42 116c2-40 30-62 68-62s66 22 68 62c-18-8-26-22-30-36-24 14-66 18-84 8-4 12-10 22-22 28z" fill="#6b4a3a"/>')}${P('cheek', '<circle cx="66" cy="168" r="17" fill="#efa48c" opacity=".75"/><circle cx="154" cy="168" r="17" fill="#efa48c" opacity=".75"/>')}${P('eyebrow', '<path d="M64 112q13-9 27-2M129 110q14-7 27 2" fill="none" stroke="#5a3d30" stroke-width="7" stroke-linecap="round"/><path d="M60 110h34M126 110h34" stroke="transparent" stroke-width="18"/>')}${P('eye', '<ellipse cx="78" cy="136" rx="14" ry="11" fill="#fff"/><circle cx="79" cy="137" r="7" fill="#3a2c26"/><ellipse cx="142" cy="136" rx="14" ry="11" fill="#fff"/><circle cx="141" cy="137" r="7" fill="#3a2c26"/>')}${P('nose', '<path d="M94 136h32v40H94z" fill="transparent"/><path d="M110 140c-3 14-9 20-9 25s18 6 19 0" fill="#e5b088" stroke="#cf9468" stroke-width="3" stroke-linecap="round"/>')}${P('mouth', '<path d="M84 188q26 22 52 0-26 7-52 0z" fill="#c9584b" stroke="#a8433a" stroke-width="4" stroke-linejoin="round"/>')}</svg>`
const BODY = `<svg class="body" viewBox="0 0 220 330">${P('hair', '<path d="M76 40c0-30 68-30 68 0v14H76z" fill="#5a3d30"/>')}<circle cx="110" cy="46" r="30" fill="${SKIN}"/><path d="M80 42c4-20 56-20 60 0-20 4-44 2-60 0z" fill="#5a3d30"/><circle cx="100" cy="48" r="3" fill="#3a2c26"/><circle cx="120" cy="48" r="3" fill="#3a2c26"/><path d="M101 60q9 7 18 0" stroke="#a8433a" stroke-width="3" fill="none" stroke-linecap="round"/>${P('neck', `<path d="M99 72h22v20H99z" fill="#e5b088"/>`)}${P('arm', `<path d="M66 106L34 156l-6 42M154 106l32 50 6 42" fill="none" stroke="${SKIN}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"/>`)}<path d="M74 90q36-10 72 0l4 104H70z" fill="#4e867f"/>${P('shoulder', '<circle cx="72" cy="102" r="17" fill="#5c938d"/><circle cx="148" cy="102" r="17" fill="#5c938d"/>')}${P('stomach', '<ellipse cx="110" cy="160" rx="29" ry="25" fill="#5c938d"/>')}${P('elbow', '<circle cx="35" cy="155" r="12" fill="#e5b088"/><circle cx="185" cy="155" r="12" fill="#e5b088"/>')}${P('hand', `<circle cx="27" cy="206" r="14" fill="${SKIN}" stroke="#e5b088" stroke-width="3"/><circle cx="193" cy="206" r="14" fill="${SKIN}" stroke="#e5b088" stroke-width="3"/>`)}${P('leg', `<path d="M90 212v88M130 212v88" stroke="${SKIN}" stroke-width="24" stroke-linecap="round"/>`)}<path d="M70 190h80l2 42h-35l-7-16-7 16H68z" fill="#3f5b7d"/>${P('knee', '<circle cx="90" cy="254" r="13" fill="#e5b088"/><circle cx="130" cy="254" r="13" fill="#e5b088"/>')}${P('foot', '<path d="M64 318q0-19 24-19h15v19zM156 318q0-19-24-19h-15v19z" fill="#cf6f4e"/>')}</svg>`
const mark = (el: HTMLElement, n: string) => el.querySelectorAll('[data-p]').forEach((g) => g.classList.toggle('lit', (g as HTMLElement).dataset.p === n))
const body: Lesson = {
  tip: tk('点脸或者身体的任意一处。'),
  look(el, tell) { el.innerHTML = `<div class="people">${FACE}${BODY}</div>`; on(el, '[data-p]', (d) => { mark(el, d.p!); tell(`This is the ${d.p}.`, tr('这是{0}。', pz(d.p!))) }) },
  round: () => mix(Object.keys(PARTS)).slice(0, 5).map((n) => ({ en: `Touch the ${n}.`, zh: tr('点一下{0}。', pz(n)), draw(el, answer) { el.innerHTML = `<div class="people">${FACE}${BODY}</div>`; on(el, '[data-p]', (d) => { mark(el, d.p!); const ok = d.p === n; answer(ok, ok ? `Yes, this is the ${n}.` : `No, that is the ${d.p}.`, ok ? tr('对，这是{0}。', pz(n)) : tr('不对，那是{0}。', pz(d.p!))) }) } })),
}

/* ---------- 数字和算式 ---------- */
const OPS: Record<string, [string, string, (a: number, b: number) => number]> = { '+': ['plus', tk('加'), (a, b) => a + b], '−': ['minus', tk('减'), (a, b) => a - b], '×': ['times', tk('乘'), (a, b) => a * b], '÷': ['divided by', tk('除以'), (a, b) => a / b] }
const keypad = (ops: boolean) => `<div class="calc"><output></output><div class="keys ${ops ? '' : 'plain'}">${(ops ? ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', 'C', '0', '=', '+'] : ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', 'OK']).map((k) => `<button data-k="${k}" class="${/\d/.test(k) ? '' : k === '=' || k === 'OK' ? 'eq' : 'op'}">${k === 'OK' ? tr('确定') : k}</button>`).join('')}</div></div>`
const numbers: Lesson = {
  tip: tk('按数字听读法，也可以算一道题。'),
  look(el, tell) {
    el.innerHTML = keypad(true); const out = el.querySelector('output')!; let a = '', op = '', b = '', over = false; const show = () => { out.textContent = `${a || '0'}${op ? ` ${op} ${b}` : ''}` }; show()
    on(el, '[data-k]', ({ k = '' }) => {
      if (k === 'C') { a = op = b = ''; over = false; show(); return }
      if (/\d/.test(k)) { if (over) { a = op = b = ''; over = false } if (op) b = String(+(b + k)).slice(0, 3); else a = String(+(a + k)).slice(0, 3); show(); const n = +(op ? b : a); tell(`${cap(numText(n))}.`, String(n)); return }
      if (k === '=') { if (!op || !b) return; const [w, z, f] = OPS[op]; if (op === '÷' && +b === 0) { tell('You can’t divide by zero.', tr('不能除以零。')); return } const r = Math.round(f(+a, +b) * 100) / 100; tell(`${cap(numText(+a))} ${w} ${numText(+b)} equals ${numText(r)}.`, tr('{0} {1} {2} 等于 {3}。', a, tr(z), b, r)); out.textContent = `${a} ${op} ${b} = ${r}`; a = String(Math.max(0, Math.round(r))); op = b = ''; over = true; return }
      a ||= '0'; op = k; b = ''; over = false; show(); tell(`${cap(OPS[k][0])}.`, tr(OPS[k][1]))
    })
  },
  round() {
    const type = (en: string, zh: string, want: number, full: string, fullZh: string): Ask => ({ en, zh, draw(el, answer) { el.innerHTML = keypad(false); const out = el.querySelector('output')!; let v = ''; out.textContent = '?'; on(el, '[data-k]', ({ k = '' }) => { if (k === 'C') v = ''; else if (k === 'OK') { if (!v) return; const ok = +v === want; answer(ok, ok ? full : `No, that is ${numText(+v)}.`, ok ? fullZh : tr('不对，那是 {0}。', v)); if (!ok) v = '' } else v = String(+(v + k)).slice(0, 3); out.textContent = v || '?' }) } })
    const num = (n: number) => type(`Type the number ${numText(n)}.`, tr('把这个数字按出来。'), n, `Yes, ${numText(n)}.`, tr('对，{0}。', n)), a = 2 + rnd(8), b = 2 + rnd(8), c = 11 + rnd(9), d = 2 + rnd(8)
    return [num(11 + rnd(9)), num(21 + rnd(78)), type(`What is ${numText(a)} plus ${numText(b)}?`, tr('{0} 加 {1} 等于几？', a, b), a + b, `${cap(numText(a))} plus ${numText(b)} equals ${numText(a + b)}.`, tr('{0} 加 {1} 等于 {2}。', a, b, a + b)), num(101 + rnd(898)), type(`What is ${numText(c)} minus ${numText(d)}?`, tr('{0} 减 {1} 等于几？', c, d), c - d, `${cap(numText(c))} minus ${numText(d)} equals ${numText(c - d)}.`, tr('{0} 减 {1} 等于 {2}。', c, d, c - d))]
  },
}

const ALL: Record<string, Lesson> = { time, days, colors, positions, quantity, body, numbers }
export function openLesson(id: string, back: () => void, passed: () => void, log: (e: Omit<Entry, 'id' | 'at'>) => void) {
  const L = ALL[id]; if (!L) return
  sheet(`<div class="lesson"><h3><span lang="en">${esc(LESSONS[id][0])}</span><small>${tr(LESSONS[id][1])}</small></h3><div class="seg" role="tablist"><button role="tab" data-mode="look">${tr('看和听')}</button><button role="tab" data-mode="try">${tr('试一试')}</button></div><div class="ls-say" aria-live="polite"><div><b lang="en"></b><span></span></div><button class="round main" data-say aria-label="${tr('再听一遍')}" title="${tr('再听一遍')}">${icon('speaker')}${kbd(tr('空格'))}</button></div><div class="ls-stage"></div><div class="ls-foot"></div></div>`)
  const root = $('.lesson'), foot = root.querySelector<HTMLElement>('.ls-foot')!, bar = root.querySelector<HTMLElement>('.ls-say')!; let last = ''
  const tell = (en: string, zh: string, cls = '') => { last = en; bar.className = `ls-say ${cls}`; bar.querySelector('b')!.textContent = en; bar.querySelector('span')!.textContent = zh; speak(en) }
  // 每次换一块新的画面，旧的点击和拖动跟着一起丢掉
  let box = root.querySelector<HTMLElement>('.ls-stage')!, next = () => {}; const reset = () => { const el = box.cloneNode(false) as HTMLElement; box.replaceWith(el); box = el; return el }
  const tab = (m: string) => root.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)))
  function look() { tab('look'); last = ''; bar.className = 'ls-say idle'; bar.querySelector('b')!.textContent = ''; bar.querySelector('span')!.textContent = tr(L.tip); foot.innerHTML = `<button class="act plain" data-back>${tr('其他小课堂')}</button><button class="act" data-mode="try">${tr('试一试')}</button>`; L.look(reset(), tell) }
  function quiz() {
    tab('try'); const asks = L.round(); let i = 0, clean = 0
    const step = () => {
      const a = asks[i]; let over = false, slip = false; const dots = (n: number) => `<span class="dots" role="img" aria-label="${tr('第 {0} 题，共 {1} 题', i + 1, asks.length)}">${asks.map((_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`
      foot.innerHTML = dots(i); tell(a.en, a.zh)
      a.draw(reset(), (ok, en, zh) => {
        if (over) return; if (!ok) { slip = true; tell(en ?? 'Try again.', zh ?? tr('再试一次。'), 'bad'); setTimeout(() => { if (!over && box.isConnected && asks[i] === a) { bar.className = 'ls-say'; bar.querySelector('b')!.textContent = a.en; bar.querySelector('span')!.textContent = a.zh; last = a.en } }, 2200); return }
        over = true; if (!slip) clean++; log({ k: 'lesson', en: a.en, say: LESSONS[id][0], ok: slip ? 0 : 1 }); tell(en ?? 'Well done!', zh ?? tr('做对了。'), 'good'); const end = i === asks.length - 1; if (end) passed()
        foot.innerHTML = `${dots(i + 1)}${end ? `<p>${tr('全部做完，{0} 题一次做对', clean)}</p><button class="act plain" data-back>${tr('其他小课堂')}</button><button class="act" data-mode="try">${tr('再来一轮')}</button>` : `<button class="act" data-next>${tr('下一题')}${kbd(tr('回车'))}</button>`}`
      })
    }
    next = () => { i++; step() }; step()
  }
  root.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.mode) b.dataset.mode === 'try' ? quiz() : look(); else if (b.hasAttribute('data-next')) next(); else if (b.hasAttribute('data-back')) back(); else if (b.hasAttribute('data-say') && last) speak(last) }
  look()
}
