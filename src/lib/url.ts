const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** 사이트 내부 경로 / 업로드 이미지 경로에 base를 붙인다. 외부 링크는 그대로. */
export function url(path = '/'): string {
  if (!path) return BASE + '/';
  // 맥 등에서 만든 한글 파일명은 자모가 분리된(NFD) 형태일 수 있다 → 페이지 주소(NFC)와 맞춘다
  path = path.normalize('NFC');
  if (/^(https?:)?\/\//.test(path) || path.startsWith('data:') || path.startsWith('#')) return path;
  let out = BASE && path.startsWith(BASE + '/') ? path : BASE + (path.startsWith('/') ? path : '/' + path);
  // 페이지 주소는 끝에 / 를 붙여서 GitHub Pages의 리다이렉트를 피한다 (파일 경로는 그대로)
  const last = out.split(/[?#]/)[0].split('/').pop() ?? '';
  if (!last.includes('.') && !/[?#]/.test(out) && !out.endsWith('/')) out += '/';
  return out;
}

/** Pages CMS reference 값(경로 또는 이름) → 컬렉션 id (확장자 없는 파일명) */
export function refId(v: string): string {
  return v.split('/').pop()!.replace(/\.(md|mdx)$/i, '').normalize('NFC');
}

export function fmtDate(d?: Date): string {
  if (!d) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}
