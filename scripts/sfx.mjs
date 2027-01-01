// 音效文件：不放进版本库（来历和授权不一定能公开），放在 .models/sfx/<名字>.mp3，有就发给页面，没有就用 src/sfx.ts 合成的。
// 名字：tap 点、pop 单词跳出来、put 放下、right 对、wrong 错、star 星星、win 做完、best 全对。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const CUES = ['tap', 'pop', 'put', 'right', 'wrong', 'star', 'win', 'best'], MAX = 400_000
const file = (root, cue) => path.join(root, '.models/sfx', `${cue}.mp3`)
/** 一个声音的内容，没有就是 null */
export const sound = (root, cue) => CUES.includes(cue) && fs.existsSync(file(root, cue)) && fs.statSync(file(root, cue)).size <= MAX ? fs.readFileSync(file(root, cue)) : null
/** { right: '版本' } */
export const sfxList = (root) => Object.fromEntries(CUES.map((c) => [c, sound(root, c)]).filter(([, b]) => b).map(([c, b]) => [c, createHash('sha1').update(b).digest('hex').slice(0, 8)]))
