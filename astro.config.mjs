// @ts-check
import { defineConfig } from 'astro/config';
import { rehypeBase } from './src/lib/rehype-base.mjs';

// GitHub Pages: https://t3-ze.github.io/main-teze/
// 커스텀 도메인을 연결하면 SITE/BASE 환경변수로 바꿔주면 됩니다 (BASE=/).
const site = process.env.SITE ?? 'https://t3-ze.github.io';
const base = process.env.BASE ?? '/main-teze';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  markdown: {
    rehypePlugins: [[rehypeBase, { base }]],
  },
});
