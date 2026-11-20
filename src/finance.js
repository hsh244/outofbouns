/* =========================================================
   서부 리그 단장실 — 재정 (5단계)
   - 수입: 리그 중계권 분배, 지역 중계권, 티켓, 굿즈·스폰서, 플레이오프 티켓, 사치세 분배금
   - 지출: 선수 연봉(방출 연봉 포함), 운영비, 사치세(누진)
   - 팬 인기도 → 관중 → 수입, 그리고 홈 이점(관중 열기·고지대)
   - 구단주: 시즌 목표, 신뢰도, 연봉 한도, 시즌 평가
   금액은 모두 백만 달러($M). 사치세 기준선은 NBA 2026-27 수치, 나머지는 게임용 근사치.
   ========================================================= */
(function (root) {
  'use strict';
  const League = root.League || (typeof require === 'function' ? require('./league.js') : null);
  const Sim = root.Sim || (typeof require === 'function' ? require('./sim.js') : null);
  const Season = root.Season || (typeof require === 'function' ? require('./season.js') : null);
  const CAP = League.CAP;
  const r1 = (v) => Math.round(v * 10) / 10;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const money = (m) => `${m < 0 ? '-' : ''}$${Math.abs(m).toFixed(1)}M`;

  /* ---------- 시장 규모별 기준값 ---------- */
  const LEAGUE_MEDIA = 120;      // 리그 전체 중계권 분배 (팀당, 시즌)
  const ARENA_SEATS = 18500;
  const MARKET = {
    3: { local: 60, merch: 45, ops: 77, price: 135, pop: 62 }, // 대형
    2: { local: 38, merch: 28, ops: 59, price: 100, pop: 52 }, // 중형
    1: { local: 24, merch: 20, ops: 47, price: 85, pop: 45 },  // 소형
  };
  // 운영비에는 코치진 비용이 빠져 있다 (평균 코치진 $11M은 아래 staff 지출로 따로)
  const STAFF = League.STAFF;
  // 코칭스태프 연봉: 감독·육성 코치 인물의 계약 연봉 (인물이 없던 예전 저장은 단계 비용표)
  const staffCost = (league, id) => {
    const ts = league.teamState && league.teamState[id];
    if (ts && ts.hc && ts.dc) return ts.hc.salary + ts.dc.salary;
    const s = League.staffOf(league.teamState, id);
    return League.staffValue('hc', s.coach) + League.staffValue('dc', s.dev);
  };
  // 경질 위약금: 시즌 중이면 바로 장부에, 오프시즌이면 다음 시즌 장부로 넘긴다
  function chargeBuyout(season, league, teamId, amount) {
    if (!(amount > 0)) return;
    if (season && season.fin && season.phase !== 'done' && !season.off) {
      const f = season.fin.teams[teamId];
      f.exp.buyout = (f.exp.buyout || 0) + amount;
    } else {
      const ts = league.teamState[teamId];
      ts.staffDebt = r1((ts.staffDebt || 0) + amount);
    }
  }
  // 지금 경질하면 줄 돈: (이번 시즌 남은 연봉 + 다음 시즌부터 남은 계약)의 70% — 합의 해지
  const BUYOUT = 0.7;
  function buyoutOf(season, x) {
    if (!x || x.expiring || x.interim || x.years <= 0) return 0;
    if (season && season.fin && season.phase !== 'done' && !season.off) {
      const days = season.lastRegDay + 1;
      const left = Math.max(0, days - Math.min(days, season.fin.lastDay + 1)) / days;
      return r1(BUYOUT * (x.salary * left + x.salary * Math.max(0, x.years - 1)));
    }
    return r1(BUYOUT * x.salary * x.years); // 오프시즌: 이미 1년 줄어든 남은 계약
  }
  const ALTITUDE = { DEN: 0.004, UTA: 0.004 }; // 고지대 홈 이점
  // 스카우트 투자 단계별 시즌 비용 ($M) — 단계가 높을수록 유망주·다른 팀 선수 평가가 정확하다
  const SCOUT_COST = { 1: 0.5, 2: 1.5, 3: 3, 4: 5, 5: 8 };
  const scoutLevel = (league, id) => (league.teamState && league.teamState[id] && league.teamState[id].scout) || 2;

  // 구단주 연봉 한도: 시장이 클수록 더 쓴다
  const LIMIT = { 3: CAP.apron2, 2: CAP.apron1, 1: CAP.tax };
  const LIMIT_LABEL = { 3: '2차 에이프런', 2: '1차 에이프런', 1: '사치세 기준' };

  /* ---------- 사치세 (2023 단체협약 비반복 납부 팀 세율) ---------- */
  function luxuryTax(payroll) {
    const over = payroll - CAP.tax;
    if (over <= 0) return { tax: 0, over: 0, tiers: [] };
    const tiers = [];
    let left = over, rate = 1.5, tax = 0;
    const rates = [1.5, 1.75, 2.5, 3.25];
    for (let i = 0; left > 0; i++) {
      rate = i < rates.length ? rates[i] : 3.25 + 0.5 * (i - rates.length + 1);
      const chunk = Math.min(5, left);
      tiers.push({ chunk: r1(chunk), rate, tax: r1(chunk * rate) });
      tax += chunk * rate;
      left -= chunk;
    }
    return { tax: r1(tax), over: r1(over), tiers };
  }

  /* ---------- 초기화 ---------- */
  function emptyLedger() {
    return { rev: { media: 0, local: 0, tickets: 0, merch: 0, playoffs: 0, taxShare: 0 }, exp: { salary: 0, ops: 0, staff: 0, tax: 0, scout: 0 } };
  }

  function startingPop(team) {
    const stars = team.players.filter((p) => p.ca >= 80).length;
    return clamp(MARKET[team.market].pop + (team.rating - 66) * 2 + stars * 3, 15, 92);
  }

  // 재정 목표는 시즌 시작 때의 예상 손익에서 $10M 여유를 둔다 (흑자 팀은 '흑자 유지')
  function makeGoals(team, baseProfit) {
    const perf = team.status === '우승 도전' ? { type: 'semis', label: '플레이오프 준결승 진출' }
      : team.status === '플레이오프 경쟁' ? { type: 'playoffs', label: '플레이오프 진출 (8번 시드 이내)' }
        : { type: 'wins30', label: '정규시즌 30승 이상' };
    const min = Math.min(0, Math.floor((baseProfit - 10) / 5) * 5);
    const cash = { type: 'profit', min, label: min === 0 ? '흑자 유지 (손익 $0 이상)' : `손실 $${-min}M 이내` };
    return [perf, cash];
  }

  // carry: 지난 시즌에서 이어지는 값 { confidence, pop: {팀: 인기도} }
  function init(season, league, carry) {
    const teams = {};
    for (const t of league.teams) {
      const prev = carry && carry.pop && carry.pop[t.id] != null ? carry.pop[t.id] : null;
      teams[t.id] = Object.assign(emptyLedger(), {
        pop: r1(prev != null ? clamp(prev * 0.85 + startingPop(t) * 0.15, 10, 95) : startingPop(t)),
        homeGames: 0, attSum: 0,
        limit: r1(Math.max(LIMIT[t.market], Math.min(t.payroll, CAP.apron2 + 5))), // 이미 넘었으면 지금 연봉이 한도 (최대 2차 에이프런 + $5M)
      });
    }
    const me = league.teams.find((t) => t.id === season.myTeam);
    season.fin = {
      v: 1,
      staffV: 1,
      lastDay: -1,
      taxDone: false,
      teams,
      owner: { confidence: carry && carry.confidence != null ? r1(clamp(carry.confidence * 0.7 + 18, 0, 100)) : 60, goals: [], log: [], final: null },
    };
    // 오프시즌에 경질한 감독·코치 위약금
    for (const t of league.teams) {
      const ts = league.teamState[t.id];
      if (ts && ts.staffDebt) { teams[t.id].exp.buyout = ts.staffDebt; ts.staffDebt = 0; }
    }
    season.fin.owner.goals = makeGoals(me, projection(season, league, me.id).profit);
    backfill(season, league);
    return season.fin;
  }

  // 재정 기록이 없던 저장(4단계 이전)을 이어 받을 때, 이미 지난 날짜를 채워 넣는다
  function backfill(season, league) {
    const upto = season.day - 1;
    for (let d = season.fin.lastDay + 1; d <= upto; d++) {
      accrueDay(season, league, d);
      const games = Season.allGames(season).filter((g) => g.d === d && g.hs != null);
      for (const g of games) gameIncome(season, league, g, g.id.startsWith('R') ? 'regular' : 'post');
    }
    season.fin.lastDay = Math.max(season.fin.lastDay, upto);
    if (season.phase !== 'regular' && !season.fin.taxDone) settleTax(season, league);
  }

  function ensure(season, league) {
    if (!season.fin) init(season, league);
    if (!season.fin.staffV) season.fin.staffV = 1; // 예전 저장: 지금부터 코치진 비용을 따로 계산
    return season.fin;
  }

  /* ---------- 관중·홈 이점 ---------- */
  function winPct(season, league, teamId) {
    let w = 0, n = 0;
    for (const g of season.games) {
      if (g.hs == null || (g.h !== teamId && g.a !== teamId)) continue;
      n++;
      if ((g.h === teamId) === (g.hs > g.as)) w++;
    }
    return n ? w / n : 0.5;
  }

  function attendance(season, league, teamId) {
    const f = season.fin.teams[teamId];
    return clamp(0.72 + 0.003 * f.pop + 0.15 * (winPct(season, league, teamId) - 0.5), 0.6, 1.0);
  }

  function homeEdge(season, league, teamId) {
    if (!season.fin) return Sim.TUNE.homeEdge;
    const att = attendance(season, league, teamId);
    return Sim.TUNE.homeEdge * ((0.85 + 0.3 * att) / 1.12) + (ALTITUDE[teamId] || 0);
  }

  /* ---------- 하루 정산 ---------- */
  function accrueDay(season, league, day) {
    if (day > season.lastRegDay) return; // 연봉·중계권·운영비는 정규시즌 동안 나눠서 들어오고 나간다
    const days = season.lastRegDay + 1;
    for (const t of league.teams) {
      const f = season.fin.teams[t.id];
      const m = MARKET[t.market];
      const popF = f.pop / 100;
      f.rev.media += LEAGUE_MEDIA / days;
      f.rev.local += (m.local * (0.8 + 0.4 * popF)) / days;
      f.rev.merch += (m.merch * (0.6 + 0.8 * popF)) / days;
      f.exp.salary += (t.payroll + (t.twPay || 0)) / days; // 투웨이 연봉은 캡 밖이지만 돈은 나간다
      f.exp.ops += m.ops / days;
      f.exp.scout = (f.exp.scout || 0) + SCOUT_COST[scoutLevel(league, t.id)] / days;
      // 예전 저장(코치진 이전)은 운영비에 코치진이 들어 있었으니 따로 떼지 않는다
      if (season.fin.staffV) {
        f.exp.staff = (f.exp.staff || 0) + staffCost(league, t.id) / days;
        f.devLv = (f.devLv || 0) + League.staffOf(league.teamState, t.id).dev;
        f.devN = (f.devN || 0) + 1;
      } else f.exp.ops += League.STAFF_BASE / days;
    }
  }

  function gameIncome(season, league, g, kind) {
    const home = league.teams.find((t) => t.id === g.h);
    const f = season.fin.teams[g.h];
    const att = kind === 'regular' ? attendance(season, league, g.h) : 1.0;
    const price = MARKET[home.market].price * (kind === 'regular' ? 1 : 1.8);
    const income = (ARENA_SEATS * att * price) / 1e6;
    if (kind === 'regular') { f.rev.tickets += income; f.homeGames++; f.attSum += att; }
    else f.rev.playoffs += income;
  }

  function popularity(season, g, kind) {
    const T = season.fin.teams;
    const homeWon = g.hs > g.as;
    const w = homeWon ? g.h : g.a, l = homeWon ? g.a : g.h;
    const k = kind === 'regular' ? 1 : 2;
    T[w].pop = r1(clamp(T[w].pop + 0.35 * k + (homeWon ? 0.1 : 0), 10, 95));
    T[l].pop = r1(clamp(T[l].pop - 0.3 * (kind === 'regular' ? 1 : 0.5), 10, 95));
  }

  function settleTax(season, league) {
    const fin = season.fin;
    let pool = 0;
    const payers = new Set();
    for (const t of league.teams) {
      const lt = luxuryTax(t.payroll);
      if (lt.tax > 0) { fin.teams[t.id].exp.tax += lt.tax; pool += lt.tax; payers.add(t.id); }
    }
    const receivers = league.teams.filter((t) => !payers.has(t.id));
    for (const t of receivers) fin.teams[t.id].rev.taxShare += pool / Math.max(1, receivers.length);
    fin.taxDone = true;
    fin.taxPool = r1(pool);
    fin.taxPayers = [...payers];
    const me = season.myTeam;
    const my = luxuryTax(league.teams.find((t) => t.id === me).payroll);
    pushNews(season, my.tax > 0 ? `사치세 정산: ${league.teams.find((t) => t.id === me).name} ${money(my.tax)} 납부` : `사치세 정산: 분배금 ${money(pool / Math.max(1, receivers.length))} 수령`, 'money');
  }

  function pushNews(season, text, kind) {
    season.news.unshift({ day: Math.max(0, season.day - 1), text, kind });
    if (season.news.length > 60) season.news.length = 60;
  }

  /* ---------- 손익 ---------- */
  function totals(f) {
    const rev = Object.values(f.rev).reduce((s, v) => s + v, 0);
    const exp = Object.values(f.exp).reduce((s, v) => s + v, 0);
    return { rev, exp, profit: rev - exp };
  }

  // 시즌 끝까지 갔을 때의 예상 손익 (지금 연봉·인기도가 유지된다고 가정)
  function projection(season, league, teamId) {
    const f = season.fin.teams[teamId];
    const t = league.teams.find((x) => x.id === teamId);
    const m = MARKET[t.market];
    const days = season.lastRegDay + 1;
    const doneDays = Math.min(days, season.fin.lastDay + 1);
    const leftFrac = (days - doneDays) / days;
    const popF = f.pop / 100;
    const rev = Object.assign({}, f.rev);
    const exp = Object.assign({}, f.exp);
    rev.media += LEAGUE_MEDIA * leftFrac;
    rev.local += m.local * (0.8 + 0.4 * popF) * leftFrac;
    rev.merch += m.merch * (0.6 + 0.8 * popF) * leftFrac;
    const homeLeft = season.games.filter((g) => g.h === teamId && g.hs == null).length;
    rev.tickets += (homeLeft * ARENA_SEATS * attendance(season, league, teamId) * m.price) / 1e6;
    exp.salary += (t.payroll + (t.twPay || 0)) * leftFrac;
    exp.ops += m.ops * leftFrac;
    exp.scout = (exp.scout || 0) + SCOUT_COST[scoutLevel(league, teamId)] * leftFrac;
    if (season.fin.staffV) exp.staff = (exp.staff || 0) + staffCost(league, teamId) * leftFrac;
    else exp.ops += League.STAFF_BASE * leftFrac;
    if (!season.fin.taxDone) exp.tax += luxuryTax(t.payroll).tax;
    const R = Object.values(rev).reduce((s, v) => s + v, 0);
    const E = Object.values(exp).reduce((s, v) => s + v, 0);
    return { rev, exp, revTotal: R, expTotal: E, profit: R - E };
  }

  /* ---------- 구단주 ---------- */
  const EXPECT = { '우승 도전': 0.62, '플레이오프 경쟁': 0.5, '리빌딩': 0.36 };

  function goalStatus(season, league, goal) {
    const id = season.myTeam;
    const st = Season.standings(season, league);
    const r = st.find((x) => x.id === id);
    if (goal.type === 'wins30') {
      if (r.w >= 30) return { state: 'done', text: `${r.w}승으로 달성` };
      const left = 82 - r.gp;
      if (left <= 0) return { state: 'fail', text: `${r.w}승으로 마감` };
      if (r.w + left < 30) return { state: 'fail', text: `${r.w}승 · 남은 경기로는 30승이 어려워요` };
      return { state: 'live', text: `현재 ${r.w}승 · 남은 ${left}경기` };
    }
    if (goal.type === 'playoffs') {
      if (season.playoffs) return season.playoffs.seedOf[id] ? { state: 'done', text: `${season.playoffs.seedOf[id]}번 시드로 진출` } : { state: 'fail', text: '플레이오프 진출 실패' };
      if (season.phase === 'playin') {
        const seed = Season.seedIn(season, league, id);
        if (seed <= 6) return { state: 'done', text: `${seed}위로 직행` };
        if (seed > 10) return { state: 'fail', text: `${seed}위로 탈락` };
        return { state: 'live', text: '플레이인 진행 중' };
      }
      return { state: 'live', text: `현재 ${(season.confs || ['W']).length > 1 ? `${Season.confName(r.team.conf)} ` : ''}${r.cpos}위 (8위 이내 필요)` };
    }
    if (goal.type === 'semis') {
      const po = season.playoffs;
      if (po) {
        const s1 = po.series.find((s) => s.round === 1 && (s.hi === id || s.lo === id));
        if (!s1) return { state: 'fail', text: '플레이오프 진출 실패' };
        if (s1.winner === id) return { state: 'done', text: '1라운드 통과' };
        if (s1.winner) return { state: 'fail', text: '1라운드 탈락' };
        return { state: 'live', text: `1라운드 진행 중 (${s1.hi === id ? s1.w[0] : s1.w[1]}-${s1.hi === id ? s1.w[1] : s1.w[0]})` };
      }
      if (season.phase === 'playin' && Season.seedIn(season, league, id) > 10) return { state: 'fail', text: '포스트시즌 진출 실패' };
      return { state: 'live', text: `현재 ${(season.confs || ['W']).length > 1 ? `${Season.confName(r.team.conf)} ` : ''}${r.cpos}위` };
    }
    if (goal.type === 'profit') {
      const pr = season.phase === 'done' ? totals(season.fin.teams[id]).profit : projection(season, league, id).profit;
      const ok = pr >= goal.min;
      if (season.phase === 'done') return { state: ok ? 'done' : 'fail', text: `최종 손익 ${money(pr)}` };
      return { state: ok ? 'live' : 'warn', text: `예상 손익 ${money(pr)}` };
    }
    return { state: 'live', text: '' };
  }

  function mood(c) {
    return c >= 80 ? '매우 만족' : c >= 65 ? '만족' : c >= 45 ? '보통' : c >= 30 ? '불만' : '매우 불만';
  }

  function ownerReview(season, league, label) {
    const fin = season.fin;
    const o = fin.owner;
    const me = league.teams.find((t) => t.id === season.myTeam);
    const exp = EXPECT[me.status] != null ? EXPECT[me.status] : 0.5;
    const wp = winPct(season, league, me.id);
    let delta = clamp((wp - exp) * 30, -7, 6);
    const pr = projection(season, league, me.id).profit;
    const moneyGoal = o.goals.find((g) => g.type === 'profit');
    if (pr < moneyGoal.min - 10) delta -= 4;
    else if (pr < moneyGoal.min) delta -= 1.5;
    else delta += 1;
    o.confidence = r1(clamp(o.confidence + delta, 0, 100));
    const say = delta >= 4 ? '지금 흐름이 아주 좋아요. 이대로 가 봅시다.'
      : delta >= 0 ? '나쁘지 않아요. 목표를 잊지 마세요.'
        : delta > -4 ? '조금 걱정되네요. 반등이 필요해요.'
          : '실망스럽습니다. 변화가 필요해 보여요.';
    o.log.unshift({ day: Math.max(0, season.day - 1), label, delta: r1(delta), confidence: o.confidence, text: say });
    pushNews(season, `구단주 (${label}): ${say}`, 'owner');
  }

  function finalReview(season, league) {
    const o = season.fin.owner;
    const results = o.goals.map((g) => ({ goal: g, st: goalStatus(season, league, g) }));
    let delta = 0;
    results.forEach(({ goal, st }) => {
      if (goal.type === 'profit') delta += st.state === 'done' ? 10 : -10;
      else delta += st.state === 'done' ? 15 : -15;
    });
    if (season.champion === season.myTeam) delta += 25;
    o.confidence = r1(clamp(o.confidence + delta, 0, 100));
    const c = o.confidence;
    const grade = c >= 80 ? 'A' : c >= 65 ? 'B' : c >= 50 ? 'C' : c >= 35 ? 'D' : 'F';
    const fired = c < 25;
    const text = season.champion === season.myTeam ? '우승이라니, 최고의 시즌이었어요. 다음 시즌도 부탁해요.'
      : fired ? '기대에 크게 못 미쳤어요. 새로운 단장과 다시 시작하겠습니다.'
        : grade === 'A' ? '훌륭한 시즌이었어요. 계속 믿고 맡기겠습니다.'
          : grade === 'B' ? '목표를 대부분 해냈어요. 다음 시즌이 기대됩니다.'
            : grade === 'C' ? '아쉬운 부분도 있었지만 기회를 더 드리죠.'
              : '이번 시즌은 실망스러웠어요. 다음 시즌엔 반드시 달라져야 합니다.';
    o.final = { grade, confidence: c, fired, text, results: results.map(({ goal, st }) => ({ label: goal.label, state: st.state, text: st.text })) };
    pushNews(season, `구단주 시즌 평가: ${grade}등급${fired ? ' · 단장 해임' : ''}`, 'owner');
  }

  // 하루가 끝난 뒤 (Season.advanceDay 다음에 부른다)
  function afterDay(season, league, played) {
    const fin = ensure(season, league);
    const day = season.day - 1;
    if (day > fin.lastDay) { accrueDay(season, league, day); fin.lastDay = day; }
    for (const x of played) {
      gameIncome(season, league, x.g, x.kind === 'regular' ? 'regular' : 'post');
      popularity(season, x.g, x.kind);
    }
    if (season.phase === 'regular' && day > 0 && day % 30 === 0) ownerReview(season, league, `${Math.round(day / 30)}개월 점검`);
    if (season.phase !== 'regular' && !fin.taxDone) { settleTax(season, league); ownerReview(season, league, '정규시즌 결산'); }
    if (season.phase === 'done' && !fin.owner.final) finalReview(season, league);
  }

  /* ---------- 연봉 한도 ---------- */
  function payrollLimit(season, teamId) {
    return season && season.fin ? season.fin.teams[teamId].limit : Infinity;
  }
  // 연봉이 늘어나는 거래가 구단주 한도를 넘는지
  function limitCheck(season, team, newPayroll) {
    const limit = payrollLimit(season, team.id);
    if (newPayroll <= team.payroll + 0.001 || newPayroll <= limit + 0.001) return { ok: true, limit };
    return { ok: false, limit, text: `구단주 연봉 한도 ${money(limit)}를 넘어요 (거래 후 ${money(newPayroll)}).` };
  }

  const Finance = {
    MARKET, LEAGUE_MEDIA, LIMIT_LABEL, ARENA_SEATS, ALTITUDE, SCOUT_COST, staffCost, chargeBuyout, buyoutOf,
    luxuryTax, init, ensure, afterDay, homeEdge, attendance, winPct,
    totals, projection, goalStatus, mood, payrollLimit, limitCheck,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Finance;
  else root.Finance = Finance;
})(typeof globalThis !== 'undefined' ? globalThis : this);
