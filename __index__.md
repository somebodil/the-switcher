---
type: meta
---

the-switcher에서 AI가 지킬 것과 목록. 사람이 읽는 설명: `README.md`.

- 고친 뒤 확인: `npm run check` (타입, lint, Node.js 테스트). 릴리스 빌드: `npm run build`.
- `src/search`(검색)는 Obsidian을 모름: Obsidian API를 넣지 않음.
- 정규식은 먼저 worker(`src/regex-worker.ts`)에서 시험 (`src/regex-guard.ts`). 플러그인은 코드 파일 하나라 worker는 `esbuild.config.mjs`가 따로 빌드해 `main.js`에 글로 넣음.
- 동작을 바꾸면 README의 그 설명을 맞춤.
- 릴리스: `manifest.json`의 버전을 이름으로 한 태그를 push → GitHub Actions가 빌드·attest, 태그 메시지가 릴리스 노트.

목록:

- `src/`: 플러그인 코드 (`search/`: 검색, `ui/`: 대화상자, 노트 읽기·바꾸기, 정규식 시험, `main.ts`).
- `README.md`, `LICENSE`.
- `manifest.json`, `versions.json`: Obsidian 플러그인의 정보와 버전별 최소 Obsidian 버전.
- `styles.css`: 플러그인의 모양.
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.mjs`, `eslint.config.mjs`: 빌드·검사 설정.
