// 开发时把配音、场景管理、模型中心、学习记录、场景广场和聊天的接口挂在 vite 上。配音数据放在 .data/（不进版本库），场景直接改 content/。
import path from 'node:path'
import { createChat } from '../server/chat.mjs'
import { createDiary } from '../server/diary.mjs'
import { createDub } from '../server/dub.mjs'
import { createModels } from '../server/models.mjs'
import { createPlaza } from '../server/plaza.mjs'
import { createScenes } from '../server/scenes.mjs'
import { sceneLines, voiceIds } from './pack.mjs'
import { createPacks } from './packs.mjs'

export const dubPlugin = (root) => ({
  name: 'ts-scene-dub',
  configureServer(server) {
    try { process.loadEnvFile(path.join(root, '.env')) } catch { /* 没写就只能用已经配好的 */ }
    let kept = null; const lines = () => { if (!kept || Date.now() - kept.at > 3000) kept = { at: Date.now(), v: sceneLines(root) }; return kept.v }
    const data = process.env.DATA_DIR ?? path.join(root, '.data'), dub = createDub(data, lines, { builtin: () => voiceIds(root) })
    const scenes = createScenes({ builtin: root, dub: () => dub }), models = createModels(data, { pack: createPacks(root).data }), diary = createDiary(data), plaza = createPlaza(data), chat = createChat(dub); server.httpServer?.on('close', dub.flush)
    // 音色可以从本机跑着的图舌Talk 读，没有它就用音色文件
    const talk = process.env.TS_TALK_URL ?? 'http://127.0.0.1:8790'
    server.middlewares.use(async (req, res, next) => {
      if (/^\/api\/dub(\/|\?|$)/.test(req.url)) return dub.handle(req, res, 'local')
      if (/^\/api\/scenes(\/|\?|$)/.test(req.url)) return scenes.handle(req, res, 'local')
      if (/^\/api\/models(\/|\?|$)/.test(req.url)) return models.handle(req, res, 'local')
      if (/^\/api\/plaza(\/|\?|$)/.test(req.url)) return plaza.handle(req, res, 'local')
      if (/^\/api\/chat(\?|$)/.test(req.url)) return chat.handle(req, res, 'local')
      if (/^\/api\/diary(\?|$)/.test(req.url)) return diary.handle(req, res, 'local')
      if (!req.url.startsWith('/__talk/') || req.method !== 'GET') return next()
      try { const r = await fetch(talk + req.url.slice('/__talk'.length), { signal: AbortSignal.timeout(30_000) }); res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? '' }).end(Buffer.from(await r.arrayBuffer())) } catch { res.writeHead(502).end() }
    })
  },
})
