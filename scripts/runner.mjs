// 从后台直接调起这台电脑上的 Claude Code 或 Codex 做任务，不用复制粘贴。谁登录了用谁，都登录了先用 Claude Code。
// 只给它场景工具：没有命令行、不能联网、不能读写别的文件，也不带用户自己的其他 MCP。
import { execFile, execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { noteTask, prompt, readTask, TOOLS } from './tasks.mjs'

const find = (name) => [process.env[`${name.toUpperCase()}_PATH`], ...(process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, name)), `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, path.join(os.homedir(), '.local/bin', name)].find((f) => f && fs.existsSync(f))
const tools = Object.keys(TOOLS).filter((k) => !['scene_add_words', 'scene_model_import', 'scene_list'].includes(k)), mcp = (root) => path.join(root, 'scripts/mcp.mjs')
// Codex 用不到的本事都关掉
const OFF = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'browser_use', 'browser_use_external', 'computer_use', 'image_generation', 'skill_mcp_dependency_install']
export const RUNNERS = {
  claude: {
    label: 'Claude Code', login: ['auth', 'status'], ok: (s) => /"loggedIn":\s*true/.test(s),
    args: (root, text) => ['-p', text, '--tools', '', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { 'ts-scene': { command: process.execPath, args: [mcp(root)] } } }), '--allowedTools', tools.map((k) => `mcp__ts-scene__${k}`).join(','), '--output-format', 'text'],
  },
  codex: {
    label: 'Codex', login: ['login', 'status'], ok: (s) => /^Logged in/m.test(s),
    args: (root, text) => {
      const s = JSON.stringify, set = { approval_policy: s('never'), web_search: s('disabled'), 'mcp_servers.ts-scene.command': s(process.execPath), 'mcp_servers.ts-scene.args': s([mcp(root)]), 'mcp_servers.ts-scene.enabled_tools': s(tools), 'mcp_servers.ts-scene.default_tools_approval_mode': s('approve'), 'mcp_servers.ts-scene.tool_timeout_sec': 120 }
      return ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', ...OFF.flatMap((f) => ['--disable', f]), ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${v}`]), text]
    },
  },
}
let known = { at: 0, id: '' }, asking = null
/** 现在能用哪个，没有就是空的。问一次记一分钟 */
export function runner() {
  if (Date.now() - known.at < 60_000) return Promise.resolve(known.id)
  return asking ??= (async () => {
    const ok = await Promise.all(Object.entries(RUNNERS).map(([id, r]) => { const f = find(id); return f ? new Promise((done) => execFile(f, r.login, { timeout: 8000 }, (_, a, b) => done(r.ok(`${a}\n${b}`) ? id : ''))) : '' }))
    known = { at: Date.now(), id: ok.find(Boolean) ?? '' }; asking = null; return known.id
  })()
}
const running = new Map()
/** 开发服务器重启过的话，上次调起的还在跑，靠进程号找 */
export const alive = (t) => { if (running.has(t.id)) return true; if (!t.run?.pid || t.run.ended) return false; try { return execFileSync('ps', ['-p', String(t.run.pid), '-o', 'command='], { encoding: 'utf8' }).includes(t.id) } catch { return false } }
const why = (s) => /usage limit|rate limit|quota/i.test(s) ? `用量到上限了，${/(?:try again|resets?) (?:at )?(\d{1,2}(?::\d\d)? ?[ap]m)/i.exec(s)?.[1] ?? '过一会儿'} 再接着做` : /not logged in|please run .*login|401|unauthorized/i.test(s) ? '没有登录，在终端里登录一次再接着做' : s.split('\n').map((l) => l.trim()).filter(Boolean).slice(-2).join(' ').slice(-200)
export async function start(root, id) {
  const t = readTask(root, id); if (!t || t.state !== 'waiting') throw new Error('这个任务已经结束了'); if (alive(t)) throw new Error('已经在做了')
  const by = await runner(); if (!by) throw new Error('这台电脑上的 Claude Code 和 Codex 都没登录，先在终端里登录一个')
  const { label, args } = RUNNERS[by], cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-agent-'))
  const child = spawn(find(by), args(root, prompt(root, t, true)), { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }), said = ['', '']; running.set(id, child)
  ;[child.stdout, child.stderr].forEach((s, i) => s.on('data', (b) => { said[i] = (said[i] + b).slice(-2000) }))
  noteTask(root, id, 'info', `${label} 开始了`, { pid: child.pid, by: label })
  const end = (text) => { fs.rmSync(cwd, { recursive: true, force: true }); if (running.get(id) !== child) return; running.delete(id); if (readTask(root, id)?.state === 'waiting') { known.at = 0; const w = why(text); noteTask(root, id, 'warn', `${label} 停下了${w ? `：${w}` : ''}`, { pid: child.pid, by: label, ended: true }) } }
  child.on('error', (e) => end(e.message)); child.on('close', (code) => end(code ? said[1] || said[0] : said[0]))
}
export function stop(root, id) { const t = readTask(root, id); if (!t || !alive(t)) return; const pid = running.get(id)?.pid ?? t.run.pid; running.delete(id); try { process.kill(-pid) } catch { /* 已经停了 */ } }
