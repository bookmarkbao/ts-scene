// 配音。一套配音是一个文件夹：一个名字、一个音色、用它念出来的所有句子。全家共用，每个账号自己选用哪一套。
//   <数据目录>/dub/sets/<编号>/  set.json 名字和音色 · index.json 哪些句子配好了 · audio/<句子>.mp3
//                                clip.wav 音色的原声 · voice.pt 用原声做的音色数据，丢了会重做 · avatar.jpg · queue.json 还没配完的
//   <数据目录>/dub/using.json    账号 → 用哪一套，system 是系统朗读
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { join } from './bin.mjs'
import { body, json, line, Missing, own, parse, safe, sendAudio, sendZip, write } from './common.mjs'
import { platform } from './platform.mjs'
import { clone, Offline, speak, status } from './speech.mjs'
import { keyOf, spoken } from './text.mjs'
import { unzip, zip } from './zip.mjs'

export const KINDS = { word: '单词', example: '例句', task: '任务', find: '听音找物', action: '动作', lesson: '小课堂', talk: '说英语', play: '玩一玩', other: '现配的' }
const LIMIT = { text: 300, sets: 50, pack: 300_000_000, voice: 12_000_000 }, WORKERS = 2, FOLDER = '配音包'
const read = (f, none) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { if (e.code !== 'ENOENT') console.error('[dub]', f, e); return none } }
const base64 = (v) => typeof v === 'string' && v ? Buffer.from(v, 'base64') : null
const isJpg = (b) => b && b.length > 100 && b.length < 2_000_000 && b.readUIntBE(0, 3) === 0xffd8ff
const isWav = (b) => b && b.length > 1000 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE'

/** lines：返回要配音的全部句子；builtin：自带的配音有哪几套（编号），声音由页面直接取，这里只记谁选了它；synth 测试时换掉 */
export function createDub(dir, lines, { builtin = () => [], synth = { speak, clone, status }, save = platform.save } = {}) {
  const root = path.join(dir, 'dub'), folder = path.join(root, 'sets'), sets = new Map(), inflight = new Map()
  const file = (id, ...f) => path.join(folder, id, ...f), all = () => new Map(lines().lines.map((l) => [l.key, l]))
  if (fs.existsSync(folder)) for (const id of fs.readdirSync(folder)) {
    const info = /^[a-z0-9]{8,}$/.test(id) && read(file(id, 'set.json')); if (!info) continue
    sets.set(id, { ...info, id, index: read(file(id, 'index.json'), {}), queue: new Map(read(file(id, 'queue.json'), [])), failed: {}, error: '' })
  }
  const get = (id) => { const s = sets.get(id); if (!s) throw new Missing('这套配音不在了'); return s }
  const saveInfo = ({ id, name, voice, rev, at }) => write(file(id, 'set.json'), { name, voice, rev, at })
  // 一句一句配的时候，清单攒两秒写一次
  const dirty = new Set(); let timer = null
  const flush = () => { clearTimeout(timer); timer = null; for (const s of dirty) if (sets.get(s.id) === s) { write(file(s.id, 'index.json'), s.index); if (s.queue.size) write(file(s.id, 'queue.json'), [...s.queue]); else fs.rmSync(file(s.id, 'queue.json'), { force: true }) } dirty.clear() }
  const touch = (s) => { dirty.add(s); timer ??= setTimeout(flush, 2000) }

  const current = (s, key) => s.index[key]?.rev === s.rev
  function summary(s, keys = [...all().keys()]) {
    const done = keys.filter((k) => current(s, k)).length
    return { id: s.id, name: s.name, voice: s.voice, at: s.at, rev: s.rev, avatar: fs.existsSync(file(s.id, 'avatar.jpg')), done, old: keys.filter((k) => s.index[k] && !current(s, k)).length, total: keys.length, failed: Object.keys(s.failed).length, left: s.queue.size, error: s.error }
  }
  const order = () => [...sets.values()].sort((a, b) => a.at - b.at)

  function readVoice(v, needed = true) {
    const clip = base64(v?.clip), avatar = base64(v?.avatar)
    if (!isWav(clip)) { if (needed) throw new Error('这个音色没有带原声，用不了，请换一个'); return null }
    return { voice: { name: line(v.name, 40), zh: line(v.zh, 40), tagline: line(v.tagline, 80), category: line(v.category, 16) }, clip, avatar: isJpg(avatar) ? avatar : null }
  }
  function putVoice(id, { clip, avatar }) {
    write(file(id, 'clip.wav'), clip); fs.rmSync(file(id, 'voice.pt'), { force: true })
    if (avatar) write(file(id, 'avatar.jpg'), avatar); else fs.rmSync(file(id, 'avatar.jpg'), { force: true })
  }
  const freeName = (name, own) => { const used = new Set([...sets.values()].filter((s) => s.id !== own).map((s) => s.name)); let n = name; for (let k = 2; used.has(n); k++) n = `${name} ${k}`; return n }
  function create(name, sound, index = {}) {
    if (sets.size >= LIMIT.sets) throw new Error(`最多 ${LIMIT.sets} 套配音，先删掉不用的`)
    const id = randomBytes(6).toString('hex'), s = { id, name: freeName(line(name, 30) || sound.voice.zh || sound.voice.name || '新配音'), voice: sound.voice, rev: 1, at: Date.now(), index, queue: new Map(), failed: {}, error: '' }
    try { putVoice(id, sound); saveInfo(s) } catch (e) { fs.rmSync(file(id), { recursive: true, force: true }); throw e }
    sets.set(id, s); return s
  }
  const voiceData = (s) => {
    const f = file(s.id, 'voice.pt'); if (fs.existsSync(f)) return fs.promises.readFile(f)
    const rev = s.rev, k = `${s.id}/voice/${rev}`
    if (!inflight.has(k)) inflight.set(k, synth.clone(fs.readFileSync(file(s.id, 'clip.wav'))).then((d) => { if (sets.get(s.id) === s && s.rev === rev) write(f, d); return d }).finally(() => inflight.delete(k)))
    return inflight.get(k)
  }
  /** 念一句并存下来。同一句正在做就等它 */
  function make(s, text) {
    const key = keyOf(text), rev = s.rev, k = `${s.id}/${key}/${rev}`
    if (!inflight.has(k)) inflight.set(k, (async () => {
      const { mp3, sec } = await synth.speak(spoken(text), await voiceData(s))
      // 配的时候删掉了，或者换了音色，就不要了
      if (sets.get(s.id) !== s || s.rev !== rev) return
      write(file(s.id, 'audio', `${key}.mp3`), mp3); s.index[key] = { t: text, sec, rev, at: Date.now() }; delete s.failed[key]; touch(s)
    })().finally(() => inflight.delete(k)))
    return inflight.get(k)
  }

  /* ---------- 队列：一次两句，几套一起配时一套一套来 ---------- */
  let working = 0
  const busy = new Set()
  function pump() {
    while (working < WORKERS) {
      const s = order().find((x) => !x.error && [...x.queue.keys()].some((k) => !busy.has(`${x.id}/${k}`))); if (!s) return
      const key = [...s.queue.keys()].find((k) => !busy.has(`${s.id}/${k}`)), text = s.queue.get(key), mark = `${s.id}/${key}`
      working++; busy.add(mark)
      make(s, text).then(() => { s.queue.delete(key); touch(s) }, (e) => {
        if (e instanceof Offline) { s.error = e.message; return }
        console.error('[dub]', s.name, text, e.message); s.failed[key] = e.message; s.queue.delete(key); touch(s)
      }).finally(() => { working--; busy.delete(mark); pump() })
    }
  }
  function enqueue(s, keys, again) {
    const known = all(), wanted = keys ? [...new Set(keys)] : [...known.keys()]
    for (const key of wanted) { const text = known.get(key)?.en ?? s.index[key]?.t; if (text && (again || !current(s, key))) { s.queue.set(key, text); delete s.failed[key] } }
    s.error = ''; touch(s); pump()
  }

  /* ---------- 导入导出 ---------- */
  /** 一套配音的全部文件；only：只要这些句子 */
  function bundle(s, top, only) {
    const known = all(), files = [], list = [], used = new Set()
    for (const [key, { t, sec, rev }] of Object.entries(s.index)) {
      const f = file(s.id, 'audio', `${key}.mp3`); if ((only && !only.has(key)) || !fs.existsSync(f)) continue
      const l = known.get(key), kind = l?.kind ?? 'other', base = `${KINDS[kind]}/${safe(t)}`; let name = `${base}.mp3`; for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base} ${k}.mp3`
      used.add(name.toLowerCase()); files.push([`${top}/${name}`, fs.readFileSync(f)]); list.push({ text: t, zh: l?.zh, kind, file: name, seconds: sec, ...(rev === s.rev ? {} : { old: true }) })
    }
    const clip = file(s.id, 'clip.wav'), avatar = file(s.id, 'avatar.jpg')
    const info = { format: 'ts-scene-dub', version: 1, name: s.name, voice: s.voice, lines: list }
    return { count: list.length, files: [[`${top}/dub.json`, Buffer.from(JSON.stringify(info, null, 1))], [`${top}/voice.wav`, fs.readFileSync(clip)], ...(fs.existsSync(avatar) ? [[`${top}/avatar.jpg`, fs.readFileSync(avatar)]] : []), ...files] }
  }
  function pack(s) { const top = safe(s.name), { files, count } = bundle(s, top); return { name: `${top}.zip`, count, data: zip(files) } }
  function unpack(buf) {
    const files = unzip(buf), at = [...files.keys()].find((n) => /(^|\/)dub\.json$/.test(n) && !n.startsWith('__MACOSX')); if (!at) throw new Error('这不是图舌场景的配音包')
    if ([...files.keys()].some((n) => /(^|\/)pack\.json$/.test(n) && !n.startsWith('__MACOSX'))) throw new Error('这是场景包，请回到场景里，在「管理场景」导入')
    return unfold(files, at.slice(0, -'dub.json'.length)).set
  }
  /** 读进来。merge：已经有同一个音色的，就只补上缺的句子，不再多建一套 */
  function unfold(files, base, merge = false) {
    const take = (n) => files.get((base + n).normalize('NFC'))?.() ?? null
    let info; try { info = JSON.parse(take('dub.json').toString('utf8')) } catch { throw new Error('配音包里的清单读不出来') }
    if (info.format !== 'ts-scene-dub' || !Array.isArray(info.lines)) throw new Error('这不是图舌场景的配音包')
    if (info.version !== 1) throw new Error('这个配音包是新版本导出的，请先更新图舌场景')
    const clip = take('voice.wav'), avatar = take('avatar.jpg'); if (!isWav(clip)) throw new Error('配音包里没有音色的原声')
    const had = merge ? order().find((s) => fs.readFileSync(file(s.id, 'clip.wav')).equals(clip)) : null
    const s = had ?? create(info.name, { voice: { name: line(info.voice?.name, 40), zh: line(info.voice?.zh, 40), tagline: line(info.voice?.tagline, 80), category: line(info.voice?.category, 16) }, clip, avatar: isJpg(avatar) ? avatar : null }); let added = 0
    try {
      for (const l of info.lines.slice(0, 20_000)) {
        const text = line(l?.text, LIMIT.text), key = keyOf(text); if (!text || typeof l.file !== 'string' || (had && s.index[key])) continue
        const mp3 = take(l.file); if (!mp3 || mp3.length < 200) continue
        write(file(s.id, 'audio', `${key}.mp3`), Buffer.from(mp3)); s.index[key] = { t: text, sec: Number(l.seconds) || 0, rev: l.old ? 0 : s.rev, at: Date.now() }; added++
      }
      write(file(s.id, 'index.json'), s.index)
    } catch (e) { if (!had) drop(s.id); throw e }
    return { set: s, added }
  }
  /* ---------- 下载到设备：整套声音一个文件，不带原声 ---------- */
  const heard = (s) => Object.entries(s.index).map(([key, v]) => ({ key, at: v.at, f: file(s.id, 'audio', `${key}.mp3`) })).map((x) => ({ ...x, bytes: fs.statSync(x.f, { throwIfNoEntry: false })?.size ?? 0 })).filter((x) => x.bytes)
  function offer(s, list = heard(s)) { return { id: s.id, name: s.name, voice: s.voice.zh || s.voice.name, avatar: fs.existsSync(file(s.id, 'avatar.jpg')), rev: s.rev, count: list.length, bytes: list.reduce((n, x) => n + x.bytes, 0), v: [s.rev, list.length, Math.max(0, ...list.map((x) => x.at)).toString(36)].join('-') } }
  function device(s) { const list = heard(s); return join({ kind: 'voice', ...offer(s, list) }, list.map((x) => [x.key, fs.readFileSync(x.f)])) }
  function drop(id) { sets.delete(id); fs.rmSync(file(id), { recursive: true, force: true }) }
  function saveToDrive(s, account) { if (!save) throw new Error('这里没有网盘，请下载到这台设备'); const p = pack(s); return { ...save({ account, folder: FOLDER, name: p.name, data: p.data }), count: p.count } }

  /* ---------- 用哪一套 ---------- */
  const using = read(path.join(root, 'using.json'), {})
  /** 没选过就用最早建的那套，配过至少一句的；一套都没有就用自带的 */
  const usingOf = (account) => { const v = using[account]; return v === 'system' || sets.has(v) || builtin().includes(v) ? v : order().find((s) => Object.keys(s.index).length)?.id ?? builtin()[0] ?? 'system' }

  /* ---------- 接口 ---------- */
  async function route(req, res, account) {
    const url = new URL(req.url, 'http://x'), [, , , what = '', id = '', sub = ''] = url.pathname.split('/').map(decodeURIComponent), name = `${req.method} ${[what, sub].filter(Boolean).join('/')}`
    if (req.method !== 'GET' && !own(req)) return json(res, { error: '不允许' }, 403)
    switch (name) {
      case 'GET ': { const keys = [...all().keys()]; return json(res, { sets: order().map((s) => summary(s, keys)), using: usingOf(account), speech: await synth.status() }) }
      case 'GET using': return json(res, { using: usingOf(account), sets: order().map((s) => ({ id: s.id, name: s.name, voice: s.voice.zh || s.voice.name, avatar: fs.existsSync(file(s.id, 'avatar.jpg')), rev: s.rev })) })
      case 'GET device': return json(res, { sets: order().map((s) => offer(s)).filter((s) => s.count) })
      case 'GET sets/device': { const b = device(get(id)); return res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'no-store' }).end(b) }
      case 'POST using': { const { id: want } = await parse(req); if (want !== 'system' && !builtin().includes(want)) get(want); using[account] = want; write(path.join(root, 'using.json'), using); return json(res, { using: want }) }
      case 'POST sets': { const v = await parse(req, LIMIT.voice); return json(res, summary(create(v.name, readVoice(v.voice)))) }
      case 'PUT sets': {
        const s = get(id), v = await parse(req, LIMIT.voice), sound = v.voice && readVoice(v.voice)
        if (v.name !== undefined) { const n = line(v.name, 30); if (!n) throw new Error('名字不能空着'); s.name = freeName(n, id) }
        if (sound) { s.voice = sound.voice; s.rev++; s.queue.clear(); s.failed = {}; s.error = ''; putVoice(id, sound); touch(s) }
        saveInfo(s); return json(res, summary(s))
      }
      case 'DELETE sets': get(id); drop(id); return json(res, {})
      case 'GET sets/lines': { const s = get(id), since = Number(url.searchParams.get('since')) || 0; return json(res, { set: summary(s), have: Object.fromEntries(Object.entries(s.index).filter(([, v]) => v.at >= since).map(([k, v]) => [k, [v.sec, v.rev === s.rev ? 1 : 0, v.at]])), failed: s.failed, queue: !since || s.queue.size <= 200 || url.searchParams.has('queue') ? [...s.queue.keys()] : null }) }
      case 'GET sets/avatar': { const f = file(get(id).id, 'avatar.jpg'); if (!fs.existsSync(f)) throw new Missing('没有头像'); const d = fs.readFileSync(f); return res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': d.length, 'Cache-Control': 'private, max-age=86400' }).end(d) }
      case 'GET sets/voice': { const d = fs.readFileSync(file(get(id).id, 'clip.wav')); return res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': d.length, 'Cache-Control': 'private, max-age=86400' }).end(d) }
      case 'GET sets/say': {
        const s = get(id), text = line(url.searchParams.get('t'), LIMIT.text), key = keyOf(text); if (!text) throw new Error('没有要念的句子')
        const f = file(id, 'audio', `${key}.mp3`)
        // 没配过的（算式、钟点这些列不全的，或者新加的单词）现配，配完留着。旧音色的先用着
        if (!s.index[key] || !fs.existsSync(f)) await make(s, text)
        return sendAudio(req, res, fs.readFileSync(f), s.index[key]?.at)
      }
      case 'POST sets/queue': { const s = get(id), v = await parse(req, 2_000_000); enqueue(s, Array.isArray(v.keys) ? v.keys.map(String) : null, !!v.again); return json(res, summary(s)) }
      case 'DELETE sets/queue': { const s = get(id); s.queue.clear(); s.error = ''; touch(s); return json(res, summary(s)) }
      case 'GET sets/export': { const p = pack(get(id)); return sendZip(res, p.name, p.data) }
      case 'POST sets/save': return json(res, saveToDrive(get(id), account))
      case 'POST import': return json(res, summary(unpack(await body(req, LIMIT.pack))))
      default: return json(res, { error: '没有这个接口' }, 404)
    }
  }
  // 上次没配完的接着配
  pump()
  return {
    async handle(req, res, account) {
      try { await route(req, res, account) } catch (e) {
        if (!(e instanceof Missing) && !(e instanceof Offline)) console.error('[dub]', req.method, req.url.slice(0, 120), e.message)
        if (res.headersSent) return res.destroy()
        json(res, { error: e.message || '没有成功' }, e.status ?? (e instanceof Offline ? 503 : 400))
      }
    },
    flush, saveToDrive, get, summary, unfold,
    /** 这个账号正在用的那套；用系统朗读时没有 */
    chosen: (account) => sets.get(usingOf(account)) ?? null,
    bundle,
    /** 聊天时谁来说：指定的那套，不然是正在用的。念完不存 */
    partner({ account, voice }) {
      const s = sets.get(voice) ?? sets.get(usingOf(account)); if (!s) return null
      return { name: [s.voice.name, s.voice.zh].find((n) => /^[A-Za-z][A-Za-z .'-]*$/.test(n ?? '')) ?? '', about: s.voice.tagline ?? '', say: async (text, signal) => (await synth.speak(spoken(text), await voiceData(s), 2, signal)).mp3 }
    },
    voices: () => order().map((s) => ({ id: s.id, name: s.name, avatar: fs.existsSync(file(s.id, 'avatar.jpg')) })),
    have: (s, keys) => keys.filter((k) => s.index[k]).length,
    idle: async () => { while (working) await new Promise((r) => setTimeout(r, 5)) },
  }
}
