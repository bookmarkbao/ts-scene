// 列出场景里会念出来的每一句英语，配音页和一键配音都用它。页面里新加了会朗读的话，这里也要加，不然只能用到时现配。
import { lessonLines } from '../src/lesson-text.ts'
import { keyOf, spoken } from '../server/text.mjs'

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
    const lessons = new Set(defs.map((d) => d.lesson).filter(Boolean))
    for (const id of lessons) for (const [en, zh] of lessonLines(id)) add('lesson', en, zh)
    if (lessons.size) { add('lesson', 'Try again.', '再试一次。'); add('lesson', 'Well done!', '做对了。') }
  }
  return { scenes: Object.fromEntries(packs.map(([id, p]) => [id, p.zh])), lines: [...found.values()] }
}
