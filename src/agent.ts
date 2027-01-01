// 只在开发时加载：交给 Agent 的弹窗、等待时的日志抽屉、隐藏和删除物件。管理场景在后台 admin.html。
import './agent.css'
import { agentsRow, copyConnect, getInfo, HINT, keepScroll, logRows, manual, post, status, wordRow, type Info, type TaskKind as Kind } from './agent-kit'
import type { Thing } from './build'
import type { Entry } from './content'
import type { Level, ObjectDef, SceneItem } from './types'
import { $, closeSheet, copyText, esc, icon, sheet, toast } from './ui'

export interface Host { scene(): string; scenes(): Record<string, Entry>; open(id: string): unknown; show(object: string): void; layout(): void; home(): void; label(object: string): string; /** 同一个房间里的东西 */ near(object: string): [string, ObjectDef][]; /** 推荐几个练习主题 */ ideas(level: Level): string[] }

const KINDS: [Kind, string, string][] = [['words', '加物件', '放进现在的场景'], ['edit', '改这个场景', '说一句想怎么改']]
const ago = (at: number) => { const s = Math.round((Date.now() - at) / 1000); return s < 60 ? '刚刚' : s < 3600 ? `${Math.round(s / 60)} 分钟前` : s < 86400 ? `${Math.round(s / 3600)} 小时前` : `${Math.round(s / 86400)} 天前` }
const split = (s: string) => s.split(/[,，、;；\n]/).map((w) => w.trim()).filter(Boolean)

export async function initAgent(host: Host) {
  let info = (await getInfo())!, followed = '', shut = sessionStorage.getItem('ts-scene.log') === 'shut'
  const box = document.createElement('aside'); box.className = 'drawer'; box.hidden = true; box.setAttribute('aria-label', 'Agent 日志'); $('#app').append(box)


  /* ---------- 交给 Agent ---------- */
  function handoff(kind: Kind = 'words', object = '') {
    if (info.task?.state === 'waiting' && info.task.client) { drawer(true); toast('上一批还在做，等它做完，或先结束等待'); return }
    const scene = host.scenes()[host.scene()], draft: Record<Kind, string> = { words: info.todo.filter((t) => !t.scene || t.scene === host.scene()).map((t) => t.word).join('、'), edit: '', new: '', remodel: '', lang: '', play: '' }
    const picked = new Set(object ? [object] : []), redo = kind === 'remodel', near = redo ? host.near(object) : []; let extra = '', saved: Record<string, boolean> = {}; try { saved = JSON.parse(localStorage.getItem('ts-scene.handoff2') || '{}') } catch { /* 用默认 */ }
    const on: Record<string, boolean> = { action: true, check: true, art: true, detail: false, web: true, ...saved, ...(redo ? { detail: true, check: true } : {}) }
    const shapes = Array.from({ length: 13 }, (_, i) => { const x = i * 34 + 17, h = 16 + Math.round(Math.abs(Math.sin(i * 1.9)) * 20), y = 52 - h, hot = [3, 4, 9].includes(i) ? ' class="hot"' : ''; return i % 3 === 0 ? `<g${hot}><path d="M${x - 10} ${y + 5}l10-5 10 5-10 5z"/><path d="M${x - 10} ${y + 5}v${h - 10}l10 5V${y + 10}z" opacity=".75"/><path d="M${x + 10} ${y + 5}v${h - 10}l-10 5V${y + 10}z" opacity=".5"/></g>` : i % 3 === 1 ? `<g${hot}><path d="M${x - 9} ${y + 4}v${h - 8}a9 4 0 0 0 18 0V${y + 4}z" opacity=".65"/><ellipse cx="${x}" cy="${y + 4}" rx="9" ry="4"/></g>` : `<circle${hot} cx="${x}" cy="42" r="9" opacity=".8"/>` }).join('')
    sheet(`<div class="hand"><svg class="shapes" viewBox="0 0 442 56" aria-hidden="true">${shapes}</svg><h3>${redo ? '交给 Agent 重新建模' : '交给 Agent 建模'}</h3>
    <div class="kinds" ${redo ? 'hidden' : ''} role="radiogroup" aria-label="要做什么">${KINDS.map(([k, l, h]) => `<button role="radio" data-kind="${k}"><b>${l}</b><small>${h}</small></button>`).join('')}</div>
    <div class="fields"></div>
    <div class="opts">${Object.entries(info.options).filter(([k]) => k !== 'play').map(([k, l]) => `<button role="checkbox" data-opt="${k}"><i>${icon('check')}</i><span><b>${esc(l)}</b><small>${HINT[k] ?? ''}</small></span></button>`).join('')}</div>
    ${redo ? '' : '<p class="mid"><button class="link" data-file>我有 .glb 模型文件，直接导入</button></p>'}
    <p class="mid">可以粘贴给这些 Agent · 第一次用点图标复制接入命令</p>
    ${agentsRow(info)}
    ${info.clients.length ? `<p class="mid seen">最近连过：${info.clients.slice(0, 3).map((c) => `${esc(c.name)} · ${ago(c.at)}`).join('，')}</p>` : ''}
    <div class="go"><button data-close>取消</button><button class="act" data-send>${icon('copy')}<span>复制给 Agent</span></button></div></div>`)
    const root = $('.hand'), field = () => root.querySelector<HTMLTextAreaElement>('[name="main"]')!
    const paint = () => {
      root.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === kind)))
      root.querySelectorAll<HTMLElement>('[data-opt]').forEach((b) => b.setAttribute('aria-checked', String(on[b.dataset.opt!])))
    }
    const fields = () => {
      if (redo) { root.querySelector('.fields')!.innerHTML = `<div class="redo"><span>要重做的（同一个房间的可以一起，最多 8 件）</span><div>${[...near].sort((a, b) => +(b[0] === object) - +(a[0] === object)).map(([id, d]) => `<button data-pick="${esc(id)}" aria-pressed="${picked.has(id)}"><b lang="en">${esc(d.word)}</b> ${esc(d.zh)}</button>`).join('')}</div></div><label>哪里不像，想要什么样（可以不写）<textarea name="main" rows="2" placeholder="领子要翻出来，腰上有系带">${esc(draft.remodel)}</textarea></label><p class="tip2">有参考图的话，和提示词一起粘贴给 Agent，会像得多。</p>`; paint(); return }
      const [label, ph] = kind === 'words' ? [`要学的单词，放进「${esc(scene.zh)}」`, 'toaster, umbrella, 插座'] : [`想把「${esc(scene.zh)}」改成什么样`, '去掉蛋糕，墙换成浅蓝色，桌子挪到窗边']
      root.querySelector('.fields')!.innerHTML = `<label>${label}<textarea name="main" rows="2" placeholder="${ph}">${esc(draft[kind])}</textarea></label>${kind === 'words' ? '' : `<label>顺便加哪些单词（可以不写）<textarea name="extra" rows="1" placeholder="passport, suitcase">${esc(extra)}</textarea></label>`}`
      paint()
    }
    root.oninput = (e) => { const t = e.target as HTMLTextAreaElement; if (t.name === 'main') draft[kind] = t.value; else extra = t.value }
    root.onclick = async (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!el) return
      if (el.dataset.pick) { const id = el.dataset.pick; if (picked.has(id)) picked.delete(id); else if (picked.size < 8) picked.add(id); else toast('一次最多 8 件'); el.setAttribute('aria-pressed', String(picked.has(id))) }
      if (el.hasAttribute('data-file')) return importNew()
      if (el.dataset.kind) { kind = el.dataset.kind as Kind; fields(); field().focus() }
      if (el.dataset.opt) { on[el.dataset.opt] = !on[el.dataset.opt]; paint() }
      if (el.dataset.agent) await copyConnect(info, el.dataset.agent)
      if (el.hasAttribute('data-send')) {
        const main = draft[kind].trim(); if (redo && !picked.size) { toast('先选要重做的物件'); return } if (!redo && !main && !(kind === 'edit' && extra.trim())) { field().focus(); toast(kind === 'words' ? '先写要学的单词' : kind === 'edit' ? '写一下想怎么改' : '写一下想怎么改'); return }
        el.setAttribute('disabled', ''); localStorage.setItem('ts-scene.handoff2', JSON.stringify(on))
        const r = await post<Info & { result: { placed: { word: string }[]; exists: { word: string }[]; failed: { word: string; why: string }[] } | null }>('start', { kind, scene: host.scene(), options: on, words: split(kind === 'words' ? main : extra), objects: [...picked], ...(kind === 'edit' || redo ? { brief: main } : {}) })
        el.removeAttribute('disabled'); if (!r) return
        const x = r.result, done = x ? [x.placed.length && `已放好：${x.placed.map((p) => p.word).join('、')}`, x.exists.length && `本来就有：${x.exists.map((p) => p.word).join('、')}`, ...x.failed.map((p) => `${p.word}：${p.why}`)].filter(Boolean) as string[] : []
        closeSheet(); if (!r.prompt) { toast(done.join('\n') || '没有要做的'); return }
        info = { ...info, task: r.task, prompt: r.prompt }; const ok = await copyText(r.prompt); drawer(true); toast([...done, ok ? '已复制，粘贴给 Agent' : ''].filter(Boolean).join('\n')); if (!ok) manual(r.prompt)
      }
    }
    fields(); if (matchMedia('(min-width: 720px)').matches) field().focus()
  }

  /* ---------- 做练习主题 ---------- */
  const LEVELS: [Level, string][] = [['kid', '启蒙'], ['teen', '进阶'], ['adult', '口语']]
  async function theme(level: Level) {
    info = { ...info, ...(await getInfo()) }; if (info.task?.state === 'waiting' && info.task.client) { drawer(true); toast('上一批还在做，等它做完，或先结束等待'); return }
    const scene = host.scenes()[host.scene()], ideas = host.ideas(level); let now = level
    sheet(`<h3>给「${esc(scene.zh)}」做一个练习主题</h3><p class="lead">只用场景里已经有的东西。做好了马上出现在「玩一玩」里。</p><div class="seg" role="tablist">${LEVELS.map(([l, zh]) => `<button role="tab" data-level="${l}" aria-selected="${l === level}">${zh}</button>`).join('')}</div>
    ${ideas.length ? `<h4>可以试试</h4><div class="ideas">${ideas.map((x) => `<button data-idea="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}<div class="fields"><label>想练什么（不写就由 Agent 挑 2 到 3 个）<textarea name="brief" rows="2" placeholder="早上起床到出门要用的东西"></textarea></label></div>
    <div class="go"><button data-close>取消</button>${info.canRun ? `<button class="act" data-now>${icon('play')}直接做</button>` : ''}<button class="act ${info.canRun ? 'plain' : ''}" data-copy>${icon('copy')}复制给 Agent</button></div>`)
    const text = $<HTMLTextAreaElement>('[name=brief]')
    $('.panel').onclick = async (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!el) return
      if (el.dataset.level) { now = el.dataset.level as Level; $('.panel').querySelectorAll<HTMLElement>('[data-level]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.level === now))); return }
      if (el.dataset.idea) { text.value = el.dataset.idea; return } const run = el.hasAttribute('data-now'); if (!run && !el.hasAttribute('data-copy')) return
      el.setAttribute('disabled', ''); const r = await post<Info>('start', { kind: 'play', scene: host.scene(), level: now, brief: text.value.trim(), options: {} }); el.removeAttribute('disabled'); if (!r) return
      info = { ...info, task: r.task, prompt: r.prompt }; closeSheet(); drawer(true)
      if (run) { const x = await post<Info>('run', { id: info.task!.id }); if (x) { info = { ...info, ...x }; render() } } else if (await copyText(r.prompt)) toast('已复制，粘贴给 Agent'); else manual(r.prompt)
    }
  }

  /* ---------- 导入模型、换模型 ---------- */
  const SITES = [['Poly Pizza', 'https://poly.pizza', '低面数，不用注册'], ['Kenney', 'https://kenney.nl/assets/furniture-kit', '家具成套，CC0'], ['Sketchfab', 'https://sketchfab.com/search?features=downloadable&type=models', '最多，要登录，看清授权']]
  const picker = `<label class="drop"><input type="file" accept=".glb"><b>选一个 .glb 文件</b><small>也可以拖到这里</small></label><label class="cred">作者和授权<input name="credit" maxlength="200" placeholder="Jane Doe, poly.pizza, CC BY 3.0"></label><p class="tip2">去哪儿找：${SITES.map(([n, u, d]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>（${d}）`).join('，')}。选单件、面数少的，手机才流畅。CC0 不用署名，CC BY 要写作者。</p>`
  function bindFile(send: (f: File, credit: string) => void) {
    const box = $('.drop'), input = box.querySelector('input')!, take = (f?: File) => { if (!f) return; if (!/\.glb$/i.test(f.name)) { toast('只能用 .glb 文件。.skp 可以在 SketchUp 里用「文件 → 导出 → 三维模型」存成 .glb'); return } send(f, $<HTMLInputElement>('[name=credit]').value.trim()) }
    input.onchange = () => { take(input.files?.[0]); input.value = '' }; box.ondragover = (e) => { e.preventDefault(); box.classList.add('over') }; box.ondragleave = () => box.classList.remove('over'); box.ondrop = (e) => { e.preventDefault(); box.classList.remove('over'); take(e.dataTransfer?.files[0]) }
  }
  async function upload(f: File, q: Record<string, string>) {
    const box = $('.drop'); box.classList.add('busy'); const r = await fetch(`/api/model?${new URLSearchParams({ scene: host.scene(), ...q })}`, { method: 'POST', body: f }).then((x) => x.json()).catch(() => ({ error: '开发服务器没有响应' })) as { error?: string; id: string; triangles: number; tips: string[] }
    box.classList.remove('busy'); if (r.error) { toast(r.error); return } closeSheet(); toast(['导入好了，大小和方向可以在卡片上调', ...r.tips].join('\n')); setTimeout(() => host.show(r.id), 900)
  }
  function swap(t: Thing) {
    sheet(`<h3>换掉 <span lang="en">${esc(t.def.word)}</span> 的模型</h3><p class="lead">单词、例句和位置都保留，不满意可以换回来。</p><h4>从模型库里挑</h4><input class="find" type="search" value="${esc(t.def.word)}" aria-label="搜模型，用英文" placeholder="用英文搜，例如 fridge"><div class="shelfs"></div><h4>导入自己下载的</h4>${picker}<h4>都不合适，让 AI 重新做</h4><button class="act" data-redo>${icon('copy')}交给 Agent 重新建模</button>`)
    const box = $('.shelfs'), input = $<HTMLInputElement>('.find'); let wait = 0
    const search = async () => { const q = input.value.trim(); if (!q) { box.innerHTML = ''; return } const r = await post<{ empty: boolean; list: { id: string; name: string; pack: string; triangles: number }[] }>('models', { q }); if (!r || input.value.trim() !== q) return; box.innerHTML = r.list.length ? r.list.map((m) => `<button data-model="${esc(m.id)}" title="${esc(m.pack)}，${m.triangles} 面"><img src="/models/thumbs/${esc(m.id)}.png" alt="${esc(m.name)}" loading="lazy"><small>${esc(m.pack)}</small></button>`).join('') : r.empty ? '<p class="tip2">模型库还没建，在项目目录运行一次 npm run models（下载约 45 MB）。</p>' : '<p class="tip2">库里没有。换个英文词试试，或者从下面的网站下载。</p>' }
    input.oninput = () => { clearTimeout(wait); wait = window.setTimeout(search, 250) }; void search()
    box.onclick = async (e) => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-model]')?.dataset.model; if (!id) return; const r = await post<{ tips: string[] }>('useModel', { scene: host.scene(), object: t.id, model: id }); if (!r) return; closeSheet(); toast(['换好了，大小和方向可以在卡片上调', ...r.tips].join('\n')); setTimeout(() => host.show(t.id), 900) }
    bindFile((f, credit) => void upload(f, { object: t.id, credit })); $('.panel').onclick = (e) => { if ((e.target as HTMLElement).closest('[data-redo]')) handoff('remodel', t.id) }
  }
  function importNew() {
    sheet(`<h3>导入模型，加一个新单词</h3><div class="fields two2"><label>英文单词<input name="word" maxlength="40" placeholder="vacuum cleaner"></label><label>中文<input name="zh" maxlength="40" placeholder="吸尘器"></label><label>音标（可以不写）<input name="ipa" maxlength="60" placeholder="/ˈvækjuːm/"></label></div>${picker}`)
    bindFile((f, credit) => { const v = (n: string) => $<HTMLInputElement>(`[name=${n}]`).value.trim(); if (!v('word') || !v('zh')) { toast('先写英文单词和中文'); return } void upload(f, { word: v('word'), zh: v('zh'), ipa: v('ipa'), credit }) })
  }
  async function tune(t: Thing, what: 'revert' | 'turn' | 'bigger' | 'smaller') { const q = { scene: host.scene(), object: t.id }; if (what === 'revert') { if (await post('revert', q)) toast(`${t.def.word} 换回上一版了，再点一次又换回来`) } else await post('adjust', { ...q, ...(what === 'turn' ? { turn: 90 } : { scale: what === 'bigger' ? 1.12 : 1 / 1.12 }) }) }

  /* ---------- 日志抽屉 ---------- */
  function drawer(open: boolean) { shut = !open; sessionStorage.setItem('ts-scene.log', shut ? 'shut' : ''); render(); host.layout() }
  function render() {
    const t = info.task, open = !!t && !shut; $('#more').classList.toggle('live', !open && t?.state === 'waiting'); box.hidden = !open; $('#app').classList.toggle('logging', open); if (!t || !open) return
    const [cls, title, sub] = status(t, info.running)
    keepScroll(box, () => { box.innerHTML = `<header class="${cls}"><i></i><div><b>${esc(title)}</b><small>${esc(sub)}</small></div><button class="round" data-shut aria-label="收起">${icon('close')}</button></header>${wordRow(t)}${logRows(t)}
    <footer>${t.state === 'waiting' ? `${info.canRun && !info.running && !t.client ? `<button data-run>${icon('play')}直接做</button>` : ''}<button data-again>${icon('copy')}再复制一次</button><button data-cancel>结束等待</button>` : `<button data-more>${icon('plus')}继续加</button>`}</footer>` })
  }
  box.onclick = async (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!el) return
    if (el.hasAttribute('data-shut')) drawer(false); else if (el.dataset.show) { const s = info.task!.scene; if (s && s !== host.scene() && host.scenes()[s]) await host.open(s); host.show(el.dataset.show) } else if (el.hasAttribute('data-again')) { if (await copyText(info.prompt)) toast('已复制，粘贴给 Agent'); else manual(info.prompt) } else if (el.hasAttribute('data-more')) { info = { ...info, ...(await getInfo()) }; handoff() }
    else if (el.hasAttribute('data-run')) { const r = await post<Info>('run', { id: info.task!.id }); if (r) { info = { ...info, ...r }; render() } }
    else if (el.hasAttribute('data-cancel')) { const r = await post<Info>('cancel', { id: info.task!.id }); if (r) { info = { ...info, ...r }; render() } }
  }

  setInterval(() => { const t = info.task; if (t?.state !== 'waiting' || box.hidden) return; const [cls, a, b] = status(t, info.running); box.querySelector('header')!.className = cls; box.querySelector('header b')!.textContent = a; box.querySelector('header small')!.textContent = b }, 1000)
  /** 新场景一建好就切过去，看着东西一件件出现 */
  function follow() { const t = info.task; if (t?.kind === 'new' && t.state === 'waiting' && t.scene && followed !== t.id && host.scenes()[t.scene]) { followed = t.id; if (host.scene() !== t.scene) host.open(t.scene) } }
  import.meta.hot?.on('ts-scene:agent', (n: Info) => {
    const was = info.task; info = { ...info, ...n }; const t = info.task, fresh = t && t.id !== was?.id; if (fresh && t.state === 'waiting') shut = false
    render(); if (fresh) host.layout(); follow(); if (t?.state === 'done' && was?.id === t.id && was.state === 'waiting') { host.home(); toast(`做好了：${t.message}`) }
  })

  /* ---------- 隐藏、删除 ---------- */
  const names = (items: SceneItem[]) => items.length > 1 ? `${host.label(items[0].object)} 以及上面、里面的 ${items.length - 1} 件` : host.label(items[0].object)
  async function item(t: Pick<Thing, 'id' | 'item'>, what: 'hide' | 'remove' | 'show') {
    const scene = host.scene(), r = await post<{ items: SceneItem[] }>('item', { scene, object: t.id, at: t.item?.at, what }); if (!r) return
    if (what === 'show') return toast(`${host.label(t.id)} 又显示了`)
    toast(what === 'hide' ? `已隐藏 ${names(r.items)}，在「单词」里能恢复` : `已从场景里删除 ${names(r.items)}`, async () => { if (what === 'remove') await post('restoreItems', { scene, items: r.items }); else for (const i of r.items) await post('item', { scene, object: i.object, at: i.at, what: 'show' }) })
  }

  if (info.task?.state !== 'waiting') shut = true // 旧任务的日志不自己弹出来，从更多菜单查看
  render(); if (!box.hidden) host.layout(); follow()
  return { logs: () => drawer(true), hasLogs: () => !!info.task, handoff: async () => { info = { ...info, ...(await getInfo()) }; handoff() }, item, swap, tune, theme, contentChanged: follow,
    /** 这个场景缺译文：交给 Agent 补 */
    async fill(scene: string, lang: string) { const r = await post<Info & { made: boolean }>('lang', { scene, lang }); if (r?.made) { info = { ...info, ...r }; shut = false; render(); host.layout() } } }
}
