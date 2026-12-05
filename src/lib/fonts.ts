/**
 * 글꼴 프리셋. Pages CMS의 "글꼴" 메뉴(src/data/fonts.json)에서 고른다.
 * 새 프리셋을 넣으려면 여기에 추가하고 .pages.yml의 선택지에도 같은 값을 넣으면 된다.
 */
export interface FontPreset {
  label: string;
  css?: string; // 웹폰트 CSS 주소 (없으면 기기 기본 글꼴)
  family: string;
}

const SANS_FALLBACK = "-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Segoe UI', sans-serif";
const SERIF_FALLBACK = "'AppleMyungjo', 'Noto Serif KR', serif";
const MONO_FALLBACK = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace";
const gf = (q: string) => `https://fonts.googleapis.com/css2?family=${q}&display=swap`;

export const FONT_PRESETS: Record<string, FontPreset> = {
  pretendard: {
    label: 'Pretendard',
    css: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css',
    family: `'Pretendard Variable', Pretendard, ${SANS_FALLBACK}`,
  },
  'noto-sans': { label: 'Noto Sans KR', css: gf('Noto+Sans+KR:wght@400;600;700'), family: `'Noto Sans KR', ${SANS_FALLBACK}` },
  'ibm-plex': { label: 'IBM Plex Sans KR', css: gf('IBM+Plex+Sans+KR:wght@400;600;700'), family: `'IBM Plex Sans KR', ${SANS_FALLBACK}` },
  'gowun-dodum': { label: '고운돋움', css: gf('Gowun+Dodum'), family: `'Gowun Dodum', ${SANS_FALLBACK}` },
  'noto-serif': { label: 'Noto Serif KR (명조)', css: gf('Noto+Serif+KR:wght@400;600;700'), family: `'Noto Serif KR', ${SERIF_FALLBACK}` },
  'nanum-myeongjo': { label: '나눔명조', css: gf('Nanum+Myeongjo:wght@400;700;800'), family: `'Nanum Myeongjo', ${SERIF_FALLBACK}` },
  'gowun-batang': { label: '고운바탕', css: gf('Gowun+Batang:wght@400;700'), family: `'Gowun Batang', ${SERIF_FALLBACK}` },
  galmuri: { label: '갈무리11 (픽셀)', css: 'https://cdn.jsdelivr.net/npm/galmuri@latest/dist/galmuri.css', family: `'Galmuri11', ${SANS_FALLBACK}` },
  neodgm: {
    label: 'Neo둥근모 (픽셀)',
    css: 'https://cdn.jsdelivr.net/gh/neodgm/neodgm-webfont@latest/neodgm/style.css',
    family: `'NeoDunggeunmo', ${SANS_FALLBACK}`,
  },
  'jetbrains-mono': { label: 'JetBrains Mono (고정폭)', css: gf('JetBrains+Mono:wght@400;600'), family: `'JetBrains Mono', ${MONO_FALLBACK}` },
  mono: { label: '기기 기본 고정폭', family: MONO_FALLBACK },
};

export interface FontSettings {
  body?: string;
  heading?: string;
  ui?: string;
  size?: number;
  custom_name?: string;
  custom_css?: string;
}

/** 설정 → 불러올 CSS 주소/코드 + CSS 변수 */
export function resolveFonts(s: FontSettings) {
  const links = new Set<string>();
  let inlineCss = '';
  const custom = (s.custom_name || '').trim();
  const customCss = (s.custom_css || '').trim();

  const family = (key: string | undefined, fallback: string): string => {
    if (key === 'custom' && custom) {
      if (/^https?:\/\//.test(customCss)) links.add(customCss);
      else if (customCss) inlineCss = customCss; // 눈누 등에서 복사한 @font-face 코드
      return `'${custom.replace(/'/g, '')}', ${SANS_FALLBACK}`;
    }
    const p = FONT_PRESETS[key || ''] ?? FONT_PRESETS[fallback];
    if (p.css) links.add(p.css);
    return p.family;
  };

  const sans = family(s.body, 'pretendard');
  const heading = !s.heading || s.heading === 'same' ? 'var(--sans)' : family(s.heading, 'pretendard');
  const mono = family(s.ui || 'mono', 'mono');
  const size = Math.min(20, Math.max(11, Number(s.size) || 14));

  return {
    links: [...links],
    inlineCss,
    vars: `html:root{--sans:${sans};--heading:${heading};--mono:${mono};--fs:${size}px;}`,
  };
}
