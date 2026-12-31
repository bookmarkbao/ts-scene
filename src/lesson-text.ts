// 小课堂里会念出来的英语，和画面分开：页面用它出题，打包时用它列出要配音的句子。
import { lang, tk, tr } from './i18n.ts'

export const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export const numZh = (n: number) => { const d = '零一二三四五六七八九'; return n < 10 ? d[n] : `${n < 20 ? '' : d[Math.floor(n / 10)]}十${n % 10 ? d[n % 10] : ''}` }

const HOURS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'], CN = [tk('十二点'), tk('一点'), tk('两点'), tk('三点'), tk('四点'), tk('五点'), tk('六点'), tk('七点'), tk('八点'), tk('九点'), tk('十点'), tk('十一点')]
const MIN: Record<number, string> = { 5: 'five', 10: 'ten', 15: 'a quarter', 20: 'twenty', 25: 'twenty-five' }
export function timeText(h: number, m: number, part = true) { const a = HOURS[h % 12], b = HOURS[(h + 1) % 12]; return `It is ${m === 0 ? `${a} o’clock` : m === 30 ? `half past ${a}` : m < 30 ? `${MIN[m]} past ${a}` : `${MIN[60 - m]} to ${b}`}${part ? ` ${h < 12 ? 'in the morning' : h < 18 ? 'in the afternoon' : 'in the evening'}` : ''}.` }
/** 钟点的说法，不带句号 */
export function clockZh(h: number, m: number, part = true) {
  const a = tr(CN[h % 12]), v = m === 0 ? tr('{0}整', a) : m === 30 ? tr('{0}半', a) : m === 15 ? tr('{0}一刻', a) : m === 45 ? tr('{0}三刻', a) : tr('{0}{1}分', a, lang === 'zh' ? `${m < 10 ? '零' : ''}${numZh(m)}` : m)
  return !part ? v : h < 12 ? tr('上午{0}', v) : h < 18 ? tr('下午{0}', v) : tr('晚上{0}', v)
}
export const timeZh = (h: number, m: number, part = true) => tr('{0}。', clockZh(h, m, part))

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], DZ = [tk('星期日'), tk('星期一'), tk('星期二'), tk('星期三'), tk('星期四'), tk('星期五'), tk('星期六')], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MZ = [tk('一月'), tk('二月'), tk('三月'), tk('四月'), tk('五月'), tk('六月'), tk('七月'), tk('八月'), tk('九月'), tk('十月'), tk('十一月'), tk('十二月')]
export const dz = (i: number) => tr(DZ[(i + 7) % 7]), mz = (i: number) => tr(MZ[(i + 12) % 12])

export const COLORS: [string, string, string][] = [['red', tk('红色'), '#d8433b'], ['orange', tk('橙色'), '#ee8a2d'], ['yellow', tk('黄色'), '#f4cf3f'], ['green', tk('绿色'), '#4d9a57'], ['blue', tk('蓝色'), '#3b7cc4'], ['purple', tk('紫色'), '#8558a8'], ['pink', tk('粉色'), '#ee94ae'], ['brown', tk('棕色'), '#8a5a3c'], ['black', tk('黑色'), '#26292d'], ['gray', tk('灰色'), '#9aa1a5'], ['white', tk('白色'), '#ffffff']]
export const MIXES = [['red', 'yellow', 'orange'], ['blue', 'yellow', 'green'], ['red', 'blue', 'purple'], ['red', 'white', 'pink'], ['black', 'white', 'gray']], cz = (c: string) => tr(COLORS.find((x) => x[0] === c)![1])

export const SPOTS: [string, string, number, number, number][] = [['in the box', tk('在盒子里'), 150, 84, 1], ['next to the box', tk('在盒子旁边'), 222, 110, 2], ['in front of the box', tk('在盒子前面'), 150, 131, 2], ['behind the box', tk('在盒子后面'), 110, 72, 0], ['under the table', tk('在桌子下面'), 150, 205, 2], ['on the chair', tk('在椅子上'), 330, 159, 2]]
export const LEVELS: [string, string, (v: number) => boolean, string, string][] = [['empty', '空的', (v) => v <= 4, 'The glass is empty.', tk('杯子是空的。')], ['little', '一点点', (v) => v > 4 && v < 40, 'There is a little water in the glass.', tk('杯子里有一点水。')], ['half', '半杯', (v) => v >= 40 && v <= 60, 'The glass is half full.', tk('杯子半满。')], ['lot', '很多', (v) => v > 60 && v < 96, 'There is a lot of water in the glass.', tk('杯子里有很多水。')], ['full', '满的', (v) => v >= 96, 'The glass is full.', tk('杯子是满的。')]]
export const PARTS: Record<string, string> = { hair: tk('头发'), forehead: tk('额头'), eye: tk('眼睛'), eyebrow: tk('眉毛'), ear: tk('耳朵'), nose: tk('鼻子'), cheek: tk('脸颊'), mouth: tk('嘴巴'), chin: tk('下巴'), neck: tk('脖子'), shoulder: tk('肩膀'), arm: tk('胳膊'), elbow: tk('手肘'), hand: tk('手'), stomach: tk('肚子'), leg: tk('腿'), knee: tk('膝盖'), foot: tk('脚') }
export const spotZh = (i: number) => tr(SPOTS[i][1]), pz = (n: string) => tr(PARTS[n])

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
    for (const i of days) { const d = DAYS[i], next = DAYS[(i + 1) % 7], last = DAYS[(i + 6) % 7]; add(`${d}.`, `${dz(i)}。`); add(`Today is ${d}.`, tr('今天是{0}。', dz(i))); add(`Tomorrow is ${d}.`, tr('明天是{0}。', dz(i))); add(`Yesterday was ${d}.`, tr('昨天是{0}。', dz(i))); add(`What day comes after ${d}?`, tr('{0}后面是哪天？', dz(i))); add(`${next} comes after ${d}.`, tr('{0}后面是{1}。', dz(i), dz(i + 1))); add(`What day comes before ${d}?`, tr('{0}前面是哪天？', dz(i))); add(`${last} comes before ${d}.`, tr('{0}前面是{1}。', dz(i), dz(i - 1))) }
    for (const i of months) { const m = MONTHS[i]; add(`${m}.`, `${mz(i)}。`); add(`It is ${m} now.`, tr('现在是{0}。', mz(i))); add(`What month comes after ${m}?`, tr('{0}后面是几月？', mz(i))); add(`${MONTHS[(i + 1) % 12]} comes after ${m}.`, tr('{0}后面是{1}。', mz(i), mz(i + 1))) }
  }
  if (id === 'colors') {
    for (const [n] of COLORS) { const zh = cz(n); add(`This is ${n}.`, tr('这是{0}。', zh)); add(`Touch the ${n} paint.`, tr('点一下{0}颜料。', zh)); add(`Yes, this is ${n}.`, tr('对，这是{0}。', zh)); add(`No, that is ${n}.`, tr('不对，那是{0}。', zh)) }
    for (const [a, b, r] of MIXES) { add(`What do ${a} and ${b} make?`, tr('{0}加{1}是什么颜色？', cz(a), cz(b))); add(`${cap(a)} and ${b} make ${r}.`, tr('{0}加{1}变成{2}。', cz(a), cz(b), cz(r))) }
  }
  if (id === 'positions') for (const [i, [n]] of SPOTS.entries()) { const zh = spotZh(i); add(`Put the ball ${n}.`, tr('把球放{0}。', zh)); add(`The ball is ${n}.`, tr('球{0}。', zh)); add(`No, now the ball is ${n}.`, tr('不对，现在球{0}。', zh)) }
  if (id === 'quantity') {
    for (const l of LEVELS) add(l[3], tr(l[4]))
    for (const [en, zh] of [['Fill the glass.', tk('把杯子倒满。')], ['Make the glass half full.', tk('把杯子倒成半满。')], ['Now make the glass empty.', tk('现在把杯子倒空。')], ['Which glass has more water?', tk('哪个杯子的水更多？')], ['Which glass has less water?', tk('哪个杯子的水更少？')], ['This glass has more water.', tk('这杯水更多。')], ['This glass has less water.', tk('这杯水更少。')]]) add(en, tr(zh))
  }
  if (id === 'body') for (const n of Object.keys(PARTS)) { const zh = pz(n); add(`This is the ${n}.`, tr('这是{0}。', zh)); add(`Touch the ${n}.`, tr('点一下{0}。', zh)); add(`Yes, this is the ${n}.`, tr('对，这是{0}。', zh)); add(`No, that is the ${n}.`, tr('不对，那是{0}。', zh)) }
  if (id === 'numbers') { for (let n = 0; n <= 20; n++) add(`${cap(numText(n))}.`, String(n)); for (const n of [30, 40, 50, 60, 70, 80, 90, 100]) add(`${cap(numText(n))}.`, String(n)); for (const [en, zh] of [['Plus.', tk('加')], ['Minus.', tk('减')], ['Times.', tk('乘')], ['Divided by.', tk('除以')], ['You can’t divide by zero.', tk('不能除以零。')]]) add(en, tr(zh)) }
  return out
}
