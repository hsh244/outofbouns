# 2단계 — 실제 선수 + 보정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (사용자가 "진행해줘"로 인라인 실행을 지시). Steps use checkbox (`- [ ]`) syntax.

**Goal:** 새 게임이 2026-27 실제 30개 팀 로스터·계약·감독으로 시작하고, 선수 능력치는 2025-26 기록에서 계산되며, 한 시즌 시뮬레이션 기록이 실제 기록과 맞도록 보정된 2.10ver.

**Architecture:** `data/raw/`(드라이브 원본 사본) → `data/build.js`(Node, 의존성 없음: 이름 연결·신상·계약·기본 능력치·성향·성향 숫자) → `data/calibrate.js`(실제 로스터로 시즌을 돌려 선수별 기록을 실제와 비교, 능력치·플레이 성향을 반복 보정, 리포트 작성) → `src/realdata.js`(빌드 때 합쳐짐) → `League.generateRealLeague(seed)`.

**Tech Stack:** Node 22 (node:test), 기존 IIFE 모듈, Playwright(폰 확인).

**Spec:** `docs/superpowers/specs/2026-12-09-sabermetrics-design.md` §5.3, §5.4, §5.5(2단계), §5.7, §9

## Global Constraints
- 능력치 25~99 정수, 성향 1~20, 플레이 성향 0~100 (1단계 스키마 그대로).
- 팀 ID는 게임 ID: GSW→GSS, LAC→LAG, LAL→LAO, NOP→NOH, SAS→SAL, NYK→NYB, BRK→BKN, CHO→CHA, PHO→PHX. 팀 이름은 지금 게임 이름 유지.
- 연봉 단위 $M(소수 1자리), 2026-27 캡 수치는 `League.CAP` 그대로.
- 선수 이름은 영어 원문 그대로(번역하지 않음).
- 보정 목표: 리그 평균(경기당 득점, 3점 시도, 3P%, TS%, 리바운드, 어시스트) ±3%, 1,000분 이상 선수의 실제 대비 상관 0.8 이상(득점, 3점 시도, 3P%, 리바운드, 어시스트, TS%, 사용률).
- 버전 2.10ver (APP_VERSION, #appVer, package.json 2.10.0).

## Review Focus
1. 2025-26 기록이 없는 선수(신인·시즌 결장 스타) → 신인은 지명 순위, 결장 스타는 수동 추정 기록·연봉으로 엉뚱하지 않은 능력치.
2. 3점 안 쏘는 빅맨 → 3점 능력치·성향이 낮아 시뮬레이션에서도 3점을 거의 안 쏨(반목표).
3. 한 팀에 포지션이 몰림 → 선발 고르기에서 빈 포지션이 생기지 않음.
4. 로스터 15명 초과/투웨이 3명 초과 → 정식 15·투웨이 3 규칙 지킴, 남는 선수는 Exhibit 10.
5. 저장·불러오기 → 실제 리그 세이브가 다시 열려도 그대로(가상 리그로 재생성되지 않음).

---

### Task 1: 변환 스크립트 `data/build.js`
- 원본 CSV 읽기(BOM, 겹친 헤더), 이름 정규화(악센트·Jr.·점), 팀 약자 → 게임 ID.
- 선수: 로스터 신상(번호, 키 ft-in→cm, lbs→kg, 나이, 경력, 대학, 입단 경로) + 국적(bios) + 계약(playercontract: 연봉·남은 해) + 2025-26 기록 묶음.
- 기본 능력치(기록 → z점수/역산, 소표본은 평균 쪽으로), 포지션(PG~C), 플레이 성향(실제 빈도), 성향 7개(내구성=출전, 충성심=잔류, 리더십=나이·경력, 나머지 이름 시드 랜덤+경력 보정), 클러치, 잠재력.
- 기록 없는 선수: 신인 = 지명 순위·나이·키, 결장 스타 = `data/manual/proxy.json`(2024-25 추정 기록) 또는 연봉 역산.
- FA 풀: 2025-26 출전했지만 2026-27 로스터에 없는 선수(300분 이상, 38세 이하).
- 감독: coach.csv 감독 → 감독, '선수 육성 코치' 또는 트레이너 → 육성 코치. 실력·스타일은 `data/manual/coaches.json`(설계자 판단).
- 출력 `data/out/base.json`, `data/out/match-report.txt`.
- Test `tests/realdata.test.js`: 30팀, 팀당 정식 13~15·투웨이 ≤3, 모든 능력치 25~99, 커리 three ≥ 90, 고베어 three ≤ 40 & blk·intD ≥ 80, 요키치 pass ≥ 85.

### Task 2: 보정 루프 `data/calibrate.js` + `src/realdata.js`
- base.json으로 실제 리그를 만들어 정규시즌 82경기 × 2회 시뮬레이션.
- 선수별 36분당: 구역별 시도(골밑·페인트·중거리·3점), 구역별 성공률, 자유투 시도, 어시스트, 공·수 리바운드, 스틸, 블록, 턴오버를 실제와 비교해 플레이 성향·능력치를 감쇠 비율로 고친다(6회 반복). 엔진 전역 계수는 리그 평균이 ±3% 밖일 때만 조정.
- 출력 `src/realdata.js`(`RealData = {season, players, fa, coaches}`), `docs/calibration/2026-12-10-calibration.md`(리그 평균 표, 지표별 상관, 크게 벗어난 선수 목록).
- Test `tests/calibration-real.test.js`: realdata로 1시즌 돌려 리그 평균 ±3%, 1,000분 이상 선수 득점·리바운드·어시스트 상관 ≥ 0.8.

### Task 3: 게임 연결
- `build.js`에 REALDATA 조각 추가(LEAGUE 앞).
- `League.generateRealLeague(seed)`: 실제 선수·계약·감독, `league.real = true`, 투웨이/E10 종류, FA 풀은 실제 FA(+부족하면 생성).
- `Market.initWorld`·`worldOf`·`loadWorld`가 `real`을 저장/복원. 새 게임은 실제 리그(설정에 '가상 리그로 시작' 선택 유지).
- 선수 카드 기록 탭에 '2025-26 실제 기록' 한 줄.
- Test: generateRealLeague 결과로 initWorld → 3시즌 자동 진행(기존 season-loop 패턴) 오류 없음, 세이브 왕복 후 real 유지.

### Task 4: 출시
- 버전 2.10ver, npm test, 빌드, Playwright 폰 확인(새 게임 → 로스터 → 선수 카드 → 경기 1개), 커밋·푸시(v2-sabermetrics), 미리보기 아티팩트 게시, 보정 리포트 프로젝트 문서, `claude/개발-현황.md` 갱신.
