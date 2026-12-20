/* =========================================================
   서부 리그 단장실 — 경기 엔진 (2단계)
   - AI 감독: 선발 5명, 출전 시간, 교체(체력·클로징·가비지 타임)
   - 포제션 단위 시뮬레이션: 턴오버 → 슛 선택 → 성공/파울/블록 → 리바운드
   - 결과: 쿼터 점수, 박스스코어, 문자중계, 주요 장면, 경기 MVP
   ========================================================= */
(function (root) {
  'use strict';
  const League = root.League || (typeof require === 'function' ? require('./league.js') : null);

  const POS_IDX = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
  const REG_SEC = 2880; // 정규 48분
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const exp = Math.exp;

  /* ---------- 보정값 (밸런스 조정은 여기서) ---------- */
  const TUNE = {
    paceBase: 14.35,     // 포제션당 평균 초 (2.10: 실제 2025-26 공격 횟수에 맞춤)
    toBase: 0.137,       // 턴오버 기본 확률 (2.10: 실제 2025-26에 맞춤)
    three: 0.33,        // 3점슛 기본 성공률
    mid: 0.39,          // 중거리슛 기본 성공률
    rim: 0.585,          // (1.x) 골밑슛 기본 성공률 — 2.00은 ZONE_BASE를 쓴다
    ft: 0.75,             // 자유투 기본 성공률
    foulRim: 0.183,      // 2.10 슛 파울 확률 (제한구역, 실제 2025-26 자유투 시도에 맞춤)
    foulPaint: 0.097,    // 2.10 슛 파울 확률 (페인트)
    transDreb: 0.1,      // 2.00 수비 리바운드 뒤 속공 확률
    transSteal: 0.55,    // 2.00 스틸 뒤 속공 확률
    putback: 0.3,       // 2.00 공격 리바운드 뒤 바로 풋백할 확률
    wSpot: 1.36, wDrive: 0.5, wCut: 0.4, // 2.00 공격 방식 가중치 (2.10: 캐치앤슛 조금 더)
    blkRim: 0.27,        // 2.10 제한구역 블록 기본 확률 (실제 2025-26 블록 수에 맞춤)
    astHelper: 0.9, astPnr: 0.64, astThree: 0.53, astInside: 0.32, astMid: 0.27, // 2.10 어시스트 확률 (실제에 맞춤)
    stealShare: 0.62,    // 2.10 턴오버 중 스틸 비율
    teamReb: 0.1,        // 2.10 수비 리바운드 중 선수 기록이 안 되는 팀 리바운드 비율
    orebBase: 0.25,      // 공격 리바운드 기본 확률 (2.10: 실제 2025-26에 맞춤)
    bonusFoul: 0.054,    // 슛 외 파울로 자유투 2개를 얻을 확률 (2.10)
    homeEdge: 0.026,     // 홈 이점 (슛 성공률) — 홈 팀 평균 약 +4.7점
    leadRelax: 0.0012,   // 점수 차 1점당 앞선 팀 슛 성공률 감소
  };

  function wpick(rng, arr, wfn) {
    let total = 0;
    const ws = arr.map((x) => { const w = Math.max(1e-6, wfn(x)); total += w; return w; });
    let r = rng.next() * total;
    for (let i = 0; i < arr.length; i++) { r -= ws[i]; if (r < 0) return arr[i]; }
    return arr[arr.length - 1];
  }


  /* =========================================================
     2.00 공격 모델: 공격 방식 → 슛 구역 → 마무리 방식 → 성공 확률
     ========================================================= */
  const PLAY_TYPES = ['iso', 'pnr', 'post', 'spot', 'drive', 'cut', 'trans'];
  const ZONES = ['rim', 'paint', 'mid', 'c3', 'a3'];
  const ZONE_BASE = { rim: 0.6, paint: 0.41, mid: 0.41, c3: 0.36, a3: 0.33 }; // 2.00 보정 (Task 5)
  const DUNK_BONUS = 0.18;
  // 성향 값(0~100)을 가중치로: 높은 성향일수록 훨씬 자주 (1.5제곱), 0이어도 아주 가끔은
  const shape = (v) => 50 * Math.pow(Math.max(0, v) / 50, 1.5) + 1;
  const offPower = (p) => {
    const a = p.attrs;
    return Math.pow(Math.max(20, (a.three + a.mid + a.layup + a.handle + a.post + a.close) / 6) / 60, 1.6);
  };
  function typeWeights(p, tac) {
    const a = p.attrs, t = p.tend;
    const f = (tac && tac.focus) || 'balanced';
    const w = {
      iso: shape(t.iso) * (a.handle / 70),
      pnr: shape(t.pnr) * (a.handle / 70),
      post: shape(t.post) * (a.post / 70),
      spot: shape(t.three + 0.3 * t.mid) * TUNE.wSpot,
      drive: shape(t.drive) * TUNE.wDrive,
      cut: shape(t.cut) * TUNE.wCut,
    };
    if (f === 'outside') { w.spot *= 1.35; w.post *= 0.75; w.drive *= 0.85; }
    else if (f === 'inside') { w.post *= 1.3; w.drive *= 1.2; w.cut *= 1.2; w.spot *= 0.75; }
    return w;
  }
  function pickHelper(rng, court, player) {
    const others = court.filter((q) => q !== player);
    if (!others.length) return null;
    return wpick(rng, others, (q) => Math.pow(q.attrs.pass / 60, 3) * (1 + q.tend.pass / 100)); // 2.10: 2.5→3
  }
  function pickPlay(rng, court, tac, isTransition) {
    if (isTransition) {
      const player = wpick(rng, court, (p) => shape(p.tend.trans) * (p.attrs.spd / 60) * (p._fat || 1));
      return { player, type: 'trans', helper: pickHelper(rng, court, player) };
    }
    const opts = [];
    for (const p of court) {
      const pw = offPower(p) * (p._fat || 1);
      const tw = typeWeights(p, tac);
      for (const type of Object.keys(tw)) opts.push({ p, type, w: pw * tw[type] });
    }
    const o = wpick(rng, opts, (x) => x.w);
    const needsHelper = o.type === 'spot' || o.type === 'cut' || o.type === 'pnr';
    return { player: o.p, type: o.type, helper: needsHelper ? pickHelper(rng, court, o.p) : null };
  }
  function zoneFor(rng, p, type) {
    const t3 = p.tend.three / 50, tm = p.tend.mid / 50, td = p.tend.drive / 50;
    let w;
    if (type === 'spot') w = { c3: 0.35 * t3, a3: 0.5 * t3, mid: 0.15 * tm + 0.02 };
    else if (type === 'post') w = { paint: 0.6, rim: 0.4 };
    else if (type === 'drive') w = { rim: 0.75, paint: 0.25 };
    else if (type === 'cut') w = { rim: 1 };
    else if (type === 'trans') w = { rim: 0.75, a3: 0.25 * t3 + 0.01 };
    else w = { rim: 0.4 * td + 0.05, paint: 0.1, mid: 0.3 * tm + 0.02, a3: 0.3 * t3 + 0.01 }; // pnr·iso
    const keys = Object.keys(w);
    return wpick(rng, keys, (k) => w[k]);
  }
  function finishKind(rng, p, type, zone) {
    const a = p.attrs, h = p.height || 200;
    if (zone === 'rim') {
      if (type === 'drive' || type === 'trans' || type === 'pnr' || type === 'iso') {
        const pd = clamp((a.vert - 55) / 60 + (h - 195) / 100 + (a.ddunk - 60) / 120, 0.02, 0.6) * (type === 'pnr' || type === 'iso' ? 0.6 : 1);
        return rng.next() < pd ? 'ddunk' : 'layup';
      }
      const ps = clamp((a.sdunk - 55) / 60 + (h - 200) / 60, 0.03, 0.65);
      return rng.next() < ps ? 'sdunk' : 'close';
    }
    if (zone === 'paint') return type === 'post' ? 'post' : 'close';
    return 'jumper';
  }
  const KIND_ATTR = { layup: 'layup', ddunk: 'ddunk', sdunk: 'sdunk', close: 'close', post: 'post' };
  function makeProb(shooter, defender, rimProtector, zone, kind, ctx) {
    ctx = ctx || {};
    const a = shooter.attrs;
    let pr = ZONE_BASE[zone];
    let rating;
    if (zone === 'mid') rating = a.mid;
    else if (zone === 'c3' || zone === 'a3') rating = a.three;
    else rating = a[KIND_ATTR[kind] || 'close'];
    // 2.10: 슈팅은 2K식 눈금(평균 슈터 약 80)에 맞춰 기준점을 옮기고 기울기를 줄였다
    if (zone === 'c3' || zone === 'a3') pr += (rating - 80) * 0.0028;
    else if (zone === 'mid') pr += (rating - 78) * 0.0028;
    else pr += (rating - 70) * 0.003;
    const dunk = kind === 'ddunk' || kind === 'sdunk';
    if (dunk) pr += DUNK_BONUS;
    if (zone === 'rim' || zone === 'paint') {
      const rp = rimProtector ? rimProtector.attrs : { intD: 70, blk: 70 };
      pr -= (rp.intD * 0.6 + rp.blk * 0.4 - 70) * 0.0025 * (dunk ? 0.5 : 1);
    } else {
      const d = defender ? defender.attrs : { perD: 70, agi: 70 };
      pr -= (d.perD * 0.75 + d.agi * 0.25 - 70) * 0.0016;
      if (ctx.type === 'iso' || ctx.type === 'pnr') pr += -0.035 + (a.handle - 70) * 0.0008; // 드리블 뒤 슛(풀업) — 2.10: 더 어렵게
      else if (ctx.type === 'spot') pr += 0.006; // 캐치앤슛
      if (zone === 'c3' || zone === 'a3') pr -= Math.max(0, ((shooter.tend && shooter.tend.three) || 0) - 55) * 0.0004; // 2.10: 3점을 많이 쏘는 선수일수록 수비가 더 붙는다
    }
    pr *= ctx.fatigue != null ? ctx.fatigue : 1;
    pr += (ctx.homeEdge || 0) + (ctx.edge || 0) - (ctx.dEdge || 0) + (ctx.clutch || 0) - (ctx.leadRelax || 0) - (ctx.press ? 0.004 : 0) - (ctx.adapt || 0);
    if (!Number.isFinite(pr)) pr = ZONE_BASE[zone] || 0.4;
    return clamp(pr, 0.12, 0.85);
  }

  /* =========================================================
     AI 감독 — 선발과 출전 시간
     ========================================================= */
  // 능력 상위 9명 중에서 포지션 균형이 가장 좋은 5명을 고른다.
  function pickStarters(players) {
    const pool = players.slice().sort((a, b) => b.ca - a.ca).slice(0, 9);
    const n = pool.length;
    let best = null, bestScore = -Infinity;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
      for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
        const five = [pool[a], pool[b], pool[c], pool[d], pool[e]].sort((x, y) => POS_IDX[x.pos] - POS_IDX[y.pos] || y.ca - x.ca);
        let score = 0;
        five.forEach((p, i) => { score += p.ca - 4 * Math.abs(POS_IDX[p.pos] - i); });
        if (score > bestScore) { bestScore = score; best = five; }
      }
    return best;
  }

  // 선발 5 + 벤치 5명이 240분을 나눠 뛴다. 나머지 5명은 출전 제외(가비지 타임에만 투입).
  // 감독 모드(사용자가 감독)면 team.coach = { enabled, starters:[id], minutes:{id:분}, tactics:{pace, focus, defense} }
  const coachOn = (team) => !!(team && team.coach && team.coach.enabled);
  function planRotation(team) {
    team = forGame(team);
    const ai = aiRotation(team);
    if (!coachOn(team)) return ai;
    const c = team.coach;
    const has = new Set(team.players.map((p) => p.id));
    // 선발: 고른 선수 중 지금 로스터에 있는 선수, 모자라면 AI 선발로 채운다
    let starters = (c.starters || []).filter((id) => has.has(id)).map((id) => team.players.find((p) => p.id === id));
    for (const p of ai.starters) { if (starters.length >= 5) break; if (!starters.includes(p)) starters.push(p); }
    starters = starters.slice(0, 5).sort((a, b) => POS_IDX[a.pos] - POS_IDX[b.pos]);
    // 출전 시간: 정한 분, 정하지 않은 선수(새로 온 선수 등)는 AI 계획. 합이 240분이 되게 맞춘다
    const want = team.players.map((p) => {
      const m = c.minutes && c.minutes[p.id] != null ? Math.max(0, Math.min(44, +c.minutes[p.id])) : ai.byId.get(p.id).min;
      return { p, w: starters.includes(p) ? Math.max(m, 8) : m };
    });
    const total = want.reduce((s2, x) => s2 + x.w, 0);
    if (total <= 0) return ai;
    const plan = want.map((x) => ({ p: x.p, role: starters.includes(x.p) ? '선발' : x.w > 0 ? '벤치' : '출전 제외', min: (x.w * 240) / total }));
    plan.sort((a, b) => (a.role === '선발' ? 0 : 1) - (b.role === '선발' ? 0 : 1) || b.min - a.min);
    return { starters, plan, byId: new Map(plan.map((x) => [x.p.id, x])), coached: true };
  }

  function aiRotation(team) {
    team = forGame(team);
    const starters = pickStarters(team.players);
    const bench = team.players.filter((p) => !starters.includes(p)).sort((a, b) => b.ca - a.ca);
    const plan = [];
    starters.forEach((p) => {
      const w = clamp(29 + (p.ca - 65) * 0.3 + ((p.persona ? p.persona.dur : 10) - 10) * 0.16, 24, 36);
      plan.push({ p, role: '선발', w });
    });
    bench.forEach((p, i) => {
      let w = 0;
      if (i < 3) w = 20 - i * 3 + (p.ca - 55) * 0.3;
      else if (i < 5) w = 9 - (i - 3) * 4 + (p.ca - 50) * 0.2;
      plan.push({ p, role: i < 5 ? '벤치' : '출전 제외', w: Math.max(0, w) });
    });
    const total = plan.reduce((s, x) => s + x.w, 0);
    plan.forEach((x) => { x.min = (x.w * 240) / total; delete x.w; });
    const byId = new Map(plan.map((x) => [x.p.id, x]));
    return { starters, plan, byId };
  }

  /* =========================================================
     경기 시뮬레이션
     ========================================================= */
  function makeSide(team, isHome) {
    team.players.forEach((p) => League.normalizePlayer(p)); // 2.00 스키마가 빠진 선수 보호
    const rot = planRotation(team);
    const st = new Map();
    team.players.forEach((p) => st.set(p.id, {
      sec: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0,
      oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pm: 0,
      onPts: 0, onOpp: 0, oPoss: 0, dPoss: 0, // 2.54: 코트에 있는 동안 팀 득점·실점·공격/수비 포제션 (레이팅)
      rimA: 0, rimM: 0, pntA: 0, pntM: 0, midA: 0, midM: 0, c3A: 0, c3M: 0, a3A: 0, a3M: 0, astd: 0, dnk: 0, pu3A: 0, pu3M: 0,
      energy: 100, starter: rot.starters.includes(p),
    }));
    const t = coachOn(team) ? (team.coach.tactics || {}) : {};
    const staff = team.staff || { coach: 3, dev: 3 };
    const cs = staff.cStyle, ds = staff.dStyle;
    // AI 감독이 '빠른 농구' 스타일이면 템포를 올린다 (내가 감독이면 내 전술대로)
    const tac = { pace: t.pace || (!coachOn(team) && cs === 'tempo' ? 'fast' : 'normal'), focus: t.focus || 'balanced', defense: t.defense || 'normal' };
    // 2.30: 감독 능력치 — 공격 전술(우리 슛), 수비 전술(상대 슛), 경기 운영(접전), 리더십(이적생 적응), 육성 코치 체력 관리
    const num = (v, lv) => (v != null ? v : 65 + ((lv || 3) - 3) * 6);
    const edge = League.offEdge(num(staff.off, staff.coach));
    const dEdge = League.defEdge(num(staff.def, staff.coach)); // 수비할 때 상대 슛 성공률에서 뺀다
    const gm = League.gameEdge(num(staff.game, staff.coach));
    const adaptK = League.adaptOf(num(staff.lead, staff.coach));
    const fit = League.fitOf(num(staff.fit, staff.dev));
    return { team, isHome, rot, st, tac, edge, dEdge, gm, adaptK, fit, court: rot.starters.slice(), score: 0, quarters: [] };
  }

  const fat = (side, p) => 0.92 + 0.08 * (side.st.get(p.id).energy / 100);
  const sortCourt = (side) => side.court.sort((a, b) => POS_IDX[a.pos] - POS_IDX[b.pos]);
  // 2.10: 키·힘 몫을 줄여 리바운드 능력치가 실력을 더 많이 담게
  const oRebScore = (p) => p.attrs.oreb * 0.8 + p.attrs.vert * 0.1 + p.attrs.str * 0.05 + ((p.height || 200) - 200) * 0.15 + 3;
  const dRebScore = (p) => p.attrs.dreb * 0.8 + p.attrs.vert * 0.05 + p.attrs.str * 0.1 + ((p.height || 200) - 200) * 0.15 + 3;
  const avg = (arr, f) => arr.reduce((s, p) => s + f(p), 0) / arr.length;

  // 경기에는 team.active(G리그로 보낸 선수 빼고, 콜업된 투웨이 포함)만 나선다
  const forGame = (team) => (team && team.active && team.active !== team.players ? Object.assign({}, team, { players: team.active, active: team.active }) : team);
  function simulateGame(home, away, opts) {
    home = forGame(home); away = forGame(away);
    opts = opts || {};
    const homeEdge = opts.homeEdge != null ? opts.homeEdge : TUNE.homeEdge;
    const rng = League.makeRng(opts.seed != null ? opts.seed : (Math.random() * 4294967296) >>> 0);
    const quiet = !!opts.quiet; // 100경기 테스트처럼 문자중계가 필요 없을 때
    const H = makeSide(home, true);
    const A = makeSide(away, false);
    const sides = [H, A];
    const events = [];
    const speed = (avg(H.rot.starters, (p) => p.attrs.spd) + avg(A.rot.starters, (p) => p.attrs.spd)) / 2;

    const g = {
      rng, q: 1, t: 720, elapsed: 0, now: 720,
      pace: TUNE.paceBase - (speed - 60) * 0.03,
      run: { side: -1, pts: 0, ev: null },
      lastLeader: 0,
      clutch: false,
    };

    const margin = () => H.score - A.score;
    const sideIdx = (s) => (s === H ? 0 : 1);
    const other = (s) => (s === H ? A : H);
    const teamName = (s) => s.team.name;

    // 2.20: 경기 중계 — 이벤트마다 바뀐 박스스코어 값(d: [팀, 선수 id, {값}])과 바뀐 코트 위 5명(c[팀])을 남긴다
    const LIVE_KEYS = ['sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pm'];
    const liveSt = quiet ? null : sides.map(() => ({ prev: new Map(), court: '' }));
    function liveMark(ev) {
      if (!liveSt) return ev;
      const d = [], c = [];
      sides.forEach((s, si) => {
        const L = liveSt[si];
        s.st.forEach((v, id) => {
          let prev = L.prev.get(id);
          if (!prev) { prev = {}; L.prev.set(id, prev); }
          let ch = null;
          for (const k of LIVE_KEYS) {
            const val = k === 'sec' ? Math.round(v.sec) : v[k];
            if ((prev[k] || 0) !== val) { (ch || (ch = {}))[k] = val; prev[k] = val; }
          }
          if (ch) d.push([si, id, ch]);
        });
        const key = s.court.map((p) => p.id).join(',');
        if (key !== L.court) { L.court = key; c[si] = s.court.map((p) => p.id); }
      });
      if (d.length) ev.d = d;
      if (c.length) ev.c = c;
      return ev;
    }

    function log(side, text, opt) {
      if (quiet && !(opt && opt.force)) return null;
      const ev = { q: g.q, clock: Math.max(0, g.now), side: side ? sideIdx(side) : -1, text, home: H.score, away: A.score, hl: !!(opt && opt.hl), kind: (opt && opt.kind) || '' };
      events.push(liveMark(ev));
      return ev;
    }

    // 점수만 반영 (문자중계 문장보다 먼저)
    function addPoints(side, player, pts) {
      side.score += pts;
      side.st.get(player.id).pts += pts;
      side.court.forEach((p) => { const s = side.st.get(p.id); s.pm += pts; s.onPts += pts; });
      other(side).court.forEach((p) => { const s = other(side).st.get(p.id); s.pm -= pts; s.onOpp += pts; });
    }

    // 득점 문장을 남긴 뒤: 연속 득점, 개인 기록, 막판 역전을 기록
    function afterScore(side, player, pts) {
      const si = sideIdx(side);
      if (g.run.side === si) {
        const before = g.run.pts;
        g.run.pts += pts;
        const text = `${teamName(side)} 연속 ${g.run.pts}점, ${g.run.pts}-0 런`;
        if (before < 10 && g.run.pts >= 10) g.run.ev = log(side, text, { hl: true, kind: 'run' });
        else if (g.run.ev) g.run.ev.text = text;
      } else {
        g.run = { side: si, pts, ev: null };
      }

      const total = side.st.get(player.id).pts;
      for (const m of [30, 40, 50]) {
        if (total >= m && total - pts < m) log(side, `${player.name} ${m}득점 돌파`, { hl: true, kind: 'milestone' });
      }

      const lead = Math.sign(margin());
      const late = (g.q === 4 && g.now <= 180) || g.q > 4;
      if (late && lead !== g.lastLeader) {
        const msg = lead === 0 ? '동점' : `${teamName(side)} 역전`;
        log(side, `${msg}, ${A.team.name} ${A.score} : ${H.score} ${H.team.name}`, { hl: true, kind: 'lead' });
      }
      if (lead !== 0) g.lastLeader = lead;
    }

    function freeThrows(side, player, n) {
      const st = side.st.get(player.id);
      const p = clamp(TUNE.ft + (player.attrs.ft - 60) * 0.007, 0.45, 0.95) * (g.clutch ? 1 + (player.clutch - 10) * 0.004 : 1);
      let made = 0, last = false;
      for (let i = 0; i < n; i++) {
        st.fta++;
        last = rng.next() < p;
        if (last) { st.ftm++; made++; addPoints(side, player, 1); }
      }
      log(side, `${player.name} 자유투 ${n}개 중 ${made}개 성공`);
      if (made) afterScore(side, player, made);
      return last;
    }

    // 속공 기회: 스틸·수비 리바운드 뒤 다음 공격이 속공이 될 수 있다
    function setTransition(side, base) {
      const t = avg(side.court, (p) => p.tend.trans), sp = avg(side.court, (p) => p.attrs.spd);
      const pace = side.tac.pace === 'fast' ? 0.04 : side.tac.pace === 'slow' ? -0.03 : 0;
      side.nextTrans = rng.next() < clamp(base + (t - 40) / 400 + (sp - 65) / 400 + pace, 0.03, 0.7);
    }

    // 리바운드: 공격 리바운드면 잡은 선수를 돌려준다 (없으면 null)
    function rebound(o, d, factor) {
      const pOreb = clamp(TUNE.orebBase + (avg(o.court, oRebScore) - avg(d.court, dRebScore)) * 0.003, 0.12, 0.36) * factor;
      if (rng.next() < pOreb) {
        const r = wpick(rng, o.court, (p) => Math.pow(Math.max(20, oRebScore(p)) / 60, 2.7)); // 2.10: 공격 리바운드는 빅맨 쏠림이 더 크다
        o.st.get(r.id).oreb++;
        log(o, `${r.name} 공격 리바운드`);
        return r;
      }
      if (rng.next() < TUNE.teamReb) { // 팀 리바운드 (공이 밖으로 나가는 등 선수 기록 없음)
        log(d, '팀 리바운드');
        setTransition(d, TUNE.transDreb * 0.5);
        return null;
      }
      const r = wpick(rng, d.court, (p) => Math.pow(Math.max(20, dRebScore(p)) / 60, 2.2));
      d.st.get(r.id).dreb++;
      log(d, `${r.name} 수비 리바운드`);
      setTransition(d, TUNE.transDreb);
      return null;
    }

    const ZONE_KEY = { rim: 'rim', paint: 'pnt', mid: 'mid', c3: 'c3', a3: 'a3' };
    const KIND_LABEL = { layup: '레이업', ddunk: '드라이빙 덩크', sdunk: '스탠딩 덩크', close: '골밑슛', post: '포스트업 훅슛' };
    function shotLabel(type, zone, kind) {
      if (zone === 'c3') return '코너 3점';
      if (zone === 'a3') return type === 'iso' || type === 'pnr' ? '풀업 3점' : type === 'trans' ? '속공 3점' : '3점슛';
      if (zone === 'mid') return type === 'iso' || type === 'pnr' ? '풀업 점퍼' : '중거리슛';
      if (zone === 'paint' && kind === 'close') return '플로터';
      return (type === 'trans' && zone === 'rim' ? '속공 ' : '') + (KIND_LABEL[kind] || '골밑슛');
    }

    // 한 번의 공격. 사용한 시간(초)을 돌려준다.
    function possession(o, d) {
      // 2.54: 포제션 수 (레이팅·페이스)
      o.poss = (o.poss || 0) + 1;
      o.court.forEach((p) => { o.st.get(p.id).oPoss++; });
      d.court.forEach((p) => { d.st.get(p.id).dPoss++; });
      let used = 0;
      let trans = !!o.nextTrans;
      o.nextTrans = false;
      let putback = null;
      for (let k = 0; k < 6; k++) {
        const remain = g.t - used;
        if (remain <= 0.5) return used;
        const tempo = o.tac.pace === 'fast' ? -1.8 : o.tac.pace === 'slow' ? 1.8 : 0;
        const dur = Math.min(remain, trans ? clamp(rng.normal(7, 2), 3, 12)
          : putback ? clamp(rng.normal(3, 1.5), 1, 7)
            : k === 0 ? clamp(rng.normal(g.pace + tempo, 4), 5, 24) : clamp(rng.normal(7, 3), 2, 14));
        used += dur;
        g.now = g.t - used;
        g.clutch = ((g.q === 4 && g.now <= 120) || g.q > 4) && Math.abs(margin()) <= 5;
        const O = o.court, D = d.court;
        O.forEach((p) => { p._fat = fat(o, p); });

        // 1) 턴오버 (풋백 시도 중에는 없음)
        if (!putback) {
          const security = avg(O, (p) => p.attrs.handle * 0.6 + p.attrs.pass * 0.4);
          const pressure = avg(D, (p) => p.attrs.stl * 0.6 + p.attrs.perD * 0.25 + p.attrs.agi * 0.15);
          const press = d.tac.defense === 'press' ? 0.012 : d.tac.defense === 'soft' ? -0.005 : 0;
          if (rng.next() < clamp(TUNE.toBase + press + (pressure - security) * 0.0022 - (trans ? 0.02 : 0), 0.05, 0.22)) {
            // 2.10: 공을 덜 만지는 선수도 턴오버를 한다 (무빙 스크린·패스 미스) → 공격력 비중을 줄임
            // 공을 오래 만지는 선수(픽앤롤·1:1·포스트업·패스 위주)가 턴오버도 많다. 드리블이 좋으면 조금 덜 한다
            const loser = wpick(rng, O, (p) => (0.45 + offPower(p)) * (1.75 - p.attrs.handle / 100) * (0.5 + p.tend.pnr / 120 + p.tend.iso / 180 + p.tend.post / 220 + p.tend.pass / 140));
            o.st.get(loser.id).tov++;
            if (rng.next() < TUNE.stealShare) {
              const thief = wpick(rng, D, (p) => Math.pow(p.attrs.stl / 60, 2.2) * (p.attrs.agi / 70));
              d.st.get(thief.id).stl++;
              log(o, `${loser.name} 턴오버, ${thief.name} 스틸`);
              setTransition(d, TUNE.transSteal);
            } else {
              log(o, `${loser.name} 턴오버`);
            }
            return used;
          }

          // 2) 슛 외 파울 (보너스 자유투)
          if (rng.next() < TUNE.bonusFoul + (d.tac.defense === 'press' ? 0.022 : d.tac.defense === 'soft' ? -0.016 : 0)) {
            const fouled = wpick(rng, O, (p) => offPower(p) * (0.6 + p.tend.foul / 100));
            if (freeThrows(o, fouled, 2)) return used;
            const r = rebound(o, d, 0.55);
            if (r) { putback = rng.next() < TUNE.putback ? r : null; trans = false; continue; }
            return used;
          }
        }

        // 3) 슛: 공격 방식 → 구역 → 마무리 방식
        const play = putback ? { player: putback, type: 'cut', helper: null } : pickPlay(rng, O, o.tac, trans);
        putback = null; trans = false;
        const shooter = play.player;
        const zone = zoneFor(rng, shooter, play.type);
        const kind = finishKind(rng, shooter, play.type, zone);
        const defender = D[O.indexOf(shooter)] || D[0];
        const rimProt = D.reduce((b, p) => (p.attrs.intD * 0.6 + p.attrs.blk * 0.4 > b.attrs.intD * 0.6 + b.attrs.blk * 0.4 ? p : b), D[0]);
        const lead = o === H ? margin() : -margin();
        const ad = shooter.adapt && shooter.adapt.games > 0 && shooter.adapt.total > 0 ? 0.02 * shooter.adapt.games / shooter.adapt.total : 0;
        const pMake = makeProb(shooter, defender, rimProt, zone, kind, {
          type: play.type,
          fatigue: fat(o, shooter),
          homeEdge: o.isHome ? homeEdge : 0,
          edge: (o.edge || 0) + (d.tac.defense === 'soft' ? 0.002 : 0),
          dEdge: d.dEdge || 0,
          clutch: g.clutch ? (shooter.clutch - 10) * 0.004 + (o.gm || 0) : 0,
          leadRelax: clamp(lead, -25, 25) * TUNE.leadRelax,
          press: d.tac.defense === 'press',
          adapt: ad * (o.adaptK || 1),
        });

        const inside = zone === 'rim' || zone === 'paint';
        const foulBase = zone === 'rim' ? TUNE.foulRim : zone === 'paint' ? TUNE.foulPaint : zone === 'mid' ? 0.035 : 0.012;
        const pFoul = foulBase * (0.7 + shooter.tend.foul / 100 * 0.6) * (inside ? 0.85 + (shooter.attrs.str - 60) / 200 : 1);
        const fouled = rng.next() < pFoul;
        const made = rng.next() < (fouled ? pMake * 0.45 : pMake);
        const st = o.st.get(shooter.id);
        const three = zone === 'c3' || zone === 'a3';
        const pts = three ? 3 : 2;
        const zk = ZONE_KEY[zone];
        const label = shotLabel(play.type, zone, kind);

        if (made) {
          st.fga++; st.fgm++; st[zk + 'A']++; st[zk + 'M']++;
          if (three) { st.tpa++; st.tpm++; if (play.type === 'iso' || play.type === 'pnr') { st.pu3A++; st.pu3M++; } }
          if (kind === 'ddunk' || kind === 'sdunk') st.dnk++;
          let astText = '';
          let helper = play.helper;
          const pAst = helper ? (play.type === 'pnr' ? TUNE.astPnr : TUNE.astHelper) : three ? TUNE.astThree : inside ? TUNE.astInside : TUNE.astMid;
          if (play.type === 'iso' || play.type === 'post') helper = null;
          if (rng.next() < pAst) {
            const h = helper || wpick(rng, O.filter((p) => p !== shooter), (p) => Math.pow(p.attrs.pass / 60, 3.5) * (1 + p.tend.pass / 100)); // 2.10: 3→3.5
            if (h) { o.st.get(h.id).ast++; st.astd++; astText = ` (어시스트 ${h.name})`; }
          }
          addPoints(o, shooter, pts);
          const ev = log(o, `${shooter.name} ${label} 성공${astText}`);
          if (ev && g.clutch && g.now <= 60 && Math.abs(margin()) <= 3) { ev.hl = true; ev.kind = 'clutch'; }
          afterScore(o, shooter, pts);
          if (fouled) {
            log(o, `앤드원! ${shooter.name}`);
            freeThrows(o, shooter, 1);
          }
          return used;
        }

        if (fouled) {
          log(o, `${shooter.name} ${label} 시도 중 파울`);
          if (freeThrows(o, shooter, pts)) return used;
          const r = rebound(o, d, 0.55);
          if (r) { putback = rng.next() < TUNE.putback ? r : null; continue; }
          return used;
        }

        st.fga++; st[zk + 'A']++;
        if (three) { st.tpa++; if (play.type === 'iso' || play.type === 'pnr') st.pu3A++; }
        const blkScore = Math.max(...D.map((p) => p.attrs.blk * 0.7 + p.attrs.vert * 0.2 + ((p.height || 200) - 200) * 0.5));
        const pBlk = zone === 'rim' ? clamp(TUNE.blkRim + (blkScore - 62) * 0.004, 0.04, 0.4)
          : zone === 'paint' ? clamp(TUNE.blkRim * 0.7 + (blkScore - 62) * 0.003, 0.03, 0.26) : zone === 'mid' ? 0.03 : 0.012; // 2.10: 상한을 올려 엘리트 블로커 차이가 나게
        if (rng.next() < pBlk) {
          const blocker = wpick(rng, D, (p) => Math.pow(Math.max(25, p.attrs.blk) / 60, 2.5) * (inside ? 1 : 0.5 + p.attrs.perD / 100));
          d.st.get(blocker.id).blk++;
          log(d, `${blocker.name} 블록! ${shooter.name}의 ${label} 차단`);
        } else {
          log(o, `${shooter.name} ${label} 실패`);
        }
        const r = rebound(o, d, 1);
        if (r) { putback = rng.next() < TUNE.putback * (0.6 + r.tend.cut / 100) ? r : null; continue; }
        return used;
      }
      return used;
    }

    function advance(sec) {
      for (const s of sides) {
        for (const p of s.team.players) {
          const st = s.st.get(p.id);
          if (s.court.includes(p)) {
            st.sec += sec;
            const drain = (s.tac.defense === 'press' ? 1.22 : s.tac.defense === 'soft' ? 0.86 : 1) * (s.tac.pace === 'fast' ? 1.06 : s.tac.pace === 'slow' ? 0.96 : 1) * (s.fit || 1);
            st.energy = Math.max(0, st.energy - (sec / 60) * (3.4 - ((p.persona ? p.persona.dur : 10) - 10) * 0.09) * drain);
          } else {
            st.energy = Math.min(100, st.energy + (sec / 60) * 5);
          }
        }
      }
    }

    function swap(side, out, inn) {
      side.court[side.court.indexOf(out)] = inn;
      sortCourt(side);
    }

    // AI 감독의 교체 판단
    function manageSubs(side) {
      const lead = side === H ? margin() : -margin();
      const bench = side.team.players.filter((p) => !side.court.includes(p));
      const st = (p) => side.st.get(p.id);
      const garbage = g.q === 4 && g.t <= 360 && Math.abs(lead) >= 22;
      const closing = (g.q === 4 && g.t <= 240 && Math.abs(lead) <= 10) || g.q > 4;

      if (garbage) {
        // 가비지 타임: 주전을 빼고 출전 시간이 적은 선수를 넣는다
        for (let i = 0; i < 2; i++) {
          const out = side.court.filter((p) => st(p).starter).sort((a, b) => b.ca - a.ca)[0];
          const inn = bench.filter((p) => !st(p).starter && !side.court.includes(p)).sort((a, b) => st(a).sec - st(b).sec)[0];
          if (!out || !inn) break;
          swap(side, out, inn);
        }
        return;
      }

      if (closing) {
        // 클로징: 체력이 남은 주전을 코트에 세운다
        for (let i = 0; i < 2; i++) {
          const inn = bench.filter((p) => st(p).starter && st(p).energy > 45 && !side.court.includes(p)).sort((a, b) => b.ca - a.ca)[0];
          const out = side.court.filter((p) => !st(p).starter).sort((a, b) => a.ca - b.ca)[0];
          if (!inn || !out) break;
          swap(side, out, inn);
        }
        return;
      }

      // 평소: 계획보다 많이 뛰었거나 지친 선수를 빼고, 덜 뛴 선수를 넣는다
      const frac = Math.min(1, g.elapsed / REG_SEC);
      const due = (p) => side.rot.byId.get(p.id).min * 60 * frac;
      for (let i = 0; i < 2; i++) {
        let out = null, outScore = 45;
        for (const p of side.court) {
          const e = st(p).energy;
          const score = st(p).sec - due(p) + (e < 65 ? (65 - e) * 4 : 0);
          if (score > outScore) { out = p; outScore = score; }
        }
        if (!out) break;
        let inn = null, inScore = -60;
        for (const p of side.team.players) {
          if (side.court.includes(p) || side.rot.byId.get(p.id).min <= 0 || st(p).energy < 75) continue;
          const score = due(p) - st(p).sec - Math.abs(POS_IDX[p.pos] - POS_IDX[out.pos]) * 30;
          if (score > inScore) { inn = p; inScore = score; }
        }
        if (!inn) break;
        swap(side, out, inn);
      }
    }

    /* ---------- 경기 진행 ---------- */
    const tip = rng.next() < 0.5 ? 0 : 1;
    log(null, `경기 시작, ${sides[tip].team.name} 점프볼 획득`, { kind: 'period' });
    for (let q = 1; ; q++) {
      if (q > 4 && H.score !== A.score) break;
      g.q = q;
      g.t = q <= 4 ? 720 : 300;
      g.now = g.t;
      const rest = q === 3 ? 30 : q === 1 ? 0 : 10; // 하프타임에 체력 회복이 크다
      for (const s of sides) {
        s.team.players.forEach((p) => { const st = s.st.get(p.id); st.energy = Math.min(100, st.energy + rest); });
        if (q === 3) { s.court = s.rot.starters.slice(); sortCourt(s); }
      }
      if (q > 4) log(null, `연장 ${q - 4}차전 시작`, { kind: 'period', force: true });
      let off = q > 4 ? (rng.next() < 0.5 ? 0 : 1) : (q === 1 || q === 4 ? tip : 1 - tip);
      const start = [H.score, A.score];
      while (g.t > 0.5) {
        const used = possession(sides[off], sides[1 - off]);
        advance(used);
        g.t -= used;
        g.elapsed += used;
        g.now = g.t;
        manageSubs(H);
        manageSubs(A);
        off = 1 - off;
      }
      H.quarters.push(H.score - start[0]);
      A.quarters.push(A.score - start[1]);
      g.now = 0;
      const qn = q <= 4 ? `${q}쿼터` : `연장 ${q - 4}차`;
      log(null, `${qn} 종료, ${A.team.name} ${A.score} : ${H.score} ${H.team.name}`, { hl: true, kind: 'period', force: true });
    }

    /* ---------- 결과 정리 ---------- */
    const gameScore = (s) => s.pts + 0.4 * s.fgm - 0.7 * s.fga - 0.4 * (s.fta - s.ftm) + 0.7 * s.oreb + 0.3 * s.dreb + s.stl + 0.7 * s.ast + 0.7 * s.blk - s.tov;
    function boxFor(side) {
      const order = side.rot.starters.concat(side.rot.plan.filter((x) => x.role !== '선발').map((x) => x.p));
      const rows = order.map((p) => {
        const s = side.st.get(p.id);
        return { p, starter: s.starter, dnp: s.sec === 0, min: s.sec / 60, ...pickStats(s) };
      });
      const tot = rows.reduce((t, r) => { for (const k of STAT_KEYS) t[k] = (t[k] || 0) + r[k]; return t; }, {});
      return { team: side.team, score: side.score, quarters: side.quarters, rows, tot, poss: side.poss || 0 };
    }
    const box = { home: boxFor(H), away: boxFor(A) };
    const winner = H.score > A.score ? 'home' : 'away';
    const mvpRow = box[winner].rows.slice().sort((a, b) => gameScore(b) - gameScore(a))[0];
    events.push(liveMark({ q: g.q, clock: 0, side: -1, text: `경기 종료, ${box[winner].team.city} ${box[winner].team.name} 승리`, home: H.score, away: A.score, hl: true, kind: 'final' }));

    return {
      home, away, winner,
      score: { home: H.score, away: A.score },
      ot: g.q - 4,
      box, events,
      mvp: { p: mvpRow.p, side: winner, row: mvpRow },
    };
  }

  const STAT_KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pm',
    'rimA', 'rimM', 'pntA', 'pntM', 'midA', 'midM', 'c3A', 'c3M', 'a3A', 'a3M', 'astd', 'dnk', 'pu3A', 'pu3M']; // 2.00: 구역·어시스트 받은 득점·덩크, 2.10: 풀업 3점
  function pickStats(s) {
    const o = {};
    for (const k of STAT_KEYS) o[k] = s[k];
    o.reb = s.oreb + s.dreb;
    o.onPts = s.onPts; o.onOpp = s.onOpp; o.oPoss = s.oPoss; o.dPoss = s.dPoss;
    return o;
  }

  // 같은 대결을 여러 번 돌려 승률과 평균 점수를 본다
  function simulateSeries(home, away, n, seed) {
    const rng = League.makeRng(seed != null ? seed : (Math.random() * 4294967296) >>> 0);
    let homeWins = 0, homePts = 0, awayPts = 0, ots = 0;
    for (let i = 0; i < n; i++) {
      const r = simulateGame(home, away, { seed: (rng.next() * 4294967296) >>> 0, quiet: true });
      if (r.winner === 'home') homeWins++;
      homePts += r.score.home;
      awayPts += r.score.away;
      if (r.ot > 0) ots++;
    }
    return { n, homeWins, awayWins: n - homeWins, homeAvg: homePts / n, awayAvg: awayPts / n, ots };
  }

  const Sim = { TUNE, planRotation, aiRotation, simulateGame, simulateSeries, PLAY_TYPES, ZONES };
  Sim._test = { PLAY_TYPES, ZONES, ZONE_BASE, pickPlay, zoneFor, finishKind, makeProb };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  else root.Sim = Sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
