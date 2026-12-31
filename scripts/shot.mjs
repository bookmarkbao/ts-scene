// 截图自检：npm run shot -- 场景 [物件] [phone] [clean]   输出到 shots/；clean 只拍画面，不带界面
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'
import { ROOT, load } from './lib.mjs'

const args = process.argv.slice(2), phone = args.includes('phone'), clean = args.includes('clean'), [scene, focus] = args.filter((a) => a !== 'phone' && a !== 'clean'), db = load()
if (!db.scenes[scene]) { console.log(`用法：npm run shot -- 场景 [物件] [phone]，场景有：${Object.keys(db.scenes).join('、')}`); process.exit(1) }
if (focus && !db.scenes[scene].items.some((i) => i.object === focus)) { console.log(`${scene} 里没有 ${focus}`); process.exit(1) }
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && fs.existsSync(p))
if (!chrome) { console.log('没找到 Chrome，请设置环境变量 CHROME_PATH'); process.exit(1) }
// 独立缓存目录：可以同时截多张，也不影响正在运行的 npm run dev
const cacheDir = path.join(ROOT, 'node_modules', `.vite-shot-${process.pid}`)
const server = await createServer({ root: ROOT, cacheDir, configFile: path.join(ROOT, 'vite.config.mjs'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } }); await server.listen()
const url = `http://127.0.0.1:${server.httpServer.address().port}/?shot=${clean ? 'clean' : 'ui'}&scene=${scene}${focus ? `&focus=${focus}` : ''}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-')), [w, h] = phone ? [390, 780] : [1200, 760]
const child = spawn(chrome, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let code = 0
const stop = setTimeout(() => { console.log('截图超时'); child.kill(); process.exit(1) }, 40000)
try {
  const f = path.join(dir, 'DevToolsActivePort'); for (let i = 0; i < 200 && !fs.existsSync(f); i++) await sleep(100)
  if (!fs.existsSync(f)) throw new Error('Chrome 没有启动成功，请再试一次')
  const port = fs.readFileSync(f, 'utf8').split('\n')[0], tab = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r })
  let id = 0; const wait = {}, errors = []
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait[m.id](m.result); delete wait[m.id] } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text) }
  const send = (method, params = {}) => new Promise((r) => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })) })
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: phone ? 2 : 1, mobile: phone }); await send('Page.navigate', { url })
  for (let i = 0; i < 100; i++) { await sleep(100); if ((await send('Runtime.evaluate', { expression: '!!window.__stage' })).result.value) break }
  await sleep(1300)
  const out = path.join(ROOT, 'shots', `${scene}${focus ? `-${focus}` : ''}${phone ? '-phone' : ''}.png`); fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log(out)
  if (errors.length) { console.log('页面报错：\n' + errors.join('\n')); code = 1 }
  ws.close()
} finally { clearTimeout(stop); child.kill(); await server.close(); await sleep(200); for (const d of [dir, cacheDir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }) }
process.exit(code)
