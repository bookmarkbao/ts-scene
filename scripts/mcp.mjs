// 给 Agent 用的入口。两种用法：
//   node scripts/mcp.mjs                          MCP 服务（stdio），由 Claude Code / Codex / Cursor… 启动
//   node scripts/mcp.mjs call 工具名 'JSON'       命令行，参数也可以写成 @文件.json
import fs from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ROOT } from './lib.mjs'
import { TOOLS, callTool, seenClient } from './tasks.mjs'

const [mode, name, raw] = process.argv.slice(2)
if (mode === 'call') {
  try {
    const args = raw ? JSON.parse(raw.startsWith('@') ? fs.readFileSync(raw.slice(1), 'utf8') : raw) : {}
    seenClient(ROOT, '命令行'); const r = await callTool({ root: ROOT, client: '命令行' }, name, args); console.log(r.text); for (const f of [r.image, ...(r.images ?? [])].filter(Boolean)) console.log(`图片：${f}`)
  } catch (e) { console.error(e.message); process.exit(1) }
} else {
  const server = new McpServer({ name: 'ts-scene', version: '0.1.0' }, { instructions: '图舌场景（ts-scene）：把英语单词做成 3D 场景里的物件。用户给了任务 id（t-…）就先调 scene_task_read，照步骤做；用户只说想学某些单词，就调 scene_add_words；要补译文或加一种语言，用 scene_lang_read 和 scene_lang_save。用户在页面旁边的日志里看进度，所以每个单词开始前用 scene_say 说一句。' })
  let client = 'Agent'; server.server.oninitialized = () => { client = server.server.getClientVersion()?.name?.slice(0, 40) || 'Agent'; seenClient(ROOT, client) }
  for (const [id, t] of Object.entries(TOOLS)) server.registerTool(id, { description: t.description, inputSchema: t.input }, async (args) => {
    try { const r = await callTool({ root: ROOT, client }, id, args); return { content: [{ type: 'text', text: r.text }, ...[r.image, ...(r.images ?? [])].filter(Boolean).map((f) => ({ type: 'image', data: fs.readFileSync(f).toString('base64'), mimeType: /\.jpg$/.test(f) ? 'image/jpeg' : 'image/png' }))] } } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true } }
  })
  await server.connect(new StdioServerTransport())
}
