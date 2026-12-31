// 开发服务器的接口：页面里的弹窗、日志抽屉、场景编辑都走这里。打包后的页面没有这些接口。
import fs from 'node:fs'
import path from 'node:path'
import { addWords, adjustModel, editItem, importModel, load, revertObject, restoreItems } from './lib.mjs'
import { library, modelFile, searchModels } from './models.mjs'
import { alive, runner, RUNNERS, start, stop } from './runner.mjs'
import { OPTIONS, cancelTask, clients, connect, createTask, listTasks, prompt, wantLang } from './tasks.mjs'

const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
export function agentInfo(root) { const task = listTasks(root)[0] ?? null; return { task, running: !!task && task.state === 'waiting' && alive(task), prompt: task?.state === 'waiting' ? prompt(root, task) : '', clients: clients(root).slice(0, 6) } }
const OPS = {
  /** 弹窗的「复制给 Agent」：库里有的直接放好，剩下的建任务、给提示词 */
  start(root, a) {
    if (a.kind !== 'words') { createTask(root, a); return { result: null, ...agentInfo(root) } }
    const result = addWords(load(root), a.words ?? [], a.scene); if (!result.missing.length) return { result }
    createTask(root, { ...a, words: result.missing }); return { result, ...agentInfo(root) }
  },
  adjust: (root, a) => { adjustModel(load(root), a.scene, a.object, { turn: a.turn, scale: a.scale }); return {} },
  /** 从本地模型库里搜，或者直接换上 */
  models: (root, a) => ({ list: searchModels(root, line(a.q), 24), empty: !library(root).length }),
  useModel: (root, a) => { const m = modelFile(root, a.model); if (!m) throw new Error('模型库里没有这个'); return importModel(load(root), a.scene, fs.readFileSync(m.file), { object: a.object, credit: m.credit }) },
  revert: (root, a) => { revertObject(load(root), a.scene, a.object); return {} },
  /** 直接调起这台电脑上的 Claude Code 或 Codex，不用复制粘贴 */
  run: async (root, a) => { await start(root, a.id); return agentInfo(root) },
  /** 用这种语言打开场景，发现缺译文：建任务，这台电脑能直接调起 Agent 就马上开始 */
  lang: async (root, a, here) => { const t = wantLang(root, String(a.scene), String(a.lang)); if (t && here && await runner()) await start(root, t.id); return { made: !!t, ...agentInfo(root) } },
  cancel: (root, a) => { cancelTask(root, a.id); stop(root, a.id); return agentInfo(root) },
  item: (root, a) => ({ items: editItem(load(root), a.scene, { object: a.object, at: a.at }, a.what) }),
  restoreItems: (root, a) => { restoreItems(load(root), a.scene, a.items); return {} },
}
export const agentPlugin = (root) => ({
  name: 'ts-scene-dev',
  configureServer(server) {
    const reply = (res, code, v) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(v)) }
    // 只认本页面发来的请求，别的网站不能借浏览器改内容
    const own = (req) => { try { return !req.headers.origin || new URL(req.headers.origin).host === req.headers.host } catch { return false } }
    // 调起 Agent 只认这台电脑自己，同一个网络里的别人不行
    const local = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    server.middlewares.use('/api/agent', async (req, res) => { if (!own(req)) return reply(res, 403, { error: '不允许' }); const can = local(req) ? await runner() : ''; reply(res, 200, { ...agentInfo(root), canRun: can ? RUNNERS[can].label : '', connect: connect(root), options: Object.fromEntries(Object.entries(OPTIONS).map(([k, o]) => [k, o.label])), todo: load(root).todo }) })
    server.middlewares.use('/api/do', (req, res) => {
      if (req.method !== 'POST' || !own(req)) return reply(res, 403, { error: '不允许' })
      let body = ''; req.on('data', (c) => { body += c; if (body.length > 6e7) req.destroy() })
      req.on('end', async () => { try { const { op, ...a } = JSON.parse(body); if (!Object.hasOwn(OPS, op)) throw new Error(`没有 ${op}`); if (op === 'run' && !local(req)) throw new Error('只能在装着项目的那台电脑上开始'); reply(res, 200, await OPS[op](root, a, local(req))) } catch (e) { reply(res, 400, { error: e.message }) } })
    })
    // 导入模型：文件直接放在请求体里
    server.middlewares.use('/api/model', (req, res) => {
      if (req.method !== 'POST' || !own(req)) return reply(res, 403, { error: '不允许' }); const parts = []; let size = 0, over = false
      req.on('data', (c) => { size += c.length; if (size > 6e7) over = true; else parts.push(c) })
      req.on('end', () => { try { if (over) throw new Error('文件太大，最多 60 MB。手机上用的话，最好在 5 MB 以内'); const q = new URL(req.url, 'http://x').searchParams, g = (k) => q.get(k)?.slice(0, 200) || undefined; reply(res, 200, importModel(load(root), g('scene'), Buffer.concat(parts), { object: g('object'), word: g('word'), zh: g('zh'), ipa: g('ipa'), credit: g('credit') })) } catch (e) { reply(res, 400, { error: e.message }) } })
    })
    // Agent 在另一个进程里写 .agent/，这里盯着，有变化就推给页面
    let timer; const dir = path.join(root, '.agent') + path.sep
    server.watcher.add(path.join(root, '.agent'))
    server.watcher.on('all', (_, f) => { if (!path.resolve(root, f).startsWith(dir) || !f.endsWith('.json')) return; clearTimeout(timer); timer = setTimeout(() => server.ws.send('ts-scene:agent', agentInfo(root)), 60) })
  },
})
