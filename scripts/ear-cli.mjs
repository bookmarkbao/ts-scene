// npm run ear：下载语音识别要用的文件。单独一个文件的原因见 models-cli.mjs。
import { download } from './ear.mjs'
import { ROOT } from './lib.mjs'

await download(ROOT); console.log('语音识别的文件齐了')
