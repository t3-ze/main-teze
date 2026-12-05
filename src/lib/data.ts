import { getCollection, type CollectionEntry } from 'astro:content';
import { refId } from './url';

const byDateDesc = (a: { data: { date?: Date } }, b: { data: { date?: Date } }) =>
  (b.data.date?.getTime() ?? 0) - (a.data.date?.getTime() ?? 0);

export async function getCharacters() {
  const list = (await getCollection('characters')).filter((c) => !c.data.draft);
  return list.sort((a, b) => {
    const oa = a.data.order ?? 9999;
    const ob = b.data.order ?? 9999;
    return oa !== ob ? oa - ob : byDateDesc(a, b);
  });
}
export async function getPosts() {
  return (await getCollection('posts')).filter((p) => !p.data.draft).sort(byDateDesc);
}
export async function getAlbums() {
  return (await getCollection('gallery')).filter((g) => !g.data.draft).sort(byDateDesc);
}

/** 포스트/앨범이 가리키는 캐릭터 엔트리들 */
export function linkedCharacters(refs: string[], chars: CollectionEntry<'characters'>[]) {
  const ids = refs.map(refId);
  return chars.filter((c) => ids.includes(c.id.normalize('NFC')));
}
export function mentions(charId: string, refs: string[]) {
  return refs.map(refId).includes(charId.normalize('NFC'));
}
