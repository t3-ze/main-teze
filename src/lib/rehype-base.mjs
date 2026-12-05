// 마크다운 본문의 /images/... 경로 앞에 base 경로를 붙여준다 (Pages CMS가 /images/x.png 로 저장하기 때문).
export function rehypeBase({ base = '/' } = {}) {
  const prefix = base.replace(/\/$/, '');
  const fix = (v) =>
    typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && prefix && !v.startsWith(prefix + '/')
      ? prefix + v
      : v;
  const walk = (node) => {
    if (node.type === 'element' && node.properties) {
      if ('src' in node.properties) node.properties.src = fix(node.properties.src);
      if ('href' in node.properties) node.properties.href = fix(node.properties.href);
    }
    (node.children || []).forEach(walk);
  };
  return (tree) => walk(tree);
}
