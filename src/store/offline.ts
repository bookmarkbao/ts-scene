// 断网也能打开页面，见 public/sw.js。要 https 或本机地址，开发时不用；iPhone 和 iPad 上装在别的客户端里时系统不支持，跳过。
export function offline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const go = async () => {
    try {
      await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready
      setTimeout(() => reg.active?.postMessage([location.href.split(/[?#]/)[0], ...performance.getEntriesByType('resource').map((r) => r.name)].filter((u) => u.startsWith(location.origin))), 3000)
    } catch (e) { console.warn('离线打开用不了', e) }
  }
  if (document.readyState === 'complete') void go(); else addEventListener('load', () => void go())
}
