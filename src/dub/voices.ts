// 音色从哪里来：图舌Talk 的音色库，或者从它导出的音色文件（.tsvoice）。两边都整理成同一种样子。
import type { VoiceInfo } from './api'

/** 建配音时交给后台的：资料加上原声和头像（base64） */
export interface PackedVoice extends VoiceInfo { clip: string; avatar?: string }
export interface Voice extends VoiceInfo { id: string; face: string; sample: string; mine?: boolean; pack(): Promise<PackedVoice> }

interface TalkVoice { id: string; name: string; tagline: string; avatar?: number; clip?: boolean; base?: string; mine?: true; anyToSpeech?: { slug: string; category: string; aliases?: string } }
interface FileVoice { name: string; tagline?: string; clip?: string; avatar?: string; anyToSpeech?: TalkVoice['anyToSpeech'] }

const info = (v: { name: string; tagline?: string; anyToSpeech?: TalkVoice['anyToSpeech'] }, mine = false): VoiceInfo => {
  const zh = v.anyToSpeech?.aliases?.split(/[,，]/)[0].trim() ?? ''
  return { name: v.name, zh, tagline: (v.tagline ?? '').replace(new RegExp(`^${zh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*·\\s*`), ''), category: mine ? '我的声音' : v.anyToSpeech?.category ?? '其他' }
}
/** 音色文件里的数据原样是 JSON，可能是一个，也可能是几十个 */
export async function readVoiceFile(file: Blob): Promise<Voice[]> {
  let v: { format?: string; voices?: FileVoice[] }
  try { v = JSON.parse(await file.text()) } catch { throw new Error('这不是音色文件，请选图舌Talk 导出的 .tsvoice') }
  if (v.format === 'ts-talk-voice-list') throw new Error('这是音色包的清单，请选旁边的 .tsvoice 文件')
  if (v.format !== 'ts-talk-voice' || !Array.isArray(v.voices)) throw new Error('这不是音色文件，请选图舌Talk 导出的 .tsvoice')
  const list = v.voices.filter((x) => x.clip).map((x, i): Voice => {
    const d = info(x)
    return { ...d, id: `file:${i}`, face: x.avatar ? `data:image/jpeg;base64,${x.avatar}` : '', sample: `data:audio/wav;base64,${x.clip}`, pack: async () => ({ ...d, clip: x.clip!, avatar: x.avatar }) }
  })
  if (!list.length) throw new Error('这个文件里的音色没有带原声，用不了')
  return list
}
const TALK = '/__talk/api/'
/** 图舌Talk 是另一个应用，由后台转过去读（开发时见 scripts/dub-dev.mjs） */
export async function talkVoices(): Promise<Voice[]> {
  const lost = new Error('连不上图舌Talk。请确认它已安装并能打开，或者改用音色文件')
  const r = await fetch(`${TALK}state`).catch(() => { throw lost })
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw lost
  const { voices = [] } = await r.json() as { voices?: TalkVoice[] }
  return voices.filter((v) => v.clip && !v.base && !v.anyToSpeech?.slug.endsWith('-old-version')).map((v): Voice => ({
    ...info(v, v.mine), id: v.id, mine: v.mine, face: v.avatar ? `${TALK}voices/${v.id}/avatar?v=${v.avatar}` : '', sample: `${TALK}voices/${v.id}/clip`,
    pack: async () => { const f = await fetch(`${TALK}voice-packs/${v.id}`); if (!f.ok) throw new Error('没能从图舌Talk 取到这个音色'); const [x] = await readVoiceFile(await f.blob()); return { ...info(v, v.mine), clip: (await x.pack()).clip, avatar: (await x.pack()).avatar } },
  }))
}
