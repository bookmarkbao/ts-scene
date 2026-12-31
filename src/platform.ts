// 跟打开的地方有关的事。这里写的是普通浏览器的样子；装进别的客户端时，打包配置用 alias 把这个文件整个换掉。
export interface Drive {
  name: string
  /** 导出的包放在网盘哪里，给人看的 */
  where(folder: string): string
  /** 在网盘里打开一个文件夹 */
  link(path: string): string
  /** 打开网盘挑一个文件。取消了返回 null */
  pick(ext: string): Promise<Blob | null>
}
/** 网盘。普通浏览器没有，导入导出就只有「这台设备」 */
export const drive = null as Drive | null
