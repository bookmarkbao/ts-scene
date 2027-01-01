// 学习记录的后台：说过、点过、答过的都在这里另存一份，换设备、清了浏览器都还在。每个账号各自的，只有文字，没有录音。
//   <数据目录>/diary/<账号>.jsonl   第一行是这本的编号，后面一行一条，只往后加
// 页面先记在自己那里，再把新的送来，并取走别的设备送来的，见 src/diary.ts。
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { json, line, own, parse, write } from './common.mjs'

const KINDS = ['say', 'miss', 'read', 'tap', 'word', 'find', 'task', 'lesson', 'chat', 'play'], BY = ['voice', 'type', 'try'], SEND = 1000
/** 只留认识的字段。看不懂的返回 null */
export function cleanEntry(e) {
  if (!/^[0-9a-z]{13,20}$/.test(e?.id ?? '') || !KINDS.includes(e.k) || !(e.at > 0 && e.at < 1e14)) return null
  const out = { id: e.id, at: Math.min(Math.round(e.at), Date.now() + 86_400_000), k: e.k }
  for (const [k, max] of [['en', 300], ['say', 300], ['w', 60], ['zh', 60], ['s', 60]]) { const v = typeof e[k] === 'string' && line(e[k], max); if (v) out[k] = v }
  if (e.ok === 0 || e.ok === 1) out.ok = e.ok; if (e.q === 1) out.q = 1; if (BY.includes(e.by)) out.by = e.by; return out
}

export function createDiary(dir, { limit = 60_000 } = {}) {
  const books = new Map(), fileOf = (account) => path.join(dir, 'diary', `${encodeURIComponent(account).replace(/\./g, '%2E').slice(0, 200)}.jsonl`)
  const save = (b) => write(b.file, [{ book: b.id }, ...b.rows].map((r) => JSON.stringify(r)).join('\n') + '\n')
  function open(account) {
    const file = fileOf(account); if (books.has(file)) return books.get(file)
    const b = { file, id: '', rows: [], ids: new Set(), last: 0, cleared: 0 }
    let text = ''; try { text = fs.readFileSync(file, 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw e }
    // 写到一半断电，最后一行可能是坏的，跳过
    for (const l of text.split('\n')) { if (!l) continue; let r; try { r = JSON.parse(l) } catch { continue } if (r.book) { b.id = r.book; continue } if (!(r.n > b.last)) continue; b.rows.push(r); b.ids.add(r.id); b.last = r.n; if (r.k === 'clear') b.cleared = r.at }
    if (!b.id || (text && !text.endsWith('\n'))) { b.id ||= randomUUID(); save(b) }
    books.set(file, b); return b
  }
  function add(b, entries) {
    const fresh = []; for (const x of (Array.isArray(entries) ? entries : []).slice(0, SEND)) { const e = cleanEntry(x); if (!e || b.ids.has(e.id) || e.at <= b.cleared) continue; b.ids.add(e.id); fresh.push({ n: ++b.last, ...e }) }
    if (!fresh.length) return; b.rows.push(...fresh)
    if (b.rows.length > limit) { b.rows = b.rows.slice(-Math.round(limit * 0.8)); b.ids = new Set(b.rows.map((r) => r.id)); save(b) } else fs.appendFileSync(b.file, fresh.map((r) => JSON.stringify(r) + '\n').join(''))
  }
  /** 全部清空。留一条「清过了」，别的设备看到就跟着清 */
  function clear(b, at) { b.cleared = Math.max(Date.now(), at > 0 && at < Date.now() + 86_400_000 ? at : 0, ...b.rows.slice(-1).map((r) => r.at)); const r = { n: ++b.last, id: `clear${b.last}`, at: b.cleared, k: 'clear' }; b.rows = [r]; b.ids = new Set(); save(b) }
  async function route(req, res, account) {
    if (!['POST', 'DELETE'].includes(req.method)) return json(res, { error: '没有这个接口' }, 404)
    if (!own(req)) return json(res, { error: '不允许' }, 403)
    const v = await parse(req, 1_500_000), b = open(account); if (req.method === 'DELETE') clear(b, v.at); else add(b, v.entries)
    const after = v.book === b.id && v.after > 0 ? v.after : 0, more = b.rows.filter((r) => r.n > after), part = more.slice(0, SEND)
    json(res, { book: b.id, entries: part, last: part.at(-1)?.n ?? b.last, more: more.length > part.length })
  }
  return { async handle(req, res, account) { try { await route(req, res, account) } catch (e) { console.error('[diary]', req.method, e.message); if (res.headersSent) return res.destroy(); json(res, { error: e.message || '没有成功' }, 400) } } }
}
