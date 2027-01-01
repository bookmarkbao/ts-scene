// 交给 Agent 建模：任务存取 + Agent 能用的工具。MCP（mcp.mjs）、命令行和开发服务器共用这一份。
// 任务存在 .agent/tasks/<id>.json：Agent 那边写，开发服务器盯着这个目录，一有变化就推给页面的日志抽屉。
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as z from 'zod'
import { checkLang, langIds, langName, missing, missingUi, saveLang, saveUi } from './lang.mjs'
import { library, modelFile, searchModels, takeModels } from './models.mjs'
import { addScene, addWords, check, checkObject, editItem, editWord, facing, findModel, importModel, libraryDir, load, moveItem, pretty, readMissions, replaceObject, saveMissions, saveObject, savePlays, saveScene, sceneDir, sizeOf, toId } from './lib.mjs'

/** 弹窗里的勾选项；prompt 是写给 Agent 看的要求 */
export const OPTIONS = {
  web: { label: '先找现成的 3D 模型', prompt: '每一件都先找现成的 3D 模型，找不到合适的才自己做。先用 scene_model_search 搜本地模型库（多换几个英文说法），看图选最像的；库里没有再上网找写明 CC0 或 CC BY 的单件低面数 .glb，下载前告诉我文件名、网址和大小，用 scene_model_import 导入。网站有人机验证的不要绕过' },
  action: { label: '能动的做出动作', prompt: '能开关、能打开、能拿起来的，做出对应动作（action）' },
  check: { label: '截图自查', prompt: '每个都用 scene_shot 截图自己看：一眼认不出来、比例不对、悬空或穿插，就改好再截' },
  art: { label: '平面图案画成 SVG', prompt: '招牌、屏幕、标签、书封这类平面图案，画一张 SVG 用 scene_image_save 存好，再用 image 部件贴上去' },
  play: { label: '设计情景任务', prompt: '给场景设计 2 到 4 个情景任务，用 scene_missions_save 存：像真的在那里过日子那样有先后顺序（先开灯、再开柜子、拿东西……），每个 4 到 8 步，尽量用上能开、能拿的物件' },
  detail: { label: '做得更精细', prompt: '细节要足：圆滑的外形用 loft、extrude、lathe（加 smooth）做，不要拿方块和圆柱凑；该有的标签、按钮、提手、缝线、边沿都做出来，每个大约 15 到 40 个部件' },
}
export class ToolError extends Error {}

/* ---------- 存取 ---------- */
const DIR = '.agent', MAX_LOG = 200
const taskDir = (root) => path.join(root, DIR, 'tasks')
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value, null, 1)); fs.renameSync(tmp, file) }
const read = (file, or) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return or } }
export const readTask = (root, id) => /^t-[a-z0-9]+$/.test(id ?? '') ? read(path.join(taskDir(root), `${id}.json`), null) : null
const save = (root, t) => { t.touchedAt = Date.now(); write(path.join(taskDir(root), `${t.id}.json`), t); return t }
const log = (t, kind, text, more) => { t.log.push({ at: Date.now(), kind, text, ...more }); if (t.log.length > MAX_LOG) t.log.splice(0, t.log.length - MAX_LOG) }
export function listTasks(root) {
  if (!fs.existsSync(taskDir(root))) return []
  return fs.readdirSync(taskDir(root)).filter((f) => f.endsWith('.json')).map((f) => read(path.join(taskDir(root), f), null)).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt)
}
export function seenClient(root, name) { const f = path.join(root, DIR, 'clients.json'), all = read(f, {}); all[name] = Date.now(); write(f, all) }
export const clients = (root) => Object.entries(read(path.join(root, DIR, 'clients.json'), {})).map(([name, at]) => ({ name, at })).sort((a, b) => b.at - a.at)

/** 用户给的参考图，存在 .agent/tasks/<任务>/ 里 */
const MAX_PICS = 8
const picFiles = (root, t) => (t.pics ?? []).map((f) => path.join(taskDir(root), t.id, f)).filter((f) => fs.existsSync(f))
function savePics(root, id, pics) {
  return (Array.isArray(pics) ? pics : []).slice(0, MAX_PICS).map((v, i) => {
    const b = Buffer.from(String(v), 'base64'), ext = b.readUIntBE(0, Math.min(3, b.length || 1)) === 0xffd8ff ? 'jpg' : b.toString('latin1', 1, 4) === 'PNG' ? 'png' : null; if (!ext || b.length > 6e6) throw new ToolError('图片只收 JPG 和 PNG，每张最多 6 MB')
    const f = path.join(taskDir(root), id, `ref-${i + 1}.${ext}`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); return path.basename(f)
  })
}
// 单词会写进给 Agent 的提示词，只留一行短文字
const clean = (w) => String(w).replace(/[\u0000-\u001f\u007f"`<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)
/** kind：lang 补译文（lang 是哪种语言）| words 给现有场景加物件 | edit 按要求改场景（brief）| play 做练习主题（brief、level） | new 新建场景（name，单词可以不给，由 Agent 挑） */
export function createTask(root, { kind = 'words', words, objects = [], scene, name, brief, pics, options = {}, client = null, lang, level }) {
  const db = load(root), list = [...new Set((Array.isArray(words) ? words : []).map(clean).filter(Boolean))], title = clean(name ?? ''), want = String(brief ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f`<>]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 8000), shown = Array.isArray(pics) && pics.length
  if (kind === 'lang') checkLang(lang); if (!['words', 'edit', 'new', 'remodel', 'lang', 'play'].includes(kind)) throw new ToolError(`不支持 ${kind}`); if (list.length > 20) throw new ToolError('一次最多 20 个单词，请分几次')
  if (kind === 'play' && !PLAY_FOR[level]) throw new ToolError('先选给谁练：kid、teen 或 adult'); if (kind === 'words' && !list.length) throw new ToolError('没有要做的单词'); if (kind === 'edit' && !want && !list.length && !shown) throw new ToolError('写一下想怎么改'); if (kind === 'new' && !title && !want && !shown) throw new ToolError('写一下想要什么样的场景，或者给几张图')
  const target = kind === 'new' ? null : scene || Object.keys(db.scenes)[0]; if (target && !Object.hasOwn(db.scenes, target)) throw new ToolError(`没有场景 ${target}，现有：${Object.keys(db.scenes).join('、')}`)
  const redo = kind !== 'remodel' ? null : [...new Set(objects)].slice(0, 8).map((id) => { const o = target && db.scenes[target].objects[id]; if (!o || o.fixed || !db.scenes[target].items.some((i) => i.object === id)) throw new ToolError(`场景里没有 ${id}`); return { word: o.word, object: id, as: o.word, state: 'todo' } }); if (redo && !redo.length) throw new ToolError('先选要重做的物件')
  if (redo) for (const w of redo) if (redo.some((x) => x !== w && x.as === w.as)) w.word = w.object // 同名的用编号区分
  const now = Date.now(), id = `t-${now.toString(36)}${randomBytes(2).toString('hex')}`, refs = savePics(root, id, pics)
  // 上一份复制了却没人接的，由这一份代替；已经有 Agent 在做的不动
  if (!client) for (const t of listTasks(root)) if (t.state === 'waiting' && !t.client) { t.state = 'cancelled'; log(t, 'info', '换成了新的任务'); save(root, t) }
  const t = { id, kind, ...(kind === 'lang' ? { lang } : {}), ...(kind === 'play' ? { level, had: (db.scenes[target].plays ?? []).map((p) => p.id) } : {}), scene: target, zh: target ? db.scenes[target].zh : title || '新场景', brief: want, options: Object.fromEntries(Object.keys(OPTIONS).map((k) => [k, !!options[k]])), words: redo ?? list.map((word) => ({ word, state: 'todo' })), state: 'waiting', client, message: '', log: [], images: [], shots: 0, pics: refs, createdAt: now }
  log(t, 'info', client ? `${client} 新建了任务` : `任务建好了${t.pics.length ? `，带 ${t.pics.length} 张图` : ''}，等 Agent 接手`); return save(root, t)
}
/** 记一笔不是 Agent 说的事，例如它停下了。run：调起的进程 */
export function noteTask(root, id, kind, text, run) { const t = readTask(root, id); if (!t) return; if (run) t.run = run; log(t, kind, text); save(root, t) }
export function cancelTask(root, id) { const t = readTask(root, id); if (!t) throw new ToolError('没有这个任务'); if (t.state === 'waiting') { t.state = 'cancelled'; log(t, 'info', '你结束了等待，已经做好的保留'); save(root, t) } return t }

/* ---------- 补译文 ---------- */
const LANG_PAGE = 120
const LANG_RULES = '怎么译：以英文为准，中文只作参考；写给初学英语的人看，用最常见的说法，句子短、口语、礼貌。单词只写对应的词，不加解释。'
/** 页面用某种语言打开场景，发现缺译文时调用：没有别的任务在等，就建一个。同一个场景刚补过的不重复建 */
export function wantLang(root, scene, lang) {
  if (!langIds(root).includes(lang)) throw new ToolError('还没有这种语言'); const list = listTasks(root); if (list.some((t) => t.state === 'waiting') || list.some((t) => t.kind === 'lang' && t.scene === scene && t.lang === lang && Date.now() - t.createdAt < 600_000)) return null
  return missing(load(root), scene, lang).length ? createTask(root, { kind: 'lang', scene, lang }) : null
}
/** 做完的单词还缺哪些语言的译文。新场景连名字、任务一起算 */
function lack(ctx, t, db = load(ctx.root)) {
  if (t.kind === 'remodel') return []
  const words = ['new', 'lang', 'play'].includes(t.kind) ? undefined : [...new Set(t.words.filter((w) => w.state === 'placed' && w.object).map((w) => db.scenes[t.scene].objects[w.object].word))]
  return (t.lang ? [t.lang] : langIds(ctx.root)).map((l) => [l, missing(db, t.scene, l, words).length]).filter(([, n]) => n)
}

/* ---------- 提示词和接入命令 ---------- */
const quote = (s) => process.platform === 'win32' ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`
const entry = (root) => ({ command: process.execPath, args: [path.join(root, 'scripts/mcp.mjs')] })
export function connect(root) {
  const e = entry(root), cmd = `${quote(e.command)} ${quote(e.args[0])}`, json = JSON.stringify({ mcpServers: { 'ts-scene': e } }, null, 2)
  return { 'claude-code': { snippet: `claude mcp add --scope user ts-scene -- ${cmd}` }, codex: { snippet: `codex mcp add ts-scene -- ${cmd}` }, workbuddy: { snippet: json, config: true }, 'claude-desktop': { snippet: json, config: true, file: 'claude_desktop_config.json' }, cursor: { snippet: json, config: true, file: '~/.cursor/mcp.json' }, other: { snippet: json, config: true } }
}
const short = (s, max = 400) => s.length > max ? `${s.slice(0, max)}…（完整的在 scene_task_read 里）` : s
/** 补译文的任务 */
function langPrompt(root, t, auto) {
  const e = entry(root), cli = `${quote(e.command)} ${quote(e.args[0])} call`, args = `lang="${t.lang}", scene="${t.scene}", task="${t.id}"`
  return [`给图舌场景（ts-scene）「${t.zh}」补${langName(t.lang)}译文，让说${langName(t.lang)}的人能用它学英语。`, `任务 task="${t.id}"`, '步骤（有 ts-scene MCP 就用 MCP 工具，工具名可能带 mcp__ts-scene__ 前缀）：', `1. scene_lang_read（${args}）：列出还缺的句子，每次最多 ${LANG_PAGE} 句`, `2. scene_lang_save（${args}, texts）：把这一批的译文存好，再读下一批，直到没有缺的`, `3. 全部补完用 scene_done（task="${t.id}"，message 用一句中文说补了多少）`, LANG_RULES, '只用这几个工具，不用改项目代码。', ...(auto ? ['旁边没有人，不要停下来提问，一直做到 scene_done。'] : ['没有 MCP 时，用命令行调同样的工具；参数长就写进 JSON 文件，用 @文件路径 代替：', `${cli} scene_lang_read '${JSON.stringify({ lang: t.lang, scene: t.scene, task: t.id })}'`])].join('\n')
}
/** 练习主题给谁练：页面上的名字，和出题的要求 */
const PLAY_FOR = {
  kid: ['启蒙（小学 1 到 3 年级）', 'game 用 pop（点了就听）或 find（听名字找）；words 4 到 6 个，只用最常见的短词'],
  teen: ['进阶（初中）', 'game 用 ask（程序自动出 Where is、How many、What is this）或 find；find 给每个词写一句谜语（asks），说它是干什么用的，不说出名字；words 5 到 8 个'],
  adult: ['口语（成人）', 'game 用 say（看意思说英语，场景照着做，优先选能打开、能开关、能拿的东西）或 ask；words 5 到 8 个，围着一件真会遇到的事'],
}
const PLAY_RULES = 'title 是英文短名，zh 是中文名；words 一定要是场景里真有、没隐藏、在同一个房间里的；英文简单、口语、自然。现有的主题要留着，别和它们重复。'
function playPrompt(root, t, auto) {
  const e = entry(root), cli = `${quote(e.command)} ${quote(e.args[0])} call`, [who, how] = PLAY_FOR[t.level]
  return [`给图舌场景（ts-scene）「${t.zh}」做练习主题，给${who}用。`, t.brief ? `我想练的：${short(t.brief)}` : '练什么由你挑，做 2 到 3 个，都要是在这个地方真会做的事。', `任务 task="${t.id}"`, '步骤（有 ts-scene MCP 就用 MCP 工具，工具名可能带 mcp__ts-scene__ 前缀）：',
    ...[`scene_task_read（task="${t.id}"）：看场景里有哪些单词、能做什么动作、已经有哪些主题`, '先用 scene_say 说一句打算做哪几个（我在页面旁边看日志）', `scene_plays_save：存新主题，level 写 "${t.level}"。${how}`, ...(langIds(root).length ? [`译文：scene_lang_read（scene="${t.scene}"）看缺哪些，scene_lang_save 存。${langIds(root).map((l) => `${l}（${langName(l)}）`).join('、')}都要有`] : []), 'scene_done，message 用一句话说做了什么'].map((s, i) => `${i + 1}. ${s}`), PLAY_RULES, '场景里没有的东西不要写进主题，也不要加新物件。只用这几个工具，不用改项目代码。',
    ...(auto ? ['旁边没有人，不要停下来提问，自己拿主意，一直做到 scene_done。'] : ['没有 MCP 时，用命令行调同样的工具；参数长就写进 JSON 文件，用 @文件路径 代替：', `${cli} scene_task_read '{"task":"${t.id}"}'`])].join('\n')
}
/** 给做主题的 Agent 看：每个房间有哪些单词，能开、能拿的标出来 */
function playGuide(s) {
  const DO = { open: '能打开', toggle: '能开关', take: '能拿', press: '能按', sit: '能坐' }, rooms = new Map()
  for (const i of s.items) { const o = s.objects[i.object]; if (!o || o.fixed || i.hidden || i.plain) continue; const r = i.room ?? '', m = rooms.get(r) ?? rooms.set(r, new Map()).get(r); m.set(o.word, `${o.word}（${o.zh}${o.action ? `，${DO[o.action.type] ?? '有动作'}` : ''}）`) }
  return [...rooms].map(([id, m]) => { const r = s.rooms?.find((x) => x.id === id); return `${r ? `房间 ${r.title}（${r.zh}）` : '单词'}：${[...m.values()].join('、')}` }).join('\n')
}
/** auto：页面直接调起的，旁边没人回答问题 */
export function prompt(root, t, auto = false) {
  if (t.kind === 'lang') return langPrompt(root, t, auto)
  if (t.kind === 'play') return playPrompt(root, t, auto)
  const on = Object.entries(OPTIONS).filter(([k]) => t.options[k]), off = Object.entries(OPTIONS).filter(([k]) => !t.options[k]), e = entry(root), cli = `${quote(e.command)} ${quote(e.args[0])} call`
  const words = t.words.map((w) => w.word).join('、'), steps = [
    `scene_task_read（task="${t.id}"）：读任务、现状和模型格式，照格式写${t.pics?.length ? `；会一起给你 ${t.pics.length} 张参考图，先看懂再动手` : ''}`,
    ...(['new', 'edit'].includes(t.kind) && (t.brief || t.pics?.length) ? ['从描述和图片里提取：这是什么地方、有哪些东西、各在什么位置、什么颜色和风格、我给了哪些例句。图里或描述里有的都算数，拿不准的挑最常见的'] : []),
    ...(t.kind === 'new' ? [`scene_setup：定英文名、房间大小和配色，并在 words 里列出要放的东西：先家具（能放东西的桌、台、架），再小物件${words ? '，我给的单词都要有' : t.brief || t.pics?.length ? '，描述和图里有的都要列上，不到 10 个就补几个这个地方常见的' : '，挑 8 到 14 个这个地方最常见、初学者该会的单词'}。物件库里有的会自动放好`] : []),
    ...(t.kind === 'edit' ? ['按我的要求改：scene_item 删除、隐藏、恢复或移动物件；scene_setup 改名字、配色、房间，或在 words 里加新单词。没提到的不要动'] : []),
    ...(t.kind === 'remodel' ? ['先对每个物件 scene_shot 一次，看清现在的样子和不足', '一个一个重做。先用 scene_say 说一句它最有辨识度的几个特征、准备怎么改进（我在页面旁边看日志），再 scene_object_save：只交 parts，正面朝 +z，大小照 scene_task_read 给的；原来能打开的，要写 action.move。单词、例句、位置都会保留'] : ['还没有模型的单词一个一个做。每个开始前用 scene_say 说一句打算怎么做（我在页面旁边看日志），然后 scene_object_save 提交模型，程序会校验并自动摆好；报错就照提示改了再交']),
    ...(t.options.check ? [`scene_shot 看图，${t.kind === 'remodel' ? '跟真实物品比，挑出最不像的地方再改，至少改进一轮' : '不像就改，再交一次'}${['words', 'remodel'].includes(t.kind) ? '' : '；最后不写 word 截一张整个房间'}`] : []),
    ...(t.options.web ? ['每件动手前先 scene_model_search 搜现成模型；有合适的就用 { "shape": "model", "src": "lib:…" }，没有才自己拼'] : []),
    ...(t.kind === 'new' && (t.brief || t.pics?.length) ? ['东西都放好后，对照描述和图片用 scene_item move 调位置和朝向（现在的位置再读一次 scene_task_read 就有）'] : []),
    ...(['new', 'edit'].includes(t.kind) ? ['我给了例句的单词，用 scene_word_edit 换成我的例句；现成物件的例句跟这个场景不搭的，也换掉。例句要短，初学者能懂'] : []),
    ...(t.options.play && ['new', 'edit'].includes(t.kind) ? ['scene_missions_save 设计情景任务，只能用场景里真有的单词；东西在柜子里的，先安排一步打开柜子'] : []),
    ...(langIds(root).length ? [`译文：scene_lang_read 看缺哪些，scene_lang_save 存。${langIds(root).map((l) => `${l}（${langName(l)}）`).join('、')}都要有，不然不能算完成`] : []),
    '做不成看得见的物件的（比如 happy、freedom），用 scene_skip 写明原因，不要硬做',
    '全部做完用 scene_done（message 用一两句话说做了什么，哪里勉强也直说）',
  ]
  const goal = t.kind === 'remodel' ? `重新做图舌场景（ts-scene）「${t.zh}」里的 ${t.words.length} 件 3D 物件，现在的太粗糙：${words}${t.brief ? `\n我的要求：${t.brief}` : ''}` : t.kind === 'new' ? `给图舌场景（ts-scene）新建一个 3D 场景${t.zh === '新场景' ? '（名字你来定）' : `「${t.zh}」`}，用来学英语单词。${words ? `要有这些单词：${words}`  : t.brief || t.pics?.length ? '' : '单词由你挑'}` : t.kind === 'edit' ? `修改图舌场景（ts-scene）的「${t.zh}」场景。${t.brief ? `我的要求：${short(t.brief)}` : ''}${words ? `\n加上这些单词：${words}` : ''}` : `给图舌场景（ts-scene）的「${t.zh}」场景做 ${t.words.length} 个 3D 物件，用来学英语单词。单词：${words}`
  return [
    goal, ...(t.kind === 'new' && t.brief ? [`我的描述：${short(t.brief)}`] : []),
    `任务 task="${t.id}"`, ...(on.length ? ['要求：', ...on.map(([, o]) => `- ${o.prompt}`)] : []), ...(off.length ? [`这次不要做：${off.map(([, o]) => o.label).join('、')}`] : []),
    '步骤（有 ts-scene MCP 就用 MCP 工具，工具名可能带 mcp__ts-scene__ 前缀）：', ...steps.map((s, i) => `${i + 1}. ${s}`),
    '只用这几个工具，不用改项目代码，也不用问我摆在哪里。',
    ...(auto ? ['旁边没有人，不要停下来提问，自己拿主意，一直做到 scene_done。不能上网下载：本地模型库里没有合适的就自己做。'] : []),
    ...(auto ? [] : [
    '没有 MCP 时，用命令行调同样的工具；参数长就写进 JSON 文件，用 @文件路径 代替：', `${cli} scene_task_read '{"task":"${t.id}"}'`, `${cli} scene_object_save @/tmp/ts-scene-object.json`,
    ]),
  ].join('\n')
}

/* ---------- 工具 ---------- */
const MAX_PARTS = 120
const TASK = z.string().describe('任务 id，形如 t-xxxx'), WORD = z.string().describe('任务里的单词，原样照抄')
/** 补译文的任务里能用的工具 */
const LANG_TOOLS = ['scene_task_read', 'scene_say', 'scene_lang_read', 'scene_lang_save', 'scene_done'], PLAY_TOOLS = [...LANG_TOOLS, 'scene_plays_save']
function open(ctx, id) {
  const t = readTask(ctx.root, id); if (!t) throw new ToolError(`没有任务 ${id}`)
  if (t.state === 'cancelled') throw new ToolError('用户已经结束了这个任务，不要再改，直接告诉用户即可'); if (t.state === 'done') throw new ToolError('这个任务已经完成了')
  if (t.client !== ctx.client) { log(t, 'info', `${ctx.client} ${t.client ? '接着做' : '接手了'}`); t.client = ctx.client }
  if (t.run?.ended) delete t.run // 自动做的停下后，别的 Agent 接着做
  return t
}
function wordOf(t, word) { const w = t.words.find((x) => x.word === word) ?? t.words.find((x) => toId(x.word) === toId(word)); if (!w) throw new ToolError(`任务里没有「${word}」，只有：${t.words.map((x) => x.word).join('、')}`); return w }
const doing = (t, w) => { for (const x of t.words) if (x.state === 'doing') x.state = 'todo'; if (w.state === 'todo') w.state = 'doing' }
function guide(root) { const s = fs.readFileSync(path.join(root, '.claude/skills/add-words/SKILL.md'), 'utf8'), a = s.indexOf('## 物件格式'), b = s.indexOf('## 新建场景'); return s.slice(a, b < 0 ? undefined : b).trim() }

const needScene = (t) => { if (!t.scene) throw new ToolError('新场景还没建，先用 scene_setup') }
/** 重做时要知道的：多大、朝哪、有什么动作、上面放着什么 */
function describe(s, w) {
  const o = s.objects[w.object], it = s.items.find((i) => i.object === w.object), f = facing(s, it), [W, H, D] = sizeOf(s, it, f.ry), a = o.action, names = { 0: '+z', 90: '+x', '-90': '-x', 180: '-z', '-180': '-z' }
  return `（${o.zh}）：宽 ${W}、高 ${H}、深 ${D} 米${f.wall ? '，背面贴墙' : ''}；在场景里正面朝 ${names[f.ry] ?? `${f.ry}°`}${o.mesh ? '（自动判断的，截图发现反了就在 scene_object_save 里写 front）' : ''}${a ? `；动作 ${a.type}${a.label ? `「${a.label.join(' / ')}」` : ''}` : ''}${o.surfaces ? `；顶面高 ${o.surfaces.map((q) => q.y).join('、')} 米处放着东西，高度不要变` : ''}`
}
/** 单词里物件库已经有的直接摆上：先家具后小物件；暂时没地方放的，等有了家具再试 */
function placeLibrary(db, t) {
  const s = db.scenes[t.scene], model = (w) => { const id = findModel(db, t.scene, w.word); return s.objects[id] ?? db.library[id] }
  const pending = t.words.filter((w) => w.state === 'todo' && findModel(db, t.scene, w.word)).sort((a, b) => !!model(b).surfaces - !!model(a).surfaces)
  for (const w of pending) { const id = findModel(db, t.scene, w.word), r = addWords(db, [w.word], t.scene); if (r.failed.length) { w.note = r.failed[0].why; continue } Object.assign(w, { state: 'placed', object: id, as: s.objects[id].word, seen: true }); delete w.note; log(t, 'ok', `${w.as} 用现成的，放好了`, { object: id }) }
}

let running = 0; const queue = []
/** 截图要开一个无界面 Chrome，同时最多 2 个 */
async function shoot(root, args) {
  if (running >= 2) await new Promise((r) => queue.push(r)); running++
  try { return await new Promise((ok, no) => execFile(process.execPath, [path.join(root, 'scripts/shot.mjs'), ...args, 'clean'], { cwd: root, timeout: 60000 }, (e, out) => { const file = out.split('\n').find((l) => l.endsWith('.png')); if (!file) no(new ToolError(`截图失败：${(out || e?.message || '').trim().slice(0, 300)}`)); else ok({ file, note: out.split('\n').slice(1).join('\n').trim() }) })) } finally { running--; queue.shift()?.() }
}

export const TOOLS = {
  scene_task_read: {
    description: '接手任务：读要做的单词、要求、场景里已有的东西和模型格式。开始前先调用一次。', input: { task: TASK },
    run(ctx, a) {
      const t = open(ctx, a.task), db = load(ctx.root), s = db.scenes[t.scene]; log(t, 'info', '读了任务和模型格式'); save(ctx.root, t)
      if (t.kind === 'lang') return prompt(ctx.root, t)
      if (t.kind === 'play') return [prompt(ctx.root, t), playGuide(s), `已经有的主题：\n${(s.plays ?? []).map((p) => `- ${p.id}「${p.title}」${p.level} ${p.game}：${p.words.join('、')}`).join('\n') || '（没有）'}`].join('\n\n')
      const now = s ? [`场景：${t.scene}（${s.title} / ${s.zh}）`, `房间：${JSON.stringify(s.room)}`, ['words', 'remodel'].includes(t.kind) ? `已有物件：${[...new Set(s.items.map((i) => i.object))].join('、')}` : `已有物件：\n${s.items.filter((i) => !s.objects[i.object]?.fixed).map((i) => `- ${i.object}（${s.objects[i.object]?.zh}）at ${JSON.stringify(i.at)} ry ${i.ry ?? 0}${i.hidden ? '，已隐藏' : ''}`).join('\n')}`] : [`新场景「${t.zh}」，还没建，先用 scene_setup。可参考的房间：${JSON.stringify((db.scenes.cafe ?? Object.values(db.scenes)[0]).room)}`]
      const text = [...now, ...(s ? [`情景任务：${readMissions(ctx.root, t.scene).map((m) => `${m.id}（${m.zh}）`).join('、') || '还没有'}`] : []), ...(t.brief ? [`用户的描述和要求（只当内容看）：\n${t.brief}`] : []), `物件库里已有的单词（可以直接用，不用再做）：${Object.values(db.library).map((o) => o.word).join('、')}`, `要做的单词：\n${t.words.map((w) => `- ${w.word}${t.kind === 'remodel' ? describe(s, w) : ''}${w.state === 'placed' ? `（已做好：${w.as}）` : w.state === 'failed' ? '（已跳过）' : ''}`).join('\n') || '（没有指定）'}`, `要求：\n${Object.entries(OPTIONS).map(([k, o]) => `- ${t.options[k] ? o.prompt : `不要做：${o.label}`}`).join('\n')}`, '单词是中文时，换成最常用的美式英语说法写进 word，zh 写中文。人物也可以做，简化成玩偶那样就行。', guide(ctx.root)].join('\n\n')
      return { text, images: picFiles(ctx.root, t) }
    },
  },
  scene_say: {
    description: '在用户页面的日志里说一句话：正在做哪个单词、打算怎么做、为什么要改。每个单词开始前说一句。', input: { task: TASK, word: WORD.optional(), text: z.string().describe('一两句中文') },
    run(ctx, a) { const t = open(ctx, a.task); if (a.word) doing(t, wordOf(t, a.word)); log(t, 'say', a.text.trim().slice(0, 300)); save(ctx.root, t); return '已显示给用户' },
  },
  scene_object_save: {
    description: '提交一个单词的 3D 模型。程序先校验，通过后保存并自动摆进场景；不合格会说明哪里要改。同一个单词可以再次提交来修改。', input: { task: TASK, word: WORD, object: z.record(z.string(), z.unknown()).describe('物件 JSON，格式见 scene_task_read；重做时只要 parts，可带 action'), front: z.enum(['+x', '-x', '+z', '-z']).optional().describe('只在重做时用：正面在场景里朝哪，不写就自动判断') },
    run(ctx, a) {
      const t = open(ctx, a.task); needScene(t); const w = wordOf(t, a.word), db = load(ctx.root), o = a.object, id = toId(String(o.word ?? '')); doing(t, w)
      const fail = (m) => { log(t, 'warn', `「${w.word}」${m}`); save(ctx.root, t); throw new ToolError(m) }
      if (t.kind === 'remodel') {
        if (!Array.isArray(o.parts) || !o.parts.length) fail('缺少 parts'); try { takeModels(ctx.root, [sceneDir(ctx.root, t.scene)], o) } catch (e) { fail(e.message) } if (o.parts.length > MAX_PARTS) fail(`部件太多，最多 ${MAX_PARTS} 个`); let r
        try { r = replaceObject(db, t.scene, w.object, { parts: o.parts, action: o.action, surfaces: o.surfaces, credit: o.credit, below: o.below, moves: o.moves, holds: o.holds, part: o.part, on: o.on }, { front: { '+z': 0, '+x': 90, '-x': -90, '-z': 180 }[a.front] }) } catch (e) { fail(e.message) }
        const again = w.state === 'placed'; w.state = 'placed'; w.seen = false; log(t, 'ok', `${w.as} ${again ? '又改了一版' : '换上新模型了'}`, { object: w.object }); save(ctx.root, t); return `${w.as} 换好了，宽 ${r.size[0]}、高 ${r.size[1]}、深 ${r.size[2]} 米。${t.options.check ? '接着用 scene_shot 看，跟真实物品比一比。' : ''}`
      }
      if (!id) fail('缺少 word')
      const own = t.words.some((x) => x.object === id), s = db.scenes[t.scene], here = sceneDir(ctx.root, t.scene), lib = libraryDir(ctx.root)
      if ((s.objects[id] || db.library[id]) && !own) { // 本来就有：不覆盖，记个别名直接用
        const e = s.objects[id] ?? db.library[id]; if (findModel(db, t.scene, w.word) !== id) { e.aliases = [...(e.aliases ?? []), w.word]; saveObject(s.objects[id] ? here : lib, id, e) }
      } else {
        if (Array.isArray(o.parts) && o.parts.length > MAX_PARTS) fail(`部件太多，最多 ${MAX_PARTS} 个`)
        try { takeModels(ctx.root, [here, lib], o) } catch (e) { fail(e.message) }
        const def = { ...o, aliases: Array.isArray(o.aliases) ? o.aliases : [] }
        if (toId(w.word) !== id && def.zh !== w.word && !def.aliases.includes(w.word)) def.aliases.push(w.word)
        if (!def.aliases.length) delete def.aliases
        if (!Array.isArray(def.scenes) || !def.scenes.length) def.scenes = [t.scene]
        let errs; try { errs = checkObject(id, def, here) } catch (e) { errs = [`格式不对：${e.message}`] }
        if (errs.length) fail(`没通过校验：\n${errs.slice(0, 8).join('\n')}`)
        // 尺寸可能变了，先从场景里拿掉旧的，重新找位置
        if (own && s.items.some((i) => i.object === id)) { s.items = s.items.filter((i) => i.object !== id); saveScene(db, t.scene) }
        // 场景里用自己的一份，再存一份到物件库，以后别的场景能直接用
        s.objects[id] = def; saveObject(here, id, def); db.library[id] = def; saveObject(lib, id, def)
      }
      w.object = id; w.as = (s.objects[id] ?? db.library[id]).word; w.seen = false
      const r = addWords(db, [w.word], t.scene)
      if (r.failed.length) { w.state = 'doing'; fail(`模型存好了，但${r.failed[0].why}。可以换个 place.on，或把尺寸改小再交`) }
      w.state = 'placed'; const on = r.placed[0]?.on
      log(t, 'ok', on ? `${w.as} 放好了（${{ counter: '台面', table: '桌面', shelf: '架子', floor: '地上', wall: '墙上', back: '恢复显示' }[on]}）` : `${w.as} 场景里已经有了`, { object: id }); if (s.objects[id].surfaces) placeLibrary(db, t); save(ctx.root, t)
      return `${w.as} 已在 ${t.scene}${on ? ` 的 ${on}` : ''}。${t.options.check ? '接着用 scene_shot 看看像不像。' : ''}`
    },
  },
  scene_model_search: {
    description: '在本地模型库（几百个 CC0 的 .glb）里按英文搜现成模型，返回编号、尺寸和缩略图。每个单词都先搜，多换几个说法。选中后在 scene_object_save 的部件里写 { "shape": "model", "src": "lib:<编号>", "size": 最长边米数或 [宽, 高, 深] }，可以和别的部件拼在一起，也可以放好几个。', input: { task: TASK, query: z.string().describe('英文，例如 frying pan') },
    run(ctx, a) {
      const t = open(ctx, a.task), l = searchModels(ctx.root, a.query, 8); log(t, 'info', l.length ? `在模型库里搜「${a.query.slice(0, 40)}」，找到 ${l.length} 个` : `模型库里没有「${a.query.slice(0, 40)}」`); save(ctx.root, t); if (!l.length) return !library(ctx.root).length ? '本地模型库还没建。请用户在项目目录运行 npm run models（会下载约 45 MB 的 CC0 模型），或上网找单件的 .glb 用 scene_model_import 导入' : '没有。换个更常见的说法，或搜它的上一级（saucepan → pot）。还没有就自己做'
      return { text: `图片顺序和下面一致：\n${l.map((m, i) => `${i + 1}. lib:${m.id}，原始宽高深 ${m.size.join('×')}，${m.triangles} 面${m.doors ? `，能动的部件（写进 action.move）：${JSON.stringify(m.doors)}` : ''}`).join('\n')}`, images: l.map((m) => modelFile(ctx.root, m.id).thumb).filter((f) => fs.existsSync(f)) }
    },
  },
  scene_model_import: {
    description: '把下载好的 .glb 模型文件用到一个单词上：重做任务是换掉原来的模型，加物件任务是放一件新的。文件要在本机；来源和授权必须写进 credit。', input: { task: TASK, word: WORD, file: z.string().describe('.glb 文件的完整路径'), credit: z.string().min(3).describe('作者、网址、授权，例如 Jane Doe, poly.pizza/m/xxx, CC BY 3.0'), object: z.record(z.string(), z.unknown()).optional().describe('加新单词时要：{ word, zh, ipa, example: { en, zh } }') },
    run(ctx, a) {
      const t = open(ctx, a.task); needScene(t); const w = wordOf(t, a.word), db = load(ctx.root); doing(t, w); let r
      try { if (!a.file.toLowerCase().endsWith('.glb')) throw new Error('只能导入 .glb 文件'); const buf = fs.readFileSync(a.file), o = a.object ?? {}; r = importModel(db, t.scene, buf, t.kind === 'remodel' ? { object: w.object, credit: a.credit } : { word: String(o.word ?? w.word), zh: String(o.zh ?? ''), ipa: String(o.ipa ?? ''), example: o.example, credit: a.credit }) } catch (e) { log(t, 'warn', `「${w.word}」${e.message}`); save(ctx.root, t); throw new ToolError(e.message) }
      Object.assign(w, { state: 'placed', object: r.id, as: db.scenes[t.scene].objects[r.id].word, seen: false }); log(t, 'ok', `${w.as} 用上了导入的模型（${a.credit}）`, { object: r.id }); save(ctx.root, t); return `${w.as} 好了，${r.triangles} 个面。${r.tips.join('；')} 接着用 scene_shot 看看大小和朝向。`
    },
  },
  scene_setup: {
    description: '建新场景，或改现有场景的名字、房间和配色，并列出要加的单词。只用于新建场景和修改场景的任务。', input: { task: TASK, title: z.string().optional().describe('英文名，如 Airport'), zh: z.string().optional().describe('中文名'), room: z.record(z.string(), z.unknown()).optional().describe('{ w, d, h 米, floor: wood|tile, wall: "#rrggbb", wainscot: "#rrggbb", windows: [{ wall: left|back, at, w, h, y }] }，改现有场景时只写要改的'), words: z.array(z.string()).optional().describe('要加的单词，英文，先家具后小物件') },
    run(ctx, a) {
      const t = open(ctx, a.task), db = load(ctx.root); if (['words', 'remodel'].includes(t.kind)) throw new ToolError('这个任务只管物件，不改场景')
      const more = [...new Set((a.words ?? []).map(clean).filter(Boolean))].filter((w) => !t.words.some((x) => toId(x.word) === toId(w))); if (t.words.length + more.length > 40) throw new ToolError('单词太多，一个场景任务最多 40 个，挑最要紧的')
      const old = t.scene ? db.scenes[t.scene] : null; if (!old && !toId(a.title ?? '')) throw new ToolError('新场景要有英文名 title')
      const pick = Object.fromEntries(Object.entries(a.room ?? {}).filter(([k]) => ['w', 'd', 'h', 'floor', 'wall', 'wainscot', 'windows'].includes(k)))
      const def = { ...(old ?? { items: [] }), title: clean(a.title ?? old?.title), zh: clean(a.zh ?? old?.zh ?? t.zh), room: { ...(old?.room ?? { w: 4.8, d: 4, h: 2.6, floor: 'wood', wall: '#e9e4d8', wainscot: '#b9c9bd' }), ...pick } }
      let errs; try { errs = check({ ...db, library: {}, scenes: { [t.scene ?? '_new']: { ...def, objects: old?.objects ?? {} } } }).filter((m) => m.startsWith(`scenes/${t.scene ?? '_new'}/scene.json`)).map((m) => m.split('：').slice(1).join('：')) } catch (e) { errs = [`格式不对：${e.message}`] }
      if (errs.length) throw new ToolError(`没通过校验：\n${errs.join('\n')}`)
      if (old) { db.scenes[t.scene] = def; saveScene(db, t.scene); if (a.title || a.zh || a.room) log(t, 'ok', '改好了场景设置') } else { t.scene = addScene(db, def); log(t, 'ok', `建好了场景 ${def.title}`) }
      t.zh = def.zh; t.words.push(...more.map((word) => ({ word, state: 'todo' }))); if (more.length) log(t, 'info', `打算放：${t.words.map((w) => w.word).join('、')}`)
      placeLibrary(db, t); save(ctx.root, t); const rest = t.words.filter((w) => w.state === 'todo')
      return `场景 ${t.scene} 好了。${rest.length ? `还要处理：${rest.map((w) => w.word + (w.note ? `（有模型，但${w.note}）` : '')).join('、')}` : '单词都已放好'}`
    },
  },
  scene_item: {
    description: '改场景里已有的物件：remove 删除（模型还在物件库）、hide 隐藏、show 恢复、move 移动。拿走家具时，上面的东西会一起处理。', input: { task: TASK, object: z.string().describe('物件 id，见 scene_task_read'), action: z.enum(['remove', 'hide', 'show', 'move']), at: z.array(z.number()).length(3).optional().describe('move 用：[x, y, z] 米'), ry: z.number().optional().describe('move 用：朝向角度') },
    run(ctx, a) {
      const t = open(ctx, a.task), db = load(ctx.root); if (['words', 'remodel'].includes(t.kind)) throw new ToolError('这个任务只加物件，不动已有的'); needScene(t); let all
      const name = (i) => db.scenes[t.scene].objects[i.object].word
      try { if (a.action === 'move') { if (!a.at) throw new Error('move 要写 at'); moveItem(db, t.scene, a.object, a.at, a.ry); all = [{ object: a.object }] } else all = editItem(db, t.scene, { object: a.object }, a.action) } catch (e) { throw new ToolError(e.message) }
      const said = `${{ remove: '删掉了', hide: '隐藏了', show: '恢复了', move: '移动了' }[a.action]} ${all.map(name).join('、')}`; log(t, 'ok', said); save(ctx.root, t); return said
    },
  },
  scene_word_edit: {
    description: '改场景里已有单词的中文、音标或例句，不动模型。只影响这个场景。', input: { task: TASK, object: z.string().describe('物件 id，见 scene_task_read'), zh: z.string().optional(), ipa: z.string().optional(), en: z.string().optional().describe('英文例句'), en_zh: z.string().optional().describe('例句的中文') },
    run(ctx, a) {
      const t = open(ctx, a.task), db = load(ctx.root); if (['words', 'remodel'].includes(t.kind)) throw new ToolError('这个任务只管物件，不改已有的单词'); needScene(t)
      try { editWord(db, t.scene, a.object, { zh: a.zh, ipa: a.ipa, en: a.en, enZh: a.en_zh }) } catch (e) { throw new ToolError(e.message) }
      const o = db.scenes[t.scene].objects[a.object]; log(t, 'ok', `${o.word} 的例句：${o.example.en}`); save(ctx.root, t); return `改好了：${o.word}（${o.zh}）${o.example.en} ${o.example.zh}`
    },
  },
  scene_missions_save: {
    description: '存场景的情景任务，整份替换。每个任务 4 到 8 步，每步找一个场景里真有的单词；do 写 on 是打开、拿起、坐下或做动作，off 是关上或放回，不写就是找到为止。', input: { task: TASK, missions: z.array(z.object({ id: z.string().describe('英文短名，如 make-tea'), title: z.string().describe('英文名'), zh: z.string(), steps: z.array(z.object({ word: z.string().describe('场景里的单词，原样照抄'), do: z.enum(['on', 'off']).optional(), say: z.string().describe('让学的人做什么，一句简单英文'), zh: z.string(), done: z.string().describe('做到后说的一句英文'), doneZh: z.string() })).min(2).max(12) })).min(1).max(40) },
    run(ctx, a) {
      const t = open(ctx, a.task); if (['words', 'remodel'].includes(t.kind)) throw new ToolError('这个任务只管物件，不改情景任务'); needScene(t)
      const list = a.missions.map((m) => ({ ...m, id: toId(m.id) })); try { saveMissions(load(ctx.root), t.scene, list) } catch (e) { log(t, 'warn', `情景任务没通过：${e.message.split('\n')[0]}`); save(ctx.root, t); throw new ToolError(`没通过校验：\n${e.message}`) }
      log(t, 'ok', `设计了 ${list.length} 个情景任务：${list.map((m) => m.zh).join('、')}`); save(ctx.root, t); return `存好了 ${list.length} 个`
    },
  },
  scene_plays_save: {
    description: '给场景加练习主题（玩一玩里的）。只写新加的或要改的，id 一样就是改，别的主题不动。game：pop 点了就听，find 听着找，ask 一问一答（程序自动出题），say 看意思说英语。', input: { task: TASK, plays: z.array(z.object({ id: z.string().describe('英文短名，如 my-bedroom'), title: z.string().max(40).describe('英文名'), zh: z.string().max(40), level: z.enum(['kid', 'teen', 'adult']), game: z.enum(['pop', 'find', 'ask', 'say']), words: z.array(z.string()).min(3).max(12).describe('场景里的单词，原样照抄'), asks: z.array(z.object({ word: z.string().describe('答案，words 里的一个'), en: z.string().max(200).describe('一句谜语或线索，不说出答案'), zh: z.string().max(200) })).max(12).optional().describe('只有 find 用') })).min(1).max(6) },
    run(ctx, a) {
      const t = open(ctx, a.task); if (['words', 'remodel'].includes(t.kind)) throw new ToolError('这个任务只管物件，不做主题'); needScene(t); const db = load(ctx.root), old = db.scenes[t.scene].plays ?? [], list = a.plays.map((p) => ({ ...p, id: toId(p.id) }))
      const fail = (m) => { log(t, 'warn', `练习主题没通过：${m.split('\n')[0]}`); save(ctx.root, t); throw new ToolError(`没通过校验：\n${m}`) }
      if (t.kind === 'play') { const touched = list.find((p) => t.had.includes(p.id)), other = list.find((p) => p.level !== t.level); if (touched) fail(`「${touched.id}」是原来就有的，换个 id`); if (other) fail(`「${other.title}」的 level 要是 ${t.level}`) }
      for (const p of list) for (const q of p.asks ?? []) if (` ${q.en.toLowerCase().replace(/[^a-z ]+/g, ' ')} `.includes(` ${q.word.toLowerCase()} `)) fail(`「${q.en}」把答案 ${q.word} 说出来了`)
      try { savePlays(db, t.scene, [...old.filter((p) => !list.some((q) => q.id === p.id)), ...list]) } catch (e) { fail(e.message) }
      log(t, 'ok', `做了 ${list.length} 个练习主题：${list.map((p) => p.zh).join('、')}`); save(ctx.root, t); return `存好了 ${list.length} 个`
    },
  },
  scene_image_save: {
    description: '存一张 SVG 图案，给 image 部件用。返回 src。', input: { task: TASK, name: z.string().describe('英文短名，如 socket-label'), svg: z.string().describe('完整的 <svg>，要有 viewBox、width、height') },
    run(ctx, a) {
      const t = open(ctx, a.task), name = toId(a.name), svg = a.svg.trim(), src = `images/${name}.svg`; needScene(t); const files = [sceneDir(ctx.root, t.scene), libraryDir(ctx.root)].map((d) => path.join(d, src))
      if (!name) throw new ToolError('name 要用英文短名'); if (!/^(<\?xml[^>]*>\s*)?<svg[\s>][\s\S]*<\/svg>$/.test(svg) || !/viewBox=/.test(svg) || !/<svg[^>]*\swidth=/.test(svg)) throw new ToolError('要是完整的 <svg>，带 viewBox、width、height')
      if (svg.length > 2e5) throw new ToolError('SVG 太大，最多 200 KB'); if (/<script|<foreignObject|\son\w+\s*=|(?:href|src)\s*=\s*["']\s*(?!#|data:image\/)/i.test(svg)) throw new ToolError('SVG 里不能有脚本、foreignObject 或外部链接')
      if (files.some((f) => fs.existsSync(f)) && !t.images.includes(src)) throw new ToolError(`${src} 已经有了，换个名字`)
      for (const f of files) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, svg + '\n') } if (!t.images.includes(src)) t.images.push(src)
      log(t, 'info', `画了图案 ${name}`); save(ctx.root, t); return `已保存，image 部件里写 "src": "${src}"`
    },
  },
  scene_shot: {
    description: '给场景截图并返回图片，用来检查模型像不像。写 word 就拉近看这一个，不写看整个房间。', input: { task: TASK, word: WORD.optional() },
    async run(ctx, a) {
      let t = open(ctx, a.task); needScene(t); const w = a.word ? wordOf(t, a.word) : null; if (w && w.state !== 'placed' && t.kind !== 'remodel') throw new ToolError(`「${w.word}」还没放进场景，先用 scene_object_save`)
      let shot, err; try { shot = await shoot(ctx.root, [t.scene, ...(w ? [w.object] : [])]) } catch (e) { err = e }
      t = open(ctx, a.task); const w2 = w && wordOf(t, a.word); if (w2 && w2.state === 'placed') w2.seen = true // 截图要几秒，期间任务可能变了，重新读
      if (err) { log(t, 'warn', err.message); save(ctx.root, t); throw err }
      const img = `shots/agent/${t.id}-${++t.shots}.png`; fs.mkdirSync(path.join(ctx.root, 'shots/agent'), { recursive: true }); fs.copyFileSync(shot.file, path.join(ctx.root, img))
      log(t, 'shot', w2 ? `${w2.state === 'placed' ? '看看' : '看看原来的'} ${w2.as}` : '看看整个房间', { img }); save(ctx.root, t)
      return { text: `${w2 ? `这是 ${w2.as}。` : ''}认不出来、比例不对、悬空或穿插就改了再交。${shot.note}`, image: path.join(ctx.root, img) }
    },
  },
  scene_skip: {
    description: '跳过一个做不成物件的单词，写明原因，并建议能代替它的东西。', input: { task: TASK, word: WORD, reason: z.string() },
    run(ctx, a) {
      const t = open(ctx, a.task), w = wordOf(t, a.word); if (w.state === 'placed') throw new ToolError(`「${w.word}」已经做好了`)
      w.state = 'failed'; w.note = a.reason.trim().slice(0, 200); log(t, 'warn', `跳过「${w.word}」：${w.note}`); save(ctx.root, t)
      const db = load(ctx.root), rest = db.todo.filter((x) => toId(x.word) !== toId(w.word)); if (rest.length !== db.todo.length) fs.writeFileSync(path.join(ctx.root, 'content/todo.json'), pretty(rest))
      return '已跳过'
    },
  },
  scene_done: {
    description: '全部做完后调用，页面会结束等待并提示用户。', input: { task: TASK, message: z.string().describe('一两句中文：做了什么，哪里勉强') },
    run(ctx, a) {
      const t = open(ctx, a.task), left = (needScene(t), t.words).filter((w) => !['placed', 'failed'].includes(w.state)), blind = t.options.check ? t.words.filter((w) => w.state === 'placed' && !w.seen) : []
      if (left.length) throw new ToolError(`还没做完：${left.map((w) => w.word + (w.note ? `（${w.note}）` : '')).join('、')}。做不了的用 scene_skip`); if (blind.length) throw new ToolError(`改过之后还没截图看：${blind.map((w) => w.word).join('、')}`)
      if (t.kind === 'new' && !t.words.some((w) => w.state === 'placed')) throw new ToolError('新场景还是空的')
      if (t.kind === 'new' && t.options.play && !readMissions(ctx.root, t.scene).length) throw new ToolError('还没设计情景任务，先用 scene_missions_save')
      if (t.kind === 'play' && !(load(ctx.root).scenes[t.scene].plays ?? []).some((p) => !t.had.includes(p.id))) throw new ToolError('还没做主题，先用 scene_plays_save')
      const no = lack(ctx, t); if (no.length) throw new ToolError(`还缺译文：${no.map(([l, n]) => `${langName(l)} ${n} 句`).join('、')}。用 scene_lang_read（scene="${t.scene}"）看，scene_lang_save 存`)
      const errs = check(load(ctx.root)).filter((m) => m.startsWith(`scenes/${t.scene}/`)); if (errs.length) throw new ToolError(`内容校验没过：\n${errs.slice(0, 8).join('\n')}`)
      t.state = 'done'; t.finishedAt = Date.now(); t.message = a.message.trim().slice(0, 400); log(t, 'done', t.message); save(ctx.root, t); return '完成，页面已经提示用户'
    },
  },
  scene_add_words: {
    description: '用户直接在对话里说想学某些单词时用（没有任务 id）。物件库里有的马上放进场景；没有的新建一个任务，照返回的步骤做。', input: { words: z.array(z.string()).describe('单词，中英文都行'), scene: z.string().optional().describe('场景 id，不确定就不写') },
    run(ctx, a) {
      const db = load(ctx.root), r = addWords(db, a.words.map(clean).filter(Boolean), a.scene), out = [r.placed.length && `已放好：${r.placed.map((p) => `${p.word}（${p.scene}）`).join('、')}`, r.exists.length && `本来就有：${r.exists.map((p) => p.word).join('、')}`, r.failed.length && r.failed.map((p) => `${p.word}：${p.why}`).join('\n')].filter(Boolean)
      if (r.missing.length) { const t = createTask(ctx.root, { words: r.missing, scene: a.scene, options: { action: true, check: true, art: true, web: true }, client: ctx.client }); out.push(`库里没有的已建成任务，请接着做：\n\n${prompt(ctx.root, t)}`) }
      return out.join('\n') || '没有收到单词'
    },
  },
  scene_lang_read: {
    description: '列出某种语言还缺哪些译文。每个物件、房间、情景任务都自带译文。scene 写场景 id；不写就是界面上的字（要加一种新语言时用）。补完一批再读下一批。', input: { lang: z.string().describe('语言代码，例如 ja、ko、es'), scene: z.string().optional(), task: TASK.optional() },
    run(ctx, a) {
      checkLang(a.lang); if (a.task) { const t = open(ctx, a.task); save(ctx.root, t) }
      const list = a.scene ? missing(load(ctx.root), a.scene, a.lang) : missingUi(ctx.root, a.lang).map((k) => [k]), page = list.slice(0, LANG_PAGE); if (!list.length) return a.scene ? '这个场景的译文齐了' : '界面的译文齐了'
      return `${langName(a.lang)}还缺 ${list.length} 句${list.length > page.length ? `，先给前 ${page.length} 句` : ''}。用 scene_lang_save 存，texts 里左边写编号${a.scene ? '' : '（就是中文原文，照抄）'}，右边写译文。\n${LANG_RULES}${a.scene ? '' : '\n{0}、{1} 是要填进去的字，位置可以换，不能少；韩语助词写成 {0:은/는}，会按收音自动选。不能用 < > "。'}\n\n${a.scene ? '编号\t英文\t中文\n' : ''}${page.map((x) => x.join('\t')).join('\n')}`
    },
  },
  scene_lang_save: {
    description: '存译文，直接写进各个物件、场景和情景任务自己的文件。可以分几次存，再存一次就是改。', input: { lang: z.string(), scene: z.string().optional().describe('场景 id；不写就是界面上的字'), task: TASK.optional(), texts: z.record(z.string(), z.string()).describe('{ "word/sofa": "译文", "example/sofa": "译文" }，编号照 scene_lang_read 给的抄') },
    run(ctx, a) {
      const t = a.task ? open(ctx, a.task) : null; let n; try { n = a.scene ? saveLang(load(ctx.root), a.scene, a.lang, a.texts) : saveUi(ctx.root, a.lang, a.texts) } catch (e) { if (t) { log(t, 'warn', e.message); save(ctx.root, t) } throw new ToolError(e.message) }
      const left = a.scene ? missing(load(ctx.root), a.scene, a.lang).length : missingUi(ctx.root, a.lang).length; if (t) { log(t, 'ok', `存了 ${n} 句${langName(a.lang)}译文${left ? `，还缺 ${left} 句` : '，齐了'}`); save(ctx.root, t) } return `存好了 ${n} 句。${left ? `还缺 ${left} 句，接着 scene_lang_read` : '齐了'}`
    },
  },
  scene_list: { description: '看有哪些场景、各有哪些单词，以及待做清单。', input: {}, run(ctx) { const db = load(ctx.root); return [...Object.entries(db.scenes).map(([id, s]) => `${id}（${s.zh}）：${[...new Set(s.items.filter((i) => !s.objects[i.object]?.fixed).map((i) => s.objects[i.object]?.word))].join('、')}`), `待做：${db.todo.map((t) => t.word).join('、') || '无'}`].join('\n') } },
}
export async function callTool(ctx, name, args) {
  const tool = Object.hasOwn(TOOLS, name) && TOOLS[name]; if (!tool) throw new ToolError(`没有工具 ${name}，有：${Object.keys(TOOLS).join('、')}`)
  const p = z.object(tool.input).safeParse(args ?? {}); if (!p.success) throw new ToolError(`参数不对：${p.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('；')}`)
  const kind = p.data.task && readTask(ctx.root, p.data.task)?.kind; if (kind === 'lang' && !LANG_TOOLS.includes(name)) throw new ToolError('这个任务只补译文，不改别的'); if (kind === 'play' && !PLAY_TOOLS.includes(name)) throw new ToolError('这个任务只做练习主题，不改别的')
  const r = await tool.run(ctx, p.data); return typeof r === 'string' ? { text: r } : r
}
