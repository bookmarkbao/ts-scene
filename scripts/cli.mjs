import { langIds, langName, missing, missingUi } from './lang.mjs'
import { addScene, addWords, check, load, relayout, toId } from './lib.mjs'

const [cmd, ...args] = process.argv.slice(2), db = load()
const split = (a) => a.flatMap((s) => s.split(/[,，、]/)).map((s) => s.trim()).filter(Boolean)

if (cmd === 'add') {
  const words = split(args), scene = db.scenes[words[0]] ? words.shift() : undefined
  if (!words.length) { console.log('用法：npm run add -- [场景] 单词 "多词单词" …'); process.exit(1) }
  const r = addWords(db, words, scene)
  r.placed.forEach((p) => console.log(`已放进 ${p.scene}：${p.word}（${p.on}）`))
  r.exists.forEach((p) => console.log(`${p.scene} 里已经有：${p.word}`))
  r.failed.forEach((p) => console.log(`放不下：${p.word}（${p.scene}）— ${p.why}`))
  if (r.missing.length) console.log(`还没有模型，已记入 content/todo.json：${r.missing.join('、')}\n在 Claude Code 里说「把待做的单词做出来」，AI 会按 .claude/skills/add-words 的说明建好再放进去。`)
  if (r.failed.length) process.exitCode = 1
} else if (cmd === 'scene') {
  const [title, zh, w = '4.6', d = '3.8'] = args, id = toId(title ?? '')
  if (!id || !zh) { console.log('用法：npm run scene -- "Hotel Room" 酒店房间 [宽] [深]'); process.exit(1) }
  if (db.scenes[id]) { console.log(`场景 ${id} 已存在`); process.exit(1) }
  addScene(db, { title, zh, room: { w: +w, d: +d, h: 2.6, floor: 'wood', wall: '#e9e4d8', wainscot: '#b9c9bd', windows: [{ wall: 'left', at: +d / 2, w: 1.2, h: 1.2, y: 1 }] }, items: [] })
  console.log(`已新建场景 ${id}。先加家具：npm run add -- ${id} table shelf`)
} else if (cmd === 'layout') {
  const r = relayout(db, args[0]); console.log(r.lost.length ? `没有改动，这些放不下：${r.lost.join('、')}` : `已重新摆放 ${r.count} 件`)
} else if (cmd === 'list') {
  for (const [id, s] of Object.entries(db.scenes)) console.log(`${id}（${s.zh}）：${[...new Set(s.items.filter((i) => !s.objects[i.object].fixed).map((i) => s.objects[i.object].word))].join(', ')}`)
  console.log(`\n物件库 ${Object.keys(db.library).length} 个；待做：${db.todo.map((t) => t.word).join(', ') || '无'}`)
} else if (cmd === 'lang') {
  // 每种语言还缺多少译文。补的办法：在 Claude Code 里说「把日语译文补齐」，它会用 scene_lang_read / scene_lang_save
  for (const l of args.length ? args : langIds(db.root)) { const ui = missingUi(db.root, l); console.log(`${langName(l)}（${l}）：界面缺 ${ui.length} 句${ui.length ? `（${ui.slice(0, 5).join('、')}…）` : ''}；${Object.keys(db.scenes).map((id) => { const m = missing(db, id, l); return `${id} 缺 ${m.length} 句${m.length ? `（${m.slice(0, 3).map(([k]) => k).join('、')}…）` : ''}` }).join('；')}`) }
} else if (cmd === 'check') {
  const errs = check(db); if (errs.length) { console.log(errs.join('\n')); process.exit(1) } console.log(`内容没问题：物件库 ${Object.keys(db.library).length} 个，${Object.keys(db.scenes).length} 个场景`)
} else console.log('命令：add | scene | layout | list | lang | check')
