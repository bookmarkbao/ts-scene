// npm run plaza，用法见 plaza.mjs。单独一个文件的原因见 models-cli.mjs。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT, sceneDir, sceneIds } from './lib.mjs'
import { build } from './plaza.mjs'

const [what, only] = process.argv.slice(2)
if (!what) { console.log('用法：\n  npm run plaza -- <文件夹>        给一个装着场景包（.zip）的文件夹写清单和预览图\n  npm run plaza -- shots [场景]    给自带的场景重新拍预览图'); process.exit(1) }
if (what !== 'shots') { const list = build(path.resolve(what)); console.log(`${list.map((c) => `${c.zh} ${c.title}，${c.words.length} 个词，${c.shots.length} 张图`).join('\n')}\n清单写好了：${path.join(what, 'index.json')}`); process.exit(0) }

const ids = sceneIds(ROOT).filter((id) => !only || id === only); if (!ids.length) { console.log(`没有场景 ${only}`); process.exit(1) }
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && fs.existsSync(p)); if (!chrome) { console.log('没找到 Chrome，请设置环境变量 CHROME_PATH'); process.exit(1) }
const { createServer } = await import('vite'), cacheDir = path.join(ROOT, 'node_modules', `.vite-shot-${process.pid}`), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = await createServer({ root: ROOT, cacheDir, configFile: path.join(ROOT, 'vite.config.mjs'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } }); await server.listen()
const child = spawn(chrome, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' })
try {
  const f = path.join(dir, 'DevToolsActivePort'); for (let i = 0; i < 200 && !fs.existsSync(f); i++) await sleep(100)
  const port = fs.readFileSync(f, 'utf8').split('\n')[0], tab = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r })
  let n = 0; const wait = {}; ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait[m.id](m.result); delete wait[m.id] } }
  const send = (method, params = {}) => new Promise((r) => { wait[++n] = r; ws.send(JSON.stringify({ id: n, method, params })) }), run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
  await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  for (const id of ids) {
    await send('Page.navigate', { url: `http://127.0.0.1:${server.httpServer.address().port}/?shot=clean&scene=${id}` }); for (let i = 0; i < 150; i++) { await sleep(100); if (await run('!!window.__stage?.things?.length')) break } await sleep(1500)
    const list = await run(`(async()=>{const s=window.__stage,out=[],add=async f=>{const b=await s.snap(960,640,f);const u=new Uint8Array(await b.arrayBuffer());let t='';for(let i=0;i<u.length;i+=8192)t+=String.fromCharCode(...u.subarray(i,i+8192));out.push(btoa(t))};await add(()=>s.peek(1.12));if(s.def.rooms?.length)for(const r of s.def.rooms.slice(0,5))await add(()=>s.goRoom(r,false));else for(const t of [.35,-.35])await add(()=>s.peek(.62,t));return out})()`)
    const to = path.join(sceneDir(ROOT, id), 'shots'); fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true }); list.forEach((b, k) => fs.writeFileSync(path.join(to, `${k + 1}.jpg`), Buffer.from(b, 'base64'))); console.log(`${id}：${list.length} 张`)
  }
  ws.close()
} finally { child.kill(); await server.close(); await sleep(200); for (const d of [dir, cacheDir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }) }
process.exit(0)
