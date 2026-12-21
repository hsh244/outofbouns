/* =========================================================
   G리그 · 투웨이 · Exhibit 10 (1.43)
   - 투웨이: 팀당 3명, NBA 경력 4년 이하, 연봉 = 경력 0년 최소 연봉의 절반, 샐러리캡 밖,
     정규시즌 NBA 경기 50경기까지 (콜업된 채로 팀이 치른 경기를 센다), 플레이오프 출전 불가.
   - Exhibit 10: 오프시즌·프리시즌 캠프 계약. 1년 최소 연봉 비보장, 팀당 6명, 캠프 전체 21명까지.
     개막 전에 투웨이 전환(보너스 즉시) / 정식 계약 / 방출 후 G리그 합류(60일 뒤 보너스) / 방출 중 하나.
   - G리그: 팀마다 산하팀. 투웨이, G리그로 보낸 정식 선수(경력 3년 이하), 산하 선수가 뛰고
     정규시즌 동안 약 50경기의 기록이 쌓인다. 출전 시간은 오프시즌 성장에 반영된다.
   ========================================================= */
(function (root) {
  'use strict';
  const req = (n) => (typeof require === 'function' ? require(n) : null);
  const League = root.League || req('./league.js');
  const Season = root.Season || req('./season.js');
  const Finance = root.Finance || req('./finance.js');
  const Market = root.Market || req('./market.js');
  const { CAP, TWO_WAY, E10, kindOf } = League;
  const r1 = (v) => Math.round(v * 10) / 10;
  const ASSIGN_MAX_YEARS = 3; // 정식 계약 선수는 경력 3년 이하만 G리그로 보낼 수 있다 (그 위는 본인 동의가 필요해 게임에서는 막음)
  const ACTIVE_MIN = 10; // 경기를 치르려면 정식 선수 중 최소 10명은 NBA에 남아 있어야 한다

  const teamOf = (league, id) => league.teams.find((t) => t.id === id);
  const jo = (w, a, b) => Season.jo(w, a, b);
  function move(season, text, kind) {
    if (!season) return;
    season.moves = season.moves || [];
    season.moves.unshift({ day: season.day, text, kind: kind || 'sign' });
    if (season.moves.length > 200) season.moves.length = 200;
  }
  function news(season, text, kind) {
    if (!season || !season.news) return;
    season.news.unshift({ day: Math.max(0, season.day - 1), text, kind: kind || 'move' });
    if (season.news.length > 60) season.news.length = 60;
  }
  const offseasonOrCamp = (season) => !!(season && (season.off || (season.pre && !season.pre.done)));

  // 선수가 최소 연봉급 계약(투웨이·E10)을 받아들이는지: 실력 있는 선수는 정식 계약을 원한다
  function acceptsSmallDeal(p, season) {
    return Market.faFloor(p, season) <= CAP.minSalary(p.yearsPro) + 0.01;
  }
  function counts(team) {
    return { std: team.players.length, tw: team.twoWay.length, e10: team.e10.length, total: team.players.length + team.twoWay.length + team.e10.length };
  }

  /* ---------- 투웨이 ---------- */
  function canTwoWay(league, season, teamId, p) {
    const team = teamOf(league, teamId);
    if (!team) return { ok: false, reason: '' };
    if (p.yearsPro > TWO_WAY.maxYearsPro) return { ok: false, reason: `투웨이는 NBA 경력 ${TWO_WAY.maxYearsPro}년 이하 선수만 맺을 수 있어요.` };
    if (team.twoWay.length >= TWO_WAY.slots) return { ok: false, reason: `투웨이 자리 ${TWO_WAY.slots}개가 다 찼어요.` };
    if (offseasonOrCamp(season) && counts(team).total >= E10.camp) return { ok: false, reason: `오프시즌 로스터가 ${E10.camp}명으로 꽉 찼어요.` };
    if (!acceptsSmallDeal(p, season)) return { ok: false, reason: `${jo(p.name, '은', '는')} 정식 계약을 원해요.` };
    return { ok: true };
  }
  function signTwoWay(league, season, p, teamId, years, quiet) {
    const team = teamOf(league, teamId);
    // 시즌 중 계약은 남은 기간만큼 줄여서 (실제 규정처럼 일할 계산)
    const full = TWO_WAY.salary();
    const days = season && season.lastRegDay ? season.lastRegDay + 1 : 1;
    const left = season && season.phase === 'regular' && !(season.pre && !season.pre.done) && !season.off ? Math.max(0, days - season.day) / days : 1;
    p.teamId = teamId;
    p.contract = { salary: r1(Math.max(0.1, full * left)), full, years: Math.max(1, Math.min(2, years || 2)), type: '투웨이', kind: 'tw', option: null };
    p.number = Market.freeNumber({ players: league.players.filter((x) => x !== p && x.teamId === teamId) }, p.number); // 2.58: 투웨이도 등번호
    p.gl = true; // 투웨이는 기본이 G리그, 필요할 때 콜업
    p.twUsed = 0; p.twYear = season ? season.year : 0;
    delete p.glTeam; delete p.e10bonus;
    p.fa = null; p.bird = null;
    League.refreshLeague(league);
    if (!quiet) move(season, `투웨이 계약: ${p.name}, ${team.city} ${jo(team.name, '과', '와')} ${p.contract.years}년 계약`, 'sign');
    return p;
  }
  function twUsed(p, season) { return p.twYear === (season ? season.year : p.twYear) ? (p.twUsed || 0) : 0; }
  function canCallUp(league, season, p) {
    if (kindOf(p) === 'tw') {
      if (league.noTW) return { ok: false, reason: '투웨이 선수는 플레이오프에 나설 수 없어요.' };
      if (twUsed(p, season) >= TWO_WAY.games) return { ok: false, reason: `NBA ${TWO_WAY.games}경기를 다 썼어요. 정식 계약으로 바꾸면 계속 뛸 수 있어요.` };
    }
    return { ok: true };
  }
  function canAssign(league, p) {
    const team = teamOf(league, p.teamId);
    if (kindOf(p) === 'tw') return { ok: true };
    if (kindOf(p) !== 'std') return { ok: false, reason: '' };
    if (p.yearsPro > ASSIGN_MAX_YEARS) return { ok: false, reason: `NBA 경력 ${ASSIGN_MAX_YEARS}년이 넘는 선수는 G리그로 보낼 수 없어요.` };
    const activeStd = team.players.filter((x) => !x.gl).length;
    if (activeStd <= ACTIVE_MIN) return { ok: false, reason: `NBA에 정식 선수가 ${ACTIVE_MIN}명은 남아 있어야 해요.` };
    return { ok: true };
  }
  function assign(league, season, p) {
    const c = canAssign(league, p);
    if (!c.ok) return c;
    p.gl = true;
    League.refreshLeague(league);
    return { ok: true };
  }
  function callUp(league, season, p) {
    const c = canCallUp(league, season, p);
    if (!c.ok) return c;
    p.gl = false;
    if (kindOf(p) === 'tw' && p.twYear !== season.year) { p.twYear = season.year; p.twUsed = 0; }
    League.refreshLeague(league);
    return { ok: true };
  }
  // 투웨이 → 정식 계약: 최소 연봉, 남은 투웨이 기간 그대로 (로스터 15명 안이어야)
  function canConvert(league, p) {
    const team = teamOf(league, p.teamId);
    if (team.players.length >= Market.ROSTER_MAX) return { ok: false, reason: `정식 로스터가 ${Market.ROSTER_MAX}명이라 자리가 없어요. 먼저 정식 선수를 방출하세요.` };
    return { ok: true };
  }
  function convertToStandard(league, season, p) {
    const c = canConvert(league, p);
    if (!c.ok) return c;
    const team = teamOf(league, p.teamId);
    p.contract = { salary: CAP.minSalary(p.yearsPro), years: p.contract.years || 1, type: '최소 연봉', option: null };
    p.gl = false;
    delete p.twUsed; delete p.twYear;
    League.refreshLeague(league);
    move(season, `정식 계약 전환: ${p.name}, ${team.name} (${p.contract.years}년 최소 연봉)`, 'sign');
    return { ok: true };
  }

  /* ---------- Exhibit 10 ---------- */
  function canE10(league, season, teamId, p) {
    const team = teamOf(league, teamId);
    if (!team) return { ok: false, reason: '' };
    if (!offseasonOrCamp(season)) return { ok: false, reason: 'Exhibit 10은 오프시즌과 프리시즌(개막 전)에만 맺을 수 있어요.' };
    if (team.e10.length >= E10.max) return { ok: false, reason: `Exhibit 10은 팀당 ${E10.max}명까지예요.` };
    if (counts(team).total >= E10.camp) return { ok: false, reason: `오프시즌 로스터가 ${E10.camp}명으로 꽉 찼어요.` };
    if (!acceptsSmallDeal(p, season)) return { ok: false, reason: `${jo(p.name, '은', '는')} 정식 계약을 원해요.` };
    return { ok: true };
  }
  function signE10(league, season, p, teamId, quiet) {
    const team = teamOf(league, teamId);
    p.teamId = teamId;
    p.contract = { salary: CAP.minSalary(p.yearsPro), years: 1, type: 'Exhibit 10', kind: 'e10', option: null, bonus: E10.bonus() };
    p.number = Market.freeNumber({ players: league.players.filter((x) => x !== p && x.teamId === teamId) }, p.number); // 2.58
    p.gl = false;
    delete p.glTeam; delete p.e10bonus;
    p.fa = null; p.bird = null;
    League.refreshLeague(league);
    if (!quiet) move(season, `Exhibit 10: ${p.name}, ${team.city} ${jo(team.name, '과', '와')} 캠프 계약`, 'sign');
    return p;
  }
  function payBonus(season, league, teamId, amount) {
    if (!(amount > 0)) return;
    if (season && season.fin && !season.off) {
      const f = season.fin.teams[teamId];
      if (f) { f.exp.bonus = (f.exp.bonus || 0) + amount; return; }
    }
    const ts = league.teamState[teamId];
    ts.staffDebt = r1((ts.staffDebt || 0) + amount); // 다음 시즌 장부로 (오프시즌)
  }
  function toFA(p, season) {
    p.teamId = 'FA';
    p.contract = null;
    p.gl = false;
    delete p.twUsed; delete p.twYear;
    p.fa = { base: r1(Math.max(CAP.minSalary(p.yearsPro), League.marketValue(p.ca) * 0.7)), years: 1, since: season ? season.day : 0 };
  }
  // 개막 전 결정: 'tw' 투웨이 전환 / 'std' 정식 계약 / 'gl' 방출 후 G리그 합류 / 'cut' 방출
  function resolveE10(league, season, p, action) {
    const team = teamOf(league, p.teamId);
    const bonus = p.contract.bonus || E10.bonus();
    if (action === 'tw') {
      const c = canTwoWay(league, season, team.id, Object.assign({}, p, { teamId: 'FA' }));
      if (team.twoWay.length >= TWO_WAY.slots) return { ok: false, reason: `투웨이 자리 ${TWO_WAY.slots}개가 다 찼어요.` };
      if (p.yearsPro > TWO_WAY.maxYearsPro) return { ok: false, reason: c.reason };
      signTwoWay(league, season, p, team.id, 2, true);
      payBonus(season, league, team.id, bonus); // 전환하면 보너스가 바로 보장된다
      move(season, `투웨이 전환: ${p.name}, ${team.name} (Exhibit 10 보너스 $${Math.round(bonus * 1000)}K)`, 'sign');
      return { ok: true };
    }
    if (action === 'std') {
      if (team.players.length >= Market.ROSTER_MAX) return { ok: false, reason: `정식 로스터가 ${Market.ROSTER_MAX}명이라 자리가 없어요.` };
      p.contract = { salary: CAP.minSalary(p.yearsPro), years: 1, type: '최소 연봉', option: null };
      p.gl = false;
      League.refreshLeague(league);
      move(season, `정식 계약: ${p.name}, ${team.name} (Exhibit 10 → 1년 최소 연봉)`, 'sign');
      return { ok: true };
    }
    toFA(p, season);
    if (action === 'gl') {
      p.glTeam = team.id;
      p.e10bonus = { team: team.id, days: 0, amount: bonus };
      move(season, `방출 후 G리그 합류: ${p.name}, ${League.glTeam(team.id).full} (${team.name} 산하, 60일을 뛰면 보너스)`, 'waive');
    } else move(season, `방출: ${team.name}, ${p.name} (Exhibit 10, 비보장)`, 'waive');
    League.refreshLeague(league);
    return { ok: true };
  }
  // 투웨이·E10·G리그 산하 선수 방출 (투웨이 잔여 연봉은 작아서 게임에서는 남기지 않음)
  function release(league, season, p) {
    const team = p.teamId !== 'FA' ? teamOf(league, p.teamId) : teamOf(league, p.glTeam);
    if (kindOf(p) === 'e10') return resolveE10(league, season, p, 'cut');
    if (p.teamId === 'FA') { delete p.glTeam; delete p.e10bonus; League.refreshLeague(league); return { ok: true }; }
    toFA(p, season);
    League.refreshLeague(league);
    move(season, `방출: ${team.name}, ${p.name} (투웨이)`, 'waive');
    return { ok: true };
  }

  // 개막 때 남은 Exhibit 10 정리 (내 팀에서 안 고른 선수, AI 팀): 투웨이 자리가 있고 쓸 만하면 전환, 아니면 G리그 합류
  function openingResolve(season, league) {
    for (const t of league.teams.slice()) {
      const team = teamOf(league, t.id);
      const list = team.e10.slice().sort((a, b) => b.pa - a.pa);
      for (const p of list) {
        const tt = teamOf(league, t.id);
        const mine = t.id === season.myTeam;
        if (!mine && tt.twoWay.length < TWO_WAY.slots && p.yearsPro <= TWO_WAY.maxYearsPro) resolveE10(league, season, p, 'tw');
        else resolveE10(league, season, p, 'gl');
      }
    }
    aiFill(season, league); // AI 팀은 개막 때 투웨이 3자리를 채운다
  }

  /* ---------- AI ---------- */
  // 빈 투웨이 자리를 젊고 잠재력 있는 벤치급 자유계약 선수로 채운다
  function aiFill(season, league) {
    for (const t of league.teams) {
      if (t.id === season.myTeam) continue;
      let team = teamOf(league, t.id);
      let guard = 0;
      while (team.twoWay.length < TWO_WAY.slots && guard++ < 3) {
        const pool = Market.freeAgents(league)
          .filter((p) => p.yearsPro <= TWO_WAY.maxYearsPro && p.age <= 26 && acceptsSmallDeal(p, season) && (!p.glTeam || p.glTeam === t.id))
          .sort((a, b) => (b.pa + b.ca * 0.5) - (a.pa + a.ca * 0.5));
        const p = pool[0];
        if (!p) break;
        signTwoWay(league, season, p, t.id, 2, true);
        team = teamOf(league, t.id);
      }
    }
  }
  // AI: 시즌 초에 출전 기회가 없는 1~2년 차를 G리그로 (정식 선수 11명 이상은 NBA에 남김)
  function aiAssign(season, league) {
    for (const t of league.teams) {
      if (t.id === season.myTeam) continue;
      const team = teamOf(league, t.id);
      const order = team.players.slice().sort((a, b) => b.ca - a.ca);
      const extra = order.slice(11).filter((p) => p.yearsPro <= 1 && !p.gl);
      for (const p of extra) { if (teamOf(league, t.id).players.filter((x) => !x.gl).length > 11) p.gl = true; }
    }
    League.refreshLeague(league);
  }

  /* ---------- G리그 경기 (육성 공간: 일정·순위 없이 기록만) ---------- */
  const GL_MIN = [34, 32, 30, 28, 26, 24, 20, 16, 12, 10, 8];
  function glRoster(league, teamId) {
    const team = teamOf(league, teamId);
    return team.players.filter((p) => p.gl).concat(team.twoWay.filter((p) => p.gl), team.glAff);
  }
  function glGame(season, league, teamId, rng) {
    const ps = glRoster(league, teamId);
    if (!ps.length) return;
    // G리그 산하팀의 나머지는 가상의 G리그 선수들 (능력 45 안팎) — 우리 선수가 잘하면 시간을 더 받는다
    const order = ps.slice().sort((a, b) => b.ca - a.ca);
    const gs = season.gstats || (season.gstats = {});
    order.forEach((p, i) => {
      const base = GL_MIN[Math.min(GL_MIN.length - 1, Math.max(0, i - (p.ca >= 50 ? 0 : 2)))];
      const min = Math.max(4, Math.round(base * rng.uni(0.85, 1.12) + Math.max(0, p.ca - 50) * 0.25));
      const eff = 0.36 + (p.ca - 45) / 110;
      const pts = Math.max(0, Math.round(min * eff * rng.uni(0.7, 1.3)));
      const big = p.pos === 'C' || p.pos === 'PF', guard = p.pos === 'PG' || p.pos === 'SG';
      const reb = Math.max(0, Math.round(min * (big ? 0.27 : guard ? 0.12 : 0.18) * rng.uni(0.6, 1.4)));
      const ast = Math.max(0, Math.round(min * (p.pos === 'PG' ? 0.2 : guard ? 0.12 : 0.07) * rng.uni(0.5, 1.5)));
      const g = gs[p.id] || (gs[p.id] = { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, team: teamId });
      g.gp++; g.min += min; g.pts += pts; g.reb += reb; g.ast += ast; g.team = teamId;
    });
  }

  // 하루가 끝날 때 (정규시즌·플레이오프): 투웨이 출전 수, 플레이오프 투웨이 제한, G리그 경기, E10 보너스, AI
  function afterDay(season, league, played) {
    if (!season || season.off || (season.pre && !season.pre.done)) return;
    let changed = false;
    // 플레이오프에는 투웨이 출전 불가 → 시즌이 바뀌면 다시 허용
    const po = season.phase !== 'regular';
    if (!!league.noTW !== po) { league.noTW = po; changed = true; }
    // 콜업된 투웨이: 팀이 치른 경기를 센다
    if (season.phase === 'regular') {
      const playedTeams = new Set();
      for (const x of played || []) { const g = x && (x.g || x); if (g && g.h) { playedTeams.add(g.h); playedTeams.add(g.a); } }
      for (const p of league.players) {
        if (kindOf(p) !== 'tw' || p.gl || !playedTeams.has(p.teamId)) continue;
        if (p.twYear !== season.year) { p.twYear = season.year; p.twUsed = 0; }
        p.twUsed = (p.twUsed || 0) + 1;
        if (p.twUsed >= TWO_WAY.games) {
          p.gl = true; changed = true;
          if (p.teamId === season.myTeam) news(season, `${jo(p.name, '이', '가')} 투웨이 ${TWO_WAY.games}경기를 다 써서 G리그로 돌아갔어요`, 'move');
        }
      }
      // G리그 경기: 팀마다 정규시즌 동안 약 50경기
      const rng = League.makeRng(Season.hashStr(`gl:${season.seed}:${season.year}:${season.day}`));
      // 남은 경기 수 ÷ 남은 날짜로 확률을 정해 시즌 동안 딱 50경기 안팎이 되게
      const glgp = season.glgp || (season.glgp = {});
      const daysLeft = Math.max(1, (season.lastRegDay || 160) - season.day + 2);
      for (const t of league.teams) {
        const left = 50 - (glgp[t.id] || 0);
        if (left > 0 && rng.chance(Math.min(1, left / daysLeft))) { glGame(season, league, t.id, rng); glgp[t.id] = (glgp[t.id] || 0) + 1; }
      }
      // Exhibit 10 보너스: 방출 후 G리그 산하팀에서 60일
      for (const p of league.players) {
        if (!p.e10bonus) continue;
        if (p.teamId !== 'FA' || p.glTeam !== p.e10bonus.team) { delete p.e10bonus; continue; }
        p.e10bonus.days++;
        if (p.e10bonus.days >= E10.days) { payBonus(season, league, p.e10bonus.team, p.e10bonus.amount); delete p.e10bonus; }
      }
      if (season.day === 1) aiAssign(season, league);
      if (season.day % 7 === 3) { aiFill(season, league); changed = true; }
    }
    if (changed) League.refreshLeague(league);
  }

  // 오프시즌 시작: G리그로 보낸 정식 선수는 돌아오고, 산하 선수 권리는 끝난다
  function offseasonReset(league) {
    for (const p of league.players) {
      if (kindOf(p) === 'std') p.gl = false;
      if (p.teamId === 'FA') { delete p.glTeam; delete p.e10bonus; }
    }
    league.noTW = false;
    League.refreshLeague(league);
  }
  function glStats(season, id) {
    const g = season && season.gstats && season.gstats[id];
    return g && g.gp ? { gp: g.gp, min: g.min / g.gp, pts: g.pts / g.gp, reb: g.reb / g.gp, ast: g.ast / g.gp } : null;
  }

  // G리그 유망주 풀: 처음 한 번 팀당 3명, 그 뒤 해마다 드래프트 끝나고 팀당 2명씩 더 (자유계약 시장으로)
  function ensurePool(league) {
    if (league.glPoolV) return;
    league.glPoolV = 1;
    const n = Math.round(league.teams.length * 3) || 45;
    league.players.push(...League.makeGProspects(league.seed, 'init', league.players, n));
    League.refreshLeague(league);
  }
  function addProspects(season, league) {
    const n = Math.round(league.teams.length * 2);
    league.players.push(...League.makeGProspects(league.seed, `y${season.year}`, league.players, n));
    League.refreshLeague(league);
  }

  const GLeague = {
    ensurePool, addProspects,
    ASSIGN_MAX_YEARS, ACTIVE_MIN, counts, acceptsSmallDeal,
    canTwoWay, signTwoWay, twUsed, canCallUp, callUp, canAssign, assign, canConvert, convertToStandard,
    canE10, signE10, resolveE10, release, openingResolve, aiFill, aiAssign, glRoster, afterDay, offseasonReset, glStats, payBonus,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GLeague;
  else root.GLeague = GLeague;
})(typeof globalThis !== 'undefined' ? globalThis : this);
