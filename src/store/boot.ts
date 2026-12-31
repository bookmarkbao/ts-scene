// 先定语言，再载入页面
import { startLang } from '../lang'

void startLang().then(() => import('./main'))
