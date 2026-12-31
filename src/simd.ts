/** 一小段用到 SIMD 的程序，跑不了就是太旧：iPadOS 16.4、Chrome 91 起才有。语音识别和离线发音都要用 */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
export const canSimd = (() => { try { return WebAssembly.validate(SIMD) } catch { return false } })()
