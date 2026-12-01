# 컬러 링크 (Color Link) — Devil's Game

《데블스 플랜: 데드 어게인》 결승전 2회전 전략 보드게임 **「컬러 링크 (Color Link)」**에서 영감을 받은 1:1 순수 프론트엔드 웹 게임입니다.  
A pure static web implementation of the 1v1 spatial strategy duel **Color Link** (inspired by *The Devil's Plan: Dead Again*), ready for zero-config Vercel deployment.

---

## 주요 기능 / Key Features

- **플레이 모드 / Play Modes**:
  - **AI 대전 (vs AI)**: 쉬움 / 보통 / 어려움 3단계 난이도 (Web Worker 비동기 연산으로 60fps UI 유지)
  - **로컬 2인 대전 (Local 2P Pass-and-Play)**: 한 기기에서 번갈아 플레이, 턴 전환 시 개인 메모 자동 초기화
- **경기 형식 & 15종 보드 / Formats & 15 Curated Boards**:
  - **5판 3선승 캠페인 (Best of 5)**: 방송 영감 보드 5종 (9×9 `X/Y`, 11×11 3중 고리 등)
  - **빠른 단판 & 전술 지형 보드 (Quick Single Round)**: 7×7 클래식, 도넛, 포 룸, 하트, 모래시계 등 총 15종
- **유연한 타이머 / Configurable Timers**:
  - 기본값 **무제한 (Unlimited)** + 웹 친화형 빠른 프리셋 (`90초 / 150초 / 45초`) + 방송 원작 프리셋 (`3분 / 5분 / 3분`)
- **편의 & 전략 도구 / Strategic UX**:
  - **인터랙티브 규칙 튜토리얼 (Interactive Rules Guide)**
  - **가상 경로 메모 모드 (Placement Scratchpad)** — 배치 중 개인 경로 구상 오버레이
  - **라운드 종료 후 복기 & 솔버 풀이 보기 (Post-Round Replay & Solution Analysis)**
  - **색약 배려 이중 표기 (Colorblind-Safe Dual Encoding)** — 14색 `A`–`N` + 고정 말 `X`/`Y` 알파벳 표기
  - **다크 옵시디언·골드·네온 UI + 한/영 전환 (KO default / EN toggle) + Web Audio 효과음**

---

## 핵심 규칙 요약 / Rules Summary

1. **말 풀 (Shared Pool)**: 14가지 색 × 2개 = 28개의 공유 말(`A`–`N`)과 보드별 고정 말(`X` 검정 / `Y` 흰색)을 사용합니다.
2. **배치 (Placement)**: 첫 턴 선공은 **말 1개**, 이후 매 턴 각 플레이어는 **서로 다른 색 말 2개**를 빈 칸에 배치합니다. 배치 단계에서는 해답 존재 여부를 검사하지 않으므로 블러핑이 가능합니다.
3. **연결 조건 (Link Rule)**: 같은 색 말 2개는 상하좌우로 인접한 빈 칸을 따라 **양 끝 말을 포함해 최소 6칸 이상**의 경로로 연결되어야 하며, 모든 경로는 서로 겹치거나 교차할 수 없습니다. *(빈 칸은 남길 수 있으며, 인접한 같은 색 말도 6칸 이상 우회 경로가 있으면 유효합니다.)*
4. **불가능 선언 & 증명 (Impossible! & Proof)**: 상대 배치 후 조건을 만족할 수 없다고 판단되면 본인 차례에 **「불가능 선언」**을 할 수 있습니다. 직전 배치자는 보드 위 짝 없는 말의 짝을 빈 칸에 마저 놓고 모든 색의 유효한 경로를 직접 그려 증명해야 합니다.
   - **증명 성공**: 증명자 승점 1점 획득
   - **증명 실패 / 포기 / 시간 초과**: 불가능 선언자 승점 1점 획득
   - 5판 3선승(먼저 3점)으로 최종 승리합니다.

*(English)* On Turn 1 the first player places 1 piece (`A`–`N`); on Turn 2+ each player places 2 pieces of distinct colors. Every active color (including pre-placed `X`/`Y`) must be connectable by simple, vertex-disjoint orthogonal paths of **at least 6 cells** (endpoints inclusive; unused empty cells are allowed). Instead of placing, the active player may declare **"Impossible!"**, forcing the previous placer to place partners for all unpaired pieces and draw all valid paths to score 1 point (otherwise the declarer scores 1 point).

---

## 기술 스택 / Tech Stack

- **Frontend**: Vite 8, React 19, TypeScript, Tailwind CSS v4
- **AI & Audio**: Bounded Path Solver in Web Worker, Web Audio API synthesized SFX
- **Testing & Quality**: Vitest, Playwright, ESLint (flat config)

---

## 로컬 실행 및 검증 / Local Development

> Node.js `22.x` 권장 (matches `"engines": { "node": "22.x" }`).

```bash
npm install
npm run dev          # 로컬 개발 서버 실행 (Vite)
npm run typecheck    # TypeScript 타입 검사 (tsc --noEmit)
npm run lint         # ESLint 검사
npm run test         # Vitest 단위 테스트
npm run test:e2e     # Playwright E2E 테스트
npm run build        # 프로덕션 빌드 (tsc --noEmit && vite build -> dist/)
npm run preview      # 빌드 결과물 로컬 프리뷰 (http://127.0.0.1:4173)
```

---

## Vercel 배포 / Deploy to Vercel (Zero-Config)

이 저장소는 `vercel.json`이 포함되어 있어 별도 환경 변수나 백엔드 없이 **GitHub Import만으로 즉시 배포**할 수 있습니다.

1. [Vercel Dashboard](https://vercel.com/new)에서 `june8th/colorlink` 저장소를 Import 합니다.
2. Vercel이 `vercel.json` 설정을 자동으로 인식합니다:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **SPA Rewrite**: `/(.*) -> /index.html`
   - **Node.js Version**: `22.x`
3. **Deploy** 버튼을 클릭하면 즉시 정적 배포가 완료됩니다.

---

*Original fan-made web implementation inspired by the board game concept from The Devil's Plan. No copyrighted broadcast assets or trademarks are included.*
