# OUT OF BOUNDS 2.00 — 1단계: 새 능력치 스키마와 경기 엔진 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 가상 선수로 돌아가는 2.00ver 미리보기를 만든다. 선수는 2K식 20개 능력치(25~99), 성향 7개, 플레이 성향·특성을 가진다. 경기 엔진은 공격 방식과 슛 구역 단위로 다시 짠다.

**Architecture:** 선수 스키마는 `src/league.js`에 있다. 엔진은 `src/sim.js`에서 공격 방식 선택 → 슛 구역 → 성공 확률 순서로 돈다. 순수 함수는 `Sim._test`로 노출해서 단위 테스트한다. 다른 모듈(season, preseason, offseason, market, gleague, app)은 새 스키마로 옮긴다. 실제 선수(2단계)와 스카우트·커리어 화면(3단계)은 이 계획에 넣지 않는다.

**이 계획에서 미루는 것:** 스펙 5.2.1의 '팀 분위기'(프로의식·리더십)는 지금 게임에 분위기 시스템이 없어서 3단계로 미룬다. 1단계에서 리더십은 어린 선수 성장 보너스로, 프로의식은 성장 꾸준함과 노화로만 작동한다. FA의 '역할' 선호도 3단계 AI 평가 때 넣는다.

**Tech Stack:** 순수 JavaScript (IIFE 모듈, 브라우저 + Node), Node 22 `node:test`, Playwright(Pixel 7), build.js 한 파일 빌드.

**Spec:** `docs/superpowers/specs/2026-12-09-sabermetrics-design.md` (5.1, 5.2, 5.2.1, 5.2.2, 5.5 1단계, 5.6, 9)

## Global Constraints

- 능력치 표시 척도는 2K식 25~99다(스펙 9). 내부 저장도 25~99 정수로 한다.
- 화면에 보이는 모든 능력치·성향은 엔진이나 시스템에서 쓰여야 한다(반목표: 장식용 능력치 금지).
- 1단계는 개발용 미리보기다. 공개 아티팩트 `DzK3L3yH3iT5KqQfgbweNa`와 GitHub `main`은 1.45 그대로 둔다. 작업은 `v2-sabermetrics` 브랜치에서 한다.
- 버전 표기는 `2.00ver`다. `APP_VERSION`, index.html `#appVer`, package.json `"version": "2.0.0"`을 함께 바꾼다.
- 새 세이브 키를 쓴다: `oob.save.v5`, `oob.boxes.v5`, `oob.world.v5`. 1.x 키(`westgm.*`)는 읽지도 지우지도 않는다. `westgm.prefs`는 그대로 쓴다.
- 모든 모듈은 지금처럼 IIFE + `module.exports`로 Node에서 `require` 가능해야 한다.
- 화면 문구는 한국어로, 지금 게임의 말투(해요체)를 따른다.
- 실제 NBA 로고와 디자인은 쓰지 않는다. 가상 선수 이름 규칙(BLOCKED_NAMES)은 유지한다.

## Review Focus

1. **1.x 세이브가 있는 브라우저에서 2.00을 연다:** 새 게임 시작 화면이 나와야 한다. 오류가 나면 안 되고, `westgm.save.v3`는 그대로 남아야 한다. → Task 7 Step 1 테스트
2. **볼 핸들러가 없는 라인업(센터 5명):** 공격이 끝까지 돌아야 한다. 무한 루프와 NaN 없이 턴오버만 늘어야 한다. → Task 4 Step 1 테스트
3. **극단값 선수:** 능력치가 전부 25이거나 99이고 플레이 성향이 전부 0인 선수다. 확률이 범위 안으로 잘리고 NaN이 없어야 한다. → Task 4 Step 1 테스트
4. **내구성 1인 선수가 연장 3번 경기를 뛴다:** 체력이 0 밑으로 내려가지 않아야 하고, 출전 시간이 48분×연장을 넘지 않아야 한다. → Task 5 Step 1 테스트
5. **새 스키마가 빠진 선수 객체:** 옛 생성 경로나 이적 중 복사된 객체처럼 `persona`·`tend`가 없는 선수다. `normalizePlayer`가 기본값을 채워 엔진·화면이 멈추지 않아야 한다. → Task 2 Step 1 테스트

---

### Task 1: 테스트 기반 만들기

**Files:**
- Create: `tests/helpers.js`, `tests/smoke.test.js`
- Modify: `package.json` (scripts.test)

**Interfaces:**
- Produces: `tests/helpers.js` exports `load()` → `{ League, Sim, Season, Finance, Market, Offseason, GLeague, Preseason }`. 각 `src/*.js`를 `require`로 읽는다. 순서는 build.js의 파트 순서다. 읽을 때 `global.League` 등을 채워서 모듈 간 참조가 되게 한다. 또 `newLeague(seed)` → `League.generateLeague(seed)` 결과를 돌려준다.

- [ ] **Step 1: 실패하는 스모크 테스트 작성** `tests/smoke.test.js`
  - `load()`가 8개 모듈을 모두 돌려준다.
  - `newLeague(7).teams.length === 30`
  - `Sim.simulateGame(t0, t1, { seed: 1, quiet: true })`가 `home.score > 0`, `away.score > 0`인 결과를 낸다(지금 결과 객체의 필드 이름을 따른다).
- [ ] **Step 2:** `npm test` 실행 → helpers가 없어서 FAIL
- [ ] **Step 3:** `tests/helpers.js`를 구현하고, package.json에 `"test": "node --test tests/"`를 추가한다.
- [ ] **Step 4:** `npm test` → PASS. 이 시점은 1.45 코드다.
- [ ] **Step 5: Commit** `test: node:test 기반과 스모크 테스트`

---

### Task 2: 새 선수 스키마 (league.js)

**Files:**
- Modify: `src/league.js` (ATTRS, HIDDEN, GROUPS, OFFSET, WEIGHT, ARCHETYPES, toDisplay, computeCA, makePlayer, exports)
- Test: `tests/schema.test.js`

**Interfaces:**
- Produces (모두 `League`에서 export):
  - `ATTRS`: `{key, name, group}` 20개, 순서 고정.
    - `close` 근거리 슛, `layup` 드라이빙 레이업, `ddunk` 드라이빙 덩크, `sdunk` 스탠딩 덩크, `post` 포스트 컨트롤 (group `fin`)
    - `mid` 중거리슛, `three` 3점슛, `ft` 자유투 (`sht`)
    - `intD` 골밑 수비, `perD` 외곽 수비, `stl` 스틸, `blk` 블록 (`def`)
    - `pass` 패스 정확도, `handle` 볼 핸들링 (`pm`)
    - `dreb` 수비 리바운드, `oreb` 공격 리바운드 (`reb`)
    - `spd` 속도, `agi` 민첩성, `str` 힘, `vert` 점프력 (`phy`)
  - `GROUPS = { fin: '마무리', sht: '슈팅', def: '수비', pm: '플레이메이킹', reb: '리바운드', phy: '피지컬' }`
  - `PERSONA`: `{key, name}` 7개. `pro` 프로의식, `train` 훈련태도, `loyal` 충성심, `money` 금전선호도, `lead` 리더십, `adapt` 적응력, `dur` 내구성(체력). 값은 1~20 정수이고 `p.persona`에 있다.
  - `TEND_KEYS = ['three','mid','drive','post','pnr','iso','cut','trans','foul','pass']`. 값은 0~100 정수이고 `p.tend`에 있다.
  - `p.clutch`: 1~20 정수다. 기존 `hidden.clutch`를 대신한다.
  - `TRAITS`: `{key, name, test(p) → number}` 목록이다. 이름은 스펙 5.2.2 예시 13개다(캐치앤슛 저격수, 코너 3점 전문, 풀업 슈터, 픽앤롤 지휘자, 림 러너, 돌파형, 포스트 장인, 속공 질주, 파울 유도, 볼 무브먼트, 리바운드 사냥꾼, 림 프로텍터, 클러치).
  - `traitsOf(p) → Array<{key, name}>`: 점수 높은 순으로 최대 4개, 문턱을 넘은 것만.
  - `toDisplay(v) → clamp(round(v), 25, 99)`
  - `computeCA(attrs, pos) → number`: 포지션 가중 평균. 척도는 지금 CA(35~93대)와 같게 해서 SALARY_CURVE·SLOTS를 그대로 쓴다.
  - `makePlayer(rng, ctx)` 반환에 `attrs`(20개, 25~99), `persona`, `tend`, `clutch`, `ca`, `pa`, `height`, `weight`, `archetype`가 들어간다. `hidden` 필드는 없앤다.
  - `normalizePlayer(p) → p`: 없는 `persona`·`tend`·`clutch`·attrs 키를 기본값(성향 10, 플레이 성향은 포지션 기본값, 능력치는 해당 포지션 OFFSET 기준 CA 근처)으로 채운다. 이미 있으면 그대로 둔다.
- 플레이 성향은 능력치와 일관되게 만든다. 3점 능력이 높을수록, 아키타입이 슈터일수록 `tend.three`가 높다. 센터는 `tend.post`·`cut`이 높고 `tend.three`가 낮다.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/schema.test.js`
  - `League.ATTRS.length === 20`이고 키 목록이 위 순서와 같다. `Object.keys(League.GROUPS)`는 `['fin','sht','def','pm','reb','phy']`다.
  - `League.PERSONA.map(x => x.key)`는 `['pro','train','loyal','money','lead','adapt','dur']`다.
  - 시드 7로 리그를 만들었을 때, 모든 선수의 attrs 20개가 25~99 정수이고, persona 7개가 1~20, tend 10개가 0~100, `clutch`가 1~20이며 `p.hidden === undefined`다.
  - 리그 전체 선수 CA 평균이 52~62 사이다(1.45 분포 유지).
  - 센터 평균 `tend.three`가 슈팅가드 평균의 절반 미만이다.
  - `traitsOf(p).length <= 4`이고, `tend.three = 95, attrs.three = 92`인 선수는 `catchShoot` 또는 `pullup` 특성을 가진다.
  - `toDisplay(10) === 25`, `toDisplay(120) === 99`, `toDisplay(70.4) === 70`
  - (Review Focus 5) `normalizePlayer({ id: 'x', pos: 'C', attrs: {}, age: 25 })`가 20개 attrs, 7개 persona, 10개 tend, clutch를 채운다. 원래 있던 `attrs.three = 80`은 유지된다.
- [ ] **Step 2:** `npm test` → schema 테스트 FAIL
- [ ] **Step 3:** league.js를 구현한다.
  - OFFSET·WEIGHT·ARCHETYPES를 새 키로 다시 쓴다. 아키타입 이름은 지금 20개를 유지하고, `mod`를 새 키로 옮긴다. `mod`에 `tend` 보정도 넣는다.
  - 나이에 따른 신체 변화는 `spd`·`agi`·`vert`에 적용한다.
  - 성향 생성은 `train`이 기존 `work` 분포(평균 11, 표준편차 4)를 잇는다. `dur`은 기존 `inj`를 뒤집은 값에 나이 보정을 한다. 나머지는 평균 10, 표준편차 3.5다.
  - 잠재력 성장의 `work` 항은 `train`으로 바꾼다.
- [ ] **Step 4:** `npm test` → schema PASS. 스모크는 엔진이 옛 키를 써서 깨질 수 있으니, Task 5까지 `test.skip`으로 표시하고 skip 사유 주석을 단다.
- [ ] **Step 5: Commit** `feat: 2K식 20개 능력치·성향 7개·플레이 성향·특성 스키마`

---

### Task 3: 성장·노화에 성향 반영

**Files:**
- Modify: `src/league.js` (`developPlayer`, `makeDraftClass`, `makeGProspects`), `src/preseason.js` (`FOCUS`, `bump`), `src/offseason.js` (`developPlayer` 호출부)
- Test: `tests/develop.test.js`

**Interfaces:**
- Consumes: Task 2의 `persona`, `ATTRS` 그룹
- Produces: `developPlayer(p, rng, minutesPerGame, devBonus, leadBonus) → { before, after, delta }`
  - `leadBonus`는 같은 팀 27세 이상 선수 중 최고 `persona.lead`에서 10을 뺀 값이다. offseason에서 계산해 넘긴다. 24세 이하에게만 `d += leadBonus * 0.05`를 더한다.
  - `d += (persona.train - 10) * 0.15` (기존 work 항 대체)
  - 30세 이상이면 `d += (persona.pro - 10) * 0.08`
  - 변화의 흩어짐(`rng.normal(0, 1.2)`의 표준편차)에 `(1.3 - persona.pro / 40)`을 곱한다.
  - 31세 이상이면 50% 확률로 `persona.dur -= 1` (최소 1)
  - 피지컬 그룹 노화는 기존 `phy` 규칙을 그대로 쓴다(키 이름만 새것으로).
- preseason `FOCUS`의 키 목록은 새 키로 다시 매핑한다(슈팅 → `mid,three,ft,close`, 마무리 → `layup,ddunk,sdunk,post,close`처럼 그룹 기준). 보이는 이름은 그대로 둔다.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/develop.test.js`
  - 같은 시드로 20세·CA 50·PA 75 선수 두 명을 만든다. 하나는 `train=18`, 하나는 `train=3`이다. 200번 반복한 평균 delta가 `train=18` 쪽이 0.8 이상 크다.
  - 33세 선수 두 명(`pro=18`과 `pro=3`)을 200번 돌리면 평균 하락이 `pro=18` 쪽이 0.6 이상 작다.
  - 21세 선수에 `leadBonus=8`을 주면 `leadBonus=0`보다 200번 평균 delta가 0.3 이상 크다.
  - 결과 attrs는 모두 25~99 정수다.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 구현한다. offseason 호출부에서 팀별 `leadBonus`를 계산해 넘긴다.
- [ ] **Step 4:** `npm test` → develop PASS
- [ ] **Step 5: Commit** `feat: 훈련태도·프로의식·리더십·내구성이 성장과 노화에 영향`

---

### Task 4: 공격 방식·슛 구역 모델 (순수 함수)

**Files:**
- Modify: `src/sim.js` (새 함수 추가, `Sim._test` export)
- Test: `tests/playmodel.test.js`

**Interfaces:**
- Consumes: `p.attrs`(새 키), `p.tend`, `p.height`
- Produces (`Sim._test`로 export, Task 5에서 사용):
  - `PLAY_TYPES = ['iso','pnr','post','spot','drive','cut','trans']`
  - `ZONES = ['rim','paint','mid','c3','a3']`
  - `pickPlay(rng, court, tac, isTransition) → { player, type, helper }`
    - `court`는 공격 5명이다. 선수별·방식별 가중치는 `tend`(spot은 `tend.three`·`mid`, drive는 `drive`, cut은 `cut`, trans는 `trans`)에 볼 핸들링·체력을 곱한 값이다.
    - `tac.focus`('inside'|'outside'|'balanced')로 가중을 바꾼다.
    - `helper`는 패스를 준 선수다(spot·cut·pnr 롤맨에서 쓴다). `pass` 능력치와 `tend.pass`로 고른다.
    - `isTransition`이 true면 type은 'trans'다.
  - `zoneFor(rng, player, type) → zone`: 방식별 구역 분포다. 선수의 `tend.three`·`tend.mid`로 기울인다.
    - spot → c3/a3/mid
    - post → paint/rim
    - drive → rim/paint
    - cut → rim
    - pnr·iso → rim/mid/a3
    - trans → rim/a3
  - `finishKind(rng, player, type, zone) → 'layup'|'ddunk'|'sdunk'|'close'|'post'|'jumper'`: rim 구역은 type·`vert`·키로 덩크 종류나 레이업을 정하고, paint는 post/close, 그 밖은 jumper다.
  - `makeProb(shooter, defender, rimProtector, zone, kind, ctx) → number`
    - 구역별 기준 확률에 사용 능력치(kind와 zone에 맞는 것: `layup`·`ddunk`·`sdunk`·`close`·`post`·`mid`·`three`)와 수비 능력치(rim·paint는 `rimProtector.attrs.intD`·`blk`, 그 밖은 `defender.attrs.perD`·`agi`)의 차이를 반영한다.
    - pnr·iso의 a3(풀업)는 `handle`로 보정한다.
    - `ctx`는 `{ fatigue, homeEdge, edge, dEdge, clutch, leadRelax, press }`로, 지금 엔진의 보정 항목과 같은 의미다.
    - 결과는 `[0.12, 0.85]`로 자른다.
  - `pickPlay`는 `tend` 합이 0인 선수도 최소 가중치 1을 갖게 해서 NaN을 막는다.

- [ ] **Step 1: 실패하는 테스트 작성** `tests/playmodel.test.js` (헬퍼 `mk(pos, overrides)`로 선수를 만든다)
  - `tend.three=95`인 슈터와 `tend.three=3`인 센터가 같은 코트에 있다. `pickPlay` 5,000번에서 spot 방식의 슈터 비율이 센터보다 10배 이상 높다.
  - `zoneFor`로 spot을 5,000번 돌리면 c3+a3 비율이 0.7 이상이다. post를 돌리면 c3+a3 비율이 0이다.
  - `makeProb`에서 같은 조건에 `three` 90인 슈터는 60인 슈터보다 a3 확률이 0.06 이상 높다. 수비수 `perD` 90은 60보다 0.03 이상 낮춘다.
  - rim에서 `rimProtector.attrs.intD=95, blk=95`이면 `intD=40, blk=40`보다 0.06 이상 낮다.
  - (Review Focus 2) 센터 5명 코트(`handle` 30~40)로 `pickPlay` 1,000번을 돌려도 예외가 없고 모든 결과에 player와 type이 있다.
  - (Review Focus 3) 능력치 전부 25, tend 전부 0인 선수와 전부 99인 선수 모두 `makeProb`가 유한한 수이고 `[0.12, 0.85]` 안이다.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 함수를 구현한다. 구역별 기준 확률의 첫 값은 rim .64, paint .43, mid .41, c3 .385, a3 .355로 시작한다(Task 5 보정에서 조정한다).
- [ ] **Step 4:** `npm test` → playmodel PASS
- [ ] **Step 5: Commit** `feat: 공격 방식·슛 구역·성공 확률 모델`

---

### Task 5: 엔진 통합과 리그 평균 보정

**Files:**
- Modify: `src/sim.js` (`possession`, `rebound`, `freeThrows`, `advance`, `pickStats`, `STAT_KEYS`, 문자중계 문장), `src/season.js` (`STAT_KEYS`, `perGame`)
- Test: `tests/engine.test.js`, `tests/calibration.test.js`

**Interfaces:**
- Consumes: Task 4의 `Sim._test` 함수 전부, Task 2의 스키마
- Produces:
  - sim·season `STAT_KEYS`는 기존 키 뒤에 `rimA, rimM, pntA, pntM, midA, midM, c3A, c3M, a3A, a3M, astd, dnk`를 순서대로 붙인다. season은 `gp, gs, sec`가 앞에 있는 지금 구조를 유지한다.
  - `perGame(arr)`에 `zones: { rim:[m,a], paint:[m,a], mid:[m,a], c3:[m,a], a3:[m,a] }`, `astdPct`, `dnk`를 추가한다.
  - `simulateGame` 결과 형식(box, events, 점수)은 바꾸지 않는다.
- 엔진 규칙:
  - 속공 판단: 직전 공격이 스틸이나 수비 리바운드로 끝났을 때 `0.12 + 팀 평균 tend.trans·spd 보정` 확률로 속공이 된다.
  - 턴오버 확률은 볼 핸들러의 `handle`·`pass`와 수비의 `stl`·`perD`·`agi`로 정한다. 스틸한 선수는 `stl` 가중으로 고른다.
  - 슛 파울 확률은 kind와 슈터 `tend.foul`·`str`로 정한다(rim이 가장 높다). 자유투는 `ft` 능력치로 쏜다.
  - 블록은 rim·paint에서 수비 `blk`·`vert`·키로 정한다.
  - 리바운드: 공격 리바운드 확률은 공격 `oreb`·`vert`·`str`·키 대 수비 `dreb`·`str`·키로 정한다. 잡는 선수 선택도 같은 가중이다. 공격 리바운드 뒤 다음 시도는 `cut` 방식 rim 풋백이 될 수 있다.
  - 어시스트: spot·cut·pnr 롤맨 성공 시 `helper`에게 준다. 그 밖에는 지금처럼 확률로 준다. 어시스트 받은 성공은 `astd`에 센다.
  - 체력 소모: `(3.4 - (persona.dur - 10) * 0.09) × 기존 배수`. 기존 `attrs.sta` 항을 대신한다.
  - 클러치: `(p.clutch - 10) * 0.004` (기존 `hidden.clutch` 대신)
  - 적응: `p.adapt.games > 0`이면 성공 확률에서 `0.02 * p.adapt.games / p.adapt.total`를 뺀다. 값은 Task 6에서 설정한다.
  - 문자중계는 kind별로 쓴다. 예: "드라이빙 덩크", "스탠딩 덩크", "풀업 3점", "코너 3점", "포스트업 훅슛". 기존 하이라이트(런, 득점 돌파, 역전, 클러치)는 유지한다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tests/engine.test.js`
    - 경기 1개를 돌린다. 팀별 박스스코어에서 `fgm === rimM+pntM+midM+c3M+a3M`, `fga === rimA+…+a3A`, `tpa === c3A+a3A`, 득점 = 2×(2점 성공) + 3×tpm + ftm이 맞다.
    - 모든 선수의 `astd ≤ fgm`이다.
    - (Review Focus 4) 홈·원정 모든 선수 `persona.dur=1`, 연장이 나도록 같은 팀끼리 시드를 바꿔 50경기를 돌린다. 연장 경기가 1개 이상 있고, 모든 선수의 `sec ≤ 2880 + 300×연장 수`이며 NaN이 없다.
    - 한 팀 5명 전원 `tend.three=3`, 상대 5명 전원 `tend.three=90`으로 20경기를 돌리면 3점 시도 비율이 4배 이상 차이 난다(반목표: 안 쏘는 빅맨의 난사).
  - `tests/calibration.test.js`: 시드 11로 리그를 만들고 300경기(무작위 대진, quiet)를 돌린다. 팀·경기당 평균이 아래 범위 안이다(2025-26 NBA 근처, 1단계 허용 범위).
    - 득점 108~120 / 야투 시도 84~92 / 3점 시도 33~42 / 3점 성공률 .345~.380
    - 자유투 시도 19~25 / 자유투 성공률 .76~.81 / 턴오버 12.5~15.5
    - 공격 리바운드 9.5~12.5 / 어시스트 24~29
    - 제한구역 시도 비중 .28~.38 / 중거리 시도 비중 .07~.15
  - 능력치 영향 테스트: 같은 리그에서 한 팀의 모든 선수 `three`를 +12 올리고 200경기를 돌리면 그 팀 3점 성공률이 원래보다 .025 이상 오른다.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** possession을 새 모델로 다시 쓴다. Task 2에서 skip한 스모크 테스트를 되살린다.
- [ ] **Step 4:** `npm test` → 전부 PASS. 보정이 범위를 벗어나면 `TUNE`과 Task 4 기준 확률만 조정한다(테스트 범위는 바꾸지 않는다).
- [ ] **Step 5: Commit** `feat: 공격 방식 기반 경기 엔진과 구역별 기록`

---

### Task 6: 시장·오프시즌에 성향 반영, 나머지 모듈 이식

**Files:**
- Modify: `src/market.js` (`faAsk`, `faFloor`, 제안 수락 판단 함수, `markAcquired`), `src/offseason.js` (`resignAsk`, `estimate`), `src/season.js` (경기 뒤 `adapt.games` 감소), `src/gleague.js`, `src/preseason.js` (남은 옛 키)
- Test: `tests/persona-market.test.js`, `tests/nolegacy.test.js`

**Interfaces:**
- Consumes: Task 2 `persona`, Task 5 `p.adapt`
- Produces:
  - `markAcquired(p, season)`는 `p.adapt = { games: max(0, 22 - p.persona.adapt), total: 같은 값 }`을 설정한다. 정규시즌·플레이오프 경기에 뛸 때마다 `games`를 1씩 줄인다(season의 경기 처리부).
  - `resignAsk(p)`: 결과 연봉에 `1 - (persona.loyal - 10) * 0.012`를 곱한다.
  - `faAsk`·`faFloor`: 연봉에 `1 + (persona.money - 10) * 0.01`을 곱한다.
  - 사용자 FA 제안 수락 판단에서 금액이 요구액의 95% 이상일 때만 판단 점수를 쓴다. 점수 = `금액비 × (0.5 + money/40) + 팀승률 × (1.5 - money/20) × 0.1`. 이 점수가 문턱을 넘으면 수락한다. 문턱은 지금 수락 기준과 같은 위치가 되게 한다.
  - `estimate()`의 `hidden` 대신 `persona`(7개 범위)와 `clutch` 범위를 돌려준다. 폭 규칙(`w / 3`)은 같다.
- 모든 `src/*.js`에서 옛 키(`finish`, `reb`, `jmp`, `sta`, `hidden.work`, `hidden.inj`, `hidden.clutch`) 참조를 없앤다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `tests/persona-market.test.js`
    - 같은 선수의 `loyal=18`과 `loyal=3` `resignAsk` 연봉 차이가 15% 이상이다.
    - `money=18`은 `money=3`보다 `faAsk` 연봉이 12% 이상 높다.
    - `adapt=20` 선수는 `markAcquired` 뒤 `adapt.games === 2`, `adapt=2` 선수는 20이다.
    - 수락 판단: 요구액의 96% 제안에서 `money=3` 선수는 승률 .700 팀 제안을 수락하고, `money=18` 선수는 같은 제안을 거절한다.
  - `tests/nolegacy.test.js`: `src/*.js` 텍스트에 정규식 `/attrs\.(finish|reb|jmp|sta)\b|hidden\.(work|inj|clutch)/`가 없다.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `npm test` → 전부 PASS. 리그 3시즌을 오프시즌 포함으로 자동 진행하는 기존 흐름(`Offseason`의 시즌 넘기기 함수)이 예외 없이 끝나는지 `tests/season-loop.test.js`로 추가 확인한다(AI 로스터 점검: 매 시즌 각 팀 로스터 13~15명, CA 상위 30명 중 최저 연봉 계약 0명).
- [ ] **Step 5: Commit** `feat: 충성심·금전선호도·적응력이 계약과 경기에 영향, 옛 능력치 키 제거`

---

### Task 7: 화면과 세이브

**Files:**
- Modify: `src/app.js` (세이브 키, `APP_VERSION`, 선수 카드 능력치 그룹, `personality()`, 특성 표시, `roleFits`, 정렬 머리, 프리시즌 집중 훈련 설명), `src/index.html` (`#appVer`, 특성 태그 CSS), `package.json`
- Test: `tests/save.test.js`, Playwright 스크립트(작업 폴더 밖 scratch에서 실행)

**Interfaces:**
- Consumes: `League.ATTRS/GROUPS/PERSONA/traitsOf/toDisplay`, `estimate()`의 `persona`
- Produces:
  - `SAVE_KEY = 'oob.save.v5'`, `BOX_KEY = 'oob.boxes.v5'`, `WORLD_KEY = 'oob.world.v5'`
  - 선수 카드는 6그룹 요약(그룹 평균, 25~99)을 먼저 보이고, 누르면 세부 능력치가 펼쳐진다.
  - 성향 7개는 숫자 없이 5단계 말로 보인다. 다른 팀 선수는 `estimate` 범위의 가운데 값으로 말을 고른다(지금 `personality()` 방식).

    | 값 | 말 |
    |---|---|
    | 17~20 | 매우 높음 |
    | 13~16 | 높음 |
    | 8~12 | 보통 |
    | 4~7 | 낮음 |
    | 1~3 | 매우 낮음 |

    성향마다 한 줄 설명을 붙인다(예: 충성심 높음 "팀에 남고 싶어 해요. 재계약 때 양보할 수 있어요.").
  - 특성은 `traitsOf(p)`를 태그로 최대 4개 보인다.
  - 별점(CA·PA)은 1단계에서는 유지한다. 별점 제거는 3단계에서 스카우트 평과 함께 한다(스펙 5.1).

- [ ] **Step 1: 실패하는 테스트 작성** `tests/save.test.js` (Review Focus 1)
  - 가짜 localStorage에 `westgm.save.v3`를 넣고 app의 세이브 읽기 함수(`loadSave` 등 지금 이름)를 부른다. 그러면 "세이브 없음" 결과가 나오고, `westgm.save.v3`는 바뀌지 않는다. app.js가 DOM에 묶여 Node에서 못 부르면, 세이브 읽기·쓰기 부분을 `src/app.js` 안의 순수 함수 `readSave(storage)`/`writeSave(storage, data)`로 빼고 그것을 테스트한다.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** 화면과 세이브를 구현한다. 버전을 2.00ver로 올린다(`APP_VERSION`, `#appVer`, package.json `2.0.0`).
- [ ] **Step 4:** `npm test` → PASS. `node build.js` 뒤 Playwright(Pixel 7)로 확인한다.
  - (a) 1.x 세이브를 심은 상태에서 열면 새 게임 화면이 나온다.
  - (b) 새 게임에서 선수 카드를 열면 6그룹 요약, 펼친 20개, 성향 7줄, 특성 태그가 보이고 가로 넘침이 없다.
  - (c) 경기 하나를 진행하면 박스스코어와 문자중계에 새 문장(예: "코너 3점")이 나온다.
  - (d) 상단에 `2.00ver`가 보인다.
  - 스크린샷은 scratch 폴더에 저장한다.
- [ ] **Step 5: Commit** `feat: 2.00ver 화면 (능력치 6그룹·성향·특성) 과 새 세이브`

---

### Task 8: 미리보기 배포

**Files:**
- Modify: 없음 (빌드 산출물, 프로젝트 문서)

- [ ] **Step 1:** `npm test` 전체 PASS와 `node build.js` 성공을 확인한다.
- [ ] **Step 2:** `dist/index.html`을 **새 비공개 아티팩트**로 게시한다. 제목은 "OUT OF BOUNDS 2.00 미리보기"다. 기존 공개 아티팩트 `DzK3L3yH3iT5KqQfgbweNa`는 건드리지 않는다.
- [ ] **Step 3:** `git push origin v2-sabermetrics` (main은 그대로. Vercel이 브랜치 미리보기 배포를 만들면 그 주소도 기록한다)
- [ ] **Step 4:** 프로젝트 문서 `claude/개발-현황.md`에 2.00 미리보기 항목을 추가한다(변경 요약, 미리보기 링크, 다음은 2단계). `claude/OUT-OF-BOUNDS-2.0-설계.md`를 저장소 최신본으로 갱신한다.
- [ ] **Step 5:** 사용자에게 미리보기 링크와 "엔진을 직접 돌려 보고 느낌을 알려 달라"는 요청을 전한다.
