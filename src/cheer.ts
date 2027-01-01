// 鼓励：跳出来的单词、夸一句、礼花。放完就从页面上拿掉，不一直动。
import './cheer.css'
import { esc, icon } from './ui'

const COLORS = ['#ff5500', '#ffb300', '#1f9d62', '#3d8bff', '#ff5d8f', '#9a63ff'], calm = matchMedia('(prefers-reduced-motion: reduce)')
const at = (min: number, max: number) => min + Math.random() * (max - min)
function add(cls: string, html: string, life: number) { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; document.querySelector('#app')!.append(el); if (life) window.setTimeout(() => el.remove(), life); return el }

/** 礼花。small 是中间炸开一小把，不然从两边喷出来再落满屏幕 */
export function confetti(small = false) {
  if (calm.matches) return
  const one = (i: number) => {
    const c = `background:${COLORS[i % COLORS.length]};--r:${Math.round(at(-900, 900))}deg;--t:${at(0, small ? 60 : 420).toFixed(0)}ms`
    if (small) { const a = at(0, Math.PI * 2), d = at(90, 250); return `<i class="bit" style="${c};left:50%;top:42%;--x:${(Math.cos(a) * d).toFixed(0)}px;--y:${(Math.sin(a) * d * 0.8 - 40).toFixed(0)}px;--d:${at(700, 1100).toFixed(0)}ms"></i>` }
    const left = i % 2 === 0; return `<i style="${c};left:${left ? 0 : 100}%;top:88%;--x:${((left ? 1 : -1) * at(6, 92)).toFixed(0)}vw;--y:${at(-95, -40).toFixed(0)}vh;--d:${at(1900, 3300).toFixed(0)}ms"></i>`
  }
  add('confetti', Array.from({ length: small ? 26 : 90 }, (_, i) => one(i)).join(''), small ? 1300 : 4000).setAttribute('aria-hidden', 'true')
}
export const stars = (n: number, of = 3) => `<span class="stars" role="img" aria-label="${n} / ${of}">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}" style="--i:${i}">${icon('star')}</i>`).join('')}</span>`

let word: HTMLElement | null = null
/** 单词跳出来时的字。点一下就是不等了 */
export function showWord(w: { word: string; ipa?: string; zh?: string; praise?: string; star?: number }, skip: () => void) {
  hideWord(true); document.querySelector('#app')!.classList.add('cheering')
  word = add('cheer', `${w.praise ? `<p class="praise" lang="en">${esc(w.praise)}</p>` : ''}<div><h2 lang="en" data-text="${esc(w.word)}">${esc(w.word)}</h2><p>${w.ipa ? `<i>${esc(w.ipa)}</i>` : ''}${esc(w.zh ?? '')}</p>${w.star ? `<b class="plus">${icon('star')}+${w.star}</b>` : ''}</div>`, 0)
  word.style.setProperty('--size', `${Math.min(64, Math.round(Math.min(innerWidth, 620) * 1.5 / Math.max(5, w.word.length)))}px`); word.onclick = skip
}
/** 安静地给人看一个单词：东西在中间，字在它下面，不变暗、不夸。下面的照样能点 */
export function tellWord(w: { word: string; ipa?: string; zh?: string }, x: number, y: number) {
  hideWord(true); word = add('told', `<b lang="en">${esc(w.word)}</b><span>${w.ipa ? `<i>${esc(w.ipa)}</i>` : ''}${esc(w.zh ?? '')}</span>`, 0); word.style.left = `${Math.round(x)}px`; word.style.top = `${Math.round(y)}px`
}
export function hideWord(now = false) { const el = word; word = null; document.querySelector('#app')?.classList.remove('cheering'); if (!el) return; if (now) { el.remove(); return } el.classList.add('away'); window.setTimeout(() => el.remove(), 260) }
/** 只夸一句，不挡画面 */
export const praise = (s: string, star = 0) => { add('praised', `<b lang="en">${esc(s)}</b>${star ? `<span class="plus">${icon('star')}+${star}</span>` : ''}`, 1500); confetti(true) }
