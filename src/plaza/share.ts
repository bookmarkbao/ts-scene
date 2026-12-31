// 「分享这个场景」：写介绍、配几张图，放到广场上，或者存成一个文件发给别人。在场景页打开。
import './plaza.css'
import '../store/store.css'
import type { From } from '../../scripts/share.mjs'
import type { Entry } from '../content'
import { tr } from '../i18n.ts'
import { SERVER, voiceToShare } from '../speak'
import { installed, megabytes } from '../store/device'
import { readEdits } from '../store/edits'
import { $, closeSheet, esc, icon, sheet, toast } from '../ui'
import { make } from './pack'

const MAX = 6, WHO = 'ts-scene.author', SUBMIT = 'https://github.com/bookmarkbao/ts-scene/blob/main/CONTRIBUTING.md'
/** 自己选的图缩到合适大小，顺便去掉照片里的拍摄地点 */
async function shrink(f: Blob): Promise<Blob> {
  const url = URL.createObjectURL(f)
  try {
    const i = new Image(); i.src = url; await i.decode().catch(() => { throw new Error(tr('这张图打不开，请换成 jpg 或 png')) }); const k = Math.min(1, 1200 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height)
    return await new Promise((ok, no) => c.toBlob((b) => b ? ok(b) : no(new Error(tr('这张图打不开，请换成 jpg 或 png'))), 'image/jpeg', 0.86))
  } finally { URL.revokeObjectURL(url) }
}
export async function shareSheet(id: string, entry: Entry, photos: () => Promise<Blob[]>) {
  const got = (await installed()).find((p) => p.kind === 'scene' && p.id === id)?.scene?.card, changed = Object.entries(readEdits()).filter(([k, e]) => k.startsWith(`${id}/`) && !e.gone).length
  const from: From | null = got ? { title: got.title, zh: got.zh, author: got.author } : { title: entry.title, zh: entry.zh, author: '图舌场景' }
  const [shots, voice] = [await photos(), await voiceToShare().catch(() => null)], urls = new Map<Blob, string>(), url = (b: Blob) => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b)! }
  sheet(`<h3>${tr('分享这个场景')}</h3><form class="form share"><p class="lead">${changed ? tr('你在这台设备上改的 {0} 处也会一起带上。', changed) : tr('把这个场景发给别人，对方装上就能学。')}</p>
    <h4>${tr('图片，第一张是封面')}</h4><div class="pics"></div><input type="file" accept="image/*" multiple hidden>
    <div class="pair"><label>${tr('英文名')}<input name="title" lang="en" maxlength="40" value="${esc(entry.title)}" required></label><label>${tr('中文名')}<input name="zh" maxlength="40" value="${esc(got?.zh ?? entry.zh)}" required></label></div>
    <label>${tr('介绍（中文）')}<textarea name="aboutZh" rows="3" maxlength="500" placeholder="${tr('有什么特别的，适合谁学')}"></textarea></label><label>${tr('介绍（英文，可以不写）')}<textarea name="aboutEn" lang="en" rows="3" maxlength="500"></textarea></label>
    <label>${tr('你的名字，会显示给大家看')}<input name="author" maxlength="40" value="${esc(localStorage.getItem(WHO) ?? '')}" required></label>
    ${voice ? `<label class="tick"><input type="checkbox" name="voice"><span>${tr('带上「{0}」的配音', esc(voice.name))}</span></label><label class="tick" data-right hidden><input type="checkbox" name="right"><span>${tr('这是我自己的声音，或者声音的主人同意公开')}</span></label><p class="hint" data-right hidden>${tr('是别人的声音，就只存成文件自己学，不要公开。')}</p>` : ''}
    <p class="busy" role="status" hidden></p>${SERVER ? `<button class="act" value="plaza">${icon('out')}${tr('放到场景广场')}</button><p class="hint">${tr('能打开这个网站的人都会看到。同名的会更新成这一份。')}</p>` : ''}<button class="act${SERVER ? ' plain' : ''}" value="file">${icon('into')}${tr('存成文件')}</button><p class="hint">${SERVER ? tr('存成一个 .zip，发给别人，或者自己换设备用。') : tr('存成一个 .zip，可以直接发给别人。想放到公共广场，看')} ${SERVER ? '' : `<a href="${SUBMIT}" target="_blank" rel="noopener">${tr('怎么投稿')}</a>`}</p></form>`, true)
  const form = $<HTMLFormElement>('.share'), pics = form.querySelector<HTMLElement>('.pics')!, input = form.querySelector<HTMLInputElement>('[type=file]')!, busy = form.querySelector<HTMLElement>('.busy')!, say = (s: string) => { busy.hidden = !s; busy.textContent = s; if (s) busy.scrollIntoView({ block: 'nearest' }) }
  const box = (n: string) => form.querySelector<HTMLInputElement>(`[name=${n}]`)
  const draw = () => { pics.innerHTML = shots.map((b, k) => `<div><button type="button" data-first="${k}" aria-label="${tr('放到第一张')}"><img src="${url(b)}" alt="${tr('第 {0} 张图', k + 1)}"></button><button type="button" class="round" data-cut="${k}" aria-label="${tr('去掉第 {0} 张', k + 1)}">${icon('close')}</button></div>`).join('') + (shots.length < MAX ? `<button type="button" class="new" data-add>${icon('plus')}<small>${tr('加图片')}</small></button>` : '') }
  draw()
  pics.onclick = (e) => { const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return; if (d.cut) shots.splice(+d.cut, 1); else if (d.first) shots.unshift(...shots.splice(+d.first, 1)); else { input.click(); return } draw() }
  input.onchange = async () => { const list = [...input.files ?? []]; input.value = ''; try { for (const f of list.slice(0, MAX - shots.length)) shots.push(await shrink(f)); say('') } catch (e) { say((e as Error).message) } draw() }
  if (box('voice')) box('voice')!.onchange = () => { for (const x of form.querySelectorAll<HTMLElement>('[data-right]')) x.hidden = !box('voice')!.checked }
  form.onsubmit = async (e) => {
    e.preventDefault(); const to = (e.submitter as HTMLButtonElement | null)?.value ?? 'file', v = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value.trim(), about = { zh: v('aboutZh'), en: v('aboutEn') }, title = v('title'), zh = v('zh'), author = v('author'), withVoice = !!box('voice')?.checked
    if (!title || !zh || !author) return say(tr('名字都要写')); if (!about.zh && !about.en) return say(tr('写一句介绍，别人才知道里面有什么')); if (!shots.length) return say(tr('至少放一张图'))
    if (to === 'plaza' && withVoice && !box('right')!.checked) return say(tr('要公开配音，先确认声音是你自己的，或者主人同意。不确定就别带配音。'))
    localStorage.setItem(WHO, author); form.classList.add('wait'); say(tr('正在打包…'))
    try {
      const data = await make({ id, v: entry.v, title, zh, about, author, from, shots, ...(withVoice ? { voice: voice!.clips } : {}) })
      if (to === 'file') { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([data], { type: 'application/zip' })); a.href = u; a.download = `${zh.replace(/[\\/:*?"<>|%#]/g, ' ')}.zip`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60_000); closeSheet(); toast(tr('存好了，{0}', megabytes(data.length))); return }
      say(tr('正在放上去，{0}…', megabytes(data.length))); const r = await fetch('api/plaza', { method: 'POST', body: data }).catch(() => { throw new Error(tr('连不上，请检查网络')) }), x = await r.json().catch(() => ({})) as { error?: string; updated?: boolean }; if (!r.ok) throw new Error(x.error || tr('没有成功'))
      closeSheet(); toast(x.updated ? tr('广场上的「{0}」更新了', zh) : tr('「{0}」放到广场了', zh), () => { location.href = 'plaza.html' }, false, tr('去看看'))
    } catch (x) { say((x as Error).message) } finally { form.classList.remove('wait') }
  }
}
