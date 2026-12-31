import { defineConfig } from 'vite'
import { agentPlugin } from './scripts/dev-api.mjs'
import { dubPlugin } from './scripts/dub-dev.mjs'
import { ROOT } from './scripts/lib.mjs'
import { scenesPlugin } from './scripts/pack.mjs'

// 部分安卓手机的 WebView 停在 Chrome 99。Safari 也要写上：只写 Chrome 的话，three 里的 static {} 会原样留下，iPadOS 16.4 以前整页打不开
// --mode static 是放到 GitHub Pages 的在线体验版：没有后台，只打包学习的页面和模型中心
export default defineConfig(({ mode }) => ({ base: './', optimizeDeps: { entries: ['index.html', 'store.html', 'plaza.html', 'dub.html', 'admin.html', 'src/thumbs.ts'] }, // 不写的话会去扫 .models 里别人的网页
  plugins: [scenesPlugin(ROOT), agentPlugin(ROOT), dubPlugin(ROOT)], build: { target: ['chrome89', 'safari15'], chunkSizeWarningLimit: 1600, rolldownOptions: { input: mode === 'static' ? ['index.html', 'store.html', 'plaza.html'] : ['index.html', 'store.html', 'plaza.html', 'dub.html', 'admin.html'] } }, server: { host: true, port: 5180, watch: { ignored: ['**/shots/**', '**/.data/**', '**/.models/**', '**/.agent/history/**', '**/.agent/trash/**', '**/.agent/incoming/**'] } } }))
