// 一句话怎么念、存成哪个文件。页面、打包和后台用的是同一套，改了这里，以前配好的就对不上了。
import { createHash } from 'node:crypto'

/** 单词补成「Sofa.」再念：不带句号时，短词偶尔会读错或拖长 */
export function spoken(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  return s && s[0].toUpperCase() + s.slice(1) + (/[.!?…]$/.test(s) ? '' : '.')
}
export const keyOf = (text) => createHash('sha1').update(spoken(text)).digest('hex').slice(0, 16)
