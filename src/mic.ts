// 用哪个麦克风：默认跟着系统，也可以自己指定，记在这台设备上。拔掉了先用系统默认，插回来接着用。
import { tr } from './i18n.ts'
import { esc, icon, sheet } from './ui'

const KEPT = 'ts-scene.mic'
type Kept = { id: string; name: string }
const kept = (): Kept | null => { try { return JSON.parse(localStorage.getItem(KEPT) || 'null') } catch { return null } }
const keep = (m: Kept | null) => { if (m) localStorage.setItem(KEPT, JSON.stringify(m)); else localStorage.removeItem(KEPT) }
/** 录屏、开会软件装的虚拟声卡，收不到人声。Chrome 会在名字后面标 (Virtual) */
const VIRTUAL = /blackhole|soundflower|loopback|vb-?audio|vb-?cable|cable output|teams audio|zoomaudio|aggregate|\(virtual\)|stereo mix|立体声混音|聚合/i
/** 名字后面的设备编号、系统默认前面的「Default - 」都去掉 */
const tidy = (s: string) => s.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '')
export const micName = (s: MediaStream | null) => { const t = s?.getAudioTracks()[0]; return t ? tidy(t.getSettings().deviceId === 'default' ? t.label.replace(/^\S+ - /, '') : t.label) : '' }
export const chosenMic = () => kept()?.name || tr('系统默认')
export const hangUp = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop())

/** 能选的麦克风，虚拟的排在后面。没给过权限时系统不告诉名字和编号，就是空的 */
async function list() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []), real = (d: MediaDeviceInfo) => !VIRTUAL.test(d.label)
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label && !['default', 'communications'].includes(d.deviceId)).sort((a, b) => +real(b) - +real(a))
}
/** 打开麦克风。plain 是不要降噪和消回声：有的设备开着就断 */
export async function openMic(plain = false): Promise<MediaStream> {
  const media = navigator.mediaDevices; if (!media?.getUserMedia) throw new Error(window.isSecureContext ? tr('这个浏览器用不了麦克风，可以打字') : tr('要用 https 地址打开才能用麦克风，可以先打字'))
  const ask = (id = '') => media.getUserMedia({ audio: { channelCount: 1, echoCancellation: !plain, noiseSuppression: !plain, autoGainControl: true, ...(id ? { deviceId: { exact: id } } : {}) } })
  const gone = (e: unknown) => ['OverconstrainedError', 'NotFoundError'].includes((e as Error).name), want = kept()
  try {
    if (want) {
      try { return await ask(want.id) } catch (e) { if (!gone(e)) throw e }
      // 编号会变，按名字再找一次
      const same = (await list()).find((d) => tidy(d.label) === want.name); if (same) { try { const s = await ask(same.deviceId); keep({ id: same.deviceId, name: want.name }); return s } catch (e) { if (!gone(e)) throw e } }
    }
    const s = await ask(); if (!VIRTUAL.test(micName(s))) return s
    // 系统默认的是虚拟声卡，换成真的麦克风。自己选的不动
    const real = (await list()).find((d) => !VIRTUAL.test(d.label)), better = real && await ask(real.deviceId).catch(() => null); if (!better) return s
    hangUp(s); return better
  } catch (e) {
    const n = (e as Error).name; throw new Error(n === 'NotAllowedError' ? tr('没有麦克风权限，请在浏览器或系统设置里打开，也可以打字') : n === 'NotReadableError' ? tr('麦克风被别的应用占用了，关掉它或换一个') : tr('没有找到麦克风，可以打字'))
  }
}

/** 选麦克风。选中的那个马上打开，说话时音量条会动；关掉弹层就停 */
export function pickMic() {
  // 点一下就要建好，iPhone 上等权限回来再建会没有声音
  const audio = new AudioContext(); void audio.resume()
  sheet(`<h3>${tr('麦克风')}</h3><p class="lead">${tr('选一个，对着它说句话。音量条会动，就是选对了。')}</p><div class="meter"><p role="status"></p><i></i></div><div class="menu mics"></div>`)
  const box = document.querySelector<HTMLElement>('.panel .meter')!, menu = document.querySelector<HTMLElement>('.panel .mics')!, note = box.querySelector('p')!, media = navigator.mediaDevices
  let stream: MediaStream | null = null, from: MediaStreamAudioSourceNode | null = null, turn = 0; const ear = audio.createAnalyser(), wave = new Uint8Array(ear.fftSize = 2048)
  const alive = () => box.isConnected && !box.closest<HTMLElement>('.sheet')!.hidden
  async function draw() {
    const all = await list(), now = kept(), here = all.find((d) => d.deviceId === now?.id) ?? all.find((d) => tidy(d.label) === now?.name); if (!alive()) return
    const row = (id: string, name: string, small: string, on: boolean) => `<button data-mic="${esc(id)}" data-name="${esc(name)}" aria-pressed="${on}"><span><b>${esc(name)}</b>${small ? `<small>${small}</small>` : ''}</span>${on ? icon('check') : ''}</button>`
    menu.innerHTML = row('', tr('系统默认'), '', !now) + (now && !here ? row(now.id, now.name, tr('没有接上，先用系统默认的'), true) : '') + all.map((d) => row(d.deviceId, tidy(d.label), VIRTUAL.test(d.label) ? tr('虚拟声卡，录不到你说话') : '', d === here)).join('')
  }
  async function listen() {
    const me = ++turn; from?.disconnect(); hangUp(stream); stream = from = null; note.textContent = ''
    try { const s = await openMic(); if (me !== turn || !alive()) { hangUp(s); return } stream = s; from = audio.createMediaStreamSource(s); from.connect(ear); note.textContent = tr('正在用：{0}', micName(s) || tr('麦克风')) } catch (e) { if (me === turn) note.textContent = (e as Error).message }
    if (me === turn) await draw()
  }
  const change = () => void draw(); media?.addEventListener?.('devicechange', change)
  const timer = setInterval(() => {
    if (!alive()) { clearInterval(timer); turn++; hangUp(stream); media?.removeEventListener?.('devicechange', change); void audio.close(); return }
    ear.getByteTimeDomainData(wave); let top = 0; if (stream) for (const v of wave) top = Math.max(top, Math.abs(v - 128)); box.style.setProperty('--level', Math.min(1, Math.sqrt(top / 100)).toFixed(2))
  }, 80)
  menu.onclick = (e) => { const d = (e.target as Element).closest('button')?.dataset; if (!d) return; keep(d.mic ? { id: d.mic, name: d.name! } : null); void listen() }
  void draw(); void listen()
}
