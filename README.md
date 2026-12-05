# main-teze

AI 채팅 캐릭터 · 이미지 · 비하인드 아카이브. 흰 바탕의 3D 와이어프레임 선반 위 물건을 눌러 게시판을 엽니다.

| 물건 | 게시판 |
| --- | --- |
| 곰 인형 | 소개 |
| 피규어 3개 | 캐릭터 목록 |
| 펼친 책 | 포스트 |
| 필름 카메라 | 갤러리 |
| 라디오 (맨 위) | BGM 플레이리스트 |

- 사이트: https://t3-ze.github.io/main-teze/
- 글 편집: https://app.pagescms.org 에서 이 저장소를 열면 `.pages.yml` 설정대로 편집 화면이 생깁니다.

## 구조

- `src/content/site/about.md` — 소개
- `src/content/characters/*.md` — 캐릭터 (플랫폼 링크 포함)
- `src/content/posts/*.md` — 포스트. `characters`에 캐릭터를 고르면 그 캐릭터 페이지에 글이 자동으로 연결됩니다.
- `src/content/gallery/*.md` — 갤러리 폴더(앨범) 하나당 파일 하나
- `public/images/` — 업로드 이미지
- `src/scripts/shelf.ts` — 3D 선반 씬 (three.js)

## 로컬 실행

```sh
npm install
npm run dev   # http://localhost:4321/main-teze/
```

`main` 브랜치에 커밋되면 GitHub Actions가 빌드해서 GitHub Pages에 배포합니다.
