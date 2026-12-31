// npm run models：下载并重建模型库；加 redraw 重拍全部缩略图；search <英文> 搜索。
// 单独一个文件：vite.config 会引用 models.mjs，入口写在那里会被重复执行。
import { ROOT } from './lib.mjs'
import { build, searchModels } from './models.mjs'
import { thumbs } from './thumbs.mjs'

const [cmd, ...rest] = process.argv.slice(2)
if (cmd === 'search') { const l = searchModels(ROOT, rest.join(' ')); console.log(l.length ? l.map((m) => `${m.id}（${m.triangles} 面，${m.pack}）`).join('\n') : '没有找到') } else { const l = await build(); console.log(`模型库共 ${l.length} 个`); await thumbs(l, cmd === 'redraw') }
process.exit()
