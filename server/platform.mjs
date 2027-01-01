// 跟部署的地方有关的几件事。这里写的是在自己电脑上跑的样子；要装到别的地方，启动前调 setPlatform 换掉，不用改其他文件。
export const platform = {
  /** 语音合成服务的地址，接口见 README「配音」。没有就抛错，那句话会显示给用户 */
  async ttsUrl() {
    const url = process.env.TTS_URL?.trim(); if (!url) throw new Error('还没有接语音合成，请在 .env 里写 TTS_URL')
    return url.replace(/\/+$/, '').replace(/\/v1$/, '')
  },
  /**
   * 能聊天的模型：[{ id, name, url, model, key?, extra?, hears, ready, note? }]。接口是 OpenAI 兼容的 /v1/chat/completions；hears 是能直接听录音（input_audio）。
   * 没有就是空的，专注模式照旧只在这台设备上听指令
   */
  async chatModels() {
    const { CHAT_URL, CHAT_MODEL, CHAT_KEY, CHAT_HEARS, CHAT_EXTRA } = process.env; if (!CHAT_URL?.trim() || !CHAT_MODEL?.trim()) return []
    return [{ id: CHAT_MODEL.trim(), name: CHAT_MODEL.trim(), url: CHAT_URL.trim().replace(/\/+$/, '').replace(/\/v1$/, ''), model: CHAT_MODEL.trim(), key: CHAT_KEY?.trim(), extra: CHAT_EXTRA ? JSON.parse(CHAT_EXTRA) : {}, hears: CHAT_HEARS === '1', ready: true }]
  },
  /** 谁在用。每个账号自己选用哪套配音 */
  account: (_req) => 'local',
  /** 把导出的包存到网盘：({ account, folder, name, data }) => { name, path, size }。没有网盘就是 null */
  save: null,
}
export const setPlatform = (p) => Object.assign(platform, p)
