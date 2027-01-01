// 任务：听一句英语，在场景里照着做。任务写在场景文件夹的 missions.json 里，跟着场景走。
import type { Thing } from './build'
import { confetti } from './cheer'
import { readySfx, sfx } from './sfx'
import { silence, speak, speakWord } from './speak'
import { kbd } from './keys'
import type { Entry } from './diary'
import type { Stage } from './stage'
import type { Area, Mission, Step } from './types'
import { tk, tr } from './i18n.ts'
import { $, aside, closeSheet, esc, icon, mean, sheet } from './ui'

/** 小课堂的目录；内容在 lessons.ts，点开才加载 */
export const LESSONS: Record<string, [string, string]> = { time: ['Telling the time', tk('认时间')], days: ['Days and months', tk('星期和月份')], colors: ['Colors', tk('颜色')], positions: ['Positions', tk('位置')], quantity: ['Empty, full, more, less', tk('多少')], body: ['The face and body', tk('脸和身体')], numbers: ['Numbers and signs', tk('数字和算式')] }
export interface QuestHost {
  stage: Stage
  scene(): string
  missions(): Mission[]
  /** 场景里能学的东西，隐藏的不算 */
  things(): Thing[]
  /** 关着的柜子、冰箱：东西在里面时返回最外面那一个 */
  box(t: Thing): Thing | null
  /** 做动作；want 是要达到的状态 */
  perform(t: Thing, want: 'on' | 'off'): { ok: boolean; say: string }
  learn(t: Thing): void
  room(t: Thing): Area | undefined
  area(): string
  goRoom(r: Area): void
  lesson(id: string): void
  mark(t: Thing | null): void
  focus(t: Thing): void
  overview(): void
  layout(): void
  /** 记进学习记录 */
  log(e: Omit<Entry, 'id' | 'at'>): void
  /** 开始前收掉别的卡片和游戏 */
  clear(): void
}
const store = (key: string) => { let v: Record<string, 1> = {}; try { v = JSON.parse(localStorage.getItem(key) || '{}') } catch { /* 当作没有 */ } return { has: (k: string) => !!v[k], add: (k: string) => { v[k] = 1; localStorage.setItem(key, JSON.stringify(v)) } } }

const the = (t: Thing) => `<b lang="en">the ${esc(t.def.word)}</b>`
export function createQuest(h: QuestHost) {
  const done = store('ts-scene.missions'), learned = store('ts-scene.lessons'), key = (m: Mission) => `${h.scene()}/${m.id}`
  let m: Mission | null = null, steps: Step[] = [], k = 0, ok = false, hints = 0, hinted = 0, note = '', zh = localStorage.getItem('ts-scene.zh') === '1'
  const has = (s: Step) => h.things().some((t) => t.def.word === s.word)
  /** 物件被删掉的步骤自动跳过，剩不到两步的任务不显示 */
  const playable = () => h.missions().map((x) => ({ ...x, steps: x.steps.filter(has) })).filter((x) => x.steps.length > 1)
  const lessons = () => Object.keys(LESSONS).map((id) => ({ id, by: h.things().find((t) => t.def.lesson === id) })).filter((x) => x.by)
  /** 有好几件时，先挑所在房间里的 */
  const target = () => { const l = h.things().filter((t) => t.def.word === steps[k].word && t.group.visible); return l.find((t) => t.item?.room === h.area()) ?? l[0] }

  function start(id: string) {
    const x = playable().find((q) => q.id === id); if (!x) return
    closeSheet(); readySfx(); h.clear(); m = x; steps = x.steps; k = 0; hints = 0; begin()
  }
  function begin() {
    const t = target(), room = t && h.room(t)
    if (room && (!k || room.id !== h.area())) h.goRoom(room)
    else if (hinted || !k) h.overview()
    ok = false; hinted = 0; note = ''
    h.mark(null); render(); speak(steps[k].say)
  }
  function stop() { if (!m) return; m = null; silence(); h.mark(null); h.clear() }
  function render() {
    if (!m) return; const s = steps[k], last = k === steps.length - 1, end = ok && last, el = $('.card'), n = k + (ok ? 1 : 0)
    el.hidden = false; el.className = `card quest task${ok ? ' ok' : ''}`
    el.innerHTML = `<div class="head"><div><p>${end ? tr('任务完成') : ok ? tr('做对了') : tr('第 {0} / {1} 步', k + 1, steps.length)} · <span>${esc(m.zh)}</span></p><span class="dots" role="img" aria-label="${tr('第 {0} 步，共 {1} 步', Math.min(k + 1, steps.length), steps.length)}">${steps.map((_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span></div>${ok ? '' : `<button class="round speak" data-do="talk" aria-label="${tr('说英语')}" title="${tr('说英语')}">${icon('mic')}</button>`}<button class="round main" data-do="word" aria-label="${tr('再听一遍')}" title="${tr('再听一遍')}">${icon('speaker')}${kbd(tr('空格'))}</button><button class="round" data-do="stop" aria-label="${tr('退出任务')}">${icon('close')}</button></div>
    <p class="line" lang="en">${esc(ok ? s.done : s.say)}</p>${zh ? `<p class="zh">${mean(ok ? s.doneZh : s.zh)}</p>` : ''}${note ? `<p class="note">${note}</p>` : ''}
    ${end ? `<p class="note">${tr('{0} 步，{1} 步没用提示', steps.length, steps.length - hints)}</p>` : ''}
    <div class="two"><button class="act plain" data-do="zh">${zh ? tr('收起中文') : tr('看中文')}${kbd('I')}</button>${end ? `<button class="act" data-do="list">${tr('换个任务')}${kbd(tr('回车'))}</button>` : ok ? `<button class="act" data-do="next">${tr('下一步')}${kbd(tr('回车'))}</button>` : `<button class="act soft" data-do="hint">${icon('bulb')}${tr('定位提示')}${kbd('H')}</button>`}</div>`
    h.layout()
  }
  function tap(t: Thing) {
    if (!m) return; if (ok) { speakWord(t.def); return }
    const s = steps[k], step = { k: 'task' as const, en: s.say, w: s.word, zh: h.things().find((x) => x.def.word === s.word)?.def.zh ?? '' }
    if (t.def.word === s.word) {
      if (s.do) { const r = h.perform(t, s.do); if (!r.ok) { h.log({ ...step, ok: 0, say: r.say }); note = esc(r.say); render(); speak(r.say); return } }
      h.log({ ...step, ok: 1 }); h.mark(null); h.learn(t); ok = true; note = ''; if (t.group.visible) h.stage.flash(t); if (k === steps.length - 1) { done.add(key(m)); sfx(hints ? 'win' : 'best'); confetti() } else sfx('right', k); render(); speak(s.done); return
    }
    // 要找的东西关在这里面：先替你打开
    if (h.things().some((x) => x.def.word === s.word && h.box(x) === t)) { const r = h.perform(t, 'on'); h.mark(null); h.learn(t); note = tr('打开了 {0}，再往里找', the(t)); render(); speak(r.say); return }
    h.log({ ...step, ok: 0, say: t.def.word }); note = tr('这是 {0}{1}，再找找', the(t), aside(t.def.zh)); sfx('wrong'); render(); speakWord(t.def)
  }
  /** 按回车：定位过就当作点了它，没定位过就当作点了鼠标指着的 */
  function confirm(pointed: Thing | null) {
    const t = hinted ? target() : pointed; if (!m || ok || !t) return false
    tap(hinted ? h.box(t) ?? t : t); return true
  }
  function hint() {
    const t = target(); if (!t) { note = tr('这件东西现在不在场景里，点叉退出任务'); render(); return }
    const box = h.box(t), show = box ?? t, r = h.room(show); if (!hinted) hints++; hinted++
    h.focus(show); h.mark(show)
    note = [r && tr('在 {0}{1}', `<b lang="en">${esc(r.title)}</b>`, aside(r.zh)), box && tr('先打开 {0}{1}', the(box), aside(box.def.zh)), tr('要找的是「{0}」', esc(t.def.zh || t.def.word))].filter((x, i) => x && (i < 2 || hinted > 1 || (!r && !box))).join(tr('，')) + `<span class="keyed">${tr('，按回车也行')}</span>`
    h.stage.flash(show); render()
  }
  function click(what: string) {
    if (!m) return
    if (what === 'stop') { stop(); h.overview() } else if (what === 'word') speak(ok ? steps[k].done : steps[k].say); else if (what === 'example') { const d = h.things().find((t) => t.def.word === steps[k].word)?.def; if (d) speak(d.example.en) } else if (what === 'hint') hint(); else if (what === 'next') { k++; begin() } else if (what === 'list') { stop(); h.overview(); list() } else if (what === 'zh') { zh = !zh; localStorage.setItem('ts-scene.zh', zh ? '1' : ''); render() }
  }
  function list(tab: 'missions' | 'lessons' = 'missions') {
    const all = playable(), ls = lessons(); if (!all.length) tab = 'lessons'
    const n = all.filter((x) => done.has(key(x))).length, today = all.find((x) => !done.has(key(x)))
    const row = (x: Mission) => `<li><button data-mission="${esc(x.id)}" class="${done.has(key(x)) ? 'seen' : ''}"><b lang="en">${esc(x.title)}</b><span>${[x.zh && esc(x.zh), tr('{0} 步', x.steps.length), done.has(key(x)) && tr('做过了')].filter(Boolean).join(' · ')}</span></button></li>`
    sheet(`${all.length && ls.length ? `<div class="seg" role="tablist"><button role="tab" data-tab="missions" aria-selected="${tab === 'missions'}">${tr('任务')}</button><button role="tab" data-tab="lessons" aria-selected="${tab === 'lessons'}">${tr('小课堂')}</button></div>` : `<h3>${tab === 'missions' ? tr('任务') : tr('小课堂')}</h3>`}
    ${tab === 'missions' ? `<p class="lead">${tr('听英语，点对应的物件完成动作。已完成 {0}/{1}。', n, all.length)}</p>${today ? `<button class="today" data-mission="${esc(today.id)}">${icon('flag')}<span><small>${tr('接下来做这个')}</small><b lang="en">${esc(today.title)}</b><small>${[today.zh && esc(today.zh), tr('{0} 步', today.steps.length)].filter(Boolean).join(' · ')}</small></span></button>` : ''}<ul class="words wide">${all.filter((x) => x !== today).map(row).join('')}</ul>`
      : `<p class="lead">${tr('每个小课堂都跟屋里的一件东西有关，点那件东西也能进来。')}</p><ul class="words wide">${ls.map(({ id, by }) => `<li><button data-lesson="${id}" class="${learned.has(id) ? 'seen' : ''}"><b lang="en">${esc(LESSONS[id][0])}</b><span>${tr(LESSONS[id][1])} · ${esc(by!.def.zh || by!.def.word)}</span></button></li>`).join('')}</ul>`}`)
    $('.dialog').onclick = (e) => { const d = (e.target as HTMLElement).closest<HTMLElement>('button')?.dataset; if (d?.tab) list(d.tab as 'missions'); else if (d?.mission) start(d.mission); else if (d?.lesson) h.lesson(d.lesson) }
  }
  return {
    get active() { return !!m }, tap, confirm, click, stop, list, start,
    /** 这个场景有没有任务或小课堂 */
    any: () => playable().length ? 'missions' : lessons().length ? 'lessons' : '',
    learned: (id: string) => learned.add(id),
    /** 场景内容变了：正在找的东西没了就结束 */
    refresh() { if (!m) return; if (!has(steps[k])) stop(); else render() },
  }
}
