---
type: meta
---

## 규칙

- `src/search`에 Obsidian API를 넣지 않음.
- 정규식은 먼저 worker(`src/regex-worker.ts`)에서 시험 (`src/regex-guard.ts`, 제외 입력칸: `src/exclude-guard.ts`).

## 목록

- `src/`: 플러그인 코드 (`search/`: 검색, `ui/`: 대화상자, 노트 읽기·바꾸기, 정규식 시험, `main.ts`).
- `e2e/`: Obsidian 안의 시험 (데스크톱 앱, Android 앱).
- `README.md`, `LICENSE`.
- `manifest.json`, `versions.json`: Obsidian 플러그인의 정보와 버전별 최소 Obsidian 버전.
- `styles.css`: 플러그인의 모양.
- `package.json`, `package-lock.json`, `tsconfig.json`, `esbuild.config.mjs`, `eslint.config.mjs`: 빌드·검사 설정.
