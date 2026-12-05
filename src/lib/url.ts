const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** 사이트 내부 경로 / 업로드 이미지 경로에 base를 붙인다. 외부 링크는 그대로. */
export function url(path = '/'): string {
  if (!path) return BASE + '/';
  if (/^(https?:)?\/\//.test(path) || path.startsWith('data:') || path.startsWith('#')) return path;
  if (BASE && path.startsWith(BASE + '/')) return path;
  return BASE + (path.startsWith('/') ? path : '/' + path);
}

/** Pages CMS reference 값(경로 또는 이름) → 컬렉션 id (확장자 없는 파일명) */
export function refId(v: string): string {
  return v.split('/').pop()!.replace(/\.(md|mdx)$/i, '');
}

export function fmtDate(d?: Date): string {
  if (!d) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}
