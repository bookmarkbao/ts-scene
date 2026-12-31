// 场景广场的后台：同一个服务上的人把自己的场景放上来，别人装到自己的浏览器里。
//   <data>/plaza/<编号>.zip 场景包 · <编号>.json 谁放的和介绍卡片 · <编号>/1.jpg 预览图
// 清单的格式和别处的仓库一样（server/schema.mjs 的 PLAZA），地址都相对清单，所以整个文件夹搬到任何网站也能用，见 scripts/plaza.mjs。
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, openPack, photo } from '../scripts/share.mjs'
import { body, json, Missing, own, write } from './common.mjs'
import { unzip } from './zip.mjs'

const LIMIT = { pack: 200_000_000, file: 60_000_000, mine: 60, all: 1000 }, ID = /^[a-z0-9-]{1,80}$/
export const index = (name, scenes) => ({ format: 'ts-scene-plaza', version: 1, name, scenes })
/** 读一个场景包，返回卡片和预览图。音色原声不能公开，带着就不收 */
export function cardOf(id, buf, at = 0) {
  const files = unzip(buf, LIMIT.file), names = [...files.keys()]; if (names.some((n) => /(^|\/)voice\.(wav|pt)$/i.test(n))) throw new Error('包里有音色的原声，不能放到广场。请用场景页的「分享这个场景」重新做一份')
  const o = openPack(names, (n) => files.get(n)?.() ?? null), v = createHash('sha1').update(buf).digest('hex').slice(0, 8), shots = o.shots.map((b, k) => [`${k + 1}.${photo(b)}`, b])
  return { card: { id, ...describe(o), shots: shots.map(([n]) => `${id}/${n}?v=${v}`), url: `${id}.zip`, bytes: buf.length, v, at }, shots }
}

export function createPlaza(data) {
  const dir = path.join(data, 'plaza'), file = (...p) => path.join(dir, ...p), all = new Map()
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.endsWith('.json')) try { const v = JSON.parse(fs.readFileSync(file(f), 'utf8')); if (fs.existsSync(file(`${v.card.id}.zip`))) all.set(v.card.id, v) } catch { console.error('[plaza] 读不出来，跳过', f) }
  const list = (account) => [...all.values()].map(({ owner, card }) => ({ ...card, ...(owner === account ? { mine: true } : {}) })).sort((a, b) => b.at - a.at)
  const drop = (id) => { all.delete(id); for (const f of [`${id}.json`, `${id}.zip`, id]) fs.rmSync(file(f), { recursive: true, force: true }) }
  /** 同一个人同名的场景算更新，装过的人会看到「更新」 */
  function put(buf, account) {
    const first = cardOf('x', buf).card, old = [...all.values()].find((x) => x.owner === account && x.card.title === first.title)
    if (!first.author || !(first.about.zh || first.about.en)) throw new Error('作者和介绍都要写'); if (!first.shots.length) throw new Error('至少放一张图'); if (!old && all.size >= LIMIT.all) throw new Error('广场放满了'); if (!old && [...all.values()].filter((x) => x.owner === account).length >= LIMIT.mine) throw new Error(`每人最多放 ${LIMIT.mine} 个，先拿下不要的`)
    const id = old?.card.id ?? `s-${randomBytes(5).toString('hex')}`, { card, shots } = cardOf(id, buf, Date.now())
    fs.rmSync(file(id), { recursive: true, force: true }); write(file(`${id}.zip`), buf); for (const [n, b] of shots) write(file(id, n), Buffer.from(b)); const v = { owner: account, card }; write(file(`${id}.json`), v); all.set(id, v); return { id, updated: !!old }
  }
  async function route(req, res, account) {
    const url = new URL(req.url, 'http://x'), rest = decodeURIComponent(url.pathname).replace(/^\/api\/plaza\/?/, '')
    if (req.method === 'GET') {
      if (!rest || rest === 'index.json') return json(res, index('', list(account)))
      const [, id, name] = /^([a-z0-9-]+)(?:\.zip|\/(\d\.(?:jpg|png|webp)))$/.exec(rest) ?? []; if (!all.has(id)) throw new Missing('这个场景已经拿下来了')
      const b = fs.readFileSync(name ? file(id, name) : file(`${id}.zip`)); return res.writeHead(200, { 'Content-Type': name ? { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[name.split('.')[1]] : 'application/zip', 'Content-Length': b.length, 'Cache-Control': name ? 'private, max-age=31536000, immutable' : 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(b)
    }
    if (!own(req)) return json(res, { error: '不允许' }, 403)
    if (req.method === 'POST' && !rest) return json(res, put(await body(req, LIMIT.pack), account))
    if (req.method === 'DELETE' && ID.test(rest)) { const x = all.get(rest); if (!x) throw new Missing('这个场景已经拿下来了'); if (x.owner !== account) return json(res, { error: '只能拿下自己放的' }, 403); drop(rest); return json(res, {}) }
    return json(res, { error: '没有这个接口' }, 404)
  }
  return { async handle(req, res, account) { try { await route(req, res, account) } catch (e) { if (!(e instanceof Missing)) console.error('[plaza]', req.method, e.message); if (res.headersSent) return res.destroy(); json(res, { error: e.code === 'ENOENT' ? '这个场景已经拿下来了' : e.message || '没有成功' }, e.status ?? 400) } } }
}
