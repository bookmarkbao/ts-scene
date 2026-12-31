// npm run mouth：下载离线发音要用的模型。单独一个文件的原因见 models-cli.mjs。
import { ROOT } from './lib.mjs'
import { download } from './mouth.mjs'

await download(ROOT); console.log('离线发音的文件齐了')
