---
name: add-words
description: 把英语单词或物件加进学习场景。用户说「加单词 X」「我想学 X」「把 X 放进厨房」「把待做的单词做出来」「新建一个机场场景」时使用。
---

# 加单词

用户给单词，你负责让它出现在场景里、能点、能听、能学。不要让用户写 JSON，也不要问摆在哪里，自己定。

消息里带任务 id（`t-…`）或来自页面的「复制给 Agent」：改用 ts-scene MCP 的工具，照消息里的步骤做，用户在页面旁边的日志抽屉里看进度。没有任务 id 就按下面的步骤。

## 步骤

1. `npm run add -- <场景> 单词1 "多词 单词2"`。不确定场景就省略，程序会按物件自己的 `scenes` 选。
   - 「已放进」：完成。
   - 「还没有模型」：做第 2 步。
   - 「放不下」：先加一件家具（`table`、`shelf`），再重试。
2. **每个缺的单词都先找现成的 3D 模型，不得已才自己做**（用户的要求）：
   - `npm run models -- search "frying pan"` 搜本地模型库，多换几个英文说法。缩略图在 `.models/thumbs/<编号>.png`，看图挑最像的。库是空的就先跑 `npm run models`。
   - 库里没有，再上网找单件、低面数、写明 CC0 或 CC BY 的 `.glb`。下载前告诉用户文件名、网址和大小。网站有人机验证的不要绕过，请用户自己下载。
   - 都没有，或者现成的不能打开而这件东西必须能打开（柜子、微波炉），才用下面的形状自己拼。
   然后给每个缺的单词新建 `content/library/objects/<id>.json`（格式见下），第 4 步会自动复制一份进场景。以后只想改某个场景里的那件，就改 `content/scenes/<场景>/objects/<id>.json`。先看一两个相近的现有文件，照着写。
3. `npm run check`，有错就改到没错。
4. 再跑一次第 1 步的命令，把它们放进去。
5. **必须看图**：`npm run shot -- <场景> <id>`，打开 `shots/` 里的图。对照真实物品检查：一眼能认出来吗？比例对吗？有没有悬空、穿插、部件散开？不对就改，再截一次。
6. 告诉用户加了哪些词、在哪个场景。认不出来或效果勉强的，直接说。

适合做成物件的是看得见的名词。动词（open、cut）写进相关物件的 `action`；抽象词（happy、freedom）做不成物件，如实告诉用户，并建议一个能体现它的物件或例句。

## 物件格式

```json
{
  "word": "toaster",
  "zh": "烤面包机",
  "ipa": "/ˈtoʊstər/",
  "example": { "en": "Put the bread in the toaster.", "zh": "把面包放进烤面包机。" },
  "aliases": [],
  "scenes": ["kitchen"],
  "place": { "on": ["counter", "table"] },
  "action": { "type": "toggle", "label": ["Turn on", "Turn off"], "say": ["You turn on the toaster.", "You turn off the toaster."] },
  "parts": [
    { "shape": "rbox", "size": [0.28, 0.18, 0.17], "at": [0, 0, 0], "color": "#d9dde0", "r": 0.03, "metal": 0.4 }
  ]
}
```

- 单词用美式英语，`ipa` 用美式音标。例句短、日常、初学者能懂，单词要出现在句子里。
- `lang` 是各种语言的译文，跟着物件走：`"lang": { "ja": { "word": "トースター", "example": "パンをトースターに入れてください。" }, "ko": { … } }`。`content/lang/` 里有哪几种语言就都要写，可以直接写在物件里，也可以做好后用 `scene_lang_read`、`scene_lang_save` 补。`npm run lang` 看还缺哪些。
- `place.on` 按优先顺序写：`counter` 台面、`table` 桌面、`shelf` 架子、`floor` 地上、`wall` 墙上。墙上的物件加 `height`（中心离地高度，米）。
- 坐标单位是**米**，用真实尺寸。原点在物件底面中心，y 向上，**正面朝 +z**。每个部件的 `at` 是它**底面**的中心，所以放在地上的部件 y 是 0。
- 家具要能放东西，加 `surfaces`：`[{ "kind": "table", "y": 0.75, "x": [-0.6, 0.6], "z": [-0.35, 0.35] }]`。

### 部件形状

| shape | 参数 |
|---|---|
| `box` / `rbox` | `size` [宽, 高, 深]；`rbox` 的 `r` 是圆角半径 |
| `cyl` | `size` 同上；`top` 是顶部比例，0 为圆锥；`seg: 4` 可做四棱锥 |
| `sphere` | `size`，三个数不同就是椭球 |
| `torus` | `size` [外径, 粗细, 外径]，平放 |
| `lathe` | `profile` [[半径, 高度], …]，适合杯、瓶、碗、花盆；`smooth: true` 让轮廓变圆滑 |
| `tube` | `points` 加 `thick`（直径），适合把手、电线、水管；`thick` 写一串数 [0.02, 0.05, 0.03] 就从头到尾变粗细，能做桌腿、兽爪脚、香蕉；`closed: true` 首尾相连，能做浴缸边沿 |
| `extrude` | `outline` 正面轮廓 [[x, y], …] 加 `depth` 厚度，`bevel` 倒圆边，`holes` 挖洞，`smooth: true` 变曲线（点写成 [x, y, 1] 是保留尖角）。适合带提手的瓶子、衣服、吹风机、支架、叶子 |
| `loft` | `rings` 一圈圈截面，从下往上 [[高度, 宽, 深, 偏x, 偏z, 圆度], …]，后三个可省；圆度 1 是椭圆，0.3 是圆角方形。`smooth: true` 变圆滑，`wall` 是壁厚（做成空心敞口）。适合浴缸、马桶、沙发、枕头、非圆的瓶子、袖子 |
| `model` | 现成模型：`src` 写 `lib:<模型库编号>`（用 MCP 工具提交时），或 `models/文件名.glb`；`size` 写最长边几米，或 [宽, 高, 深]，会按比例放进去，加 `stretch: true` 就拉满；`turn` 转 90、180、270。可以放好几个，也可以和别的形状拼。模型自带的门和盖子，用它的部件名写进 `action.move` |
| `image` | `size` [宽, 高, 0] 加 `src`，图片放 `content/library/images/`，`src` 写 `images/文件名`，支持 svg / png / jpg / webp；`bend` 是弯曲半径，贴在圆瓶子上当标签 |

`lathe`、`tube`、`extrude`、`loft` 的坐标就是物件自己的坐标，`at` 是再挪多少，不写就是不挪；`rot` 绕它们自己的原点转。

通用参数：`color`（除 image 外必填，#rrggbb）、`rot` [x, y, z] 角度（绕部件中心）、`metal` 0 到 1、`gloss` 光泽 0 到 1（陶瓷 0.7，塑料 0.45，布 0）、`tex` 纹理（`wood` 木纹、`brushed` 拉丝金属、`fabric` 布、`leaf` 叶子，木纹方向用 `grain: "x" | "y" | "z"`）、`opacity`、`glow` 发光、`name` 供动作引用、`when` 为 `on` / `off` 时只在该状态显示、`mirror: "x"` 左右各来一个、`repeat: { "n": 5, "step": [0, 0, 0.04] }` 等距重复，`"turn": 60` 绕竖轴重复。

### 动作（可选）

- `toggle`：开关。配合部件的 `when`，例如灯罩开灯后换成发光的。
- `open`：开门、开盖。给会动的部件起 `name`，写 `"move": [{ "part": "door", "pivot": [-0.35, 0, 0.3], "rot": [0, -105, 0] }]`；抽屉用 `"slide": [0, 0, 0.25]`。里面要做点东西。
- `do`：做一次的动作，`label` 和 `say` 各写一条，例如 Water the plant。
- `pick`：拿起和放回，适合小物件，不用写 label 和 say。

### 做得像的要点

- 抓最有辨识度的一两个特征：水壶的壶嘴和把手，雨伞的伞面和弯柄。
- 一般 3 到 12 个部件就够；要求精细时 15 到 40 个。
- 精细的关键是外形和边沿：外形用 `loft`、`extrude`、光滑的 `lathe`，不要用方块圆柱凑；杯口、浴缸沿、毛巾边都有厚度；瓶子要有标签、瓶盖、肩部的弧线；布料有领子、袖口、系带、褶子；家具有缝隙、把手、脚。
- 颜色柔和，别用纯黑纯白和高饱和色。
- 相邻部件稍微重叠，不要留缝；两个面不要完全重合，错开 1 毫米以上，否则会闪。
- 形状复杂又偏平面的东西（画、海报、书封、标志），画一张 SVG 用 `image`，比硬拼立体更像。

## 新建场景

`npm run scene -- "Airport" 机场 [宽] [深]`，然后先加家具，再加物件。家具可在场景文件里手动定位并写 `"pin": true`；移动家具后跑 `npm run layout -- <场景>`，其他物件会重新摆好。

## 给场景做练习主题

用户要「玩一玩」里的主题时，在 `scene.json` 的 `plays` 里加一条（有任务 id 时用 `scene_plays_save`），格式照 `at-home` 的：`level` 是 `kid`、`teen`、`adult`，`game` 是 `pop`（点了就听）、`find`（听着找，可以在 `asks` 里给每个词写一句谜语）、`ask`（一问一答，自动出题）、`say`（看意思说英语）。`words` 写 3 到 12 个同一个房间里真有的单词。写完跑 `npm run check`，再补译文。

## 给场景写任务

用户要任务时，写 `content/scenes/<场景>/missions.json`（有任务 id 时用 `scene_missions_save`），格式照 `at-home` 的。每个任务 4 到 8 步，每步一个场景里真有的单词：

```json
{ "word": "fridge", "do": "on", "say": "Open the fridge.", "zh": "打开冰箱。", "done": "It is cold inside.", "doneZh": "里面很凉。" }
```

`do` 为 `on` 是打开、拿起或做动作，`off` 是关上，不写就是找到为止。东西在柜子里时，先安排一步打开柜子。写完跑 `npm run check`。
