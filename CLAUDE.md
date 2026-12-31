# ts-scene（图舌场景）

给一个英语单词，就能把它变成 3D 场景里能点、能听、能学的物件。Three.js + TypeScript + Vite，引擎不依赖前端框架，手机优先。

- 用户说要学、要加某个单词，或要新场景：用 `add-words` 技能（`.claude/skills/add-words/SKILL.md`）。
- 每个场景自成一体：`content/scenes/<id>/` 里有布置 `scene.json`、自己的模型 `objects/`、图片 `images/`。复制就是复制文件夹，删除就是移走文件夹，互不影响。加词不改 `src/`。
- `content/library/` 是物件库，只当模板：加单词时复制一份进场景。Agent 新做的模型，场景和物件库各存一份。
- 页面先取 `scenes/index.json`（只有标题），看哪个场景才下载哪个。`scripts/pack.mjs` 负责开发时现打现发和打包输出。
- At Home（`at-home`）是从手写 WebGL 原型导出的：物件带 `mesh`，顶点在同名 `.bin` 里；墙和地板也是物件（`fixed`）；`home` 记着原来的位置，删掉后再加会回到原处。
- `scripts/lib.mjs` 是加词、自动摆放、校验的唯一实现，命令行、页面和 Agent 工具共用。
- 交给 Agent：`scripts/tasks.mjs` 是任务、提示词和 Agent 工具的唯一实现，`scripts/mcp.mjs` 把它们变成 MCP 服务和命令行，`scripts/dev-api.mjs` 是页面用的接口。任务和日志存在 `.agent/`（不进版本库），文件一变就推给页面。
- `src/agent.ts` 是场景页上的弹窗和日志抽屉，只在开发时加载，打包后没有；和后台共用的部分在 `src/agent-kit.ts`。
- 场景后台：页面是 `admin.html` 和 `src/admin/`，接口是 `server/scenes.mjs`，开发和打包后用同一份。打包后（`npm start`）自带的场景只读，导入和复制的在 `<数据目录>/scenes/content/scenes/`。造场景的任务由 `scripts/runner.mjs` 直接调起 Claude Code 或 Codex，只开放场景工具，别给它命令行。
- 场景包可能是别人做的，导入时按 `server/schema.mjs` 过滤，没列的字段会丢掉。`src/types.ts` 加了字段，那里也要加，`scripts/scenes.test.mjs` 会查。
- 在线体验版在 GitHub Pages，推送 `main` 后由 `.github/workflows/pages.yml` 测试、打包、发布。它用 `--mode static` 打包，没有后台：要用到 `/api/` 的入口都用 `src/speak.ts` 的 `SERVER` 判断，没有后台就不显示。
- 内容变化走热更新，由 `src/main.ts` 的 `update` 原地换上，不整页刷新。
- 隐藏的物件和场景写 `"hidden": true`；删掉的场景移到 `.agent/trash/`。
- 任务在 `content/scenes/<id>/missions.json`（可以没有），玩法在 `src/missions.ts`。小课堂在 `src/lessons.ts`，点开才加载；物件写 `"lesson": "time"` 就能从它进入，可用的见 `scripts/lib.mjs` 的 `LESSONS`。
- **所有物件先找现成的 3D 模型，不得已才自己做。** 本地模型库在 `.models/`（不进版本库），`npm run models` 下载和重建，`npm run models -- search <英文>` 搜索；来源清单和近义词在 `scripts/models.mjs`，加新的模型包就在 `SOURCES` 里加一条。场景里用到的模型会复制到场景的 `models/`。
- 换模型：`replaceObject`、`importModel`、`revertObject` 都在 `scripts/lib.mjs`，旧版本留在 `.agent/history/<场景>/<物件>/`。`scripts/glb.mjs` 读 `.glb` 的尺寸，`src/models.ts` 负责显示，用到才加载。
- 做细节的形状（`loft`、`extrude`、可变粗细的 `tube`、弯曲贴图）在 `src/shapes.ts`；`lib.mjs` 的 `bounds` 和 `checkObject` 要跟它一致。
- `src/stage.ts` 是舞台，有俯视和第一人称走动两种看法（相机、触控、点选、按需渲染），`src/build.ts` 把数据变成模型，`src/main.ts` 是界面。

## 约定

- 改完跑 `npm run build`（含校验和类型检查）和 `npm test`；改了模型或画面还要 `npm run shot` 看图，手机版加 `phone`。
- 兼容 Chrome 99：CSS 不用 `color-mix`、`:has`、`dvh`。
- 滚动条样式全局在 `src/scroll.css`（手机不显示，电脑悬停才出现），新写的滚动区不用另外处理，也别写 `scrollbar-color`。
- 弹层都用 `src/ui.ts` 的 `sheet()`；内容很长、想边看场景边翻的传 `side = true`，电脑上变成右侧抽屉。
- 这个仓库是公开的。只跟某个部署环境有关的代码、地址、账号不进来：页面上的差别走 `src/platform.ts`，后台的走 `server/platform.mjs`，这里只放普通电脑和浏览器的默认样子，部署时再换掉。
- 收别人的模型只收 CC0 和 CC BY，`credit` 必须写清作者和授权，见 `CONTRIBUTING.md`。
- 画面静止时不渲染，别加常驻动画循环。
- 「拉近看」的取景在 `src/view.ts` 和 `Stage.focus`：先试物件正前方，挡住了才偏一点、抬高或靠近。正面是 +z 加 `ry`；从原型搬来的网格物件没写朝向，由 `scripts/lib.mjs` 的 `facing` 判断。新物件做反了就会拍到背面。
- 物件变亮在 `src/light.ts`：鼠标指着的亮起来，选中的在正常和亮之间起伏四下，停在亮着的样子（不一直画）。描边在 `src/outline.ts`，用户可以关掉；变亮不能关，关了描边也要看得出选中了谁。
- 颜色都取 `src/style.css` 开头的变量：`--brand`（#ff5500）是主色，写成字用 `--brand-ink`；绿色 `--ok` 只表示做完了、答对了，红色 `--bad` 表示不对和删除，黄色 `--amber` 表示提醒。
- 画面通到屏幕边缘：新写的贴顶、贴底、贴边的东西用 `--st`、`--sb`、`--sl`、`--sr` 让位，靠右上角的再让出 `--cr`（有的客户端在那里浮着按钮），不要直接写 `env(safe-area-inset-*)`。新加的页面也要引入 `src/platform.ts`。
- 快捷键在 `src/keys.ts`，`src/main.ts` 的 `run` 按 `data-do` 去点词卡上的按钮，所以新加的按钮沿用这些名字就自动有快捷键。同一个键在各个模式里意思要一样，W A S D 和方向键留给走动。
- 发音都走 `src/speak.ts`：先用选中的配音，再用物件的 `audio`，最后才用系统朗读。
- 配音：页面是 `dub.html` 和 `src/dub/`，后台是 `server/dub.mjs`（文件夹、队列、导入导出）和 `server/speech.mjs`（Qwen3-TTS，地址是 `.env` 的 `TTS_URL`）。开发时由 `scripts/dub-dev.mjs` 挂在 vite 上，打包后是 `server/index.mjs`。
- 页面里新加了会朗读的话，`scripts/lines.mjs` 也要加上，配音页才列得出来；小课堂的英语写在 `src/lesson-text.ts`。`server/text.mjs` 决定一句话对应哪个声音文件，改了它，以前配好的就都对不上了。
