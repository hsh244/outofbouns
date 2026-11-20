# OUT OF BOUNDS

30팀 농구 단장(GM) 시뮬레이션 웹게임. 구단을 골라 선수 영입·트레이드·드래프트·재정·코칭스태프·G리그를 운영하고, 원하면 감독까지 맡는다.

## 구조

| 경로 | 내용 |
|---|---|
| `src/index.html` | 화면 틀과 디자인 (스크립트 자리표시 `/*__XXX_JS__*/`) |
| `src/league.js` | 팀·선수 생성, 샐러리캡, 성장, 코칭스태프 인물, G리그 팀 이름 |
| `src/sim.js` | 경기 엔진 |
| `src/season.js` | 일정, 순위, 플레이인·플레이오프 |
| `src/finance.js` | 수입·지출, 구단주 |
| `src/market.js` | 트레이드, 자유계약, 방출, 저장 데이터 |
| `src/offseason.js` | 시상, 성장·노화, 드래프트, 재계약, FA, 다음 시즌 |
| `src/gleague.js` | G리그, 투웨이, Exhibit 10 |
| `src/preseason.js` | 서머리그, 트레이닝 캠프, 프리시즌 경기 |
| `src/logos.js` | NBA·G리그 팀 로고 그림 (WebP) |
| `src/app.js` | 화면과 조작 |
| `build.js` | `src`를 한 파일로 합친다 |
| `art/cut.py` | 로고 이미지에서 배경을 지우고 자르는 스크립트 |

## 빌드

Node.js 18 이상, 설치할 패키지 없음.

```
node build.js
```

- `public/index.html` — 웹사이트용 (Vercel이 배포하는 파일)
- `dist/OUT_OF_BOUNDS.html` — 파일로 직접 여는 단독 HTML
- `dist/index.html` — claude.ai 아티팩트용

## Vercel 배포

`vercel.json`에 설정이 들어 있다 (빌드 명령 `node build.js`, 배포 폴더 `public`). Vercel에서 이 저장소를 가져오기(Import)만 하면 되고, `main`에 푸시할 때마다 자동으로 다시 배포된다.

## 저장

게임은 브라우저(localStorage)에 자동 저장된다. 다른 기기로 옮기려면 설정의 '저장 파일 내보내기' → 시작 화면 '게임 불러오기'.
