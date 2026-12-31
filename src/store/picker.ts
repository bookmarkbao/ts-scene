// 学习页里的「换模型」和「加单词」：从下载到这台设备上的模型里挑。只改这台设备（有后台时，同一个账号的别的设备也会跟上），不动场景文件。
import './store.css'
import { rank } from '../../scripts/search.mjs'
import { toId, type Scene } from '../../scripts/place.mjs'
import type { Thing } from '../build'
import { tr } from '../i18n.ts'
import { $, closeSheet, esc, icon, sheet, toast } from '../ui'
import { doing, installed, ownModels, packOffer, packs, start, type PackInfo } from './catalog'
import { megabytes } from './device'
import { editOf, modelBytes, setEdit, spotFor, type Edit } from './edits'
import { syncEdits, syncMine } from './sync'
import { thumbs } from './thumb'
import type { Model } from './unpack'

export interface Host { scene: () => string; pack: () => Scene; area: () => string; /** 场景变了，重新摆一遍 */ changed: () => Promise<void> }

const slim = ({ id, name, size, credit, doors }: Model): Edit['model'] => ({ id, name, size, credit, ...(doors ? { doors } : {}) })
async function save(host: Host, object: string, e: Omit<Edit, 'at'> | null, said: string) {
  const scene = host.scene(); let old: Edit | null
  try { if (e?.model && !(await modelBytes(e.model.id))) throw new Error(tr('这个模型的文件不在了，请重新下载')); old = setEdit(scene, object, e) } catch (x) { toast((x as Error).message); return }
  await host.changed(); void syncEdits()
  toast(said, () => { setEdit(scene, object, old); void host.changed(); void syncEdits() })
}

/** 搜索框加一格格的模型；没下载的包里有的也列出来，点一下就下载 */
function finder(first: string, pick: (m: Model) => void) {
  const box = $('.panel .finder'), input = box.querySelector('input')!, grid = box.querySelector<HTMLElement>('.models')!, more = box.querySelector<HTMLElement>('.more')!
  let models: Model[] = [], shown: Model[] = [], offers: PackInfo[] = [], wait = 0, have = new Set<string>()
  const here = () => box.isConnected
  const draw = () => {
    if (!here()) return
    const q = input.value.trim(); shown = q ? rank(models, q, 30) : models.slice(0, 30)
    grid.innerHTML = shown.map((m, i) => `<button data-m="${i}" title="${esc(m.credit)}"><img data-thumb="${esc(m.id)}" alt=""><small>${esc(m.name.replace(/[-_]+/g, ' '))}</small></button>`).join('')
    void thumbs(grid)
    const rest = offers.filter((p) => !have.has(p.id)).map((p) => ({ p, n: q ? rank(p.names.map((name) => ({ name })), q, 99).length : p.count })).filter((x) => x.n).sort((a, b) => b.n - a.n)
    more.innerHTML = `${shown.length ? '' : `<p class="empty">${models.length ? tr('下载过的模型里没有。换个英文词试试。') : rest.length ? tr('还没有下载模型，先从下面挑一包。') : tr('还没有模型。到模型中心下载，或者导入自己的。')}</p>`}${rest.length ? `<h4>${q ? tr('没下载的包里也有') : tr('没下载的包')}</h4><div class="menu">${rest.slice(0, 5).map(({ p, n }) => { const at = doing.get(`model/${p.id}`); return `<button data-get="${esc(p.id)}" ${at === undefined ? '' : 'disabled'}><span><b>${esc(tr(p.zh))}</b><small>${tr('{0} 个', n)} · ${megabytes(p.bytes)}</small></span>${at === undefined ? icon('into') : `<em>${Math.round(at * 100)}%</em>`}</button>` }).join('')}</div>` : ''}`
  }
  const load = async () => { const list = await installed(); have = new Set(list.filter((p) => p.kind === 'model').map((p) => p.id)); models = ownModels(list); offers = await packs(); draw() }
  input.value = first; input.oninput = () => { clearTimeout(wait); wait = window.setTimeout(draw, 200) }
  box.onclick = (e) => {
    const t = e.target as Element, m = t.closest<HTMLElement>('[data-m]'), g = t.closest<HTMLElement>('[data-get]')?.dataset.get
    if (m) pick(shown[Number(m.dataset.m)]); else if (g) start(packOffer(offers.find((p) => p.id === g)!), draw).then(load, (x: Error) => { toast(x.message); draw() })
  }
  void load(); void syncMine().then((yes) => { if (yes && here()) void load() })
}
const FINDER = (label: string) => `<div class="finder"><label class="find">${icon('search')}<input type="search" aria-label="${label}" placeholder="${tr('用英文搜，例如 chair')}" autocomplete="off" autocapitalize="off"></label><div class="models"></div><div class="more"></div></div><a class="act plain" href="store.html">${icon('cube')}${tr('去模型中心')}</a>`

export function swap(host: Host, t: Thing) {
  const object = t.id, scene = host.scene(), now = editOf(scene, object), added = now?.kind === 'add'
  const word = `<span lang="en">${esc(t.def.word)}</span>`
  sheet(`<h3>${added ? tr('调整 {0}', word) : tr('换掉 {0} 的模型', word)}</h3>${now ? `<div class="tune"><button data-tune="turn">${tr('转 90°')}</button><button data-tune="bigger">${tr('大一点')}</button><button data-tune="smaller">${tr('小一点')}</button><button data-tune="back" class="danger">${added ? tr('删掉这个单词') : tr('换回原来的')}</button></div>` : `<p class="lead">${tr('单词、例句和位置都不变，随时能换回来。')}</p>`}${FINDER(tr('搜模型，用英文'))}`)
  finder(t.def.word, (m) => { closeSheet(); void save(host, object, { ...(added ? now : {}), gone: undefined, kind: added ? 'add' : 'swap', model: slim(m), turn: undefined, scale: undefined }, tr('{0} 换好了', t.def.word)) })
  const tune = document.querySelector<HTMLElement>('.tune'); if (tune) tune.onclick = (e) => {
    const what = (e.target as Element).closest<HTMLElement>('[data-tune]')?.dataset.tune, e0 = editOf(scene, object); if (!what || !e0) return
    if (what === 'back') { closeSheet(); void save(host, object, null, added ? tr('已删掉 {0}', t.def.word) : tr('{0} 换回原来的了', t.def.word)); return }
    const next = what === 'turn' ? { ...e0, turn: ((e0.turn ?? 0) + 90) % 360 } : { ...e0, scale: Math.min(4, Math.max(0.25, (e0.scale ?? 1) * (what === 'bigger' ? 1.15 : 1 / 1.15))) }
    setEdit(scene, object, next); void host.changed().then(() => syncEdits())
  }
}
export function add(host: Host) {
  sheet(`<h3>${tr('加一个单词')}</h3><p class="lead">${tr('先挑一个模型，再写上单词和中文，会自动放到空位上。')}</p>${FINDER(tr('搜模型，用英文'))}`)
  finder('', (m) => {
    const guess = m.id.startsWith('mine/') ? '' : m.name.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/)[0].toLowerCase()
    sheet(`<form class="form newword"><h3>${tr('加一个单词')}</h3><div class="chosen"><img data-thumb="${esc(m.id)}" alt=""><div><b>${esc(m.name.replace(/[-_]+/g, ' '))}</b><small>${esc(m.credit)}</small></div></div><label>${tr('英文')}<input name="word" lang="en" maxlength="40" value="${esc(guess)}" autocapitalize="off" required></label><label>${tr('中文')}<input name="zh" maxlength="40" required></label><label>${tr('音标（可以不写）')}<input name="ipa" maxlength="60" autocapitalize="off"></label><button class="act">${tr('放进场景')}</button></form>`)
    void thumbs($('.newword')); $<HTMLInputElement>('.newword [name=zh]').focus()
    $<HTMLFormElement>('.newword').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target as HTMLFormElement), v = (k: string) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim(), word = v('word').toLowerCase(), edit = { kind: 'add' as const, model: slim(m), word, zh: v('zh'), ipa: v('ipa') }
      if (!edit.zh) { toast(tr('要写中文')); return }
      try { const item = spotFor(host.pack(), host.area(), edit); closeSheet(); await save(host, toId(word), { ...edit, item }, tr('{0} 放好了', word)) } catch (x) { toast((x as Error).message) }
    }
  })
}
