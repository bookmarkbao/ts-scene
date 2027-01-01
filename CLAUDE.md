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
- 玩一玩（启蒙、进阶、口语三个阶段）：`src/play-rules.ts` 定有哪些玩法、出什么题、说的算不算对（只算，测试直接用），`src/play.ts` 是一轮怎么走和弹层，`src/spot.ts` 是单词从场景飞到屏幕中间的效果（只在那两秒画），`src/cheer.ts` 是礼花、星星和弹出的字，`src/sfx.ts` 是音效。练的时候 `src/main.ts` 的 `busy()` 为真，平时的点选、跟学都让开。
- 搭房间在 `src/puzzle.ts`，不算闯关：没有星星，不喊 Yes、不放光，整个房间搭完才算完，搭到哪记在浏览器的 `ts-scene.rooms`（几种搭法共用）。搭法有拖一拖（默认）、点一点、读一读，各分简单和进阶，记在 `ts-scene.build`；哪一种都要有「帮我放」，不能让人卡在一件上。右边那列的上下翻和拖出来都由它自己判断（`touch-action: none`），交给浏览器的话平板上斜着拖不出来。谁垫着谁不能绕圈，由 `untie` 保证。先后顺序、分组、多近算放对在 `src/play-rules.ts`；东西飞过去、跟着手走在 `src/hand.ts`（只在动的时候画），亮出位置是 `Stage.want`。它只是把东西设成不显示，退出一定要放回来，为它打开的柜子也要关上。
- 练习主题写在 `scene.json` 的 `plays`，检查在 `scripts/verify.mjs` 的 `playErrors`；让 Agent 做主题是 `play` 类任务，工具是 `scene_plays_save`。
- 音效默认合成，`.models/sfx/` 里有 mp3 就用文件（`scripts/sfx.mjs`）。来历不清的声音不能进版本库。
- **所有物件先找现成的 3D 模型，不得已才自己做。** 本地模型库在 `.models/`（不进版本库），`npm run models` 下载和重建，`npm run models -- search <英文>` 搜索；来源清单和近义词在 `scripts/models.mjs`，加新的模型包就在 `SOURCES` 里加一条。场景里用到的模型会复制到场景的 `models/`。
- 换模型：`replaceObject`、`importModel`、`revertObject` 都在 `scripts/lib.mjs`，旧版本留在 `.agent/history/<场景>/<物件>/`。`scripts/glb.mjs` 读 `.glb` 的尺寸，`src/models.ts` 负责显示，用到才加载。
- 模型中心：页面是 `store.html` 和 `src/store/`，后台是 `server/models.mjs`。模型包由 `scripts/packs.mjs` 从 `.models/` 打，语音包由 `server/dub.mjs` 的 `device` 打，都是 `server/bin.mjs` 的 `.pack` 格式。下载的存在浏览器的 IndexedDB（`src/store/device.ts`）。
- 场景广场：页面是 `plaza.html` 和 `src/plaza/`，后台是 `server/plaza.mjs`，静态仓库（`index.json` 加场景包）由 `scripts/plaza.mjs` 生成，自己和别人的仓库同一种格式（`server/schema.mjs` 的 `PLAZA`、`CARD`）。场景包怎么拆、查、概括只有 `scripts/share.mjs` 一份，浏览器和后台共用，不能读写文件；检查规则在 `scripts/verify.mjs`。
- 从广场装的场景编号以 `p-` 开头，整个存在 IndexedDB（`src/store/device.ts` 的 `saveScene`），`src/content.ts` 从那里读；它没有源文件，所以不能用后台编辑、不能交给 Agent。
- 场景包里绝不放音色原声，公开分享带配音要用户确认有权公开。自带场景的介绍在 `about.json`，改了布置要用 `npm run plaza -- shots` 重拍预览图。
- 在设备上换模型、加单词只记「哪件换成哪个模型」（`src/store/edits.ts`），打开场景时再算大小和位置，不改场景文件；和后台按每条后改的算数合并（`src/store/sync.ts`）。
- 多语言：译文写在物件、房间、场景、情景任务各自的 `lang` 里，界面的字在 `content/lang/<语言>.json`（以中文原文当名字）。缺哪些、怎么存只有 `scripts/lang.mjs` 一份，MCP 工具是 `scene_lang_read`、`scene_lang_save`。内容缺译文就留空、由 Agent 补（`wantLang`），不拿中文顶替。
- 学习页、模型中心和场景广场里给用户看的字都写成 `tr('中文')`，先放在表里、以后再显示的写 `tk('中文')`，参数用 `{0}`；加了或改了就要用 `scene_lang_save` 补上每种语言，`scripts/lang.test.mjs` 会查。只在开发时出现的、场景后台和配音页的不用。页面从 `src/boot.ts` 进，先定语言再载入。
- 专注模式（勿扰）：`src/main.ts` 的 `quiet`，`body` 上加 `quiet`，样式把有文字的都藏起来，正常模式不受影响。新加的带字的东西也要在那里藏掉；空格在这里是语音键，用户自己定的语音键存在浏览器里（`src/keys.ts` 的 `voiceKey`）；不提示就用不了的，`toast` 传 `must`。
- 学习记录：`src/diary.ts` 记和同步（浏览器的 `ts-scene-diary` 数据库），`src/diary-view.ts` 是页面，后台是 `server/diary.mjs`（每个账号一个文件，只往后加）。新加的练习也要记一条，对错都记；只记文字，不存录音。
- 说英语：`src/english.ts` 听懂一句话想干什么（只用规则，读音相近的词会找回来，不引用别的文件，测试直接用），`src/ear.ts` 录音，`src/mic.ts` 决定用哪个麦克风（自己指定的优先，系统默认是虚拟声卡就换成真的），`src/ear-worker.ts` 在后台线程里识别，`src/talk.ts` 是输入条和跟读。识别用 TinyASR，`npm run ear` 下载到 `.models/ear/`，版本和指纹在 `scripts/ear.mjs`；没下载就只有打字。录音前后要各补半秒安静，不然开头的词会漏掉。
- 聊天（专注模式）：`server/chat.mjs` 写提示词、拆出指令和句子、边想边念，`src/chat.ts` 是页面这边（一轮、放声音、「聊什么」弹层），`src/topics.ts` 是主题，按住说、直接说、打断都在 `src/talk.ts`。用哪些模型由 `server/platform.mjs` 的 `chatModels` 给。提示词越长开口越慢，加内容前先量第一句要多久。模型给的指令照样经过 `src/english.ts` 的 `understand`，不另开一条路。场景自己的主题写在 `scene.json` 的 `talks`。
- 摆放、换模型的计算在 `scripts/place.mjs`，命令行和页面共用，不能读写文件；给页面用的类型写在同名 `.d.mts`。
- `public/sw.js` 让页面断网也能打开：有网时先问服务器，带版本的直接用存着的。新加的接口放在 `/api/` 下，它就不会去存。
- 做细节的形状（`loft`、`extrude`、可变粗细的 `tube`、弯曲贴图）在 `src/shapes.ts`；`lib.mjs` 的 `bounds` 和 `checkObject` 要跟它一致。
- `src/stage.ts` 是舞台，有俯视和第一人称走动两种看法（相机、触控、点选、按需渲染），`src/build.ts` 把数据变成模型，`src/main.ts` 是界面。

## 约定

- 改完跑 `npm run build`（含校验和类型检查）和 `npm test`；改了模型或画面还要 `npm run shot` 看图，手机版加 `phone`。
- 兼容 Chrome 99：CSS 不用 `color-mix`、`:has`、`dvh`。
- 滚动条样式全局在 `src/scroll.css`（手机不显示，电脑悬停才出现），新写的滚动区不用另外处理，也别写 `scrollbar-color`。
- 弹层都用 `src/ui.ts` 的 `sheet()`；内容很长、想边看场景边翻的传 `side = true`，电脑上变成右侧抽屉。
- 这个仓库是公开的。只跟某个部署环境有关的代码、地址、账号不进来：页面上的差别走 `src/platform.ts`，后台的走 `server/platform.mjs`，这里只放普通电脑和浏览器的默认样子，部署时再换掉。
- `npm run deploy` 是 `scripts/release.mjs`：在临时目录里把现在的代码合进本地的部署分支（名字在 `git config deploy.branch`），再运行那个分支自己的部署。部署环境的东西只放那个分支，这个脚本保持通用。
- 收别人的模型只收 CC0 和 CC BY，`credit` 必须写清作者和授权，见 `CONTRIBUTING.md`。
- 画面静止时不渲染，别加常驻动画循环。
- 「拉近看」的取景在 `src/view.ts` 和 `Stage.focus`：先试物件正前方，挡住了才偏一点、抬高或靠近。正面是 +z 加 `ry`；从原型搬来的网格物件没写朝向，由 `scripts/lib.mjs` 的 `facing` 判断。新物件做反了就会拍到背面。
- 物件变亮在 `src/light.ts`：鼠标指着的亮起来，选中的在正常和亮之间起伏四下，停在亮着的样子（不一直画）。描边在 `src/outline.ts`，用户可以关掉；变亮不能关，关了描边也要看得出选中了谁。
- 颜色都取 `src/style.css` 开头的变量：`--brand`（#ff5500）是主色，写成字用 `--brand-ink`；绿色 `--ok` 只表示做完了、答对了，红色 `--bad` 表示不对和删除，黄色 `--amber` 表示提醒。
- 画面通到屏幕边缘：新写的贴顶、贴底、贴边的东西用 `--st`、`--sb`、`--sl`、`--sr` 让位，靠右上角的再让出 `--cr`（有的客户端在那里浮着按钮），不要直接写 `env(safe-area-inset-*)`。新加的页面也要引入 `src/platform.ts`。
- 快捷键在 `src/keys.ts`，`src/main.ts` 的 `run` 按 `data-do` 去点词卡上的按钮，所以新加的按钮沿用这些名字就自动有快捷键。同一个键在各个模式里意思要一样，W A S D 和方向键留给走动。
- 发音都走 `src/speak.ts`：先用选中的配音，再用物件的 `audio`，再用离线发音，最后才用系统朗读。
- 离线发音是 mili-tts：`src/mouth.ts` 管下载和选声音（只记在这台设备上），`src/mouth-worker.ts` 在后台线程里念。`npm run mouth` 下载模型到 `.models/mouth/`，运行程序在 `vendor/mili/`，版本和指纹在 `scripts/mouth.mjs`；升级运行程序要对一遍 `mouth-worker.ts` 里接的函数。没下载就没有，照旧用系统朗读。
- 自带的配音在 `content/voices/<编号>/`（一句一个 mp3，`voice.json` 是音色说明，`order` 最小的是默认），打包和开发都由 `scripts/pack.mjs` 发，页面直接取，后台只记谁选了哪套。用 `npm run voice` 从配音包换上。只放能公开的音色，不放原声。
- 配音：页面是 `dub.html` 和 `src/dub/`，后台是 `server/dub.mjs`（文件夹、队列、导入导出）和 `server/speech.mjs`（Qwen3-TTS，地址是 `.env` 的 `TTS_URL`）。开发时由 `scripts/dub-dev.mjs` 挂在 vite 上，打包后是 `server/index.mjs`。
- 页面里新加了会朗读的话，`scripts/lines.mjs` 也要加上，配音页才列得出来；小课堂的英语写在 `src/lesson-text.ts`。`server/text.mjs` 决定一句话对应哪个声音文件（页面用的是 `src/key.ts`，两边要一样），改了它，以前配好的就都对不上了。
