// 聊什么：自由聊，几个每个场景都能玩的，场景自己写的（scene.json 的 talks），还有把情景任务当成话题聊。
// goal、who 是写给模型看的英文，越短它开口越快。
import { tk } from './i18n.ts'
import type { Mission, Talk } from './types'

export interface Topic extends Talk { /** 点哪件就讲哪件 */ taps?: boolean; /** 心里想着一件东西让人猜 */ guess?: boolean }
export const FREE: Topic = { id: 'free', title: 'Just talk', zh: tk('自由聊'), goal: '' }
const COMMON: Topic[] = [
  FREE,
  { id: 'guide', title: 'Tell me about it', zh: tk('点哪件，它就讲哪件'), goal: 'You are a warm guide to this place. Tell me about the things here: what they are for, how people use them, a small story.', taps: true },
  { id: 'guess', title: 'Guess what it is', zh: tk('它描述，你来猜'), goal: 'A guessing game. You describe one thing here and I guess it.', guess: true },
  { id: 'tour', title: 'Show me around', zh: tk('你带它参观'), goal: 'You are visiting for the first time and I show you around. Be curious, ask about what you see and let me do most of the talking.' },
]
/** 情景任务当成话题：一步一步说着做 */
const fromMission = (m: Mission): Topic => ({ id: `m-${m.id}`, title: m.title, zh: m.zh, goal: `${m.title}. We do it together: ${m.steps.map((s) => s.say).join(' ')}`.slice(0, 480) })
/** near 是这个房间里有的单词，跟这里有关的任务排前面 */
export function topicsOf(talks: Talk[] = [], missions: Mission[] = [], near: Set<string> = new Set()) {
  const here = (m: Mission) => m.steps.filter((s) => near.has(s.word)).length / Math.max(1, m.steps.length)
  return { common: COMMON, scene: talks as Topic[], tasks: [...missions].sort((a, b) => here(b) - here(a)).map(fromMission) }
}
