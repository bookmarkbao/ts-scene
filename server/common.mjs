// 配音和场景两套接口共用的：写文件、读请求。
import fs from 'node:fs'
import path from 'node:path'

export class Missing extends Error { status = 404 }
/** 先写临时文件再改名，断电也不会留下半个文件 */
export const write = (f, v, open = false) => { fs.mkdirSync(path.dirname(f), { recursive: true, mode: open ? 0o755 : 0o700 }); fs.writeFileSync(`${f}.tmp`, typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v), { mode: open ? 0o644 : 0o600 }); fs.renameSync(`${f}.tmp`, f) }
export const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
/** 能当文件名的 */
export const safe = (s, max = 60, none = '配音') => s.normalize('NFC').replace(/[\\/:*?"<>|%#\0]/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, max).trim() || none

export const json = (res, v, code = 200) => { const b = Buffer.from(JSON.stringify(v)); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }).end(b) }
export async function body(req, limit = 200_000) { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > limit) throw new Error('文件太大了'); parts.push(c) } return Buffer.concat(parts) }
export const parse = async (req, limit) => { try { return JSON.parse((await body(req, limit)).toString('utf8') || '{}') } catch (e) { throw e instanceof SyntaxError ? new Error('请求无效') : e } }
/** 只认本页面发来的修改，别的网站不能借浏览器改 */
export const own = (req) => { try { return !!req.headers.origin && new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] ?? req.headers.host) } catch { return false } }
export const sendZip = (res, name, data) => res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': data.length, 'Content-Disposition': `attachment; filename="pack.zip"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store' }).end(data)
