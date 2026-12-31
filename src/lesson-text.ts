// 小课堂里会念出来的英语，和画面分开：页面用它出题，打包时用它列出要配音的句子。
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export const numZh = (n: number) => { const d = '零一二三四五六七八九'; return n < 10 ? d[n] : `${n < 20 ? '' : d[Math.floor(n / 10)]}十${n % 10 ? d[n % 10] : ''}` }

const HOURS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'], CN = ['十二', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十', '十一']
const MIN: Record<number, string> = { 5: 'five', 10: 'ten', 15: 'a quarter', 20: 'twenty', 25: 'twenty-five' }
export function timeText(h: number, m: number, part = true) { const a = HOURS[h % 12], b = HOURS[(h + 1) % 12]; return `It is ${m === 0 ? `${a} o’clock` : m === 30 ? `half past ${a}` : m < 30 ? `${MIN[m]} past ${a}` : `${MIN[60 - m]} to ${b}`}${part ? ` ${h < 12 ? 'in the morning' : h < 18 ? 'in the afternoon' : 'in the evening'}` : ''}.` }
export function timeZh(h: number, m: number, part = true) { return `${part ? (h < 12 ? '上午' : h < 18 ? '下午' : '晚上') : ''}${CN[h % 12]}点${m === 0 ? '整' : m === 30 ? '半' : m === 15 ? '一刻' : m === 45 ? '三刻' : `${m < 10 ? '零' : ''}${numZh(m)}分`}。` }

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], DZ = '日一二三四五六', MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const dz = (i: number) => `星期${DZ[(i + 7) % 7]}`, mz = (i: number) => `${numZh((i + 12) % 12 + 1)}月`

export const COLORS: [string, string, string][] = [['red', '红色', '#d8433b'], ['orange', '橙色', '#ee8a2d'], ['yellow', '黄色', '#f4cf3f'], ['green', '绿色', '#4d9a57'], ['blue', '蓝色', '#3b7cc4'], ['purple', '紫色', '#8558a8'], ['pink', '粉色', '#ee94ae'], ['brown', '棕色', '#8a5a3c'], ['black', '黑色', '#26292d'], ['gray', '灰色', '#9aa1a5'], ['white', '白色', '#ffffff']]
export const MIXES = [['red', 'yellow', 'orange'], ['blue', 'yellow', 'green'], ['red', 'blue', 'purple'], ['red', 'white', 'pink'], ['black', 'white', 'gray']], cz = (c: string) => COLORS.find((x) => x[0] === c)![1]

export const SPOTS: [string, string, number, number, number][] = [['in the box', '在盒子里', 150, 84, 1], ['next to the box', '在盒子旁边', 222, 110, 2], ['in front of the box', '在盒子前面', 150, 131, 2], ['behind the box', '在盒子后面', 110, 72, 0], ['under the table', '在桌子下面', 150, 205, 2], ['on the chair', '在椅子上', 330, 159, 2]]
export const LEVELS: [string, string, (v: number) => boolean, string, string][] = [['empty', '空的', (v) => v <= 4, 'The glass is empty.', '杯子是空的。'], ['little', '一点点', (v) => v > 4 && v < 40, 'There is a little water in the glass.', '杯子里有一点水。'], ['half', '半杯', (v) => v >= 40 && v <= 60, 'The glass is half full.', '杯子半满。'], ['lot', '很多', (v) => v > 60 && v < 96, 'There is a lot of water in the glass.', '杯子里有很多水。'], ['full', '满的', (v) => v >= 96, 'The glass is full.', '杯子是满的。']]
export const PARTS: Record<string, string> = { hair: '头发', forehead: '额头', eye: '眼睛', eyebrow: '眉毛', ear: '耳朵', nose: '鼻子', cheek: '脸颊', mouth: '嘴巴', chin: '下巴', neck: '脖子', shoulder: '肩膀', arm: '胳膊', elbow: '手肘', hand: '手', stomach: '肚子', leg: '腿', knee: '膝盖', foot: '脚' }

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
export function numText(n: number): string {
  if (n < 0) return `minus ${numText(-n)}`
  if (!Number.isInteger(n)) { const [a, b] = String(n).split('.'); return `${numText(+a)} point ${[...b].map((d) => ONES[+d]).join(' ')}` }
  if (n < 20) return ONES[n]; if (n < 100) return TENS[Math.floor(n / 10) - 2] + (n % 10 ? `-${ONES[n % 10]}` : '')
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numText(n % 100)}` : ''}`
  return `${numText(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numText(n % 1000)}` : ''}`
}

/** 每一课里数得过来的句子 [英文, 中文]。钟点和算式组合太多，不列，用到时现配 */
export function lessonLines(id: string): [string, string][] {
  const out: [string, string][] = [], add = (en: string, zh: string) => { out.push([en, zh]) }, days = [...DAYS.keys()], months = [...MONTHS.keys()]
  if (id === 'time') for (const h of [...HOURS.keys()]) { add(timeText(h, 0, false), timeZh(h, 0, false)); add(timeText(h, 30, false), timeZh(h, 30, false)) }
  if (id === 'days') {
    for (const i of days) { const d = DAYS[i], next = DAYS[(i + 1) % 7], last = DAYS[(i + 6) % 7]; add(`${d}.`, `${dz(i)}。`); add(`Today is ${d}.`, `今天是${dz(i)}。`); add(`Tomorrow is ${d}.`, `明天是${dz(i)}。`); add(`Yesterday was ${d}.`, `昨天是${dz(i)}。`); add(`What day comes after ${d}?`, `${dz(i)}后面是哪天？`); add(`${next} comes after ${d}.`, `${dz(i)}后面是${dz(i + 1)}。`); add(`What day comes before ${d}?`, `${dz(i)}前面是哪天？`); add(`${last} comes before ${d}.`, `${dz(i)}前面是${dz(i - 1)}。`) }
    for (const i of months) { const m = MONTHS[i]; add(`${m}.`, `${mz(i)}。`); add(`It is ${m} now.`, `现在是${mz(i)}。`); add(`What month comes after ${m}?`, `${mz(i)}后面是几月？`); add(`${MONTHS[(i + 1) % 12]} comes after ${m}.`, `${mz(i)}后面是${mz(i + 1)}。`) }
  }
  if (id === 'colors') {
    for (const [n, zh] of COLORS) { add(`This is ${n}.`, `这是${zh}。`); add(`Touch the ${n} paint.`, `点一下${zh}颜料。`); add(`Yes, this is ${n}.`, `对，这是${zh}。`); add(`No, that is ${n}.`, `不对，那是${zh}。`) }
    for (const [a, b, r] of MIXES) { add(`What do ${a} and ${b} make?`, `${cz(a)}加${cz(b)}是什么颜色？`); add(`${cap(a)} and ${b} make ${r}.`, `${cz(a)}加${cz(b)}变成${cz(r)}。`) }
  }
  if (id === 'positions') for (const [n, zh] of SPOTS) { add(`Put the ball ${n}.`, `把球放${zh}。`); add(`The ball is ${n}.`, `球${zh}。`); add(`No, now the ball is ${n}.`, `不对，现在球${zh}。`) }
  if (id === 'quantity') {
    for (const l of LEVELS) add(l[3], l[4])
    for (const [en, zh] of [['Fill the glass.', '把杯子倒满。'], ['Make the glass half full.', '把杯子倒成半满。'], ['Now make the glass empty.', '现在把杯子倒空。'], ['Which glass has more water?', '哪个杯子的水更多？'], ['Which glass has less water?', '哪个杯子的水更少？'], ['This glass has more water.', '这杯水更多。'], ['This glass has less water.', '这杯水更少。']]) add(en, zh)
  }
  if (id === 'body') for (const [n, zh] of Object.entries(PARTS)) { add(`This is the ${n}.`, `这是${zh}。`); add(`Touch the ${n}.`, `点一下${zh}。`); add(`Yes, this is the ${n}.`, `对，这是${zh}。`); add(`No, that is the ${n}.`, `不对，那是${zh}。`) }
  if (id === 'numbers') { for (let n = 0; n <= 20; n++) add(`${cap(numText(n))}.`, String(n)); for (const n of [30, 40, 50, 60, 70, 80, 90, 100]) add(`${cap(numText(n))}.`, String(n)); for (const [en, zh] of [['Plus.', '加'], ['Minus.', '减'], ['Times.', '乘'], ['Divided by.', '除以'], ['You can’t divide by zero.', '不能除以零。']]) add(en, zh) }
  return out
}
