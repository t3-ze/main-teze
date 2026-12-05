export const BOARDS = {
  about: { label: '소개', en: 'about', href: '/about' },
  characters: { label: '캐릭터 목록', en: 'characters', href: '/characters' },
  posts: { label: '포스트', en: 'posts', href: '/posts' },
  gallery: { label: '갤러리', en: 'gallery', href: '/gallery' },
  search: { label: '검색', en: 'search', href: '/search' },
  guestbook: { label: '방명록', en: 'guestbook', href: '/guestbook' },
} as const;
export type BoardKey = keyof typeof BOARDS;
