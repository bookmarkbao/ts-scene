export type Vec3 = [number, number, number]

/** 一个部件 = 一个基本形状。单位米；at 是部件底面中心；rot 是角度。 */
export interface Part {
  shape: 'box' | 'rbox' | 'cyl' | 'sphere' | 'torus' | 'lathe' | 'tube' | 'image' | 'extrude' | 'loft' | 'mesh' | 'model'
  size?: Vec3
  at?: Vec3
  rot?: Vec3
  color?: string
  /** rbox 的圆角半径 */
  r?: number
  /** cyl 顶部相对底部的比例，0 是圆锥 */
  top?: number
  seg?: number
  profile?: [number, number][]
  points?: Vec3[]
  /** 直径；写一串数就是从头到尾变粗细 */
  thick?: number | number[]
  /** tube 首尾相连 */
  closed?: boolean
  /** extrude 的正面轮廓 [x, y]，第三个数写 1 是尖角；holes 是挖掉的洞 */
  outline?: number[][]
  holes?: number[][][]
  depth?: number
  /** 边缘倒圆 */
  bevel?: number
  /** loft 的截面 [高度, 宽, 深, 偏 x, 偏 z, 圆度] */
  rings?: number[][]
  /** loft 壁厚：做成空心的 */
  wall?: number
  /** loft 两头不封口 */
  open?: boolean
  /** 点之间用光滑曲线连 */
  smooth?: boolean
  /** image 的弯曲半径，贴在圆的东西上 */
  bend?: number
  /** 光泽 0 到 1：陶瓷、塑料、玻璃 */
  gloss?: number
  /** 表面纹理：木纹、拉丝金属、布、树叶；grain 是纹路方向，按部件自己的坐标 */
  tex?: 'wood' | 'brushed' | 'fabric' | 'leaf'
  grain?: 'x' | 'y' | 'z'
  mirror?: 'x' | 'z'
  repeat?: { n: number; step?: Vec3; turn?: number }
  /** model 绕竖轴转的角度 */
  turn?: number
  /** model 三个方向各自拉伸到 size，不保持比例 */
  stretch?: boolean
  /** image：public/ 下的图片，支持 svg / png / jpg / webp */
  src?: string
  name?: string
  metal?: number
  opacity?: number
  /** 自发光强度，用于灯和屏幕 */
  glow?: number
  /** 只在开 / 关状态显示 */
  when?: 'on' | 'off'
  /** 只在走动时（walk）或俯视时（over）显示 */
  show?: 'walk' | 'over'
  /** 外墙一类：[x, z, 法线 x, 法线 z]，俯视时从背面看就藏起来 */
  face?: [number, number, number, number]
  shadow?: boolean
  /** mesh：在网格数据里的顶点和索引范围 [起点, 个数] */
  v?: [number, number]
  i?: [number, number]
}
export interface Move { part: string; pivot?: Vec3; rot?: Vec3; slide?: Vec3; /** 打开时一直转，弧度每秒 */ spin?: Vec3; /** 跟着另一个单词的开关转 */ with?: string }
export interface Action {
  type: 'toggle' | 'open' | 'pick' | 'do' | 'sit'
  /** toggle、open 写两条；do 写一条 */
  label?: string[]
  say?: string[]
  move?: Move[]
  /** 一开始就是打开的 */
  start?: boolean
  /** do：手里要先拿着这个单词 */
  need?: string
  /** sit：眼睛相对物件的位置、水平朝向和俯仰角（弧度，低头为负） */
  eye?: Vec3
  yaw?: number
  pitch?: number
}
/** 译文，按语言代码分：ja、ko… 中文是原文，写在 zh 里。缺的由 Agent 补，见 scripts/lang.mjs */
export type Lang<K extends string> = Record<string, Partial<Record<K, string>>>
export interface ObjectDef {
  word: string
  zh: string
  ipa: string
  example: { en: string; zh: string }
  lang?: Lang<'word' | 'example'>
  aliases?: string[]
  scenes?: string[]
  place: { on: string[]; height?: number; turn?: number }
  surfaces?: { kind: string; y: number; x: [number, number]; z: [number, number]; clear?: number }[]
  action?: Action
  /** public/ 下的真人或合成发音；没有时用系统朗读 */
  audio?: string
  parts: Part[]
  /** 关联的小课堂，见 src/missions.ts 的 LESSONS */
  lesson?: string
  /** 部件里有 mesh 时：顶点数、索引数、缩放、在场景网格文件里的位置 */
  mesh?: { v: number; i: number; scale: number; at?: number }
  moves?: Move[]
  /** 墙、地板：不能点，不能动 */
  fixed?: boolean
  /** 窗外的远景 */
  far?: boolean
  show?: 'walk' | 'over'
  /** 走动时可以穿过去 */
  thru?: boolean
  /** 里面装着东西 */
  holds?: boolean
  /** 原来的位置，以及靠什么撑着 */
  home?: { at: Vec3; ry?: number; on?: string; /** 跟着 on 的这个部件一起动，例如抽屉 */ part?: string }
  face?: [number, number, number, number]
  /** 模型的作者和授权 */
  credit?: string
}
/** hidden：隐藏，不显示也不进单词表，随时能恢复 */
export interface SceneItem { object: string; at: Vec3; ry?: number; pin?: boolean; hidden?: boolean; room?: string; plain?: boolean; /** 打包时算出来的正面朝向，只有网格物件需要 */ front?: number }
/** 大场景里的一个房间：walk 是走进去时站的位置 [x, z, 朝向, 俯仰] */
export interface Area { id: string; title: string; zh: string; center: [number, number]; size: number; walk: [number, number, number, number]; zones: [number, number, number, number][]; lang?: Lang<'title'> }
/** 任务的一步：找到 word；do 是要把它打开 / 做动作（on）还是关上（off），不写就是点到为止 */
export interface Step { word: string; do?: 'on' | 'off'; say: string; zh: string; done: string; doneZh: string; lang?: Lang<'say' | 'done'> }
export interface Mission { id: string; title: string; zh: string; steps: Step[]; lang?: Lang<'title'> }
/** 能聊的主题。goal 说清楚聊什么，who 是对方演谁，都是写给模型看的英文，越短越好 */
export interface Talk { id: string; title: string; zh: string; goal: string; who?: string; lang?: Lang<'title'> }
export type Level = 'kid' | 'teen' | 'adult'
/** pop 点一点 · build 搭房间（没有主题，见 src/puzzle.ts）· find 听音找物 · ask 一问一答 · say 下指令，规则在 src/play-rules.ts */
export type Game = 'pop' | 'build' | 'find' | 'ask' | 'say'
/** 练习主题：哪个阶段、怎么玩、用哪些词。asks 是 find 用的谜语，答案是场景里的一件东西 */
export interface Play { id: string; title: string; zh: string; level: Level; game: Exclude<Game, 'build'>; words: string[]; asks?: Riddle[]; lang?: Lang<'title'> }
export interface Riddle { word: string; en: string; zh: string; lang?: Lang<'ask'> }
export interface SceneDef {
  title: string
  zh: string
  lang?: Lang<'title'>
  hidden?: boolean
  /** 新建或复制的时间，用来排序 */
  created?: number
  room: { w: number; d: number; h: number; floor?: 'wood' | 'tile'; wall?: string; wainscot?: string; /** 墙和地板由物件自带 */ shell?: boolean; /** 能走、能放东西的矩形 [x0, z0, x1, z1] */ zones?: [number, number, number, number][]; windows?: { wall: 'left' | 'back'; at: number; w: number; h: number; y: number }[] }
  rooms?: Area[]
  /** 默认俯视角度 */
  view?: { dir: Vec3; target: Vec3; fit: number }
  talks?: Talk[]
  plays?: Play[]
  items: SceneItem[]
}
