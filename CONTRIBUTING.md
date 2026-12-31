# 一起加单词、模型和场景

加一个单词、把一个模型换得更像、做一个新场景，都欢迎提 PR。不会写代码也能参与：大部分内容在页面上点几下，或者对 Agent 说一句话就能做出来。

## 做法

1. Fork 这个仓库，下载到自己电脑，新建一个分支。
2. `npm install`，再 `npm run dev`，打开 http://localhost:5180 。
3. 加内容，任选一种：
   - **页面上加：** 右上角「…」点「添加物件」。有 `.glb` 模型就直接导入；没有就复制给 Claude Code、Codex 等 Agent 做。
   - **换模型：** 点一个物件，右上角「…」进「编辑物件」，点「换模型」。
   - **新场景：** 右上角「…」进「场景后台」，点「新建场景」。
   - **命令行：** `npm run add -- kitchen kettle`。
4. 检查并看图：

   ```bash
   npm run check
   npm test
   npm run shot -- kitchen kettle
   ```

5. 提 PR，贴上截图，写清加了哪些单词、模型从哪里来。

一个 PR 只做一件事，例如「厨房加 5 个词」。几个人同时改同一个场景时，`scene.json` 容易冲突；想大改布置，先开 issue 说一声，或者复制成新场景再改。

## 把场景放到公共广场

1. 在场景里点「…」里的「分享这个场景」，写好介绍，点「存成文件」。
2. 把这个 `.zip` 放进 `content/plaza/`，文件名用英文，例如 `my-kitchen.zip`。
3. 跑 `npm test`，提 PR。合并后[公共广场](https://bookmarkbao.github.io/ts-scene/plaza.html)就能看到。

模型的授权要求和下面一样。带配音的，要在 PR 里写明是自己的声音，或者主人同意公开；不确定就别带。图片里不要有人脸和个人信息。

改了别人的场景再投稿，保留「改自」那一行，不要去掉原作者。

## 文件放在哪

| 位置 | 是什么 |
|---|---|
| `content/scenes/<场景>/scene.json` | 房间和物件的摆放 |
| `content/scenes/<场景>/objects/` | 这个场景里的物件，一件一个 `.json` |
| `content/scenes/<场景>/models/`、`images/` | 用到的 `.glb` 模型和图片 |
| `content/scenes/<场景>/missions.json` | 情景任务，可以没有 |
| `content/scenes/<场景>/about.json`、`shots/` | 场景广场里的介绍和预览图 |
| `content/plaza/` | 大家投稿的场景包（`.zip`） |
| `content/library/` | 物件库，给别的场景当模板 |

物件格式见 [.claude/skills/add-words/SKILL.md](.claude/skills/add-words/SKILL.md)。

## 模型的要求

- **授权：** 只收 CC0 和 CC BY，或者你自己做的。写着「仅供个人使用」「禁止商用」、来源不明、从游戏里提取的都不行。
- **署名：** 在物件的 `credit` 里写「作者, 作品名, 授权」，例如 `Kenney, Kenney Food Kit, CC0`。页面导入时填在「作者和授权」里。CC BY 的再附上网址。
- **自己做的：** 提交就表示同意用本项目的 MIT 许可公开。
- **大小：** 单件，尽量在几千个面以内，手机才流畅。不支持 Draco 压缩。
- **样子：** 和现有的低面数风格接近，比例真实，正面朝 +z，一眼能认出来。
- 不要带商标、真人照片和个人信息。

## 单词的要求

用美式英语和美式音标。例句短、日常、初学者能懂，单词要出现在句子里，配中文翻译。

## 改代码

约定写在 [CLAUDE.md](CLAUDE.md)。改完跑 `npm run build` 和 `npm test`。密钥、账号、自己服务器的地址写在 `.env`，它不会进版本库，也不要写进代码。
