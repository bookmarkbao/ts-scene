import { defineConfig } from 'vite'
import { agentPlugin } from './scripts/dev-api.mjs'
import { dubPlugin } from './scripts/dub-dev.mjs'
import { ROOT } from './scripts/lib.mjs'
import { scenesPlugin } from './scripts/pack.mjs'

// 目标 Chrome 99：部分安卓手机的 WebView 停在这个版本
// --mode static 是放到 GitHub Pages 的在线体验版：没有后台，只打包学习的页面
export default defineConfig(({ mode }) => ({ base: './', optimizeDeps: { entries: ['index.html', 'dub.html', 'admin.html', 'src/thumbs.ts'] }, // 不写的话会去扫 .models 里别人的网页
  plugins: [scenesPlugin(ROOT), agentPlugin(ROOT), dubPlugin(ROOT)], build: { target: 'chrome99', chunkSizeWarningLimit: 1600, rolldownOptions: { input: mode === 'static' ? ['index.html'] : ['index.html', 'dub.html', 'admin.html'] } }, server: { host: true, port: 5180, watch: { ignored: ['**/shots/**', '**/.data/**', '**/.models/**', '**/.agent/history/**', '**/.agent/trash/**', '**/.agent/incoming/**'] } } }))
