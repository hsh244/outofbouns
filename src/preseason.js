/* =========================================================
   프리시즌 (버전 39): 8월 1일 → 서머리그 → 트레이닝 캠프 → 프리시즌 경기 → 10월 20일 개막
   - 정규시즌 0일(10월 20일) 앞의 80일. 날짜는 시즌 시작일에서 거꾸로 센다.
   - 서머리그: 팀마다 젊은 선수 위주 명단으로 5경기, 기록 안 남음. 뛴 젊은 선수는 조금 성장.
   - 트레이닝 캠프: 훈련 방향(슈팅·수비·체력·균형)을 골라 능력치를 조금 올린다.
   - 프리시즌 경기: 실제 로스터·감독 설정으로 4경기 (로테이션 시험용, 기록 안 남음).
   ========================================================= */
(function (root) {
  'use strict';
  const req = (n) => (typeof require === 'function' ? require(n) : null);
  const League = root.League || req('./league.js');
  const Sim = root.Sim || req('./sim.js');
  const Season = root.Season || req('./season.js');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const PRE_DAYS = 80; // 8월 1일 → 10월 20일
  const STAGES = [
    { id: 'summer', name: '서머리그', from: 4, to: 15 },
    { id: 'camp', name: '트레이닝 캠프', from: 60, to: 62 },
    { id: 'exhib', name: '프리시즌 경기', from: 64, to: 76 },
    { id: 'open', name: '정규시즌 개막', from: 80, to: 80 },
  ];
  const FOCUS = {
    shooting: { name: '슈팅', keys: ['three', 'mid', 'ft', 'close'], text: '3점·중거리·자유투·근거리' },
    defense: { name: '수비', keys: ['perD', 'intD', 'stl', 'blk', 'dreb'], text: '외곽·골밑 수비, 스틸, 블록, 수비 리바운드' },
    fitness: { name: '피지컬', keys: ['spd', 'agi', 'str', 'vert'], text: '속도·민첩성·힘·점프력' },
    playmaking: { name: '볼 운반', keys: ['pass', 'handle', 'layup', 'post'], text: '패스·핸들링·레이업·포스트' },
  };
  const SUMMER_GAMES = 5;
  const EXHIB_GAMES = 4;

  const teamOf = (league, id) => league.teams.find((t) => t.id === id);

  function init(season) {
    season.pre = { stage: 0, day: 0, summer: null, camp: null, exhib: null, summerRoster: null, done: false };
    return season.pre;
  }
  const active = (season) => !!(season && season.pre && !season.pre.done);
  const dayOffset = (d) => d - PRE_DAYS; // 정규시즌 0일 기준
  const dateLabel = (season, d, wd) => Season.dateLabel(season, dayOffset(d), wd);
  const stageOf = (season) => STAGES[season.pre.stage] || STAGES[STAGES.length - 1];

  function news(season, text, kind) {
    season.news.unshift({ day: 0, preDay: season.pre ? season.pre.day : 0, text, kind: kind || 'phase', pre: true });
    if (season.news.length > 60) season.news.length = 60;
  }

  // 서머리그 기본 명단: 24세 이하 또는 3년 차 이하 (주전급 스타 제외), 잠재력 순 10명. 모자라면 어린 순으로 10명까지
  const STAR = 70;
  // 서머리그는 정식 + 투웨이 + Exhibit 10 선수 모두 뛸 수 있다
  const campOf = (team) => team.players.concat(team.twoWay || [], team.e10 || []);
  function summerDefault(team) {
    const young = campOf(team).filter((p) => (p.age <= 24 || p.yearsPro <= 2) && p.ca < STAR).sort((a, b) => b.pa - a.pa);
    const pick = young.slice(0, 10);
    for (const p of campOf(team).filter((x) => x.ca < STAR).sort((a, b) => a.age - b.age)) { if (pick.length >= 10) break; if (!pick.includes(p)) pick.push(p); }
    for (const p of team.players.slice().sort((a, b) => a.ca - b.ca)) { if (pick.length >= 8) break; if (!pick.includes(p)) pick.push(p); }
    return pick;
  }
  function summerSquad(season, team) {
    if (team.id === season.myTeam && season.pre.summerRoster) {
      const ids = new Set(season.pre.summerRoster);
      const pick = campOf(team).filter((p) => ids.has(p.id));
      if (pick.length >= 8) return pick;
      for (const p of summerDefault(team)) { if (pick.length >= 8) break; if (!pick.includes(p)) pick.push(p); }
      return pick;
    }
    return summerDefault(team);
  }

  // 조금 성장: 고른 능력치에 +1씩 더해 현재 능력이 want만큼 오를 때까지 (잠재력은 넘지 않음)
  function bump(p, rng, keys, want) {
    const before = p.ca;
    for (let i = 0; i < 60 && p.ca - before < want; i++) {
      const k = rng.pick(keys);
      if (p.attrs[k] >= 99) continue; // 2.00: 능력치 상한 99 그대로
      p.attrs[k] += 1;
      const ca = League.computeCA(p.attrs, p.pos);
      if (ca > p.pa + 0.01) { p.attrs[k] -= 1; break; }
      p.ca = ca;
    }
    return Math.round((p.ca - before) * 10) / 10;
  }
  const ALL_KEYS = League.ATTRS.map((a) => a.key);

  function rowsOf(res, side) { return res.box[side].rows; }

  function runSummer(season, league) {
    const rng = League.makeRng(Season.hashStr(`summer:${season.seed}:${season.year}:${season.salt || 0}`));
    const squads = Object.fromEntries(league.teams.map((t) => [t.id, (() => { const sq = summerSquad(season, t); return Object.assign({}, t, { players: sq, active: sq, coach: null }); })()]));
    const rec = Object.fromEntries(league.teams.map((t) => [t.id, { id: t.id, w: 0, l: 0, pf: 0, pa: 0 }]));
    const stat = {}; // 선수별 { gp, min, pts, reb, ast, team }
    const mine = [];
    for (let r = 0; r < SUMMER_GAMES; r++) {
      const ids = rng.shuffle(league.teams.map((t) => t.id).slice());
      for (let i = 0; i + 1 < ids.length; i += 2) {
        const [h, a] = rng.chance(0.5) ? [ids[i], ids[i + 1]] : [ids[i + 1], ids[i]];
        const res = Sim.simulateGame(squads[h], squads[a], { seed: rng.int(0, 2 ** 31), quiet: true, homeEdge: 0 });
        const hs = res.score.home, as = res.score.away;
        rec[h].pf += hs; rec[h].pa += as; rec[a].pf += as; rec[a].pa += hs;
        if (hs > as) { rec[h].w++; rec[a].l++; } else { rec[a].w++; rec[h].l++; }
        for (const [side, tid] of [['home', h], ['away', a]]) {
          for (const row of rowsOf(res, side)) {
            if (!row.min) continue;
            const s = stat[row.p.id] || (stat[row.p.id] = { id: row.p.id, team: tid, gp: 0, min: 0, pts: 0, reb: 0, ast: 0 });
            s.gp++; s.min += row.min; s.pts += row.pts; s.reb += (row.reb != null ? row.reb : (row.oreb || 0) + (row.dreb || 0)); s.ast += row.ast;
          }
        }
        if (h === season.myTeam || a === season.myTeam) {
          const home = h === season.myTeam;
          const myRows = rowsOf(res, home ? 'home' : 'away').filter((x) => x.min).sort((x, y) => y.pts - x.pts);
          const top = myRows[0];
          mine.push({ opp: home ? a : h, home, my: home ? hs : as, op: home ? as : hs, top: top ? { id: top.p.id, name: top.p.name, pts: top.pts } : null });
        }
      }
    }
    // 성장: 24세 이하, 경기당 12분 이상 뛴 선수
    const gains = [];
    for (const s of Object.values(stat)) {
      const p = league.players.find((x) => x.id === s.id);
      if (!p || p.age > 24 || s.min / s.gp < 12) continue;
      const want = rng.uni(0.2, 1.4) * (0.6 + p.persona.train / 25) * Math.min(1, s.min / s.gp / 24);
      const d = bump(p, rng, ALL_KEYS, want);
      if (s.team === season.myTeam && d > 0) gains.push({ id: p.id, name: p.name, d });
    }
    const table = Object.values(rec).sort((x, y) => y.w - x.w || (y.pf - y.pa) - (x.pf - x.pa));
    const ppg = Object.values(stat).filter((s) => s.gp >= 3).sort((x, y) => y.pts / y.gp - x.pts / x.gp);
    const mvp = ppg[0] ? (() => { const p = league.players.find((x) => x.id === ppg[0].id); return { id: p.id, name: p.name, team: ppg[0].team, ppg: Math.round((ppg[0].pts / ppg[0].gp) * 10) / 10 }; })() : null;
    const myStats = Object.values(stat).filter((s) => s.team === season.myTeam).map((s) => ({ id: s.id, gp: s.gp, min: s.min / s.gp, pts: s.pts / s.gp, reb: s.reb / s.gp, ast: s.ast / s.gp })).sort((x, y) => y.pts - x.pts);
    season.pre.summer = { games: mine, table: table.map((r) => ({ id: r.id, w: r.w, l: r.l, diff: r.pf - r.pa })), champion: table[0].id, mvp, gains, myStats };
    const ct = teamOf(league, table[0].id);
    news(season, `서머리그 우승: ${ct.city} ${ct.name} (${table[0].w}승 ${table[0].l}패)`);
    if (mvp) news(season, `서머리그 MVP: ${mvp.name} (평균 ${mvp.ppg}점)`);
    League.refreshLeague(league);
  }

  function runCamp(season, league, focus) {
    const rng = League.makeRng(Season.hashStr(`camp:${season.seed}:${season.year}:${season.salt || 0}`));
    const fk = FOCUS[focus] ? focus : null;
    const gains = [];
    for (const t of league.teams) {
      const f = t.id === season.myTeam ? fk : rng.pick(Object.keys(FOCUS));
      for (const p of t.players) {
        const youngish = p.age <= 27;
        // 집중 훈련은 그 능력치가 확실히 오르고, 균형 훈련은 고르게 조금
        const want = f ? rng.uni(0.1, youngish ? 0.8 : 0.5) : rng.uni(0, youngish ? 0.5 : 0.3);
        const keys = f ? FOCUS[f].keys : ALL_KEYS;
        const d = bump(p, rng, keys, want);
        if (t.id === season.myTeam && d > 0) gains.push({ id: p.id, name: p.name, d });
      }
    }
    season.pre.camp = { focus: fk || 'balance', gains };
    League.refreshLeague(league);
  }

  function runExhib(season, league) {
    const rng = League.makeRng(Season.hashStr(`exhib:${season.seed}:${season.year}:${season.salt || 0}`));
    const me = teamOf(league, season.myTeam);
    const others = rng.shuffle(league.teams.filter((t) => t.id !== me.id).map((t) => t.id)).slice(0, EXHIB_GAMES);
    const games = [];
    const mins = {};
    others.forEach((oid, i) => {
      const home = i % 2 === 0;
      const opp = teamOf(league, oid);
      const res = Sim.simulateGame(home ? me : opp, home ? opp : me, { seed: rng.int(0, 2 ** 31), quiet: true });
      const my = home ? res.score.home : res.score.away, op = home ? res.score.away : res.score.home;
      const rows = rowsOf(res, home ? 'home' : 'away');
      for (const row of rows) { const m = mins[row.p.id] || (mins[row.p.id] = { id: row.p.id, min: 0, pts: 0, gs: 0 }); m.min += row.min; m.pts += row.pts; if (row.starter || row.gs) m.gs++; }
      const top = rows.slice().sort((x, y) => y.pts - x.pts)[0];
      games.push({ opp: oid, home, my, op, top: top ? { name: top.p.name, pts: top.pts } : null });
    });
    season.pre.exhib = { games, mins: Object.values(mins).map((m) => ({ id: m.id, min: m.min / EXHIB_GAMES, pts: m.pts / EXHIB_GAMES })).sort((a, b) => b.min - a.min) };
    const w = games.filter((g) => g.my > g.op).length;
    news(season, `프리시즌 경기 ${w}승 ${games.length - w}패로 마무리`);
  }

  // 다음 일정 하나 진행. camp는 focus를 받는다. 돌려주는 값: 진행한 일정 id
  function advance(season, league, opts) {
    if (!active(season)) return null;
    const st = stageOf(season);
    if (st.id === 'summer') runSummer(season, league);
    else if (st.id === 'camp') runCamp(season, league, opts && opts.focus);
    else if (st.id === 'exhib') runExhib(season, league);
    else if (st.id === 'open') { (root.GLeague || req('./gleague.js')).openingResolve(season, league); season.pre.done = true; season.pre.day = PRE_DAYS; news(season, '정규시즌 개막!'); return 'open'; }
    season.pre.day = st.to + 1;
    season.pre.stage++;
    return st.id;
  }
  function finishAll(season, league, focus) {
    while (active(season)) advance(season, league, { focus: focus || 'balance' });
  }

  const Preseason = { PRE_DAYS, STAGES, FOCUS, SUMMER_GAMES, EXHIB_GAMES, init, active, dateLabel, stageOf, summerDefault, summerSquad, advance, finishAll };
  if (typeof module !== 'undefined' && module.exports) module.exports = Preseason;
  else root.Preseason = Preseason;
})(typeof globalThis !== 'undefined' ? globalThis : this);
