// 导入导出用的弹层：这台设备，或者网盘（有的话）。配音页和场景后台共用。
import './transfer.css'
import { drive } from './platform'
import { $, closeSheet, esc, icon, sheet, toast } from './ui'

/** 从网盘还是本机选文件 */
export const sources = (what: string) => `<div class="menu src">${drive ? `<button data-from="disk">${icon('cloud')}<span><b>${drive.name}</b><small>${what}</small></span></button>` : ''}<button data-from="local">${icon('into')}<span><b>这台设备</b><small>${what}</small></span></button></div><input type="file" hidden><p class="busy" role="status" hidden></p>`
export function bindSources(box: HTMLElement, ext: string, use: (f: Blob) => Promise<unknown>) {
  const input = box.querySelector<HTMLInputElement>('input[type=file]')!, busy = box.querySelector<HTMLElement>('.busy')!
  const take = async (f: Blob | null | undefined) => { if (!f) return; box.classList.add('wait'); busy.hidden = false; busy.textContent = '正在读取，文件大的要等一会儿…'; try { await use(f) } catch (e) { busy.textContent = (e as Error).message } finally { box.classList.remove('wait') } }
  // 不写 accept：手机的文件选择器不认识 .tsvoice，会把它变灰
  input.onchange = () => { const f = input.files?.[0]; input.value = ''; void take(f) }
  box.onclick = (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-from]'); if (!b) return; if (b.dataset.from === 'local') input.click(); else drive?.pick(ext).then(take, (err: Error) => { busy.hidden = false; busy.textContent = err.message }) }
}
/** 导出。url 和 save 每次点的时候再问，因为弹层里可能有勾选 */
export function exportSheet(o: { title: string; lead: string; file: string; folder: string; more?: string; url: () => string; save: () => Promise<{ name: string; path: string; size: number }>; done: (r: never) => string }) {
  sheet(`<div class="imp"><h3>导出「${esc(o.title)}」</h3><p class="lead">${o.lead}</p>${o.more ?? ''}<div class="menu src">${drive ? `<button data-to="disk">${icon('cloud')}<span><b>存到${drive.name}</b><small>放进「${drive.where(o.folder)}」</small></span></button>` : ''}<button data-to="local">${icon('into')}<span><b>下载到这台设备</b><small>${esc(o.file)}.zip</small></span></button></div><p class="busy" role="status" hidden></p></div>`)
  const box = $('.imp'), busy = $('.imp .busy')
  box.onclick = async (e) => {
    const to = (e.target as Element).closest<HTMLElement>('[data-to]')?.dataset.to
    if (to === 'local') { const a = document.createElement('a'); a.href = o.url(); a.download = ''; document.body.append(a); a.click(); a.remove(); closeSheet(); toast('正在下载'); return } if (to !== 'disk' || !drive) return
    box.classList.add('wait'); busy.hidden = false; busy.textContent = '正在存到网盘…'
    try {
      const r = await o.save()
      sheet(`<h3>已存到${drive.name}</h3><p class="lead">${esc(r.name)}，${o.done(r as never)}，${(r.size / 1e6).toFixed(1)} MB<br>在「${drive.where(o.folder)}」</p><a class="act" href="${esc(drive.link(r.path))}" target="_blank" rel="noopener">去网盘看看</a>`)
    } catch (x) { busy.textContent = (x as Error).message } finally { box.classList.remove('wait') }
  }
}
