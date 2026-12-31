// 让打开过的页面和场景断网也能用。有网时总是先问服务器，所以更新了马上看得到；文件名或 ?v= 带版本的内容不会变，直接用存着的。
// 模型包和语音包由页面自己存（src/store/device.ts），接口不存。
const CACHE = 'ts-scene-1', MAX = 900, WAIT = 5000
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('ts-scene-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
const base = new URL('./', self.location).pathname
/** 0 不管；1 先问服务器；2 直接用存着的 */
function kind(url) {
  if (url.origin !== self.location.origin || !url.pathname.startsWith(base)) return 0
  const p = url.pathname.slice(base.length); if (/^(api|voices|__[^/]*)\//.test(p) && p !== 'voices/index.json') return 0; if (p.endsWith('.pack') || p === 'sw.js') return 0
  return p.startsWith('assets/') || url.searchParams.has('v') ? 2 : 1
}
// 登录过期会跳到登录页，那种回答不能存
const good = (r) => r.ok && r.type === 'basic' && !r.redirected
async function save(cache, req, r) { await cache.put(req, r); const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) await cache.delete(k) }
self.addEventListener('fetch', (e) => {
  const req = e.request, k = req.method === 'GET' && !req.headers.has('range') ? kind(new URL(req.url)) : 0; if (!k) return
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), page = req.mode === 'navigate', find = () => cache.match(req, { ignoreSearch: page })
    if (k === 2) { const hit = await cache.match(req); if (hit) return hit }
    const net = fetch(req).then((r) => { if (good(r)) e.waitUntil(save(cache, req, r.clone()).catch(() => {})); return r })
    // 信号很差时别一直等
    const slow = new Promise((ok) => setTimeout(async () => { const hit = await find(); if (hit) ok(hit) }, WAIT))
    try { return await Promise.race([net, slow]) } catch (x) { const hit = await find(); if (hit) return hit; throw x }
  })())
})
// 第一次打开时，页面比这里先开始下载，把它用到的补存一遍
self.addEventListener('message', (e) => { if (Array.isArray(e.data)) e.waitUntil((async () => { const cache = await caches.open(CACHE); for (const u of e.data.slice(0, MAX)) if (kind(new URL(u)) && !(await cache.match(u))) try { const r = await fetch(u); if (good(r)) await save(cache, u, r) } catch { /* 下次再存 */ } })()) })
