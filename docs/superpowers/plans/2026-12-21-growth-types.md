# 숨겨진 성장·노화 유형 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 선수마다 숨겨진 성장 유형(6)·노화 유형(4)을 주고, 해마다 성장·노화 폭과 은퇴를 그에 맞게 바꾼다.

**Architecture:** `League.normalizePlayer`가 `p.dev`가 없으면 `assignDev(p)`로 정한다(새 게임·예전 세이브·새 유망주 모두 한 곳). `developPlayer`가 양의 몫엔 성장 배율·도약, 음의 몫엔 늦춘 나이·속도 배율을 쓴다. 은퇴는 `Offseason.retireChance(p)`로 뽑아 나이+실력 공식으로.

**Tech Stack:** 순수 JS, node --test.

**Spec:** docs/superpowers/specs/2026-12-21-growth-types-design.md

## Global Constraints
- 유형은 화면에 표시하지 않는다.
- PA 천장 유지: `d > 0`이면 `d ≤ room + 0.5`(지금 규칙).
- 비율: 성장 steady 30 · early 20 · step 15 · late 15 · burst 10 · sustain 10 / 노화 early 20 · normal 50 · long 25 · run 5, sustain이면 노화 long 45 · run 15 · normal 35 · early 5.
- 배정은 결정적: 시드 = hash(`${p.id}|${p.name}|${Math.round(p.pa*10)}`).
- 버전 2.57ver, changelog 항목.

## Review Focus
- 예전 세이브의 선수(dev 없음) — 불러오면 한 번 정해지고 저장 후 그대로(world 저장에 players 통째로 들어감 → 확인 테스트).
- 드래프트 신인(age 19) — jumps가 지난 나이를 뽑지 않음.
- 롱런 노장이 40세 넘어서도 은퇴 확률이 1을 넘지 않음(최대 0.95).
- 리그 평균 CA가 10시즌 동안 지금 대비 ±2 안쪽.
- 노장 수가 폭증하지 않음(36세↑ 10시즌 뒤 30명 이하).

---

### Task 1: 유형 배정 + 성장·노화 배율 (league.js)
**Files:** Modify `src/league.js` · Test `tests/growth-types.test.js`
**Interfaces — Produces:** `League.DEV_G`(성장 유형 키 6), `League.DEV_A`(노화 키 4), `League.assignDev(p) -> p.dev {g, a, jumps:number[]}`, `developPlayer` 시그니처 그대로.

- [ ] 테스트 작성:
  - `assignDev 비율`: 생성 선수 3000명(나이 20, CA 50) → 각 성장 유형 비율이 목표 ±4%p, 노화 ±4%p.
  - `노장 추정`: `{age:41, ca:80}` 200명(이름만 다르게) → run+long 100%, run ≥ 45%. `{age:34, ca:60}` → early 0%.
  - `jumps`: step 2~3개 20~27세, burst 1~2개 21~26세, 모두 > 현재 나이.
  - `결정적`: 같은 선수 두 번 assignDev → 같은 결과. normalizePlayer가 dev 없는 선수에 채움, 있으면 안 바꿈.
  - `성장 곡선`: 같은 PA 75·CA 45·19세 선수를 유형만 바꿔 같은 rng 시드로 8년 developPlayer(출전 null, bonus 0) 200번 평균 → 22세 CA: early > steady > late, 27세 CA: late ≥ early − 1, burst 1년 최대 상승 > steady 1년 최대 상승.
  - `노화`: 30세 CA 75 PA 75, 노화만 바꿔 10년 → 38세 CA: run > long > normal > early, run 38세 CA ≥ 68.
- [ ] 실패 확인: `node --test tests/growth-types.test.js`
- [ ] 구현: 위 성장 배율표·도약(step room×0.35, burst room×0.5)·꾸준형 흔들림 ×0.5·sustain 30–31세 +room×0.06, 노화 늦춤(−2/0/+3/+6)·속도(×1.2/1/0.75/0.55), 신체 추가 하락은 늦춤의 절반만.
- [ ] 통과 확인 + `npm test` 전체.
- [ ] 커밋.

### Task 2: 은퇴 (offseason.js)
**Files:** Modify `src/offseason.js` · Test `tests/growth-types.test.js`
**Interfaces — Produces:** `Offseason.retireChance(p) -> number`(0~0.95).
- [ ] 테스트: 팀 소속 42세 CA 78 계약 1년 → < 0.4; 36세 CA 48 → > 0.4; 40세 CA 30 → 0.95; 31세 CA 44 → 0.2; FA 30세 → 0.45(그대로); 계약 2년↑ ×0.4.
- [ ] 구현: 34세↑ `min(0.95, 0.03*(age-33) + max(0, 60-CA)/25)`, 나머지 기존 규칙, 은퇴 루프가 이 함수를 씀.
- [ ] 통과 + 전체 + 커밋.

### Task 3: 10시즌 시뮬레이션·조정·배포
- [ ] 스크립트(scratch): 실제 리그 10시즌 `Season`+`Offseason` 자동 → 해마다 평균 CA, 평균 나이, 33세↑·36세↑ 수, 롱런 노장 CA, 유형별 평균 곡선. 바꾸기 전(git stash) 값과 비교.
- [ ] Review Focus 수치 벗어나면 배율 조정(spec "빌더에게 맡김").
- [ ] 버전 2.57, changelog, build, Playwright 한 시즌+오프시즌, 커밋·배포·문서.
