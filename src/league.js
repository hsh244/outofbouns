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
  // 2.13: 실제 NBA 팀 이름·색 (사용자 매핑표 NBA_G리그_팀_매핑표.xlsx). 팀 ID는 저장 호환을 위해 그대로, 화면 약칭은 abbr
  const TEAMS = [
    { id: 'DEN', conf: 'W', city: '덴버', name: '너게츠', div: 'NW', color: '#0E2240', market: 2 },
    { id: 'MIN', conf: 'W', city: '미네소타', name: '팀버울브스', div: 'NW', color: '#236192', market: 2 },
    { id: 'OKC', conf: 'W', city: '오클라호마시티', name: '선더', div: 'NW', color: '#007AC1', market: 1 },
    { id: 'POR', conf: 'W', city: '포틀랜드', name: '트레일블레이저스', div: 'NW', color: '#E03A3E', market: 2 },
    { id: 'UTA', conf: 'W', city: '유타', name: '재즈', div: 'NW', color: '#4B2A8C', market: 1 },
    { id: 'GSS', abbr: 'GSW', conf: 'W', city: '골든스테이트', name: '워리어스', div: 'PAC', color: '#1D428A', market: 3 },
    { id: 'LAG', abbr: 'LAC', conf: 'W', city: 'LA', name: '클리퍼스', div: 'PAC', color: '#C8102E', market: 3 },
    { id: 'LAO', abbr: 'LAL', conf: 'W', city: '로스앤젤레스', name: '레이커스', div: 'PAC', color: '#552583', market: 3 },
    { id: 'PHX', conf: 'W', city: '피닉스', name: '선즈', div: 'PAC', color: '#E56020', market: 2 },
    { id: 'SAC', conf: 'W', city: '새크라멘토', name: '킹스', div: 'PAC', color: '#5A2D81', market: 2 },
    { id: 'DAL', conf: 'W', city: '댈러스', name: '매버릭스', div: 'SW', color: '#0053BC', market: 3 },
    { id: 'HOU', conf: 'W', city: '휴스턴', name: '로키츠', div: 'SW', color: '#CE1141', market: 3 },
    { id: 'MEM', conf: 'W', city: '멤피스', name: '그리즐리스', div: 'SW', color: '#5D76A9', market: 1 },
    { id: 'NOH', abbr: 'NOP', conf: 'W', city: '뉴올리언스', name: '펠리컨스', div: 'SW', color: '#0C2340', market: 1 },
    { id: 'SAL', abbr: 'SAS', conf: 'W', city: '샌안토니오', name: '스퍼스', div: 'SW', color: '#3B3F44', market: 1 },
    // 동부 (7단계 추가)
    { id: 'BOS', conf: 'E', city: '보스턴', name: '셀틱스', div: 'ATC', color: '#007A33', market: 3 },
    { id: 'BKN', conf: 'E', city: '브루클린', name: '네츠', div: 'ATC', color: '#2B2B2B', market: 3 },
    { id: 'NYB', abbr: 'NYK', conf: 'E', city: '뉴욕', name: '닉스', div: 'ATC', color: '#F58426', market: 3 },
    { id: 'PHI', conf: 'E', city: '필라델피아', name: '세븐티식서스', div: 'ATC', color: '#006BB6', market: 3 },
    { id: 'TOR', conf: 'E', city: '토론토', name: '랩터스', div: 'ATC', color: '#BA0C2F', market: 2 },
    { id: 'CHI', conf: 'E', city: '시카고', name: '불스', div: 'CEN', color: '#CE1141', market: 3 },
    { id: 'CLE', conf: 'E', city: '클리블랜드', name: '캐벌리어스', div: 'CEN', color: '#860038', market: 1 },
    { id: 'DET', conf: 'E', city: '디트로이트', name: '피스턴스', div: 'CEN', color: '#C8102E', market: 2 },
    { id: 'IND', conf: 'E', city: '인디애나', name: '페이서스', div: 'CEN', color: '#002D62', market: 1 },
    { id: 'MIL', conf: 'E', city: '밀워키', name: '벅스', div: 'CEN', color: '#00471B', market: 1 },
    { id: 'ATL', conf: 'E', city: '애틀랜타', name: '호크스', div: 'SE', color: '#E03A3E', market: 2 },
    { id: 'CHA', conf: 'E', city: '샬럿', name: '호네츠', div: 'SE', color: '#00788C', market: 1 },
    { id: 'MIA', conf: 'E', city: '마이애미', name: '히트', div: 'SE', color: '#98002E', market: 2 },
    { id: 'ORL', conf: 'E', city: '올랜도', name: '매직', div: 'SE', color: '#0077C0', market: 1 },
    { id: 'WAS', conf: 'E', city: '워싱턴', name: '위저즈', div: 'SE', color: '#002B5C', market: 2 },
  ];
  // 이 리그에 들어 있는 팀들 (예전 저장은 서부만)
  const ALL_CONFS = ['W', 'E'];
  const teamsFor = (confs) => TEAMS.filter((t) => (confs || ['W']).includes(t.conf));
  const MARKET_LABEL = { 3: '대형 시장', 2: '중형 시장', 1: '소형 시장' };

  /* ---------- 포지션 & 능력치 ---------- */
  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const POS_NAME = { PG: '포인트가드', SG: '슈팅가드', SF: '스몰포워드', PF: '파워포워드', C: '센터' };

  // 2.00: 2K식 20개 능력치 (내부도 25~99로 저장)
  const ATTRS = [
    { key: 'close', name: '근거리 슛', group: 'fin' },
    { key: 'layup', name: '드라이빙 레이업', group: 'fin' },
    { key: 'ddunk', name: '드라이빙 덩크', group: 'fin' },
    { key: 'sdunk', name: '스탠딩 덩크', group: 'fin' },
    { key: 'post', name: '포스트 컨트롤', group: 'fin' },
    { key: 'mid', name: '중거리슛', group: 'sht' },
    { key: 'three', name: '3점슛', group: 'sht' },
    { key: 'ft', name: '자유투', group: 'sht' },
    { key: 'intD', name: '골밑 수비', group: 'def' },
    { key: 'perD', name: '외곽 수비', group: 'def' },
    { key: 'stl', name: '스틸', group: 'def' },
    { key: 'blk', name: '블록', group: 'def' },
    { key: 'pass', name: '패스 정확도', group: 'pm' },
    { key: 'handle', name: '볼 핸들링', group: 'pm' },
    { key: 'dreb', name: '수비 리바운드', group: 'reb' },
    { key: 'oreb', name: '공격 리바운드', group: 'reb' },
    { key: 'spd', name: '속도', group: 'phy' },
    { key: 'agi', name: '민첩성', group: 'phy' },
    { key: 'str', name: '힘', group: 'phy' },
    { key: 'vert', name: '점프력', group: 'phy' },
  ];
  const GROUPS = { fin: '마무리', sht: '슈팅', def: '수비', pm: '플레이메이킹', reb: '리바운드', phy: '피지컬' };
  const ATTR_MIN = 25, ATTR_MAX = 99;

  // 성향 7개 (1~20): 숫자 대신 말로 보여 준다
  const PERSONA = [
    { key: 'pro', name: '프로의식' },
    { key: 'train', name: '훈련태도' },
    { key: 'loyal', name: '충성심' },
    { key: 'money', name: '금전선호도' },
    { key: 'lead', name: '리더십' },
    { key: 'adapt', name: '적응력' },
    { key: 'dur', name: '내구성(체력)' },
  ];
  // 플레이 성향 (0~100): 공격 방식별로 얼마나 자주 하는지. 화면에는 특성으로만 보인다
  const TEND_KEYS = ['three', 'mid', 'drive', 'post', 'pnr', 'iso', 'cut', 'trans', 'foul', 'pass'];
  const TEND_BASE = {
    PG: { three: 45, mid: 30, drive: 55, post: 5, pnr: 75, iso: 45, cut: 15, trans: 50, foul: 40, pass: 75 },
    SG: { three: 55, mid: 35, drive: 45, post: 8, pnr: 40, iso: 40, cut: 25, trans: 50, foul: 35, pass: 45 },
    SF: { three: 45, mid: 30, drive: 40, post: 15, pnr: 20, iso: 30, cut: 35, trans: 45, foul: 35, pass: 35 },
    PF: { three: 30, mid: 25, drive: 25, post: 35, pnr: 8, iso: 15, cut: 50, trans: 35, foul: 40, pass: 30 },
    C: { three: 10, mid: 15, drive: 15, post: 50, pnr: 3, iso: 8, cut: 65, trans: 25, foul: 45, pass: 25 },
  };
  // 플레이 성향이 기대는 능력치
  const TEND_ATTR = {
    three: (a) => a.three - 10, mid: (a) => a.mid - 8, drive: (a) => (a.layup + a.ddunk + a.spd) / 3, post: (a) => a.post,
    pnr: (a) => (a.handle + a.pass) / 2, iso: (a) => a.handle, cut: (a) => (a.sdunk + a.close) / 2, trans: (a) => a.spd,
    foul: (a) => (a.str + a.layup) / 2, pass: (a) => a.pass,
  };

  // 포지션별 기본 성향 (내부 점수 보정)
  const OFFSET = {
    PG: { close: -2, layup: 4, ddunk: -6, sdunk: -16, post: -16, mid: 3, three: 4, ft: 6, intD: -14, perD: 3, stl: 6, blk: -16, pass: 12, handle: 14, dreb: -12, oreb: -14, spd: 10, agi: 10, str: -12, vert: 0 },
    SG: { close: 0, layup: 3, ddunk: 0, sdunk: -12, post: -12, mid: 6, three: 9, ft: 6, intD: -10, perD: 5, stl: 4, blk: -12, pass: 2, handle: 5, dreb: -8, oreb: -10, spd: 6, agi: 6, str: -6, vert: 3 },
    SF: { close: 2, layup: 3, ddunk: 4, sdunk: -4, post: -4, mid: 3, three: 3, ft: 1, intD: -2, perD: 5, stl: 2, blk: -4, pass: -1, handle: 0, dreb: -1, oreb: -2, spd: 2, agi: 2, str: 1, vert: 4 },
    PF: { close: 5, layup: 0, ddunk: 3, sdunk: 7, post: 4, mid: 0, three: -4, ft: -4, intD: 6, perD: -3, stl: -4, blk: 4, pass: -5, handle: -8, dreb: 8, oreb: 7, spd: -4, agi: -5, str: 8, vert: 3 },
    C: { close: 8, layup: -5, ddunk: -2, sdunk: 13, post: 8, mid: -6, three: -14, ft: -10, intD: 13, perD: -9, stl: -8, blk: 13, pass: -6, handle: -15, dreb: 15, oreb: 14, spd: -10, agi: -10, str: 14, vert: 2 },
  };

  // 포지션별 '현재 능력' 계산 가중치
  const WEIGHT = {
    PG: { close: 0.4, layup: 0.5, ddunk: 0.1, sdunk: 0.05, post: 0.05, mid: 0.8, three: 1.1, ft: 0.3, intD: 0.1, perD: 0.9, stl: 0.5, blk: 0.1, pass: 1.4, handle: 1.3, dreb: 0.2, oreb: 0.1, spd: 0.9, agi: 0.5, str: 0.2, vert: 0.3 },
    SG: { close: 0.4, layup: 0.5, ddunk: 0.2, sdunk: 0.05, post: 0.05, mid: 1.0, three: 1.4, ft: 0.3, intD: 0.2, perD: 1.0, stl: 0.5, blk: 0.2, pass: 0.7, handle: 0.8, dreb: 0.3, oreb: 0.15, spd: 0.8, agi: 0.5, str: 0.3, vert: 0.4 },
    SF: { close: 0.4, layup: 0.5, ddunk: 0.3, sdunk: 0.1, post: 0.15, mid: 0.9, three: 1.0, ft: 0.3, intD: 0.5, perD: 1.0, stl: 0.4, blk: 0.3, pass: 0.7, handle: 0.6, dreb: 0.45, oreb: 0.25, spd: 0.7, agi: 0.4, str: 0.5, vert: 0.6 },
    PF: { close: 0.5, layup: 0.3, ddunk: 0.2, sdunk: 0.4, post: 0.4, mid: 0.6, three: 0.6, ft: 0.2, intD: 1.0, perD: 0.6, stl: 0.3, blk: 0.6, pass: 0.5, handle: 0.3, dreb: 0.8, oreb: 0.5, spd: 0.5, agi: 0.3, str: 0.9, vert: 0.6 },
    C: { close: 0.5, layup: 0.2, ddunk: 0.1, sdunk: 0.5, post: 0.5, mid: 0.4, three: 0.3, ft: 0.2, intD: 1.3, perD: 0.4, stl: 0.2, blk: 1.0, pass: 0.5, handle: 0.2, dreb: 0.9, oreb: 0.6, spd: 0.3, agi: 0.2, str: 1.1, vert: 0.6 },
  };

  // 선수 유형 (포지션별 4가지): mod = 능력치 보정, tend = 플레이 성향 보정
  const ARCHETYPES = {
    PG: [
      { name: '플로어 제너럴', mod: { pass: 10, handle: 4, layup: -4 }, tend: { pnr: 15, pass: 15, three: -5, drive: -5 } },
      { name: '득점형 가드', mod: { three: 5, mid: 7, layup: 5, pass: -5 }, tend: { iso: 15, mid: 10, three: 5, pass: -10 } },
      { name: '수비형 가드', mod: { perD: 10, stl: 8, agi: 5, three: -5, mid: -3 }, tend: { pnr: -10, iso: -10, trans: 10 } },
      { name: '돌파형 가드', mod: { layup: 9, ddunk: 5, spd: 6, three: -7 }, tend: { drive: 20, foul: 15, three: -10 } },
    ],
    SG: [
      { name: '슈터', mod: { three: 12, ft: 6, mid: 4, layup: -5, handle: -3 }, tend: { three: 25, drive: -10 } },
      { name: '3&D', mod: { three: 7, perD: 9, agi: 4, pass: -5, handle: -5 }, tend: { three: 15, iso: -15, pnr: -15 } },
      { name: '볼핸들러', mod: { handle: 8, pass: 6, mid: 3, perD: -4 }, tend: { pnr: 25, iso: 10 } },
      { name: '슬래셔', mod: { layup: 10, ddunk: 8, vert: 6, spd: 4, three: -8 }, tend: { drive: 25, foul: 10, three: -15 } },
    ],
    SF: [
      { name: '3&D 윙', mod: { three: 7, perD: 8, handle: -5 }, tend: { three: 15, iso: -10 } },
      { name: '득점형 윙', mod: { mid: 7, layup: 5, three: 3, perD: -5 }, tend: { iso: 20, mid: 10 } },
      { name: '포인트 포워드', mod: { pass: 10, handle: 8, three: -4 }, tend: { pnr: 25, pass: 20 } },
      { name: '운동능력형 윙', mod: { vert: 9, ddunk: 9, spd: 6, layup: 5, three: -6 }, tend: { drive: 15, trans: 20, cut: 10 } },
    ],
    PF: [
      { name: '스트레치 4', mod: { three: 14, mid: 6, dreb: -6, oreb: -6, intD: -4, post: -6 }, tend: { three: 35, post: -20, cut: -15 } },
      { name: '수비형 빅', mod: { intD: 9, blk: 6, dreb: 5, three: -6, mid: -4 }, tend: { post: -10 } },
      { name: '파워 포워드', mod: { str: 8, post: 8, close: 6, sdunk: 6, dreb: 6, three: -8 }, tend: { post: 20, foul: 15, three: -10 } },
      { name: '다재다능 포워드', mod: { pass: 7, handle: 5, perD: 4, intD: -3 }, tend: { pass: 15, drive: 10 } },
    ],
    C: [
      { name: '림 프로텍터', mod: { blk: 12, intD: 9, three: -6, pass: -3 }, tend: { cut: 10, post: -10 } },
      { name: '스트레치 빅', mod: { three: 16, mid: 8, ft: 8, blk: -6, dreb: -4, oreb: -4 }, tend: { three: 40, post: -20, cut: -25 } },
      { name: '플레이메이킹 빅', mod: { pass: 12, handle: 5, mid: 4, vert: -4 }, tend: { pass: 25, post: 10 } },
      { name: '리바운더', mod: { dreb: 12, oreb: 12, str: 7, intD: 4, three: -6 }, tend: { cut: 15, three: -5 } },
    ],
  };

  // 특성: 플레이 성향과 능력치가 두드러질 때 붙는 이름표 (점수 1 이상이면 붙는다)
  const TRAITS = [
    { key: 'catchShoot', name: '캐치앤슛 저격수', test: (p) => Math.min((p.tend.three - 55) / 10, (p.attrs.three - 68) / 8) },
    { key: 'corner', name: '코너 3점 전문', test: (p) => Math.min((p.tend.three - 50) / 10, (p.attrs.three - 66) / 8, (62 - p.attrs.handle) / 5) },
    { key: 'pullup', name: '풀업 슈터', test: (p) => Math.min((p.attrs.three - 66) / 8, (p.attrs.handle - 64) / 6, ((p.tend.iso + p.tend.pnr) / 2 - 30) / 10) },
    { key: 'pnr', name: '픽앤롤 지휘자', test: (p) => Math.min((p.tend.pnr - 55) / 10, (p.attrs.pass - 70) / 8, (p.attrs.handle - 70) / 8) },
    { key: 'rimRunner', name: '림 러너', test: (p) => Math.min((p.tend.cut - 55) / 10, (p.attrs.sdunk - 68) / 8, (p.attrs.vert - 60) / 8) },
    { key: 'slasher', name: '돌파형', test: (p) => Math.min((p.tend.drive - 55) / 10, (p.attrs.layup - 70) / 8, (p.attrs.spd - 65) / 8) },
    { key: 'post', name: '포스트 장인', test: (p) => Math.min((p.tend.post - 45) / 10, (p.attrs.post - 70) / 8) },
    { key: 'transition', name: '속공 질주', test: (p) => Math.min((p.tend.trans - 60) / 10, (p.attrs.spd - 72) / 6) },
    { key: 'foulDrawer', name: '파울 유도', test: (p) => Math.min((p.tend.foul - 55) / 10, ((p.attrs.layup + p.attrs.str) / 2 - 62) / 8) },
    { key: 'ballMover', name: '볼 무브먼트', test: (p) => Math.min((p.tend.pass - 60) / 10, (p.attrs.pass - 72) / 8) },
    { key: 'rebounder', name: '리바운드 사냥꾼', test: (p) => ((p.attrs.dreb + p.attrs.oreb) / 2 - 72) / 6 },
    { key: 'rimProtector', name: '림 프로텍터', test: (p) => Math.min((p.attrs.intD - 72) / 6, (p.attrs.blk - 72) / 6) },
    { key: 'clutch', name: '클러치', test: (p) => (p.clutch - 14) / 2 },
  ];
  function traitsOf(p) {
    return TRAITS.map((t) => ({ key: t.key, name: t.name, s: t.test(p) }))
      .filter((t) => t.s >= 1).sort((a, b) => b.s - a.s).slice(0, 4)
      .map(({ key, name }) => ({ key, name }));
  }

  const HEIGHT = { PG: [183, 196], SG: [190, 201], SF: [198, 206], PF: [203, 211], C: [208, 221] };

  /* ---------- 이름 (모두 가상, 실제 선수 이름은 제외) ---------- */
  // 2.35: 생성 인물 이름은 실제 선수처럼 영어로 (예전 한글 이름과 같은 순서 — 예전 세이브 변환에 씀)
  const US_FIRST = ['Marcus', 'Jamal', 'Tyler', 'Brandon', 'Justin', 'DeShawn', 'Trevon', 'Malik', 'Darius', 'Kyle', 'Jordan', 'Aaron', 'Chris', 'Terrence', 'Danny', 'Rashawn', 'Jalen', 'Isaiah', 'Corey', 'Derrick', 'Bryce', 'Camren', 'Austin', 'Nathan', 'Caleb', 'Ethan', 'Ryan', 'Devin', 'Andre', 'Quentin', 'Travis', 'Logan', 'Colin', 'Darren', 'Keith', 'Grant', 'Hunter', 'Jared', 'Sean', 'Reggie', 'DeAndre', 'Kayden', 'Brody', 'Miles', 'Elijah', 'Zachary', 'Lamar', 'Jermaine', 'Tristan', 'Quincy', 'Wesley', 'Malcolm', 'Omar', 'Jerome', 'Brock', 'Gavin', 'Chase', 'Leland', 'Shaquille', 'Terance', 'Keon', 'Emmanuel', 'Dorian', 'Cedric', 'Lucian', 'Maurice'];
  const US_LAST = ['Johnson', 'Williams', 'Brown', 'Miller', 'Wilson', 'Moore', 'Taylor', 'Anderson', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Thompson', 'Robinson', 'Clark', 'Lewis', 'Walker', 'Hall', 'Allen', 'Young', 'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Nelson', 'Carter', 'Mitchell', 'Roberts', 'Turner', 'Phillips', 'Campbell', 'Parker', 'Evans', 'Edwards', 'Collins', 'Stewart', 'Reed', 'Cook', 'Bell', 'Murphy', 'Bailey', 'Cooper', 'Richardson', 'Cox', 'Howard', 'Ward', 'Brooks', 'Gray', 'Watson', 'Hayes', 'Price', 'Foster', 'Sanders', 'Henderson', 'Coleman', 'Jenkins', 'Perry', 'Powell', 'Long', 'Patterson', 'Hughes', 'Flowers', 'Washington', 'Perkins', 'Holder', 'Crawford', 'Matthews', 'Reynolds', 'Hardin', 'Wells', 'McClain', 'Burnett', 'Graves', 'Okon', 'Langford', 'Winston', 'Diggs'];

  const NATIONS = [
    { id: 'USA', name: '미국', w: 70, first: US_FIRST, last: US_LAST },
    { id: 'CAN', name: '캐나다', w: 6, first: US_FIRST.concat(['Mathieu', 'Olivier', 'Etienne']), last: US_LAST.concat(['Tremblay', 'Gauthier', 'MacKenzie']) },
    { id: 'FRA', name: '프랑스', w: 4, first: ['Theo', 'Baptiste', 'Mathis', 'Hugo', 'Antoine', 'Clement', 'Yann', 'Sandro', 'Malo', 'Noam'], last: ['Martin', 'Bernard', 'Dubois', 'Leroy', 'Moreau', 'Garnier', 'Roussel', 'Pottier', 'Blanc', 'Charles', 'Lefebvre'] },
    { id: 'AUS', name: '호주', w: 3, first: ['Jack', 'Liam', 'Josh', 'Ben', 'Cooper', 'Harrison', 'Max', 'Oscar'], last: ["O'Connor", 'McDonald', 'Kelly', 'Ryan', 'Graham', 'Fletcher', 'Barrett', 'Hawkins'] },
    { id: 'SRB', name: '세르비아', w: 2, first: ['Stefan', 'Milos', 'Marko', 'Uros', 'Boris', 'Lazar', 'Petar', 'Dusan'], last: ['Petrovic', 'Jovanovic', 'Nikolic', 'Stanic', 'Radovic', 'Pavlovic', 'Ilic', 'Todorovic'] },
    { id: 'GER', name: '독일', w: 2, first: ['Jonas', 'Felix', 'Maximilian', 'Leon', 'Niklas', 'Tim', 'Yannick'], last: ['Muller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Wagner', 'Hoffmann', 'Krause'] },
    { id: 'ESP', name: '스페인', w: 2, first: ['Alvaro', 'Javier', 'Sergio', 'Pablo', 'Ivan', 'Jorge', 'Adrian'], last: ['Garcia', 'Lopez', 'Martinez', 'Sanchez', 'Perez', 'Moreno', 'Navarro', 'Romero'] },
    { id: 'NGA', name: '나이지리아', w: 2, first: ['Chidi', 'Emeka', 'Obi', 'Tunde', 'Ifeanyi', 'Kelechi', 'Nnamdi', 'Chukwuma'], last: ['Okonkwo', 'Nwachukwu', 'Onuoha', 'Eze', 'Obasi', 'Adeyemi', 'Oji', 'Obiezze'] },
    { id: 'LTU', name: '리투아니아', w: 1.5, first: ['Matas', 'Domas', 'Mantas', 'Lukas', 'Aivaras'], last: ['Kazlauskas', 'Petrauskas', 'Jankunas', 'Vaitkus', 'Semeska'] },
    { id: 'GRE', name: '그리스', w: 1, first: ['Nikos', 'Dimitris', 'Kostas', 'Giorgos'], last: ['Papadopoulos', 'Karamanis', 'Nikolaidis', 'Georgiou', 'Vasiliou'] },
    { id: 'SLO', name: '슬로베니아', w: 1, first: ['Miha', 'Klemen', 'Blaz', 'Ziga'], last: ['Novak', 'Horvat', 'Kranjec', 'Zeleznik', 'Kovacic'] },
    { id: 'BRA', name: '브라질', w: 1, first: ['Gabriel', 'Rafael', 'Matheus', 'Felipe'], last: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Costa'] },
    { id: 'JPN', name: '일본', w: 1, first: ['Haruto', 'Sota', 'Ren', 'Yuki', 'Daiki', 'Kenta'], last: ['Tanaka', 'Sato', 'Suzuki', 'Takahashi', 'Nakamura', 'Kobayashi'] },
    { id: 'KOR', name: '대한민국', w: 1.5, first: ['Minjun', 'Doyun', 'Junho', 'Hyunwoo', 'Jihoon', 'Taeyun', 'Siwoo', 'Gunwoo'], last: ['Kim', 'Lee', 'Park', 'Choi', 'Jung', 'Kang', 'Yoon', 'Han'] },
  ];
  // 예전(2.34 이하) 한글 이름 → 영어 (같은 순서). 예전 세이브의 생성 인물 이름을 바꿀 때 쓴다.
  const KO_NAMES = {
    US_FIRST: ['마커스', '자말', '타일러', '브랜든', '저스틴', '드숀', '트레본', '말릭', '대리어스', '카일', '조던', '에런', '크리스', '테렌스', '대니', '라숀', '제일런', '아이재아', '코리', '데릭', '브라이스', '캠런', '오스틴', '네이선', '케일럽', '이선', '라이언', '데빈', '앤드레', '퀜틴', '트래비스', '로건', '콜린', '대런', '키스', '그랜트', '헌터', '재러드', '숀', '레지', '디앤드레', '케이든', '브로디', '마일스', '엘리야', '재커리', '라마', '저메인', '트리스턴', '퀸시', '웨슬리', '말콤', '오마르', '제롬', '브록', '개빈', '체이스', '리랜드', '샤킬', '테런스', '키언', '이매뉴얼', '도리안', '세드릭', '루션', '모리스'],
    US_LAST: ['존슨', '윌리엄스', '브라운', '밀러', '윌슨', '무어', '테일러', '앤더슨', '토머스', '잭슨', '화이트', '해리스', '마틴', '톰슨', '로빈슨', '클라크', '루이스', '워커', '홀', '앨런', '영', '킹', '라이트', '스콧', '그린', '베이커', '애덤스', '넬슨', '카터', '미첼', '로버츠', '터너', '필립스', '캠벨', '파커', '에번스', '에드워즈', '콜린스', '스튜어트', '리드', '쿡', '벨', '머피', '베일리', '쿠퍼', '리처드슨', '콕스', '하워드', '워드', '브룩스', '그레이', '왓슨', '헤이스', '프라이스', '포스터', '샌더스', '헨더슨', '콜먼', '젠킨스', '페리', '파월', '롱', '패터슨', '휴스', '플라워스', '워싱턴', '퍼킨스', '홀더', '크로퍼드', '매슈스', '레이놀즈', '하딘', '웰스', '맥클레인', '버넷', '그레이브스', '오콘', '랭퍼드', '윈스턴', '디그스'],
    CAN: [['마티외', '올리비에', '에티엔'], ['트랑블레', '고티에', '맥킨지']],
    FRA: [['테오', '바티스트', '마티스', '위고', '앙투안', '클레망', '얀', '상드로', '말로', '노앙'], ['마르탱', '베르나르', '뒤부아', '르루아', '모로', '가르니에', '루셀', '포르티에', '블랑', '샤를', '르페브르']],
    AUS: [['잭', '리엄', '조시', '벤', '쿠퍼', '해리슨', '맥스', '오스카'], ['오코너', '맥도널드', '켈리', '라이언', '그레이엄', '플레처', '배럿', '호킨스']],
    SRB: [['스테판', '밀로시', '마르코', '우로시', '보리스', '라자르', '페타르', '두샨'], ['페트로비치', '요바노비치', '니콜리치', '스타니치', '라도비치', '파블로비치', '일리치', '토도로비치']],
    GER: [['요나스', '펠릭스', '막시밀리안', '레온', '니클라스', '팀', '야니크'], ['뮐러', '슈미트', '슈나이더', '피셔', '베버', '바그너', '호프만', '크라우제']],
    ESP: [['알바로', '하비에르', '세르히오', '파블로', '이반', '호르헤', '아드리안'], ['가르시아', '로페스', '마르티네스', '산체스', '페레스', '모레노', '나바로', '로메로']],
    NGA: [['치디', '에메카', '오비', '투은데', '이페아니', '케레치', '은남디', '추쿠마'], ['오콘쿼', '은와추쿠', '오누오하', '에제', '오바시', '아데예미', '오지', '오비에제']],
    LTU: [['마타스', '도마스', '만타스', '루카스', '아이바라스'], ['카즈라우스카스', '페트라우스카스', '얀쿠나스', '바이트쿠스', '세메스카']],
    GRE: [['니코스', '디미트리스', '코스타스', '요르고스'], ['파파도풀로스', '카라마니스', '니콜라이디스', '게오르기우', '바실리우']],
    SLO: [['미하', '클레멘', '블라즈', '쥬가'], ['노박', '호르바트', '크란예츠', '젤레즈니크', '코바치치']],
    BRA: [['가브리에우', '하파에우', '마테우스', '펠리피'], ['실바', '산투스', '올리베이라', '소자', '코스타']],
    JPN: [['하루토', '소타', '렌', '유키', '다이키', '겐타'], ['다나카', '사토', '스즈키', '다카하시', '나카무라', '고바야시']],
    KOR: [['민준', '도윤', '준호', '현우', '지훈', '태윤', '시우', '건우'], ['김', '이', '박', '최', '정', '강', '윤', '한']],
  };
  let KO2EN = null; // { first: Map, last: Map, kor: {first, last} }
  function ko2en() {
    if (KO2EN) return KO2EN;
    const first = new Map(), last = new Map();
    const add = (ko, en, m) => ko.forEach((k, i) => { if (en[i] && !m.has(k)) m.set(k, en[i]); });
    add(KO_NAMES.US_FIRST, US_FIRST, first); add(KO_NAMES.US_LAST, US_LAST, last);
    for (const n of NATIONS) {
      const k = KO_NAMES[n.id];
      if (!k) continue;
      const base = n.id === 'CAN' ? [n.first.slice(US_FIRST.length), n.last.slice(US_LAST.length)] : [n.first, n.last];
      add(k[0], base[0], first); add(k[1], base[1], last);
    }
    const kn = NATIONS.find((n) => n.id === 'KOR');
    KO2EN = { first, last, kor: { first: new Map(KO_NAMES.KOR[0].map((k, i) => [k, kn.first[i]])), last: new Map(KO_NAMES.KOR[1].map((k, i) => [k, kn.last[i]])) } };
    return KO2EN;
  }
  // 한글 이름이면 영어로 (모르는 이름이면 null)
  function englishName(name) {
    if (!name || !/[가-힣]/.test(name)) return null;
    const M = ko2en();
    if (!name.includes(' ')) { // 한국식 '김민준'
      const ln = M.kor.last.get(name[0]), fn = M.kor.first.get(name.slice(1));
      return ln && fn ? `${fn} ${ln}` : null;
    }
    const [a, ...rest] = name.split(' ');
    const b = rest.join(' ');
    if (M.first.has(a) && M.last.has(b)) return `${M.first.get(a)} ${M.last.get(b)}`;
    if (M.last.has(a) && M.first.has(b)) return `${M.first.get(b)} ${M.last.get(a)}`; // 일본식 '다나카 하루토'
    return null;
  }
  // 2.35: 예전 세이브의 한글 생성 이름(선수·감독·코치·후보)을 영어로. 바꾼 이름 표 Map(옛 → 새)을 돌려준다
  // 2.41: 선수 검색 — 대소문자·악센트·점·하이픈 무시
  function normName(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’\-]/g, '').replace(/\s+/g, ' ').trim();
  }
  function searchPlayers(league, q, limit = 20) {
    const n = normName(q);
    if (!n) return [];
    const hits = [];
    for (const p of league.players || []) {
      const nm = normName(p.name);
      const i = nm.indexOf(n);
      if (i < 0) continue;
      const rank = i === 0 ? 0 : nm[i - 1] === ' ' ? 1 : 2; // 이름 앞 > 성 앞 > 중간
      hits.push({ p, rank });
    }
    hits.sort((a, b) => a.rank - b.rank || (b.p.ca || 0) - (a.p.ca || 0));
    return hits.slice(0, limit).map((h) => h.p);
  }
  function englishNames(league) {
    const map = new Map();
    const people = (league.players || []).slice();
    for (const ts of Object.values(league.teamState || {})) { if (ts.hc) people.push(ts.hc); if (ts.dc) people.push(ts.dc); }
    for (const x of league.coachPool || []) people.push(x);
    const used = new Set(people.map((x) => x.name).filter((n) => n && !/[가-힣]/.test(n)));
    const rng = makeRng(((league.seed || 1) * 7919 + 35) >>> 0);
    for (const x of people) {
      if (!x.name || !/[가-힣]/.test(x.name)) continue;
      let en = englishName(x.name);
      if (!en || used.has(en) || BLOCKED_NAMES.has(en)) en = makeName(rng, used).name;
      used.add(en);
      map.set(x.name, en);
      x.name = en;
    }
    return map;
  }
  // 실제 NBA 선수·감독과 같은 이름은 만들지 않는다
  const BLOCKED_NAMES = new Set();
  (function blockReal() {
    const RD = root.RealData || (typeof require === 'function' ? (() => { try { return require('./realdata.js'); } catch (e) { return null; } })() : null);
    if (!RD) return;
    for (const p of RD.players || []) BLOCKED_NAMES.add(p[0]);
    for (const c of Object.values(RD.coaches || {})) { if (c.hc) BLOCKED_NAMES.add(c.hc.name); if (c.dc) BLOCKED_NAMES.add(c.dc.name); }
  })();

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
  const toDisplay = (v) => clamp(Math.round(v), ATTR_MIN, ATTR_MAX); // 2.00: 2K식 25~99
  // 2.24: 화면에 보이는 OVR 눈금 (사용자 요청 "슈퍼스타와 일반 주전 차이 줄이기").
  // 능력치 평균(ca)이 69인 평범한 주전 = 75, 91(요키치) = 88. 기울기 0.6으로 위아래를 좁힘. ca 자체(몸값·AI 평가·성장)는 그대로.
  const OVR_SCALE = { pivotCa: 69, pivotOvr: 75, slope: 0.6 };
  const ovrScale = (v) => OVR_SCALE.pivotOvr + (v - OVR_SCALE.pivotCa) * OVR_SCALE.slope; // 소수점 그대로 (팀 전력 지수용)
  const ovrOf = (ca) => clamp(Math.round(ovrScale(ca)), ATTR_MIN, ATTR_MAX);
  const toStars = (v) => clamp(Math.round(((v - 25) / 65) * 10) / 2, 0.5, 5); // 0.5~5개
  const seasonLabel = (startYear) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

  function computeCA(attrs, pos) {
    const w = WEIGHT[pos];
    let sum = 0, wsum = 0;
    for (const a of ATTRS) { sum += attrs[a.key] * w[a.key]; wsum += w[a.key]; }
    return sum / wsum;
  }
  // 2.10: 실제 선수는 능력치 평균만으로 다 담기지 않는 영향력(caAdj, 2025-26 기록에서 정함)을 더한다
  const caOf = (p) => computeCA(p.attrs, p.pos) + (p.caAdj || 0);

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
      const name = `${first} ${last}`;
      if (used.has(name) || BLOCKED_NAMES.has(name)) continue;
      used.add(name);
      return { name, nation: nation.name };
    }
    throw new Error('이름 생성 실패');
  }

  const GEN_SHOOT = { three: 10, mid: 8 };
  const clampAttr = (v) => clamp(Math.round(v), ATTR_MIN, ATTR_MAX);
  const clamp20 = (v) => clamp(Math.round(v), 1, 20);

  function makePersona(rng, age) {
    return {
      pro: clamp20(rng.normal(10.5, 3.5) + (age >= 30 ? 1 : 0)),
      train: clamp20(rng.normal(11, 4)),
      loyal: clamp20(rng.normal(10, 4)),
      money: clamp20(rng.normal(10, 4)),
      lead: clamp20(rng.normal(9, 3.5) + (age >= 28 ? 2 : 0)),
      adapt: clamp20(rng.normal(10, 3.5)),
      dur: clamp20(rng.normal(13, 3.5) - Math.max(0, age - 29) * 0.6),
    };
  }

  // 플레이 성향: 포지션 기본값 + 유형 보정 + 능력치가 좋을수록 더 자주 + 개인차
  function makeTend(pos, attrs, arche, rng) {
    const avg = ATTRS.reduce((s, a) => s + attrs[a.key], 0) / ATTRS.length;
    const t = {};
    for (const k of TEND_KEYS) {
      const v = TEND_BASE[pos][k] + ((arche && arche.tend && arche.tend[k]) || 0) + (TEND_ATTR[k](attrs) - avg) * 1.2 + (rng ? rng.normal(0, 8) : 0);
      t[k] = clamp(Math.round(v), 0, 100);
    }
    return t;
  }

  function makePlayer(rng, ctx) {
    const { pos, target, age, used, id, teamId, number } = ctx;
    const arche = rng.pick(ARCHETYPES[pos]);
    const raw = {};
    for (const a of ATTRS) {
      raw[a.key] = target + OFFSET[pos][a.key] + (arche.mod[a.key] || 0) + rng.normal(0, 6);
    }
    // 나이에 따른 신체 변화
    if (age >= 30) { raw.spd -= (age - 29) * 1.6; raw.agi -= (age - 29) * 1.4; raw.vert -= (age - 29) * 1.8; raw.ddunk -= (age - 29) * 1.2; }
    if (age <= 21) { raw.str -= (22 - age) * 2.5; }
    // 2.10: 슈팅 눈금이 2K식(평균 슈터 약 80)으로 올라가서 가상 선수도 그만큼 올린다
    raw.three += GEN_SHOOT.three; raw.mid += GEN_SHOOT.mid;
    // 현재 능력이 목표치에 맞도록 전체 보정
    const shift = target - computeCA(raw, pos);
    const attrs = {};
    for (const a of ATTRS) attrs[a.key] = clampAttr(raw[a.key] + shift);
    const ca = computeCA(attrs, pos);

    const persona = makePersona(rng, age);
    const tend = makeTend(pos, attrs, arche, rng);
    const clutch = clamp20(rng.normal(10, 3.5) + (ca - 60) * 0.08);

    // 잠재 능력: 어릴수록, 훈련태도가 좋을수록 더 성장
    let growth = 0;
    if (age <= 20) growth = rng.uni(8, 30);
    else if (age <= 22) growth = rng.uni(4, 22);
    else if (age <= 24) growth = rng.uni(1, 13);
    else if (age <= 26) growth = rng.uni(0, 6);
    else if (age <= 28) growth = rng.uni(0, 2.5);
    if (growth > 0) growth += (persona.train - 10) * 0.5;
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
      persona, tend, clutch,
      yearsPro,
      contract,
    };
  }

  // 새 스키마가 빠진 선수(옛 경로·복사본)를 채운다. 있는 값은 그대로 둔다
  /* 2.57: 숨겨진 성장 유형(크는 시기)·노화 유형(꺾이는 시기·속도) — 화면에 표시하지 않는다 */
  const DEV_G = ['steady', 'early', 'step', 'late', 'burst', 'sustain'];
  const DEV_A = ['early', 'normal', 'long', 'run'];
  const G_W = [30, 20, 15, 15, 10, 10];
  const A_W = { base: [20, 50, 25, 5], sustain: [5, 35, 45, 15] };
  // 성장 배율: ≤20, 21–22, 23–24, 25–26, 27–29
  const G_MUL = {
    early: [1.5, 1.4, 0.8, 0.5, 0.4], steady: [0.9, 0.9, 1.0, 1.0, 1.0], late: [0.4, 0.5, 1.2, 1.7, 1.5],
    step: [0.8, 0.8, 0.8, 0.8, 0.8], burst: [0.4, 0.4, 0.4, 0.4, 0.6], sustain: [0.8, 0.8, 0.9, 1.0, 1.2],
  };
  const A_SHIFT = { early: -2, normal: 0, long: 3, run: 6 }; // 꺾이는 나이를 늦춤
  const A_RATE = { early: 1.2, normal: 1, long: 0.75, run: 0.55 }; // 떨어지는 속도
  const JUMP = { step: 0.35, burst: 0.5 }; // 도약 해: 남은 폭(PA−CA)의 비율
  function devHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const wpick = (rng, keys, w) => { let r = rng.next() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < keys.length; i++) { r -= w[i]; if (r < 0) return keys[i]; } return keys[keys.length - 1]; };
  // 노화 유형 가중치: 그 나이까지 잘하는 선수일수록 오래 버티는 쪽 (설계 문서의 추정 규칙)
  function agingWeights(age, ca, g) {
    if (age >= 36 && ca >= 70) return [0, 0, 40, 60];
    if (age >= 36 && ca >= 58) return [0, 25, 50, 25];
    if (age >= 33 && ca >= 70) return [0, 25, 55, 20];
    if (age >= 33 && ca >= 58) return [0, 45, 45, 10];
    if (age >= 30 && ca >= 70) return [5, 45, 40, 10];
    return g === 'sustain' ? A_W.sustain : A_W.base;
  }
  function assignDev(p) {
    const rng = makeRng(devHash(`${p.id}|${p.name}|${Math.round((p.pa || 0) * 10)}`));
    const g = wpick(rng, DEV_G, G_W);
    const a = wpick(rng, DEV_A, agingWeights(p.age || 0, p.ca || 0, g));
    const jumps = [];
    const pickAges = (lo, hi, n) => {
      const pool = []; for (let x = Math.max(lo, (p.age || 0) + 1); x <= hi; x++) pool.push(x);
      while (jumps.length < n && pool.length) jumps.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
    };
    if (g === 'step') pickAges(20, 27, rng.int(2, 3));
    else if (g === 'burst') pickAges(21, 26, rng.int(1, 2));
    jumps.sort((x, y) => x - y);
    p.dev = { g, a, jumps };
    return p.dev;
  }

  function normalizePlayer(p) {
    const pos = OFFSET[p.pos] ? p.pos : 'SF';
    const base = p.ca != null ? p.ca : 55;
    p.attrs = p.attrs || {};
    for (const a of ATTRS) if (p.attrs[a.key] == null) p.attrs[a.key] = clampAttr(base + OFFSET[pos][a.key]);
    p.persona = p.persona || {};
    for (const x of PERSONA) if (p.persona[x.key] == null) p.persona[x.key] = 10;
    const t = makeTend(pos, p.attrs, null, null);
    p.tend = p.tend || {};
    for (const k of TEND_KEYS) if (p.tend[k] == null) p.tend[k] = t[k];
    if (p.clutch == null) p.clutch = 10;
    if (p.ca == null) p.ca = computeCA(p.attrs, pos) + (p.caAdj || 0);
    if (p.pa == null) p.pa = p.ca;
    if (!p.dev || !G_MUL[p.dev.g] || !A_RATE[p.dev.a]) assignDev(p); // 2.57: 예전 세이브·새 선수 모두 여기서 한 번
    return p;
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

  /* ---------- 2.10 실제 선수 리그 (src/realdata.js) ---------- */
  function realSource() {
    if (root.RealData) return root.RealData;
    if (typeof require === 'function') { try { return require('./realdata.js'); } catch (e) { return null; } }
    return null;
  }
  const REAL_STAT_KEYS = ['gp', 'min', 'pts', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta'];
  // realdata.js의 한 줄(배열) → 선수 객체. 순서는 RealData.fields 참고
  function unpackReal(a, id) {
    const [name, teamId, number, pos, age, height, weight, nation, yearsPro, at, td, pr, clutch, ca, pa, caAdj, con, fa, real, draft, college] = a;
    const p = {
      id, teamId, number, pos, age, height, weight, name, nation, yearsPro, archetype: null,
      attrs: Object.fromEntries(ATTRS.map((x, i) => [x.key, at[i]])),
      tend: Object.fromEntries(TEND_KEYS.map((k, i) => [k, td[i]])),
      persona: Object.fromEntries(PERSONA.map((x, i) => [x.key, pr[i]])),
      clutch, ca, pa, contract: null, realPlayer: true,
    };
    if (caAdj != null) p.caAdj = caAdj;
    if (college) p.college = college;
    if (draft) p.draft = { year: draft[0], round: draft[1], no: draft[2] };
    if (real) { p.real = Object.fromEntries(REAL_STAT_KEYS.map((k, i) => [k, real[i]])); p.real.team = real[REAL_STAT_KEYS.length]; }
    if (con) {
      const [kind, salary, years, type] = con;
      p.contract = { salary, years, type, option: null };
      if (kind === 'tw') { Object.assign(p.contract, { kind: 'tw', full: salary }); p.gl = true; p.twUsed = 0; p.twYear = CAP.startYear; }
      else if (kind === 'e10') { Object.assign(p.contract, { kind: 'e10', bonus: E10.bonus() }); p.gl = false; }
    }
    if (fa) p.fa = { base: fa[0], years: fa[1] };
    p.archetype = bestArchetype(p);
    return p;
  }
  // 능력치가 가장 잘 맞는 선수 유형 (실제 선수는 유형이 정해져 있지 않으니 능력치로 고른다)
  function bestArchetype(p) {
    const list = ARCHETYPES[p.pos] || ARCHETYPES.SF;
    const avgAll = ATTRS.reduce((s, a) => s + p.attrs[a.key], 0) / ATTRS.length;
    let best = list[0], bestS = -Infinity;
    for (const a of list) {
      const keys = Object.entries(a.mod).filter(([, v]) => v > 0);
      const sc = keys.reduce((s, [k, v]) => s + (p.attrs[k] - avgAll) * v, 0) / keys.reduce((s, [, v]) => s + v, 0);
      if (sc > bestS) { bestS = sc; best = a; }
    }
    return best.name;
  }
  // 2.38: 실제 G리그 선수 (src/realgleague.js) — 새 실제 리그에만
  function realGSource() {
    if (root.RealGLeague) return root.RealGLeague;
    if (typeof require === 'function') { try { return require('./realgleague.js'); } catch (e) { return null; } }
    return null;
  }
  function unpackRealG(a, id) {
    const p = unpackReal(a.slice(0, 21), id);
    p.realG = true;
    if (a[21] && a[21] !== 'FA') p.glTeam = a[21];
    const g = a[22] || [];
    const st = (x) => (x ? Object.assign(Object.fromEntries(REAL_STAT_KEYS.map((k, i) => [k, x[i]])), { team: x[REAL_STAT_KEYS.length] }) : null);
    p.greal = { reg: st(g[0]), tip: st(g[1]) };
    return p;
  }
  const hasRealData = () => !!realSource();
  // 2.39: 기록 탭의 '지난 시즌' — 첫 시즌(2026-27)은 실제 2025-26 기록, 그 뒤는 게임 속 바로 전 시즌
  function prevSeasonStats(p, year) {
    if (year <= CAP.startYear) return p.real && p.real.gp ? { year: year - 1, src: 'real', s: p.real } : null;
    return p.last && p.last.year === year - 1 && p.last.gp ? { year: year - 1, src: 'game', s: p.last } : null;
  }
  // 실제 30개 팀 로스터·계약·감독으로 리그를 만든다 (같은 자료 → 늘 같은 리그). 자료가 없으면 가상 리그
  function generateRealLeague(seed) {
    const R = realSource();
    if (!R) return generateLeague(seed);
    const players = R.players.map((a, i) => unpackReal(a, `r${i + 1}`)).concat(R.fa.map((a, i) => unpackReal(a, `rf${i + 1}`)));
    const RG = realGSource();
    if (RG) players.push(...RG.players.map((a, i) => unpackRealG(a, `rg${i + 1}`)));
    const league = { seed, season: CAP.season, confs: ALL_CONFS.slice(), teams: [], players, teamState: {}, picks: [], real: true, staffSeq: 0 };
    if (RG) league.glPoolV = 1; // 실제 G리그 선수가 산하팀을 채우므로 처음 가상 유망주 풀은 만들지 않는다 (해마다 추가는 그대로)
    for (const t of TEAMS) {
      const ts = league.teamState[t.id] = { dead: [], mleUsed: 0 };
      const c = R.coaches[t.id];
      if (!c) continue;
      for (const role of ['hc', 'dc']) {
        const src = c[role];
        const x = {
          id: `S${++league.staffSeq}`, role, name: src.name, age: src.age, lv: src.lv, style: src.style, real: true,
          exp: Math.max(1, Math.round((src.age - (role === 'hc' ? 36 : 30)) * 0.6)),
          salary: 0, years: 0, career: { seasons: 0, w: 0, l: 0, titles: 0 }, tenure: { seasons: 0, w: 0, l: 0 },
        };
        if (src.interim) x.interim = true;
        if (src.rt) x.rt = Object.assign({}, src.rt); // 2.30: 실제 기록으로 계산한 감독 능력치
        if (src.rc) { x.realCareer = Object.assign({}, src.rc); x.exp = Math.max(x.exp, src.rc.seasons || 0); }
        ensureRt(x);
        askFor(x, null);
        signStaffer(ts, x, x.ask.salary, src.interim ? 1 : src.lv >= 4 ? 3 : 2);
      }
      ts.staff = { coach: Math.round(c.hc.lv), dev: Math.round(c.dc.lv) };
    }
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
  // 2.13: 실제 G리그 산하팀 (사용자 매핑표)
  const GL_TEAMS = {
    BOS: ['메인', '셀틱스'], BKN: ['롱아일랜드', '네츠'], NYB: ['웨스트체스터', '닉스'], PHI: ['델라웨어', '블루코츠'], TOR: ['랩터스', '905'],
    CHI: ['윈디시티', '불스'], CLE: ['클리블랜드', '차지'], DET: ['모터시티', '크루즈'], IND: ['노블스빌', '붐'], MIL: ['위스콘신', '허드'],
    ATL: ['칼리지파크', '스카이호크스'], CHA: ['그린즈버러', '스웜'], MIA: ['수폴스', '스카이포스'], ORL: ['오세올라', '매직'], WAS: ['캐피털시티', '고고'],
    DEN: ['그랜드래피즈', '골드'], MIN: ['아이오와', '울브스'], OKC: ['오클라호마시티', '블루'], POR: ['립시티', '리믹스'], UTA: ['솔트레이크시티', '스타즈'],
    GSS: ['산타크루즈', '워리어스'], LAG: ['샌디에이고', '클리퍼스'], LAO: ['코첼라밸리', '레이커스'], PHX: ['밸리', '선즈'], SAC: ['스톡턴', '킹스'],
    DAL: ['텍사스', '레전즈'], HOU: ['리오그란데밸리', '바이퍼스'], MEM: ['멤피스', '허슬'], NOH: ['레이크타운', '스쿼드론'], SAL: ['오스틴', '스퍼스'],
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
  // 2.30: 능력치 → 경기 효과
  const offEdge = (r) => (r - 65) * 0.0003; // 공격 전술 95 → 우리 슛 +0.9%p
  const defEdge = (r) => (r - 65) * 0.0003; // 수비 전술 95 → 상대 슛 −0.9%p
  const gameEdge = (r) => (r - 65) * 0.0004; // 경기 운영: 접전(4쿼터 2분 이내 5점 차)일 때만
  const fitOf = (r) => clamp(1 - (r - 65) * 0.004, 0.85, 1.15); // 체력 관리 90 → 체력 소모 0.9배
  const adaptOf = (r) => clamp(1 - (r - 65) * 0.012, 0.5, 1.4); // 리더십 90 → 이적생 적응 부담 0.7배

  // AI 팀 기본값: 큰 시장일수록 많이 쓴다 (팀마다 조금씩 다르게)
  function defaultStaff(team) {
    let h = 0;
    for (const ch of String(team.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const base = { 3: 4, 2: 3, 1: 2 }[team.market] || 3;
    return { coach: clamp(base + (h % 3) - 1, 1, 5), dev: clamp(base + ((h >> 3) % 3) - 1, 1, 5) };
  }

  /* ---------- 2.30: 감독·코치 능력치 (25~99, 리그 평균 65) ----------
     감독 hc: off 공격 전술, def 수비 전술, game 경기 운영, lead 리더십, dev 육성
     육성 코치 dc: youth 유망주 육성, vet 베테랑 관리, fit 체력 관리
     실제 감독은 data/coach-ratings.js 가 실제 기록으로 계산한 값, 나머지는 예전 별(lv)·스타일에서 만든다.
     lv(1~5)는 연봉·AI 경질 판단용으로 남기고 OVR에서 다시 계산한다. */
  const HC_KEYS = [['off', '공격 전술'], ['def', '수비 전술'], ['game', '경기 운영'], ['lead', '리더십'], ['dev', '육성']];
  const DC_KEYS = [['youth', '유망주 육성'], ['vet', '베테랑 관리'], ['fit', '체력 관리']];
  const STAFF_W = { hc: { off: 0.27, def: 0.27, game: 0.18, lead: 0.16, dev: 0.12 }, dc: { youth: 0.4, vet: 0.3, fit: 0.3 } };
  const staffOvrOf = (role, rt) => Math.round(Object.entries(STAFF_W[role]).reduce((a, [k, w]) => a + rt[k] * w, 0));
  // 별 5개 ≈ 77 (실제 최고 감독 수준), 3개 = 65 (평균), 1개 ≈ 53
  const lvFromOvr = (ovr) => Math.round(clamp(3 + (ovr - 65) / 6, 1, 5) * 10) / 10;
  const STYLE_TILT = {
    offense: { off: 7, def: -4 }, defense: { def: 7, off: -4 }, tempo: { game: 3, off: 2 }, develop: { dev: 9, game: -3 }, balance: {},
    youth: { youth: 9, vet: -5 }, veteran: { vet: 9, youth: -5 }, fitness: { fit: 9 },
  };
  // 예전 별·스타일에서 능력치 만들기 (이름으로 정해지는 흔들림이라 늘 같은 값)
  function rtFromLv(x) {
    let h = 2166136261;
    for (const ch of String(x.name || x.id || '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const center = 65 + (clamp(x.lv || 3, 1, 5) - 3) * 6;
    const tilt = STYLE_TILT[x.style] || {};
    const keys = (x.role === 'dc' ? DC_KEYS : HC_KEYS).map((k) => k[0]);
    const rt = {};
    keys.forEach((k, i) => { const j = ((h >>> (i * 5)) % 11) - 5; rt[k] = Math.round(clamp(center + (tilt[k] || 0) + j, 30, 95)); });
    return rt;
  }
  // 인물에 능력치가 없으면 채운다 (실제 감독 이름이면 실제 기록 값). 이미 있으면 그대로.
  function ensureRt(x, realByName) {
    if (!x) return x;
    if (!x.rt) {
      const real = realByName && realByName.get(x.name);
      if (real && real.rt && x.role === 'hc') { x.rt = Object.assign({}, real.rt); if (real.style) x.style = real.style; }
      else x.rt = rtFromLv(x);
    }
    x.ovr = staffOvrOf(x.role, x.rt);
    x.lv = lvFromOvr(x.ovr);
    if (x.role === 'dc') x.style = dcStyleOf(x.rt);
    return x;
  }
  function dcStyleOf(rt) {
    const best = [['youth', rt.youth], ['veteran', rt.vet], ['fitness', rt.fit]].sort((a, b) => b[1] - a[1])[0];
    return best[0];
  }
  function realCoachMap() {
    const RD = root.RealData || (typeof require === 'function' ? (() => { try { return require('./realdata.js'); } catch (e) { return null; } })() : null);
    const m = new Map();
    if (RD && RD.coaches) for (const c of Object.values(RD.coaches)) if (c.hc && c.hc.rt) m.set(c.hc.name, c.hc);
    return m;
  }

  // 팀의 코칭스태프 수준: 감독(hc)·육성 코치(dc) 인물이 있으면 그 능력, 없으면 예전 단계 값
  function staffOf(teamState, id) {
    const ts = teamState && teamState[id];
    const s = ts && ts.staff;
    const hc = ts && ts.hc, dc = ts && ts.dc;
    const lvC = (hc && hc.lv) || (s && s.coach) || 3, lvD = (dc && dc.lv) || (s && s.dev) || 3;
    const hr = (hc && hc.rt) || rtFromLv({ role: 'hc', lv: lvC, style: hc && hc.style, name: 'x' });
    const dr = (dc && dc.rt) || rtFromLv({ role: 'dc', lv: lvD, style: dc && dc.style, name: 'x' });
    return {
      coach: lvC, dev: lvD,
      cStyle: (hc && hc.style) || 'balance',
      dStyle: (dc && dc.style) || 'none',
      off: hr.off, def: hr.def, game: hr.game, lead: hr.lead, devR: hr.dev,
      youth: dr.youth, vet: dr.vet, fit: dr.fit,
    };
  }

  /* ---------- 코칭스태프 인물 (감독 · 육성 코치) ----------
     lv 1.0~5.0 (별 개수), 스타일, 연봉($M/시즌), 남은 계약(years, 이번 시즌 포함), 경력 */
  const COACH_STYLES = {
    offense: { name: '공격 농구', text: '공격 전술이 수비 전술보다 뛰어나요' },
    defense: { name: '수비 농구', text: '수비 전술이 공격 전술보다 뛰어나요' },
    tempo: { name: '빠른 농구', text: '공격을 빨리 해서 경기당 공격 횟수가 늘어요 (AI 감독일 때만)' },
    develop: { name: '육성 전문', text: '육성 능력이 가장 큰 강점이에요' },
    balance: { name: '균형', text: '특별한 색깔 없이 고르게 운영해요' },
  };
  const DEV_STYLES = {
    youth: { name: '유망주 육성', text: '25세 이하 선수 성장에 가장 강해요' },
    veteran: { name: '베테랑 관리', text: '29세 이상 선수가 덜 늙게 관리하는 데 가장 강해요' },
    fitness: { name: '체력 트레이닝', text: '경기 중 체력 관리에 가장 강해요' },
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
    // 2.30: 능력치는 lv·스타일 주변에서 조금씩 다르게
    const age = role === 'hc' ? rng.int(38, 64) : rng.int(32, 60);
    const styles = Object.keys(role === 'hc' ? COACH_STYLES : DEV_STYLES);
    const x = {
      id: `S${league.staffSeq}`, role, name, age, lv: L, style: rng.pick(styles),
      exp: Math.max(0, Math.round((age - (role === 'hc' ? 36 : 30)) * rng.uni(0.3, 0.8))), // 그동안의 지도자 경력(년)
      salary: 0, years: 0, career: { seasons: 0, w: 0, l: 0, titles: 0 }, tenure: { seasons: 0, w: 0, l: 0 },
    };
    x.rt = rtFromLv(x);
    for (const k of Object.keys(x.rt)) x.rt[k] = Math.round(clamp(x.rt[k] + rng.uni(-4, 4), 30, 95));
    ensureRt(x);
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
    // 2.30: 예전 세이브의 별점 인물에도 능력치 (실제 감독 이름은 실제 기록 값)
    const real = league.real ? realCoachMap() : null;
    for (const ts of Object.values(league.teamState || {})) { ensureRt(ts.hc, real); ensureRt(ts.dc, real); }
    for (const x of league.coachPool || []) ensureRt(x, real);
  }

  // devBonus: 육성 코치진 단계 - 3 (시즌 평균), 어린 선수는 더 자라고 베테랑은 덜 늙는다
  // leadBonus: 같은 팀 27세 이상 선수 중 최고 리더십 - 10 (오프시즌에서 계산해 넘긴다)
  function developPlayer(p, rng, minutesPerGame, devBonus, leadBonus) {
    normalizePlayer(p);
    const age = p.age + 1;
    const ps = p.persona;
    const room = Math.max(0, p.pa - p.ca);
    const dv = p.dev;
    // 2.57: 27세부터는 노화 유형만큼 늦춘(당긴) 나이로 구간을 고른다
    const shift = A_SHIFT[dv.a] || 0;
    const eff = age >= 27 ? Math.max(27, age - shift) : age; // 늦춰도 성장 구간으로 돌아가지는 않음
    const band = eff <= 21 ? [1, 4, 0.15] : eff <= 23 ? [0.5, 3.5, 0.13] : eff <= 26 ? [-1, 2, 0.12] : eff <= 29 ? [-2, 1, 0.08]
      : eff <= 31 ? [-3.5, 0, 0] : eff <= 33 ? [-5, -1, 0] : [-7, -2.5, 0];
    let u = rng.uni(band[0], band[1]);
    if (dv.g === 'steady') u = (band[0] + band[1]) / 2 + (u - (band[0] + band[1]) / 2) * 0.5; // 꾸준형: 좁은 간격
    let d = u + room * band[2];
    if (d > 0 && age <= 29) d *= G_MUL[dv.g][age <= 20 ? 0 : age <= 22 ? 1 : age <= 24 ? 2 : age <= 26 ? 3 : 4];
    if (dv.g === 'late' && age >= 25 && age <= 29) d += room * 0.18; // 후반형: 20대 중후반에 남은 폭을 채운다
    if (dv.g === 'sustain' && age >= 27 && age <= 31) d += room * 0.06; // 지속형: 30대 초반까지 완만하게
    if (JUMP[dv.g] && dv.jumps.includes(age)) d += room * JUMP[dv.g]; // 도약 해
    if (d < 0) d *= A_RATE[dv.a];
    d += (ps.train - 10) * 0.15; // 훈련태도
    if (age >= 30) d += (ps.pro - 10) * 0.08; // 프로의식: 나이 든 뒤 덜 떨어진다
    if (age <= 24) d += (leadBonus || 0) * 0.05; // 팀 리더가 어린 선수를 이끈다
    if (minutesPerGame != null) {
      if (age <= 25 && minutesPerGame >= 24) d += 0.8;
      if (age <= 23 && minutesPerGame < 8) d -= 0.6;
    }
    const b = devBonus || 0;
    if (age <= 25) d += b * 0.35;
    else if (age >= 29) d += b * 0.25;
    if (d > 0) d = Math.min(d, room + (age < 30 ? 0.5 : 0)); // 2.57: 30세부터는 PA를 넘지 않음 (롱런이 30대에 오르지 않게)
    const spread = 1.2 * (1.3 - ps.pro / 40) * (dv.g === 'steady' ? 0.5 : 1); // 프로의식이 높을수록 들쭉날쭉하지 않다
    for (const a of ATTRS) {
      let x = d + rng.normal(0, spread);
      if (a.group === 'phy' || a.key === 'ddunk') {
        const phy = age - shift / 2; // 신체는 노화 유형의 절반만 늦춘다
        if (phy >= 29) x -= (phy - 28) * 0.5 * A_RATE[dv.a];
        if (age <= 22 && a.key === 'str') x += 1;
      } else if (age >= 30) {
        x += 0.3; // 기술은 신체보다 천천히 떨어진다
      }
      p.attrs[a.key] = clampAttr(p.attrs[a.key] + x);
    }
    const before = p.ca;
    p.ca = caOf(p);
    if (age >= 28 && d <= 0) p.pa = Math.max(p.ca, p.pa - Math.max(0, -d) * 0.5 - 0.5); // 2.57: 아직 크는 해(후반형 등)는 PA를 깎지 않음
    if (p.ca > p.pa) p.pa = p.ca;
    p.age = age;
    p.yearsPro += 1;
    if (age >= 31 && rng.chance(0.5)) ps.dur = Math.max(1, ps.dur - 1);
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
      const growth = (i < 3 * k ? rng.uni(16, 28) : i < 10 * k ? rng.uni(12, 24) : i < 22 * k ? rng.uni(8, 20) : rng.uni(4, 16)) + (p.persona.train - 10) * 0.6;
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
      p.pa = clamp(p.ca + rng.uni(4, 18) + (p.persona.train - 10) * 0.5, p.ca, 80);
      p.yearsPro = 0;
      p.contract = null;
      p.fa = { base: CAP.minSalary(0), years: 2 };
      out.push(p);
    }
    return out;
  }

  const League = {
    CAP, PAYROLL_ZONES, payrollZone, CONFERENCES, DIVISIONS, TEAMS, ALL_CONFS, teamsFor, MARKET_LABEL,
    POSITIONS, POS_NAME, ATTRS, GROUPS, PERSONA, TEND_KEYS, TRAITS, traitsOf, normalizePlayer, ARCHETYPES, WEIGHT, HEIGHT,
    DEV_G, DEV_A, assignDev, toDisplay, ovrOf, ovrScale, OVR_SCALE, toStars, seasonLabel, marketValue,
    generateLeague, makeRng, refreshLeague, makeFreeAgents, teamRating,
    computeCA, caOf, developPlayer, makeDraftClass, makeGProspects, makePlayer, makeTend,
    generateRealLeague, unpackReal, hasRealData, prevSeasonStats,
    englishNames, englishName, normName, searchPlayers,
    STAFF, STAFF_BASE, coachEdge, fitDrain, staffOf, HC_KEYS, DC_KEYS, staffOvrOf, ensureRt, rtFromLv, offEdge, defEdge, gameEdge, fitOf, adaptOf, defaultStaff, kindOf, TWO_WAY, E10, GL_TEAMS, glTeam,
    COACH_STYLES, DEV_STYLES, staffValue, makeStaffer, askFor, signStaffer, fillPool, ensureStaff, staffUsedNames,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = League;
  else root.League = League;
})(typeof globalThis !== 'undefined' ? globalThis : this);
