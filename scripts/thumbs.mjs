// 给模型库批量拍缩略图：开一个无界面 Chrome，一次连着拍完
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'
import { ROOT } from './lib.mjs'

export async function thumbs(list, force = false) {
  const dir = path.join(ROOT, '.models/thumbs'), todo = list.filter((m) => force || !fs.existsSync(path.join(dir, `${m.id}.png`))); if (!todo.length) return
  const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && fs.existsSync(p)); if (!chrome) { console.log('没找到 Chrome，先不拍缩略图'); return }
  const cacheDir = path.join(ROOT, 'node_modules', `.vite-thumb-${process.pid}`), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-')), server = await createServer({ root: ROOT, cacheDir, configFile: path.join(ROOT, 'vite.config.mjs'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } }); await server.listen()
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore' }), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  try {
    const f = path.join(prof, 'DevToolsActivePort'); for (let i = 0; i < 200 && !fs.existsSync(f); i++) await sleep(100); const port = fs.readFileSync(f, 'utf8').split('\n')[0], tab = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r })
    let id = 0; const wait = {}; ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait[m.id](m.result); delete wait[m.id] } }; const send = (method, params = {}) => new Promise((r) => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })) })
    await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:${server.httpServer.address().port}/?shot=clean&scene=cafe` }); await sleep(2500)
    for (let i = 0; i < todo.length; i += 40) {
      const part = todo.slice(i, i + 40), r = await send('Runtime.evaluate', { expression: `import('/src/thumbs.ts').then((m)=>m.snap(${JSON.stringify(part.map((m) => m.id))}))`, awaitPromise: true, returnByValue: true }); if (!r?.result?.value) throw new Error(r?.exceptionDetails?.exception?.description ?? '拍不出来')
      part.forEach((m, k) => { const d = r.result.value[k]; if (!d) return; const o = path.join(dir, `${m.id}.png`); fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, Buffer.from(d.split(',')[1], 'base64')) })
    }
    console.log(`拍好 ${todo.length} 张缩略图`); ws.close()
  } finally { child.kill(); await server.close(); await sleep(200); for (const d of [prof, cacheDir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }) }
}
