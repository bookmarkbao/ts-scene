// npm run deploy：把现在的代码部署出去，在 main 上直接跑就行，不用换分支。
// 每个人部署的地方不一样，所以部署用的配置和脚本放在自己本地的一个分支里（不推上来），这里只管把两边合起来：
// 在临时目录里打开部署分支 → 合并现在的代码（没提交的改动也带上）→ 运行那个分支自己的 scripts/deploy.mjs → 把新版本号记进部署分支。
// 你的工作目录和正在用的分支不会动；没部署成功，部署分支也不变。
// 部署分支里的 package.json 不要另写 deploy 命令，不然每次合并都会冲突。装上了就把新版本号写进 package.json，没装上就别改。
// 第一次用：git config deploy.branch <部署分支的名字>。后面的参数原样传过去，例如 npm run deploy -- minor、npm run deploy -- --dry-run
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.join(import.meta.dirname, '..'), args = process.argv.slice(2)
const git = (cwd, a, o = {}) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'], ...o }).trim()
const attempt = (f) => { try { return f() } catch { return '' } }
const say = (s) => console.log(`\n\x1b[1m▶ ${s}\x1b[0m`)
const version = (d) => JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version

function deploy() {
  const branch = attempt(() => git(ROOT, ['config', '--get', 'deploy.branch'])); if (!branch) throw new Error('还没有设置部署分支。把你的部署配置放进一个本地分支，再运行 git config deploy.branch <分支名>')
  const ref = `refs/heads/${branch}`, start = attempt(() => git(ROOT, ['rev-parse', '--verify', '-q', ref])); if (!start) throw new Error(`没有本地分支「${branch}」`)
  if (attempt(() => git(ROOT, ['symbolic-ref', '-q', 'HEAD'])) === ref) { process.exitCode = spawnSync(process.execPath, ['scripts/deploy.mjs', ...args], { cwd: ROOT, stdio: 'inherit' }).status ?? 1; return }
  if (git(ROOT, ['worktree', 'list', '--porcelain']).split('\n').includes(`branch ${ref}`)) throw new Error(`「${branch}」正在别处打开着，请到那个目录里运行 npm run deploy`)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-scene-deploy-')), dir = path.join(home, 'app'), links = []
  try {
    say(`把现在的代码合进「${branch}」`); git(ROOT, ['worktree', 'add', '--detach', dir, start])
    try { git(dir, ['merge', '--no-edit', '-m', `合并 ${git(ROOT, ['rev-parse', '--abbrev-ref', 'HEAD'])}`, git(ROOT, ['rev-parse', 'HEAD'])]) }
    catch (e) { const files = attempt(() => git(dir, ['diff', '--name-only', '--diff-filter=U'])); throw new Error(files ? `和「${branch}」有冲突，先合并好再部署：\n${files}` : `合并不了：${e.stderr || e.message}`) }
    const merged = git(dir, ['rev-parse', 'HEAD'])
    // 没提交的改动另外记一份，只用来打包，不留在部署分支里：以后改了再提交，才不会自己和自己冲突
    const env = { ...process.env, GIT_INDEX_FILE: path.join(home, 'index') }; git(ROOT, ['read-tree', 'HEAD'], { env }); git(ROOT, ['add', '-A'], { env })
    const patch = execFileSync('git', ['diff', '--cached', '--binary', 'HEAD'], { cwd: ROOT, env, maxBuffer: 1 << 30 })
    if (patch.length) {
      const names = git(ROOT, ['diff', '--cached', '--name-only', 'HEAD'], { env }).split('\n')
      try { git(dir, ['apply', '--3way', '--whitespace=nowarn'], { input: patch }) } catch (e) { throw new Error(`没提交的改动和「${branch}」有冲突，先提交并合并好再部署：\n${e.stderr}`) }
      git(dir, ['commit', '-q', '--no-verify', '-m', '还没提交的改动']); console.log(`有 ${names.length} 个文件还没提交，这次也会部署上去：\n  ${names.slice(0, 12).join('\n  ')}${names.length > 12 ? '\n  …' : ''}`)
    }
    const before = version(dir), pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')), have = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).every((n) => fs.existsSync(path.join(ROOT, 'node_modules', n)))
    for (const n of ['.models', ...(have ? ['node_modules'] : [])]) if (fs.existsSync(path.join(ROOT, n))) { fs.symlinkSync(path.join(ROOT, n), path.join(dir, n)); links.push(path.join(dir, n)) }
    if (!have) { say('装上部署分支要的依赖'); if (spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' }).status) throw new Error('依赖没有装上') }
    if (!fs.existsSync(path.join(dir, 'scripts/deploy.mjs'))) throw new Error(`「${branch}」里没有 scripts/deploy.mjs`)
    const run = spawnSync(process.execPath, ['scripts/deploy.mjs', ...args], { cwd: dir, stdio: 'inherit' }), now = version(dir)
    // 版本号变了就是装上了，就算最后没等到它跑起来也要记下来
    if (now !== before) {
      const made = path.join(dir, 'artifacts'); if (fs.existsSync(made)) fs.cpSync(made, path.join(ROOT, 'artifacts'), { recursive: true })
      git(dir, ['commit', '-qam', `部署 ${now}`]); const done = git(dir, ['rev-parse', 'HEAD'])
      if (patch.length) { git(dir, ['reset', '-q', '--hard', merged]); git(dir, ['cherry-pick', done]) }
      git(ROOT, ['update-ref', ref, git(dir, ['rev-parse', 'HEAD']), start]); console.log(`${now} 已记进「${branch}」。${patch.length ? '刚才那些没提交的改动还在你的目录里，记得提交。' : ''}`)
    }
    if (run.status !== 0) process.exitCode = run.status || 1
  } finally {
    // 先去掉快捷方式，免得删临时目录时碰到真的文件
    for (const l of links) fs.rmSync(l, { force: true }); attempt(() => git(ROOT, ['worktree', 'remove', '--force', dir])); fs.rmSync(home, { recursive: true, force: true }); attempt(() => git(ROOT, ['worktree', 'prune']))
  }
}
// 按 Ctrl+C 时由部署脚本自己停下，这边接着收拾
process.on('SIGINT', () => {})
try { deploy() } catch (e) { console.error(`\n❌ ${e.stderr || e.message}`); process.exitCode = 1 }
