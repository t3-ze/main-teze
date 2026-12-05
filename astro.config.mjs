// @ts-check
import { defineConfig } from 'astro/config';
import { rehypeBase } from './src/lib/rehype-base.mjs';

// GitHub Pages + 커스텀 도메인: https://teze.my/
// (예전 주소 t3-ze.github.io/main-teze/ 는 GitHub가 teze.my 로 넘겨준다)
const site = process.env.SITE ?? 'https://teze.my';
const base = process.env.BASE ?? '/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  markdown: {
    rehypePlugins: [[rehypeBase, { base }]],
  },
});
