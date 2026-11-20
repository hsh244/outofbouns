/* =========================================================
   서부 리그 단장실 — 리그 데이터 & 로스터 생성기 (1단계)
   - 같은 리그 번호(seed)를 넣으면 항상 같은 리그가 만들어진다.
   - 능력치는 내부적으로 1~100, 화면에는 1~20으로 표시한다.
   - 금액 단위는 백만 달러($M).
   ========================================================= */
(function (root) {
  'use strict';

  /* ---------- 난수 (시드 고정) ---------- */
  function makeRng(seed) {
    let a = seed >>> 0;
    const r = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      next: r,
      uni: (lo, hi) => lo + (hi - lo) * r(),
      int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * r()),
      pick: (arr) => arr[Math.floor(r() * arr.length)],
      chance: (p) => r() < p,
      normal(m, sd) {
        let u = 0;
        while (u === 0) u = r();
        return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
      },
      shuffle(arr) {
        const out = arr.slice();
        for (let i = out.length - 1; i > 0; i--) {
          const j = Math.floor(r() * (i + 1));
          [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
      },
      weighted(items) {
        const total = items.reduce((s, it) => s + it.w, 0);
        let x = r() * total;
        for (const it of items) { x -= it.w; if (x < 0) return it; }
        return items[items.length - 1];
      },
    };
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round1 = (v) => Math.round(v * 10) / 10;

  /* ---------- 2026-27 샐러리캡 (NBA 공식 발표 수치) ---------- */
  const CAP = {
    season: '2026-27',
    startYear: 2026,
    cap: 164.961,
    tax: 200.428,
    apron1: 209.015,
    apron2: 221.686,
    floor: 148.465,
  };
  // 최대 연봉: 경력 0~6년 25%, 7~9년 30%, 10년 이상 35% (NBA 규정)
  CAP.maxSalary = (yrs) => round1(CAP.cap * (yrs >= 10 ? 0.35 : yrs >= 7 ? 0.30 : 0.25));
  // 최소 연봉: 게임용 근사치 (경력이 길수록 조금씩 높아짐)
  CAP.minSalary = (yrs) => round1(1.3 + Math.min(yrs, 10) * 0.2);

  const PAYROLL_ZONES = [
    { key: 'under', label: '캡 아래', upTo: CAP.cap },
    { key: 'over', label: '캡 초과', upTo: CAP.tax },
    { key: 'tax', label: '사치세', upTo: CAP.apron1 },
    { key: 'apron1', label: '1차 에이프런', upTo: CAP.apron2 },
    { key: 'apron2', label: '2차 에이프런', upTo: Infinity },
  ];
  const payrollZone = (p) => PAYROLL_ZONES.find((z) => p < z.upTo);

  /* ---------- 디비전 & 팀 ---------- */
  const CONFERENCES = [
    { id: 'W', name: '서부' },
    { id: 'E', name: '동부' },
  ];
  const DIVISIONS = [
    { id: 'NW', name: '노스웨스트', conf: 'W' },
    { id: 'PAC', name: '퍼시픽', conf: 'W' },
    { id: 'SW', name: '사우스웨스트', conf: 'W' },
    { id: 'ATC', name: '애틀랜틱', conf: 'E' },
    { id: 'CEN', name: '센트럴', conf: 'E' },
    { id: 'SE', name: '사우스이스트', conf: 'E' },
  ];

  // market: 3 대형 / 2 중형 / 1 소형 (5단계 재정에서 수입에 반영)
  const TEAMS = [
    { id: 'DEN', conf: 'W', city: '덴버', name: '클로드', div: 'NW', color: '#8A5A35', market: 2 },
    { id: 'MIN', conf: 'W', city: '미네소타', name: '다이어울브즈', div: 'NW', color: '#2E5F86', market: 2 },
    { id: 'OKC', conf: 'W', city: '오클라호마시티', name: '럼블즈', div: 'NW', color: '#D9661F', market: 1 },
    { id: 'POR', conf: 'W', city: '포틀랜드', name: '패스파인더스', div: 'NW', color: '#2F6B3A', market: 2 },
    { id: 'UTA', conf: 'W', city: '유타', name: '블루스', div: 'NW', color: '#2D74C4', market: 1 },
    { id: 'GSS', conf: 'W', city: '골든스테이트', name: '세이버스', div: 'PAC', color: '#C49A16', market: 3 },
    { id: 'LAG', conf: 'W', city: 'LA', name: '갤리온스', div: 'PAC', color: '#6B4528', market: 3 },
    { id: 'LAO', conf: 'W', city: '로스엔젤레스', name: '오션스', div: 'PAC', color: '#14899B', market: 3 },
    { id: 'PHX', conf: 'W', city: '피닉스', name: '솔즈', div: 'PAC', color: '#D2541B', market: 2 },
    { id: 'SAC', conf: 'W', city: '새크라멘토', name: '모나크스', div: 'PAC', color: '#5A4C94', market: 2 },
    { id: 'DAL', conf: 'W', city: '댈러스', name: '머스탱스', div: 'SW', color: '#21528F', market: 3 },
    { id: 'HOU', conf: 'W', city: '휴스턴', name: '엔진스', div: 'SW', color: '#B9282F', market: 3 },
    { id: 'MEM', conf: 'W', city: '멤피스', name: '브루인스', div: 'SW', color: '#7D5634', market: 1 },
    { id: 'NOH', conf: 'W', city: '뉴올리언스', name: '헤론스', div: 'SW', color: '#3B7F8E', market: 1 },
    { id: 'SAL', conf: 'W', city: '샌안토니오', name: '라소스', div: 'SW', color: '#1F2F57', market: 1 },
    // 동부 (7단계 추가)
    { id: 'BOS', conf: 'E', city: '보스턴', name: '켈틱스', div: 'ATC', color: '#1F7A3A', market: 3 },
    { id: 'BKN', conf: 'E', city: '브루클린', name: '림스', div: 'ATC', color: '#3A3F47', market: 3 },
    { id: 'NYB', conf: 'E', city: '뉴욕', name: '브리지스', div: 'ATC', color: '#1F3557', market: 3 },
    { id: 'PHI', conf: 'E', city: '필라델피아', name: '리버티스', div: 'ATC', color: '#24467F', market: 3 },
    { id: 'TOR', conf: 'E', city: '토론토', name: '티렉스', div: 'ATC', color: '#8C2D2D', market: 2 },
    { id: 'CHI', conf: 'E', city: '시카고', name: '옥스', div: 'CEN', color: '#A3262C', market: 3 },
    { id: 'CLE', conf: 'E', city: '클리블랜드', name: '팔라딘스', div: 'CEN', color: '#4B2E7A', market: 1 },
    { id: 'DET', conf: 'E', city: '디트로이트', name: '실린더스', div: 'CEN', color: '#9E2233', market: 2 },
    { id: 'IND', conf: 'E', city: '인디애나', name: '레이서스', div: 'CEN', color: '#1D4E9E', market: 1 },
    { id: 'MIL', conf: 'E', city: '밀워키', name: '스태그스', div: 'CEN', color: '#2F5A3A', market: 1 },
    { id: 'ATL', conf: 'E', city: '애틀랜타', name: '오스프리스', div: 'SE', color: '#C4452E', market: 2 },
    { id: 'CHA', conf: 'E', city: '샬럿', name: '와스프', div: 'SE', color: '#8A6D2A', market: 1 },
    { id: 'MIA', conf: 'E', city: '마이애미', name: '블레이즈', div: 'SE', color: '#D2602A', market: 2 },
    { id: 'ORL', conf: 'E', city: '올랜도', name: '미스틱', div: 'SE', color: '#5B4BA0', market: 1 },
    { id: 'WAS', conf: 'E', city: '워싱턴', name: '메이지스', div: 'SE', color: '#4A2F7A', market: 2 },
  ];
  // 이 리그에 들어 있는 팀들 (예전 저장은 서부만)
  const ALL_CONFS = ['W', 'E'];
  const teamsFor = (confs) => TEAMS.filter((t) => (confs || ['W']).includes(t.conf));
  const MARKET_LABEL = { 3: '대형 시장', 2: '중형 시장', 1: '소형 시장' };

  /* ---------- 포지션 & 능력치 ---------- */
  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const POS_NAME = { PG: '포인트가드', SG: '슈팅가드', SF: '스몰포워드', PF: '파워포워드', C: '센터' };

  const ATTRS = [
    { key: 'three', name: '3점슛', group: 'off' },
    { key: 'mid', name: '중거리슛', group: 'off' },
    { key: 'finish', name: '골밑 마무리', group: 'off' },
    { key: 'ft', name: '자유투', group: 'off' },
    { key: 'pass', name: '패스', group: 'off' },
    { key: 'handle', name: '볼 핸들링', group: 'off' },
    { key: 'perD', name: '외곽 수비', group: 'def' },
    { key: 'intD', name: '골밑 수비', group: 'def' },
    { key: 'reb', name: '리바운드', group: 'def' },
    { key: 'stl', name: '스틸', group: 'def' },
    { key: 'blk', name: '블록', group: 'def' },
    { key: 'spd', name: '스피드', group: 'phy' },
    { key: 'jmp', name: '점프력', group: 'phy' },
    { key: 'sta', name: '체력', group: 'phy' },
    { key: 'str', name: '근력', group: 'phy' },
  ];
  const HIDDEN = [
    { key: 'work', name: '성실성', invert: false },
    { key: 'inj', name: '부상 위험도', invert: true },
    { key: 'clutch', name: '클러치', invert: false },
  ];
  const GROUPS = { off: '공격', def: '수비', phy: '신체' };

  // 포지션별 기본 성향 (내부 점수 보정)
  const OFFSET = {
    PG: { three: 4, mid: 3, finish: -2, ft: 6, pass: 12, handle: 14, perD: 3, intD: -14, reb: -12, stl: 6, blk: -16, spd: 10, jmp: 0, sta: 4, str: -12 },
    SG: { three: 9, mid: 6, finish: 1, ft: 6, pass: 2, handle: 5, perD: 5, intD: -10, reb: -8, stl: 4, blk: -12, spd: 6, jmp: 3, sta: 3, str: -6 },
    SF: { three: 3, mid: 3, finish: 3, ft: 1, pass: -1, handle: 0, perD: 5, intD: -2, reb: -1, stl: 2, blk: -4, spd: 2, jmp: 4, sta: 3, str: 1 },
    PF: { three: -4, mid: 0, finish: 6, ft: -4, pass: -5, handle: -8, perD: -3, intD: 6, reb: 8, stl: -4, blk: 4, spd: -4, jmp: 3, sta: 0, str: 8 },
    C: { three: -14, mid: -6, finish: 10, ft: -10, pass: -6, handle: -15, perD: -9, intD: 13, reb: 15, stl: -8, blk: 13, spd: -10, jmp: 2, sta: -2, str: 14 },
  };

  // 포지션별 '현재 능력' 계산 가중치
  const WEIGHT = {
    PG: { three: 1.1, mid: 0.8, finish: 0.8, ft: 0.3, pass: 1.4, handle: 1.3, perD: 0.9, intD: 0.1, reb: 0.3, stl: 0.5, blk: 0.1, spd: 0.9, jmp: 0.3, sta: 0.4, str: 0.2 },
    SG: { three: 1.4, mid: 1.0, finish: 0.9, ft: 0.3, pass: 0.7, handle: 0.8, perD: 1.0, intD: 0.2, reb: 0.4, stl: 0.5, blk: 0.2, spd: 0.8, jmp: 0.4, sta: 0.4, str: 0.3 },
    SF: { three: 1.0, mid: 0.9, finish: 1.0, ft: 0.3, pass: 0.7, handle: 0.6, perD: 1.0, intD: 0.5, reb: 0.6, stl: 0.4, blk: 0.3, spd: 0.7, jmp: 0.6, sta: 0.4, str: 0.5 },
    PF: { three: 0.6, mid: 0.6, finish: 1.1, ft: 0.2, pass: 0.5, handle: 0.3, perD: 0.6, intD: 1.0, reb: 1.1, stl: 0.3, blk: 0.6, spd: 0.5, jmp: 0.6, sta: 0.4, str: 0.9 },
    C: { three: 0.3, mid: 0.4, finish: 1.2, ft: 0.2, pass: 0.5, handle: 0.2, perD: 0.4, intD: 1.3, reb: 1.3, stl: 0.2, blk: 1.0, spd: 0.3, jmp: 0.6, sta: 0.4, str: 1.1 },
  };

  // 선수 유형 (포지션별 4가지)
  const ARCHETYPES = {
    PG: [
      { name: '플로어 제너럴', mod: { pass: 10, handle: 4, finish: -4 } },
      { name: '득점형 가드', mod: { three: 5, mid: 7, finish: 5, pass: -5 } },
      { name: '수비형 가드', mod: { perD: 10, stl: 8, three: -5, mid: -3 } },
      { name: '돌파형 가드', mod: { finish: 9, spd: 6, three: -7 } },
    ],
    SG: [
      { name: '슈터', mod: { three: 12, ft: 6, mid: 4, finish: -5, handle: -3 } },
      { name: '3&D', mod: { three: 7, perD: 9, pass: -5, handle: -5 } },
      { name: '볼핸들러', mod: { handle: 8, pass: 6, mid: 3, perD: -4 } },
      { name: '슬래셔', mod: { finish: 10, jmp: 6, spd: 4, three: -8 } },
    ],
    SF: [
      { name: '3&D 윙', mod: { three: 7, perD: 8, handle: -5 } },
      { name: '득점형 윙', mod: { mid: 7, finish: 5, three: 3, perD: -5 } },
      { name: '포인트 포워드', mod: { pass: 10, handle: 8, three: -4 } },
      { name: '운동능력형 윙', mod: { jmp: 9, spd: 6, finish: 5, three: -6 } },
    ],
    PF: [
      { name: '스트레치 4', mod: { three: 14, mid: 6, reb: -6, intD: -4 } },
      { name: '수비형 빅', mod: { intD: 9, blk: 6, reb: 5, three: -6, mid: -4 } },
      { name: '파워 포워드', mod: { str: 8, finish: 7, reb: 6, three: -8 } },
      { name: '다재다능 포워드', mod: { pass: 7, handle: 5, perD: 4, intD: -3 } },
    ],
    C: [
      { name: '림 프로텍터', mod: { blk: 12, intD: 9, three: -6, pass: -3 } },
      { name: '스트레치 빅', mod: { three: 16, mid: 8, ft: 8, blk: -6, reb: -4 } },
      { name: '플레이메이킹 빅', mod: { pass: 12, handle: 5, mid: 4, jmp: -4 } },
      { name: '리바운더', mod: { reb: 12, str: 7, intD: 4, three: -6 } },
    ],
  };

  const HEIGHT = { PG: [183, 196], SG: [190, 201], SF: [198, 206], PF: [203, 211], C: [208, 221] };

  /* ---------- 이름 (모두 가상, 실제 선수 이름은 제외) ---------- */
  const US_FIRST = ['마커스', '자말', '타일러', '브랜든', '저스틴', '드숀', '트레본', '말릭', '대리어스', '카일', '조던', '에런', '크리스', '테렌스', '대니', '라숀', '제일런', '아이재아', '코리', '데릭', '브라이스', '캠런', '오스틴', '네이선', '케일럽', '이선', '라이언', '데빈', '앤드레', '퀜틴', '트래비스', '로건', '콜린', '대런', '키스', '그랜트', '헌터', '재러드', '숀', '레지', '디앤드레', '케이든', '브로디', '마일스', '엘리야', '재커리', '라마', '저메인', '트리스턴', '퀸시', '웨슬리', '말콤', '오마르', '제롬', '브록', '개빈', '체이스', '리랜드', '샤킬', '테런스', '키언', '이매뉴얼', '도리안', '세드릭', '루션', '모리스'];
  const US_LAST = ['존슨', '윌리엄스', '브라운', '밀러', '윌슨', '무어', '테일러', '앤더슨', '토머스', '잭슨', '화이트', '해리스', '마틴', '톰슨', '로빈슨', '클라크', '루이스', '워커', '홀', '앨런', '영', '킹', '라이트', '스콧', '그린', '베이커', '애덤스', '넬슨', '카터', '미첼', '로버츠', '터너', '필립스', '캠벨', '파커', '에번스', '에드워즈', '콜린스', '스튜어트', '리드', '쿡', '벨', '머피', '베일리', '쿠퍼', '리처드슨', '콕스', '하워드', '워드', '브룩스', '그레이', '왓슨', '헤이스', '프라이스', '포스터', '샌더스', '헨더슨', '콜먼', '젠킨스', '페리', '파월', '롱', '패터슨', '휴스', '플라워스', '워싱턴', '퍼킨스', '홀더', '크로퍼드', '매슈스', '레이놀즈', '하딘', '웰스', '맥클레인', '버넷', '그레이브스', '오콘', '랭퍼드', '윈스턴', '디그스'];

  const NATIONS = [
    { id: 'USA', name: '미국', w: 70, first: US_FIRST, last: US_LAST },
    { id: 'CAN', name: '캐나다', w: 6, first: US_FIRST.concat(['마티외', '올리비에', '에티엔']), last: US_LAST.concat(['트랑블레', '고티에', '맥킨지']) },
    { id: 'FRA', name: '프랑스', w: 4, first: ['테오', '바티스트', '마티스', '위고', '앙투안', '클레망', '얀', '상드로', '말로', '노앙'], last: ['마르탱', '베르나르', '뒤부아', '르루아', '모로', '가르니에', '루셀', '포르티에', '블랑', '샤를', '르페브르'] },
    { id: 'AUS', name: '호주', w: 3, first: ['잭', '리엄', '조시', '벤', '쿠퍼', '해리슨', '맥스', '오스카'], last: ['오코너', '맥도널드', '켈리', '라이언', '그레이엄', '플레처', '배럿', '호킨스'] },
    { id: 'SRB', name: '세르비아', w: 2, first: ['스테판', '밀로시', '마르코', '우로시', '보리스', '라자르', '페타르', '두샨'], last: ['페트로비치', '요바노비치', '니콜리치', '스타니치', '라도비치', '파블로비치', '일리치', '토도로비치'] },
    { id: 'GER', name: '독일', w: 2, first: ['요나스', '펠릭스', '막시밀리안', '레온', '니클라스', '팀', '야니크'], last: ['뮐러', '슈미트', '슈나이더', '피셔', '베버', '바그너', '호프만', '크라우제'] },
    { id: 'ESP', name: '스페인', w: 2, first: ['알바로', '하비에르', '세르히오', '파블로', '이반', '호르헤', '아드리안'], last: ['가르시아', '로페스', '마르티네스', '산체스', '페레스', '모레노', '나바로', '로메로'] },
    { id: 'NGA', name: '나이지리아', w: 2, first: ['치디', '에메카', '오비', '투은데', '이페아니', '케레치', '은남디', '추쿠마'], last: ['오콘쿼', '은와추쿠', '오누오하', '에제', '오바시', '아데예미', '오지', '오비에제'] },
    { id: 'LTU', name: '리투아니아', w: 1.5, first: ['마타스', '도마스', '만타스', '루카스', '아이바라스'], last: ['카즈라우스카스', '페트라우스카스', '얀쿠나스', '바이트쿠스', '세메스카'] },
    { id: 'GRE', name: '그리스', w: 1, first: ['니코스', '디미트리스', '코스타스', '요르고스'], last: ['파파도풀로스', '카라마니스', '니콜라이디스', '게오르기우', '바실리우'] },
    { id: 'SLO', name: '슬로베니아', w: 1, first: ['미하', '클레멘', '블라즈', '쥬가'], last: ['노박', '호르바트', '크란예츠', '젤레즈니크', '코바치치'] },
    { id: 'BRA', name: '브라질', w: 1, first: ['가브리에우', '하파에우', '마테우스', '펠리피'], last: ['실바', '산투스', '올리베이라', '소자', '코스타'] },
    { id: 'JPN', name: '일본', w: 1, familyFirst: true, first: ['하루토', '소타', '렌', '유키', '다이키', '겐타'], last: ['다나카', '사토', '스즈키', '다카하시', '나카무라', '고바야시'] },
    { id: 'KOR', name: '대한민국', w: 1.5, familyFirst: true, noSpace: true, first: ['민준', '도윤', '준호', '현우', '지훈', '태윤', '시우', '건우'], last: ['김', '이', '박', '최', '정', '강', '윤', '한'] },
  ];
  // 실제 NBA 선수와 겹칠 수 있는 조합은 제외
  const BLOCKED_NAMES = new Set([
    '제일런 브라운', '제일런 윌리엄스', '제일런 그린', '제일런 존슨', '브랜든 밀러', '브랜든 클라크', '데릭 화이트',
    '데릭 존스', '아이재아 토머스', '아이재아 잭슨', '아이재아 스튜어트', '그랜트 윌리엄스', '카일 앤더슨',
    '타일러 존슨', '마커스 모리스', '저스틴 잭슨', '저스틴 앤더슨', '대니 그린', '테렌스 로스', '데빈 해리스',
    '레지 잭슨', '재러드 버틀러', '케일럽 마틴', '앤드레 잭슨', '말릭 몽크', '마일스 브리지스', '키언 존슨',
    '에런 홀리데이', '조던 클라크', '코리 조지프', '라마 스티븐스', '트래비스 와그너', '숀 그린',
    '크리스 미들턴', '이선 톰슨', '콜린 그레이', '디앤드레 에이턴', '말콤 브록던', '케이든 웰스',
  ]);

  /* ---------- 연봉 시세 (현재 능력 → 연봉) ---------- */
  const SALARY_CURVE = [
    [35, 1.3], [40, 1.9], [45, 3.0], [50, 5.0], [55, 8.5], [60, 13],
    [65, 20], [70, 28], [75, 36], [80, 45], [85, 54], [90, 60],
  ];
  function marketValue(ca) {
    if (ca <= SALARY_CURVE[0][0]) return SALARY_CURVE[0][1];
    for (let i = 1; i < SALARY_CURVE.length; i++) {
      const [x1, y1] = SALARY_CURVE[i];
      const [x0, y0] = SALARY_CURVE[i - 1];
      if (ca <= x1) return y0 + ((ca - x0) / (x1 - x0)) * (y1 - y0);
    }
    return SALARY_CURVE[SALARY_CURVE.length - 1][1];
  }

  /* ---------- 표시용 변환 ---------- */
  const toDisplay = (v) => clamp(Math.round(v / 5), 1, 20); // 1~100 → 1~20
  const toStars = (v) => clamp(Math.round(((v - 25) / 65) * 10) / 2, 0.5, 5); // 0.5~5개
  const seasonLabel = (startYear) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

  function computeCA(attrs, pos) {
    const w = WEIGHT[pos];
    let sum = 0, wsum = 0;
    for (const a of ATTRS) { sum += attrs[a.key] * w[a.key]; wsum += w[a.key]; }
    return sum / wsum;
  }

  /* ---------- 로스터 슬롯 설계 ---------- */
  // 팀당 15명: 에이스 1, 2옵션 1, 주전급 3, 로테이션 4, 벤치 6
  const SLOTS = [
    { role: '에이스', mean: 79, sd: 3.5, age: [23, 31] },
    { role: '2옵션', mean: 72.5, sd: 3, age: [22, 32] },
    { role: '주전', mean: 66, sd: 3, age: [21, 33] },
    { role: '주전', mean: 66, sd: 3, age: [21, 33] },
    { role: '주전', mean: 65, sd: 3, age: [21, 33] },
    { role: '로테이션', mean: 58, sd: 3, age: [20, 34] },
    { role: '로테이션', mean: 57, sd: 3, age: [20, 34] },
    { role: '로테이션', mean: 56, sd: 3, age: [20, 34] },
    { role: '로테이션', mean: 55, sd: 3, age: [20, 34] },
    { role: '벤치', mean: 50, sd: 3.5, age: 'bench' },
    { role: '벤치', mean: 49, sd: 3.5, age: 'bench' },
    { role: '벤치', mean: 48, sd: 3.5, age: 'bench' },
    { role: '벤치', mean: 47, sd: 3.5, age: 'bench' },
    { role: '벤치', mean: 46, sd: 3.5, age: 'bench' },
    { role: '벤치', mean: 45, sd: 3.5, age: 'bench' },
  ];

  /* ---------- 선수 1명 생성 ---------- */
  function makeName(rng, used) {
    for (let tries = 0; tries < 200; tries++) {
      const nation = rng.weighted(NATIONS);
      const first = rng.pick(nation.first);
      const last = rng.pick(nation.last);
      const name = nation.familyFirst ? (nation.noSpace ? last + first : `${last} ${first}`) : `${first} ${last}`;
      if (used.has(name) || BLOCKED_NAMES.has(name)) continue;
      used.add(name);
      return { name, nation: nation.name };
    }
    throw new Error('이름 생성 실패');
  }

  function makePlayer(rng, ctx) {
    const { pos, target, age, used, id, teamId, number } = ctx;
    const arche = rng.pick(ARCHETYPES[pos]);
    const raw = {};
    for (const a of ATTRS) {
      raw[a.key] = target + OFFSET[pos][a.key] + (arche.mod[a.key] || 0) + rng.normal(0, 6);
    }
    // 나이에 따른 신체 변화
    if (age >= 30) { raw.spd -= (age - 29) * 1.6; raw.jmp -= (age - 29) * 1.8; raw.sta -= (age - 29) * 1.0; }
    if (age <= 21) { raw.str -= (22 - age) * 2.5; }
    // 현재 능력이 목표치에 맞도록 전체 보정
    const shift = target - computeCA(raw, pos);
    const attrs = {};
    for (const a of ATTRS) attrs[a.key] = clamp(Math.round(raw[a.key] + shift), 1, 99);
    const ca = computeCA(attrs, pos);

    // 숨은 능력치 (1~20)
    const work = clamp(Math.round(rng.normal(11, 4)), 1, 20);
    const inj = clamp(Math.round(rng.normal(8, 3.5) + Math.max(0, age - 29) * 0.6), 1, 20);
    const clutch = clamp(Math.round(rng.normal(10, 3.5) + (ca - 60) * 0.08), 1, 20);

    // 잠재 능력: 어릴수록, 성실할수록 더 성장
    let growth = 0;
    if (age <= 20) growth = rng.uni(8, 30);
    else if (age <= 22) growth = rng.uni(4, 22);
    else if (age <= 24) growth = rng.uni(1, 13);
    else if (age <= 26) growth = rng.uni(0, 6);
    else if (age <= 28) growth = rng.uni(0, 2.5);
    if (growth > 0) growth += (work - 10) * 0.5;
    const pa = clamp(Math.max(ca, ca + growth), ca, 97);

    // 신체
    const [hLo, hHi] = HEIGHT[pos];
    const height = rng.int(hLo, hHi);
    const weight = Math.round((height - 100) * 0.92 + (attrs.str - 50) * 0.18 + rng.normal(0, 4));

    // 경력 & 계약
    const entryAge = Math.min(age, rng.int(19, 22));
    const yearsPro = age - entryAge;
    const contract = makeContract(rng, { ca, age, yearsPro });

    return {
      id, teamId, number, pos, age, height, weight,
      ...makeName(rng, used),
      archetype: arche.name,
      attrs, ca, pa,
      hidden: { work, inj, clutch },
      yearsPro,
      contract,
    };
  }

  function makeContract(rng, { ca, age, yearsPro }) {
    const min = CAP.minSalary(yearsPro);
    const max = CAP.maxSalary(yearsPro);
    if (yearsPro <= 3) {
      // 신인 계약: 드래프트 순위에 따라 고정 (능력 좋을수록 상위 지명 출신)
      const scale = clamp(1.3 + Math.max(0, ca - 45) * 0.32 + rng.normal(0, 0.8), 1.3, 13.5);
      return { salary: round1(scale), years: Math.max(1, 4 - yearsPro), type: '신인 계약', option: yearsPro <= 1 ? '팀 옵션' : null, fixed: true };
    }
    let salary = marketValue(ca) * rng.uni(0.75, 1.3);
    if (age >= 32) salary *= 1 + (age - 31) * 0.06; // 과거 활약으로 받은 계약
    salary = clamp(salary, min, max);
    let years = age >= 33 ? rng.int(1, 2) : age >= 30 ? rng.int(1, 3) : rng.int(1, 5);
    let option = null;
    if (years >= 2) {
      const r = rng.next();
      if (r < 0.15) option = '선수 옵션';
      else if (r < 0.25) option = '팀 옵션';
    }
    return { salary: round1(salary), years, type: '일반 계약', option, fixed: false };
  }

  function labelContract(c, yearsPro) {
    if (c.type === '신인 계약') return;
    if (c.salary >= CAP.maxSalary(yearsPro) - 0.05) c.type = '맥스 계약';
    else if (c.salary <= CAP.minSalary(yearsPro) + 0.05) c.type = '최소 연봉';
    else c.type = '일반 계약';
  }

  /* ---------- 팀 전력 ---------- */
  const RATING_WEIGHTS = [1.0, 0.95, 0.9, 0.85, 0.8, 0.6, 0.5, 0.4, 0.25, 0.15];
  function teamRating(players) {
    const top = players.map((p) => p.ca).sort((a, b) => b - a).slice(0, RATING_WEIGHTS.length);
    let s = 0, w = 0;
    top.forEach((ca, i) => { s += ca * RATING_WEIGHTS[i]; w += RATING_WEIGHTS[i]; });
    return s / w;
  }

  /* ---------- 리그 생성 ---------- */
  // confs: ['W'] = 예전 서부 15팀 리그 (같은 리그 번호면 예전과 똑같이 만들어짐), 기본은 30팀
  function generateLeague(seed, confs) {
    confs = confs || ALL_CONFS;
    const BASE = teamsFor(confs);
    const rng = makeRng(seed);
    const used = new Set();
    let pid = 0;
    const superstarTeams = new Set(rng.shuffle(BASE.map((t) => t.id)).slice(0, Math.round(BASE.length * 4 / 15)));

    const teams = BASE.map((t) => {
      const teamMod = rng.normal(0, 3.5);
      const positions = rng.shuffle(['PG', 'PG', 'PG', 'SG', 'SG', 'SG', 'SF', 'SF', 'SF', 'PF', 'PF', 'PF', 'C', 'C', 'C']);
      const numbers = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 41, 42, 44, 45, 50, 55, 77, 88]);
      const players = SLOTS.map((slot, i) => {
        let target = rng.normal(slot.mean, slot.sd) + teamMod;
        if (i === 0 && superstarTeams.has(t.id)) target += rng.uni(5, 9);
        target = clamp(target, 35, 93);
        let age;
        if (slot.age === 'bench') {
          age = rng.chance(0.55) ? rng.int(19, 23) : rng.int(26, 35);
        } else {
          age = rng.int(slot.age[0], slot.age[1]);
        }
        return makePlayer(rng, { pos: positions[i], target, age, used, id: `p${++pid}`, teamId: t.id, number: numbers[i] });
      });

      // 팀 총연봉이 현실적인 범위에 오도록 일반 계약을 조정 (대형 시장일수록 더 많이 씀)
      const targetPayroll = clamp(rng.normal(190 + (t.market - 2) * 9, 17), 145, 235);
      const fixed = players.filter((p) => p.contract.fixed).reduce((s, p) => s + p.contract.salary, 0);
      const variable = players.filter((p) => !p.contract.fixed).reduce((s, p) => s + p.contract.salary, 0);
      const factor = clamp((targetPayroll - fixed) / variable, 0.6, 1.7);
      for (const p of players) {
        if (p.contract.fixed) continue;
        // 총연봉 맞추기로 깎아도 시세의 55% 아래로는 내리지 않는다 (실력 좋은 선수가 헐값이 되지 않게)
        const floor = marketValue(p.ca) * 0.55;
        p.contract.salary = round1(clamp(Math.max(p.contract.salary * factor, floor), CAP.minSalary(p.yearsPro), CAP.maxSalary(p.yearsPro)));
        labelContract(p.contract, p.yearsPro);
      }
      for (const p of players) delete p.contract.fixed;
      return players;
    });

    const players = teams.flat();
    const league = { seed, season: CAP.season, confs: confs.slice(), teams: [], players, teamState: {}, picks: [] };
    return refreshLeague(league);
  }

  /* ---------- 팀 다시 계산 (트레이드·계약 뒤) ---------- */
  // 선수 목록(teamId)과 팀별 상태(방출 선수 잔여 연봉 등)로 팀을 다시 만든다.
  /* ---------- 계약 종류 (1.43): 정식(std) · 투웨이(tw) · Exhibit 10(e10) ----------
     team.players = 정식 계약 선수 (로스터 15명·연봉 총액·트레이드 기준, G리그로 보낸 선수 포함)
     team.active  = 경기에 나서는 선수 (G리그로 보낸 선수 빼고, 콜업된 투웨이 · 캠프의 Exhibit 10 더함)
     team.twoWay / team.e10 = 투웨이 · Exhibit 10 선수, team.glAff = G리그 산하팀만 뛰는 선수 (NBA 계약 없음, teamId 'FA') */
  const kindOf = (p) => (p.contract && p.contract.kind) || 'std';
  // G리그 산하팀 이름 (1.44, 사용자가 정함)
  const GL_TEAMS = {
    BOS: ['메인', '켈틱스'], BKN: ['롱아일랜드', '림스'], NYB: ['웨스트체스터', '브릿지스'], PHI: ['델라웨어', '미니트맨'], TOR: ['905', '티렉스'],
    CHI: ['윈디시티', '옥슨'], CLE: ['클리블랜드', '러시'], DET: ['모터시티', '랠리'], IND: ['노블스빌', '블래스트'], MIL: ['위스콘신', '팩'],
    ATL: ['칼리지파크', '스카이팔콘스'], CHA: ['그린즈버러', '하이브'], MIA: ['수폴스', '에어로포스'], ORL: ['오세올라', '미스틱스'], WAS: ['캐피털시티', '그루브'],
    DEN: ['그랜드래피즈', '플래티넘'], MIN: ['아이오와', '다이어울브스'], OKC: ['오클라호마시티', '코발트'], POR: ['립시티', '믹스테이프'], UTA: ['솔트레이크시티', '코메츠'],
    GSS: ['산타크루즈', '세이버스'], LAG: ['샌디에이고', '갤리온스'], LAO: ['코첼라밸리', '오션스'], PHX: ['밸리', '문즈'], SAC: ['스톡턴', '모나크스'],
    DAL: ['텍사스', '히어로즈'], HOU: ['리오그란데밸리', '래틀러스'], MEM: ['멤피스', '그라인드'], NOH: ['레이크타운', '플리트'], SAL: ['오스틴', '라소스'],
  };
  const glTeam = (id) => { const x = GL_TEAMS[id]; return x ? { city: x[0], name: x[1], full: `${x[0]} ${x[1]}` } : { city: '', name: 'G리그', full: 'G리그 산하팀' }; };
  const TWO_WAY = {
    slots: 3,
    games: 50,
    maxYearsPro: 4, // NBA 경력 4년 이하만
    salary: () => round1(CAP.minSalary(0) * 0.5), // 경력 0년 최소 연봉의 절반
  };
  const E10 = {
    max: 6,
    camp: 21, // 오프시즌 전체 로스터 상한 (정식 + 투웨이 + Exhibit 10)
    bonus: () => Math.round((0.075 * CAP.cap) / 136.021 * 1000) / 1000, // 2023-24 $75,000을 샐러리캡 비율로
    days: 60, // 방출 뒤 G리그 산하팀에서 60일을 뛰면 보너스
  };
  function assembleTeams(players, teamState, names, confs, opts) {
    teamState = teamState || {};
    names = names || {};
    const noTW = !!(opts && opts.noTW); // 플레이오프에는 투웨이 출전 불가
    const teams = teamsFor(confs).map((base) => {
      const t = Object.assign({}, base, names[base.id] || {}); // 사용자가 바꾼 도시·이름·약칭
      const all = players.filter((p) => p.teamId === t.id);
      const ps = all.filter((p) => kindOf(p) === 'std');
      const twoWay = all.filter((p) => kindOf(p) === 'tw');
      const e10 = all.filter((p) => kindOf(p) === 'e10');
      const glAff = players.filter((p) => p.teamId === 'FA' && p.glTeam === t.id);
      const active = ps.filter((p) => !p.gl).concat(noTW ? [] : twoWay.filter((p) => !p.gl), e10);
      const dead = (teamState[t.id] && teamState[t.id].dead) || [];
      const payroll = round1(ps.reduce((s, p) => s + p.contract.salary, 0) + dead.reduce((s, d) => s + d.salary, 0));
      const twPay = round1(twoWay.reduce((s, p) => s + p.contract.salary, 0)); // 투웨이 연봉: 캡에는 안 들어가고 지출만
      const avgAge = ps.reduce((s, p) => s + p.age, 0) / Math.max(1, ps.length);
      return { ...t, players: ps, active, twoWay, e10, glAff, dead, payroll, twPay, rating: teamRating(active.length >= 8 ? active : ps), avgAge, coach: (teamState[t.id] && teamState[t.id].coach) || null, staff: staffOf(teamState, t.id) };
    });
    // 전력 순위 & 팀 상황
    teams.slice().sort((a, b) => b.rating - a.rating).forEach((t, i) => {
      t.rank = i + 1;
      t.status = i < teams.length * 4 / 15 ? '우승 도전' : i < teams.length * 10 / 15 ? '플레이오프 경쟁' : '리빌딩';
    });
    return teams;
  }

  function refreshLeague(league) {
    league.confs = league.confs || ['W'];
    league.teams = assembleTeams(league.players, league.teamState, league.teamNames, league.confs, { noTW: !!league.noTW });
    return league;
  }

  /* ---------- 자유계약 선수 풀 ---------- */
  // 시즌 시작 때 어느 팀에도 없는 선수들. 같은 리그 번호면 같은 선수들이 나온다.
  function makeFreeAgents(seed, existing, k) {
    k = k || 1; // 팀 수 배율 (15팀 1, 30팀 2)
    const rng = makeRng((seed ^ 0x5FA11) >>> 0);
    const used = new Set(existing.map((p) => p.name));
    const plan = []
      .concat(Array(3 * k).fill({ mean: 60, sd: 2.5, age: [28, 34] }))
      .concat(Array(8 * k).fill({ mean: 51, sd: 2.5, age: [24, 33] }))
      .concat(Array(7 * k).fill({ mean: 44, sd: 3, age: [19, 23] }));
    return plan.map((slot, i) => {
      const age = rng.int(slot.age[0], slot.age[1]);
      const target = clamp(rng.normal(slot.mean, slot.sd), 35, 70);
      const p = makePlayer(rng, { pos: rng.pick(POSITIONS), target, age, used, id: `fa${i + 1}`, teamId: 'FA', number: null });
      p.contract = null;
      p.fa = { base: round1(Math.max(CAP.minSalary(p.yearsPro), marketValue(p.ca) * rng.uni(0.6, 0.9))), years: age >= 32 ? 1 : age >= 29 ? rng.int(1, 2) : rng.int(1, 3) };
      return p;
    });
  }


  /* ---------- 오프시즌: 성장·노화 (6단계) ---------- */
  // 나이·잠재력·성실성·출전 시간에 따라 능력치가 오르내린다. 결과로 현재 능력 변화량을 돌려준다.
  /* ---------- 코치진 (감독 · 육성 코치진) ----------
     단계 1~5, 3단계가 리그 평균(효과 0). 비용은 시즌 전체 $M. */
  const STAFF = {
    coach: {
      cost: { 1: 2, 2: 4, 3: 7, 4: 10, 5: 14 },
      name: { 1: '초보 감독', 2: '무난한 감독', 3: '검증된 감독', 4: '명장', 5: '우승 청부사' },
      aide: { 1: '최소', 2: '기본', 3: '보강', 4: '집중', 5: '최고 수준' }, // 내가 감독일 때 (수석 코치진)
    },
    dev: {
      cost: { 1: 1, 2: 2.5, 3: 4, 4: 6, 5: 9 },
      name: { 1: '최소', 2: '기본', 3: '보강', 4: '집중', 5: '최고 수준' },
    },
  };
  const STAFF_BASE = STAFF.coach.cost[3] + STAFF.dev.cost[3]; // 운영비에서 빼 둔 평균 코치진 비용
  // 경기 운영 (슛 성공률 보정)과 체력 소모 배율
  const coachEdge = (lv) => (lv - 3) * 0.005;
  const fitDrain = (lv) => 1 - (lv - 3) * 0.05;

  // AI 팀 기본값: 큰 시장일수록 많이 쓴다 (팀마다 조금씩 다르게)
  function defaultStaff(team) {
    let h = 0;
    for (const ch of String(team.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const base = { 3: 4, 2: 3, 1: 2 }[team.market] || 3;
    return { coach: clamp(base + (h % 3) - 1, 1, 5), dev: clamp(base + ((h >> 3) % 3) - 1, 1, 5) };
  }

  // 팀의 코칭스태프 수준: 감독(hc)·육성 코치(dc) 인물이 있으면 그 능력, 없으면 예전 단계 값
  function staffOf(teamState, id) {
    const ts = teamState && teamState[id];
    const s = ts && ts.staff;
    return {
      coach: (ts && ts.hc && ts.hc.lv) || (s && s.coach) || 3,
      dev: (ts && ts.dc && ts.dc.lv) || (s && s.dev) || 3,
      cStyle: (ts && ts.hc && ts.hc.style) || 'balance',
      dStyle: (ts && ts.dc && ts.dc.style) || 'none',
    };
  }

  /* ---------- 코칭스태프 인물 (감독 · 육성 코치) ----------
     lv 1.0~5.0 (별 개수), 스타일, 연봉($M/시즌), 남은 계약(years, 이번 시즌 포함), 경력 */
  const COACH_STYLES = {
    offense: { name: '공격 농구', text: '우리 슛 성공률 +0.3%p, 대신 상대 슛도 +0.1%p' },
    defense: { name: '수비 농구', text: '상대 슛 성공률 −0.3%p, 대신 우리 슛도 −0.1%p' },
    tempo: { name: '빠른 농구', text: '공격을 빨리 해서 경기당 공격 횟수가 늘어요 (AI 감독일 때만)' },
    develop: { name: '육성 전문', text: '젊은 선수가 더 성장하고 베테랑도 조금 덜 늙어요' },
    balance: { name: '균형', text: '특별한 색깔 없이 고르게 운영해요' },
  };
  const DEV_STYLES = {
    youth: { name: '유망주 육성', text: '25세 이하 성장 효과가 크고, 베테랑 관리는 약해요' },
    veteran: { name: '베테랑 관리', text: '29세 이상이 덜 늙고, 유망주 성장 효과는 약해요' },
    fitness: { name: '체력 트레이닝', text: '경기 중 체력이 6% 덜 떨어져요' },
  };
  // 능력 → 요구 연봉 (단계 비용표 사이를 이어서)
  function staffValue(role, lv) {
    const c = STAFF[role === 'hc' ? 'coach' : 'dev'].cost;
    const a = Math.max(1, Math.min(5, lv)), lo = Math.floor(a), hi = Math.min(5, lo + 1);
    return c[lo] + (c[hi] - c[lo]) * (a - lo);
  }
  function makeStaffer(rng, league, role, lv, used) {
    league.staffSeq = (league.staffSeq || 0) + 1;
    const { name } = makeName(rng, used);
    const L = Math.round(clamp(lv, 1, 5) * 10) / 10;
    const age = role === 'hc' ? rng.int(38, 64) : rng.int(32, 60);
    const styles = Object.keys(role === 'hc' ? COACH_STYLES : DEV_STYLES);
    const x = {
      id: `S${league.staffSeq}`, role, name, age, lv: L, style: rng.pick(styles),
      exp: Math.max(0, Math.round((age - (role === 'hc' ? 36 : 30)) * rng.uni(0.3, 0.8))), // 그동안의 지도자 경력(년)
      salary: 0, years: 0, career: { seasons: 0, w: 0, l: 0, titles: 0 }, tenure: { seasons: 0, w: 0, l: 0 },
    };
    askFor(x, rng);
    return x;
  }
  // 영입·재계약 때 요구 조건
  function askFor(x, rng) {
    const r = rng ? rng.uni(0.92, 1.12) : 1;
    x.ask = { salary: Math.round(staffValue(x.role, x.lv) * r * 10) / 10, years: x.lv >= 3.8 ? 4 : x.lv >= 2.8 ? 3 : 2 };
    return x.ask;
  }
  function staffUsedNames(league) {
    const used = new Set(league.players.map((p) => p.name));
    for (const ts of Object.values(league.teamState || {})) { if (ts.hc) used.add(ts.hc.name); if (ts.dc) used.add(ts.dc.name); }
    for (const x of league.coachPool || []) used.add(x.name);
    return used;
  }
  function signStaffer(ts, x, salary, years) {
    x.salary = salary; x.years = years; x.expiring = false; x.interim = !!x.interim;
    x.tenure = { seasons: 0, w: 0, l: 0 };
    delete x.ask;
    ts[x.role] = x;
  }
  // 후보 명단 채우기 (역할별 n명, 고르게 섞인 능력)
  function fillPool(league, rng, n) {
    league.coachPool = league.coachPool || [];
    const used = staffUsedNames(league);
    for (const role of ['hc', 'dc']) {
      let have = league.coachPool.filter((x) => x.role === role).length;
      while (have < n) {
        league.coachPool.push(makeStaffer(rng, league, role, clamp(rng.normal(2.9, 0.95), 1, 5), used));
        have++;
      }
    }
  }
  // 예전 저장(단계만 있던 때)이나 새 리그: 모든 팀에 인물을 앉히고 후보 명단을 만든다
  function ensureStaff(league) {
    const rng = makeRng(((league.seed >>> 0) ^ 0x5f3759df) >>> 0);
    const used = staffUsedNames(league);
    for (const t of teamsFor(league.confs || ['W'])) {
      const ts = league.teamState[t.id];
      if (!ts) continue;
      const base = ts.staff || defaultStaff(t);
      for (const [role, key] of [['hc', 'coach'], ['dc', 'dev']]) {
        if (ts[role]) continue;
        const x = makeStaffer(rng, league, role, clamp(base[key] + rng.uni(-0.4, 0.4), 1, 5), used);
        signStaffer(ts, x, x.ask.salary, rng.int(1, 3));
      }
    }
    if (!league.coachPool || !league.coachPool.length) fillPool(league, rng, 10);
  }

  // devBonus: 육성 코치진 단계 - 3 (시즌 평균), 어린 선수는 더 자라고 베테랑은 덜 늙는다
  function developPlayer(p, rng, minutesPerGame, devBonus) {
    const age = p.age + 1;
    const room = Math.max(0, p.pa - p.ca);
    let d;
    if (age <= 21) d = rng.uni(1, 4) + room * 0.15;
    else if (age <= 23) d = rng.uni(0.5, 3.5) + room * 0.13;
    else if (age <= 26) d = rng.uni(-1, 2) + room * 0.12;
    else if (age <= 29) d = rng.uni(-2, 1) + room * 0.08;
    else if (age <= 31) d = rng.uni(-3.5, 0);
    else if (age <= 33) d = rng.uni(-5, -1);
    else d = rng.uni(-7, -2.5);
    d += (p.hidden.work - 10) * 0.15;
    if (minutesPerGame != null) {
      if (age <= 25 && minutesPerGame >= 24) d += 0.8;
      if (age <= 23 && minutesPerGame < 8) d -= 0.6;
    }
    const b = devBonus || 0;
    if (age <= 25) d += b * 0.35;
    else if (age >= 29) d += b * 0.25;
    if (d > 0) d = Math.min(d, room + 0.5);
    for (const a of ATTRS) {
      let x = d + rng.normal(0, 1.2);
      if (a.group === 'phy') {
        if (age >= 29) x -= (age - 28) * 0.5;
        if (age <= 22 && a.key === 'str') x += 1;
      } else if (age >= 30) {
        x += 0.3; // 기술은 신체보다 천천히 떨어진다
      }
      p.attrs[a.key] = clamp(Math.round(p.attrs[a.key] + x), 1, 99);
    }
    const before = p.ca;
    p.ca = computeCA(p.attrs, p.pos);
    if (age >= 28) p.pa = Math.max(p.ca, p.pa - Math.max(0, -d) * 0.5 - 0.5);
    if (p.ca > p.pa) p.pa = p.ca;
    p.age = age;
    p.yearsPro += 1;
    if (age >= 31 && rng.chance(0.5)) p.hidden.inj = clamp(p.hidden.inj + 1, 1, 20);
    return { before, after: p.ca, delta: p.ca - before };
  }

  /* ---------- 드래프트 대상 (6단계) ---------- */
  function makeDraftClass(seed, year, existing, size) {
    const n = size || 40, k = n / 40; // 팀 수에 맞춰 (15팀 40명, 30팀 80명)
    const rng = makeRng((Math.imul(seed, 31) + year * 7919) >>> 0);
    const used = new Set(existing.map((p) => p.name));
    const out = [];
    for (let i = 0; i < n; i++) {
      const target = i < 3 * k ? rng.normal(54, 3) : i < 10 * k ? rng.normal(49, 3) : i < 22 * k ? rng.normal(45, 3) : rng.normal(41, 3);
      const age = rng.pick([19, 19, 19, 20, 20, 21, 22]);
      const p = makePlayer(rng, { pos: rng.pick(POSITIONS), target: clamp(target, 35, 66), age, used, id: `d${year}_${i + 1}`, teamId: 'DRAFT', number: null });
      const growth = (i < 3 * k ? rng.uni(16, 28) : i < 10 * k ? rng.uni(12, 24) : i < 22 * k ? rng.uni(8, 20) : rng.uni(4, 16)) + (p.hidden.work - 10) * 0.6;
      p.pa = clamp(p.ca + growth, p.ca, 96);
      p.yearsPro = 0;
      p.contract = null;
      p.draft = { year };
      out.push(p);
    }
    return rng.shuffle(out);
  }

  // G리그급 유망주 (1.43): 드래프트에 안 뽑힌 20~24세. 투웨이·Exhibit 10 후보가 된다
  function makeGProspects(seed, tag, existing, n) {
    const rng = makeRng((Math.imul(seed ^ 0x6C1A, 2654435761) + Math.imul(String(tag).length + 7, 97) + (parseInt(String(tag).replace(/\D/g, ''), 10) || 0) * 131) >>> 0);
    const used = new Set(existing.map((p) => p.name));
    const out = [];
    for (let i = 0; i < n; i++) {
      const age = rng.pick([20, 21, 21, 22, 22, 23, 24]);
      const p = makePlayer(rng, { pos: rng.pick(POSITIONS), target: clamp(rng.normal(42, 3.5), 34, 52), age, used, id: `g${tag}_${i + 1}`, teamId: 'FA', number: null });
      p.pa = clamp(p.ca + rng.uni(4, 18) + (p.hidden.work - 10) * 0.5, p.ca, 80);
      p.yearsPro = 0;
      p.contract = null;
      p.fa = { base: CAP.minSalary(0), years: 2 };
      out.push(p);
    }
    return out;
  }

  const League = {
    CAP, PAYROLL_ZONES, payrollZone, CONFERENCES, DIVISIONS, TEAMS, ALL_CONFS, teamsFor, MARKET_LABEL,
    POSITIONS, POS_NAME, ATTRS, HIDDEN, GROUPS, ARCHETYPES, WEIGHT, HEIGHT,
    toDisplay, toStars, seasonLabel, marketValue,
    generateLeague, makeRng, refreshLeague, makeFreeAgents, teamRating,
    computeCA, developPlayer, makeDraftClass, makeGProspects,
    STAFF, STAFF_BASE, coachEdge, fitDrain, staffOf, defaultStaff, kindOf, TWO_WAY, E10, GL_TEAMS, glTeam,
    COACH_STYLES, DEV_STYLES, staffValue, makeStaffer, askFor, signStaffer, fillPool, ensureStaff, staffUsedNames,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = League;
  else root.League = League;
})(typeof globalThis !== 'undefined' ? globalThis : this);
