// 列出场景里会念出来的每一句英语，配音页和一键配音都用它。页面里新加了会朗读的话，这里也要加，不然只能用到时现配。
import { lessonLines } from '../src/lesson-text.ts'
import { roomIs, TALK, thisIs, whereIs } from '../src/english.ts'
import { keyOf, spoken } from '../src/key.ts'

/** packs：[场景编号, { zh, items, objects, missions }] */
export function listLines(packs) {
  const found = new Map()
  for (const [scene, pack] of packs) {
    const add = (kind, en, zh) => {
      if (!en) return
      const key = keyOf(en), old = found.get(key)
      if (!old) found.set(key, { key, en: kind === 'word' ? en : spoken(en), zh, kind, scenes: [scene] })
      else if (!old.scenes.includes(scene)) old.scenes.push(scene)
    }
    const defs = [...new Map(pack.items.filter((i) => !i.hidden && pack.objects[i.object] && !pack.objects[i.object].fixed).map((i) => [i.object, pack.objects[i.object]])).values()]
    for (const d of defs) add('word', d.word, d.zh)
    for (const d of defs) add('example', d.example.en, d.example.zh)
    for (const m of pack.missions ?? []) for (const s of m.steps) if (defs.some((d) => d.word === s.word)) { add('task', s.say, s.zh); add('task', s.done, s.doneZh) }
    for (const { word, zh } of defs) { add('find', `Find the ${word}.`, `找${zh}。`); add('find', `Yes! The ${word}.`, `对，就是${zh}。`) }
    for (const { word, zh, action: a } of defs) {
      if (!a) continue
      if (a.type === 'pick') { add('action', `You pick up the ${word}.`, `你拿起了${zh}。`); add('action', `You put the ${word} back.`, `你把${zh}放回去了。`) }
      if (a.type === 'sit') { add('action', `You sit on the ${word}.`, `你坐在${zh}上。`); add('action', 'You stand up.', '你站起来了。') }
      for (const say of a.say ?? []) add('action', say, `动作 · ${zh}`)
      if (a.need) add('action', `You need the ${a.need}.`, `需要先拿着${defs.find((d) => d.word === a.need)?.zh ?? a.need}。`)
    }
    // 说英语时场景的回答，见 src/talk.ts
    const rooms = new Map((pack.rooms ?? []).map((r) => [r.id, r]))
    for (const i of pack.items) {
      const d = pack.objects[i.object]; if (i.hidden || !d || d.fixed) continue; const r = rooms.get(i.room), on = d.home?.on && pack.objects[d.home.on]
      add('talk', whereIs(d.word, r?.title), `${d.zh}在${r?.zh ?? '这儿'}。`); if (on?.action?.type === 'open') add('talk', whereIs(d.word, r?.title, on.word), `${d.zh}在${on.zh}里。`)
      add('talk', thisIs(d.word), `这是${d.zh}。`)
    }
    for (const r of rooms.values()) add('talk', roomIs(r.title), `这是${r.zh}。`)
    for (const [k, en] of Object.entries(TALK)) add('talk', en, { lost: '没听清，请再说一遍。', hello: '你好，很高兴认识你。', thanks: '不客气。', what: '先点一件东西，再问我。', empty: '你手里没有东西。', up: '你已经站着了。', walk: '你走进来了，四处看看。', above: '从上面看，全在这里。' }[k])
    const lessons = new Set(defs.map((d) => d.lesson).filter(Boolean))
    for (const id of lessons) for (const [en, zh] of lessonLines(id)) add('lesson', en, zh)
    if (lessons.size) { add('lesson', 'Try again.', '再试一次。'); add('lesson', 'Well done!', '做对了。') }
  }
  return { scenes: Object.fromEntries(packs.map(([id, p]) => [id, p.zh])), lines: [...found.values()] }
}
