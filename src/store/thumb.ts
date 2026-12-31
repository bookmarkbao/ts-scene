// 把存在本地的缩略图放进 <img data-thumb="模型编号">
import { file } from './device'
let urls: string[] = []
export async function thumbs(box: HTMLElement) {
  const old = urls; urls = []
  await Promise.all([...box.querySelectorAll<HTMLImageElement>('img[data-thumb]')].map(async (el) => { const b = await file(`m:${el.dataset.thumb}.png`); if (!b) return; const u = URL.createObjectURL(new Blob([b], { type: 'image/png' })); urls.push(u); el.src = u }))
  for (const u of old) URL.revokeObjectURL(u)
}
