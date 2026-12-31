# mili-tts 的运行程序

[mili-tts](https://github.com/kevinzhow/mili-tts) v0.3.1（Kevin Zhou 和贡献者，Apache-2.0）的浏览器版，没有改动，只用 gzip 压过。里面有英语发音词典（CMUdict，BSD-2-Clause）。

- 来源：<https://kevinzhow.github.io/mili-tts/bin/simd-612e7b20b9.wasm>
- 指纹（解压后）：`612e7b20b9ad53610a1c6014bef34e302521157c023c0b659241133bf08544e1`

作者的网站每次更新都会换掉这个文件，没有固定的下载地址，所以放一份在这里。模型本身有固定地址，由 `npm run mouth` 下载。怎么用见 `scripts/mouth.mjs` 和 `src/mouth-worker.ts`。
