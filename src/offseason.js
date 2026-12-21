/* =========================================================
   서부 리그 단장실 — 오프시즌 (6단계)
   시즌 결산 → 드래프트 → 재계약 → FA 시장 → 시즌 준비 → 다음 시즌
   - 시상(MVP·신인왕), 은퇴, 성장·노화, 계약 만료와 옵션
   - 로터리와 드래프트, 신인 계약
   - 버드 권리 재계약, 오프시즌 FA (AI 팀도 영입)
   - 스카우팅: 다른 팀 선수·유망주는 스카우트 수준만큼만 정확하게 보인다
   ========================================================= */
(function (root) {
  'use strict';
  const req = (n) => (typeof require === 'function' ? require(n) : null);
  const League = root.League || req('./league.js');
  const Season = root.Season || req('./season.js');
  const Finance = root.Finance || req('./finance.js');
  const Market = root.Market || req('./market.js');
  const CAP = League.CAP;
  const r1 = (v) => Math.round(v * 10) / 10;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const STEPS = ['review', 'draft', 'resign', 'fa', 'ready'];
  const STEP_NAME = { review: '시즌 결산', draft: '드래프트', resign: '재계약', fa: 'FA 시장', ready: '시즌 준비' };
  const FA_DAYS = 7;
  const LOTTERY_ODDS = [25, 20, 17, 14, 11, 8, 5]; // 플레이오프에 못 간 7팀, 꼴찌부터 (%) — 서부 15팀 리그
  const LOTTERY_ODDS_30 = [14, 14, 14, 12.5, 10.5, 9, 7.5, 6, 4.5, 3, 2, 1.5, 1, 0.5]; // 30팀 리그 14팀 (NBA)

  const teamOf = (league, id) => league.teams.find((t) => t.id === id);
  const playerOf = (league, id) => league.players.find((p) => p.id === id);
  const seasonTag = (y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

  function news(season, text, kind) {
    season.news.unshift({ day: Math.max(0, season.day - 1), text, kind: kind || 'off' });
    if (season.news.length > 60) season.news.length = 60;
  }

  /* ---------- 스카우팅 ---------- */
  const WIDTH = { 1: 14, 2: 10, 3: 7, 4: 4.5, 5: 2.5 }; // 추정 범위 폭 (내부 점수)
  const SCOUT_TEXT = { 1: '최소', 2: '기본', 3: '보강', 4: '집중', 5: '최고 수준' };

  function noise(p, key, lv) {
    return (Season.hashStr(`${p.id}:${key}:${lv}`) % 2001) / 1000 - 1; // -1 ~ 1, 같은 선수·수준이면 늘 같다
  }

  // 내 팀 선수는 정확히, 그 밖의 선수는 스카우트 수준에 따라 범위로
  function estimate(p, league, myTeam) {
    if (!myTeam || p.teamId === myTeam) return { exact: true };
    const lv = (league.teamState[myTeam] && league.teamState[myTeam].scout) || 2;
    const w = WIDTH[lv];
    const est = (v, key, lo, hi, width) => {
      const c = v + noise(p, key, lv) * width * 0.6;
      return [clamp(c - width / 2, lo, hi), clamp(c + width / 2, lo, hi)];
    };
    const prospect = p.teamId === 'DRAFT';
    const ca = prospect ? est(p.ca, 'ca', 1, 99, w * 0.6) : [p.ca, p.ca];
    const pa = est(p.pa, 'pa', 1, 99, prospect ? w * 1.2 : w);
    pa[0] = Math.max(pa[0], ca[0]);
    pa[1] = Math.max(pa[1], ca[1]);
    return {
      exact: false, level: lv, ca, pa,
      // 2.00: 성향 7개와 클러치를 범위로
      persona: Object.fromEntries(League.PERSONA.map((x) => [x.key, est((p.persona || {})[x.key] || 10, x.key, 1, 20, w / 3).map(Math.round)])),
      clutch: est(p.clutch || 10, 'clutch', 1, 20, w / 3).map(Math.round),
    };
  }

  /* ---------- 시상 ---------- */
  function awardLine(x) {
    return `${x.s.pts.toFixed(1)}득점 ${x.s.reb.toFixed(1)}리바운드 ${x.s.ast.toFixed(1)}어시스트`;
  }
  function awards(season, league) {
    const byId = new Map(league.players.map((p) => [p.id, p]));
    const pct = Object.fromEntries(Season.standings(season, league).map((r) => [r.id, r.pct]));
    const all = Object.entries(season.stats).map(([id, arr]) => ({ p: byId.get(id), s: Season.perGame(arr) })).filter((x) => x.p);
    const score = (x) => x.s.pts + 1.2 * x.s.reb + 1.5 * x.s.ast + 2 * (x.s.stl + x.s.blk) - x.s.tov;
    const mvp = all.filter((x) => x.s.gp >= 55).sort((a, b) => score(b) * (0.7 + 0.6 * (pct[b.p.teamId] || 0)) - score(a) * (0.7 + 0.6 * (pct[a.p.teamId] || 0)))[0];
    const roy = all.filter((x) => x.p.yearsPro === 0 && x.s.gp >= 35).sort((a, b) => score(b) - score(a))[0];
    const pack = (x) => (x ? { id: x.p.id, name: x.p.name, team: x.p.teamId, line: awardLine(x) } : null);
    return { mvp: pack(mvp), roy: pack(roy) };
  }

  /* ---------- 오프시즌 시작 ---------- */
  function resignAsk(p) {
    const mv = League.marketValue(p.ca);
    const money = 1 + (((p.persona && p.persona.money) || 10) - 10) * 0.01; // 2.00 금전선호도
    const salary = clamp(mv * (0.85 + (noise(p, 'ask', 0) + 1) * 0.1) * money, CAP.minSalary(p.yearsPro), CAP.maxSalary(p.yearsPro));
    const years = p.age <= 26 ? 4 : p.age <= 29 ? 3 : p.age <= 32 ? 2 : 1;
    return { base: r1(salary), years, since: 0 };
  }

  function toFreeAgent(p, birdTeam) {
    p.fa = resignAsk(p);
    p.bird = birdTeam || null;
    p.teamId = 'FA';
    p.contract = null;
  }

  /* ---------- 코칭스태프 (버전 38) ---------- */
  const ROLE_NAME = { hc: '감독', dc: '육성 코치' };
  const roleName = (league, season, teamId, role) => (role === 'hc' && teamId === season.myTeam && isCoachMode(league, teamId) ? '수석 코치' : ROLE_NAME[role]);
  const isCoachMode = (league, id) => !!(league && league.teamState[id] && league.teamState[id].coach && league.teamState[id].coach.enabled);
  // 부임 뒤 정규시즌 성적 (시즌 중 영입이면 그날부터)
  function recordSince(season, teamId, fromDay) {
    let w = 0, l = 0;
    for (const g of season.games) {
      if (g.hs == null || (g.h !== teamId && g.a !== teamId) || g.d < (fromDay || 0)) continue;
      if ((g.h === teamId) === (g.hs > g.as)) w++; else l++;
    }
    return { w, l };
  }
  function staffRecord(season, x, teamId) {
    const from = x.since && x.since.year === season.year ? x.since.day : 0;
    return recordSince(season, teamId, from);
  }
  function toPool(league, x, rng) {
    x.salary = 0; x.years = 0; x.expiring = false; x.interim = false; delete x.since;
    if (x.lv > 1.2 && x.age < 70) { League.askFor(x, rng); league.coachPool.push(x); }
  }
  function sign(season, league, teamId, x, salary, years) {
    League.signStaffer(league.teamState[teamId], x, salary, years);
    x.since = { year: season.year, day: season.phase === 'regular' ? season.day : 0 };
  }
  function makeInterim(season, league, teamId, role) {
    const rng = League.makeRng(Season.hashStr(`interim:${season.seed}:${season.year}:${season.day}:${teamId}:${role}:${league.staffSeq || 0}`));
    const x = League.makeStaffer(rng, league, role, rng.uni(1.4, 2.2), League.staffUsedNames(league));
    x.interim = true;
    x.style = role === 'hc' ? 'balance' : x.style;
    sign(season, league, teamId, x, Math.round(League.staffValue(role, x.lv) * 0.8 * 10) / 10, 1);
    x.interim = true;
    return x;
  }
  // 경질: 위약금을 치르고 후보 명단으로 보낸다. 빈자리는 임시 감독·코치
  function fireStaff(season, league, teamId, role, noInterim) {
    const ts = league.teamState[teamId];
    const x = ts[role];
    if (!x) return null;
    const cost = Finance.buyoutOf(season, x);
    Finance.chargeBuyout(season, league, teamId, cost);
    ts[role] = null;
    toPool(league, x, League.makeRng(Season.hashStr(`fire:${x.id}:${season.year}:${season.day}`)));
    const t = teamOf(league, teamId);
    if (!x.interim) news(season, `${t.city} ${t.name}, ${x.name} ${roleName(league, season, teamId, role)} 경질${cost > 0 ? ` (위약금 $${cost.toFixed(1)}M)` : ''}`, 'move');
    if (!noInterim) makeInterim(season, league, teamId, role);
    League.refreshLeague(league);
    return { x, cost };
  }
  // 후보 영입: 지금 자리에 있는 사람은 경질(임시면 그냥 교체)
  function hireStaff(season, league, teamId, candId) {
    const i = (league.coachPool || []).findIndex((x) => x.id === candId);
    if (i < 0) return { ok: false, text: '그 후보는 이미 다른 팀으로 갔어요.' };
    const cand = league.coachPool[i];
    const ts = league.teamState[teamId];
    const prev = ts[cand.role];
    let cost = 0;
    if (prev) cost = fireStaff(season, league, teamId, cand.role, true).cost;
    league.coachPool.splice(league.coachPool.findIndex((x) => x.id === candId), 1);
    const ask = cand.ask || League.askFor(cand);
    sign(season, league, teamId, cand, ask.salary, ask.years);
    const t = teamOf(league, teamId);
    news(season, `${t.city} ${t.name}, ${cand.name} ${roleName(league, season, teamId, cand.role)} 영입 (${ask.years}년 $${ask.salary.toFixed(1)}M)`, 'move');
    League.refreshLeague(league);
    return { ok: true, cand, cost };
  }
  function resignStaff(season, league, teamId, role) {
    const x = league.teamState[teamId][role];
    if (!x || !x.expiring) return false;
    const ask = x.ask || League.askFor(x);
    const keepSince = x.since, ten = x.tenure;
    League.signStaffer(league.teamState[teamId], x, ask.salary, ask.years);
    x.since = keepSince; x.tenure = ten;
    League.refreshLeague(league);
    return true;
  }
  function releaseStaff(season, league, teamId, role) {
    const ts = league.teamState[teamId];
    const x = ts[role];
    if (!x) return false;
    ts[role] = null;
    toPool(league, x, League.makeRng(Season.hashStr(`rel:${x.id}:${season.year}`)));
    makeInterim(season, league, teamId, role);
    League.refreshLeague(league);
    return true;
  }
  // AI 팀이 고르는 후보: 시장 크기만큼의 예산 안에서 가장 좋은 사람
  function aiHire(season, league, teamId, role, rng) {
    const t = teamOf(league, teamId);
    const budget = (role === 'hc' ? { 3: 12, 2: 9, 1: 6.5 } : { 3: 7, 2: 5, 1: 3.5 })[t.market] * rng.uni(0.85, 1.2);
    const pool = league.coachPool.filter((x) => x.role === role);
    if (!pool.length) return makeInterim(season, league, teamId, role);
    const fit = pool.filter((x) => x.ask.salary <= budget).sort((a, b) => b.lv - a.lv);
    const pick = fit[0] || pool.sort((a, b) => a.ask.salary - b.ask.salary)[0];
    league.coachPool.splice(league.coachPool.indexOf(pick), 1);
    sign(season, league, teamId, pick, pick.ask.salary, pick.ask.years);
    pick.since = { year: season.year + 1, day: 0 };
    return pick;
  }
  function staffSeason(season, league, rng, st) {
    const me = season.myTeam;
    league.coachPool = league.coachPool || [];
    const vacant = [];
    for (const t of league.teams) {
      const ts = league.teamState[t.id];
      const r = st.find((x) => x.id === t.id) || { w: 0, l: 0 };
      for (const role of ['hc', 'dc']) {
        const x = ts[role];
        if (!x) { vacant.push([t.id, role]); continue; }
        const rec = staffRecord(season, x, t.id);
        x.career.seasons++; x.career.w += rec.w; x.career.l += rec.l;
        x.tenure.seasons++; x.tenure.w += rec.w; x.tenure.l += rec.l;
        if (season.champion === t.id) x.career.titles++;
        x.age++; x.exp++; x.years--;
        if (t.id === me) {
          if (x.years <= 0) { x.expiring = !x.interim; League.askFor(x, rng); if (x.interim) { ts[role] = null; vacant.push([t.id, role]); } }
          continue;
        }
        const wp = r.w / Math.max(1, r.w + r.l);
        const fire = role === 'hc' && x.years > 0 && x.tenure.seasons >= 1 && wp < 0.36 && rng.chance(0.55);
        if (fire) { fireStaff(season, league, t.id, role, true); vacant.push([t.id, role]); continue; }
        if (x.years <= 0) {
          const keep = !x.interim && rng.chance(x.lv >= 3 ? 0.7 : 0.35) && x.age < 68;
          if (keep) { const a = League.askFor(x, rng); x.salary = a.salary; x.years = a.years; delete x.ask; }
          else {
            ts[role] = null; toPool(league, x, rng); vacant.push([t.id, role]);
            if (role === 'hc' && !x.interim) news(season, `${t.city} ${t.name}, ${x.name} 감독과 계약 만료로 결별`, 'move');
          }
        }
      }
    }
    // 후보 명단: 나이 들고, 일부는 떠나고, 새 얼굴이 들어온다
    league.coachPool = league.coachPool.filter((x) => { x.age++; return x.age < 70 && !rng.chance(0.15); });
    league.coachPool.forEach((x) => League.askFor(x, rng));
    League.fillPool(league, rng, 12);
    for (const [id, role] of vacant) {
      if (id === me) continue; // 내 팀 빈자리는 시즌 시작 전까지 내가 고른다 (안 고르면 임시)
      const x = aiHire(season, league, id, role, rng);
      if (role === 'hc' && x && !x.interim) { const t = teamOf(league, id); news(season, `${t.city} ${t.name}, 새 감독 ${x.name} 선임`, 'move'); }
    }
    League.fillPool(league, rng, 10);
    // 내 팀 빈자리(임시였던 자리)는 일단 임시로 채워 둔다
    for (const [id, role] of vacant) if (id === me && !league.teamState[id][role]) makeInterim(season, league, id, role);
    League.refreshLeague(league);
  }
  // 새 시즌 시작 전: 재계약하지 않은 내 감독·코치는 떠나고 임시가 맡는다
  function staffBeforeSeason(season, league) {
    const ts = league.teamState[season.myTeam];
    for (const role of ['hc', 'dc']) {
      const x = ts[role];
      if (x && x.expiring) {
        news(season, `${x.name} ${Season.jo(ROLE_NAME[role], '과', '와')} 계약 만료로 결별`, 'move');
        releaseStaff(season, league, season.myTeam, role);
      }
    }
  }

  function start(season, league) {
    if (season.off) return season.off;
    (root.GLeague || req('./gleague.js')).offseasonReset(league); // G리그로 보낸 선수 복귀, 산하 권리 정리
    const rng = League.makeRng(Season.hashStr(`off:${season.seed}:${season.year}:${season.salt || 0}`));
    const me = season.myTeam;
    const off = {
      step: 'review', year: season.year, faDay: 0,
      awards: null, retired: [], dev: [], expired: [], optedOut: [], options: [],
      lottery: null, order: [], pickIdx: 0,
    };
    season.off = off;
    off.endTeams = Object.fromEntries(league.players.filter((p) => season.stats && season.stats[p.id]).map((p) => [p.id, p.teamId])); // 2.39: 시즌을 마친 소속
    Market.promiseSeasonEnd(league, season, me); // 2.50: 출전 시간 약속을 지켰는지 (계약 만료 처리 전에)

    // 1) 시상과 역대 기록
    off.awards = awards(season, league);
    const st = Season.standings(season, league);
    const myRec = st.find((r) => r.id === me);
    const final = season.fin && season.fin.owner.final;
    league.history = league.history || [];
    league.history.unshift({
      year: season.year, champion: season.champion,
      mvp: off.awards.mvp, roy: off.awards.roy,
      my: { team: me, w: myRec.w, l: myRec.l, pos: myRec.cpos, grade: final ? final.grade : null },
    });
    if (off.awards.mvp) news(season, `${seasonTag(season.year)} MVP: ${off.awards.mvp.name} (${awardLine({ s: Season.perGame(season.stats[off.awards.mvp.id]) })})`, 'award');
    if (off.awards.roy) news(season, `신인왕: ${off.awards.roy.name}`, 'award');

    // 2) 은퇴
    // 출전 시간: NBA 기록과 G리그 기록(G리그 1분 = NBA 0.8분으로) 중 큰 쪽
    const minutes = (p) => {
      const nba = season.stats[p.id] ? Season.perGame(season.stats[p.id]).min : 0;
      const g = season.gstats && season.gstats[p.id];
      return Math.max(nba, g && g.gp >= 5 ? (g.min / g.gp) * 0.8 : 0);
    };
    const keep = [];
    for (const p of league.players) {
      if (p.teamId === 'DRAFT') { keep.push(p); continue; }
      const prob = retireChance(p);
      if (rng.next() < prob) {
        if (p.teamId !== 'FA') off.retired.push({ name: p.name, age: p.age, team: p.teamId, ca: p.ca, mine: p.teamId === me });
        continue;
      }
      keep.push(p);
    }
    league.players = keep;
    // 자유계약 선수가 너무 많이 쌓이지 않게 (능력 낮은 순으로 리그를 떠난다)
    const fas = league.players.filter((p) => p.teamId === 'FA').sort((a, b) => b.ca - a.ca);
    const faCap = 3 * league.teams.length; // 15팀 45명, 30팀 90명
    if (fas.length > faCap) {
      const gone = new Set(fas.slice(faCap).map((p) => p.id));
      league.players = league.players.filter((p) => !gone.has(p.id));
    }

    // 3) 성장·노화 (육성 코치진: 시즌 동안 쓴 평균 단계)
    // 감독이 '육성 전문'이면 +0.6, 육성 코치 스타일에 따라 젊은/베테랑 쪽에 더하고 뺀다
    const devBonus = (id, age) => {
      const f = season.fin && season.fin.teams[id];
      const so = League.staffOf(league.teamState, id);
      let b = (f && f.devN ? f.devLv / f.devN : so.dev) - 3;
      // 2.30: 감독 '육성', 육성 코치 '유망주 육성'·'베테랑 관리' 능력치 (65가 평균)
      const young = age <= 25, old = age >= 29;
      b += ((so.devR != null ? so.devR : 65) - 65) * 0.03;
      if (young) b += ((so.youth != null ? so.youth : 65) - 65) * 0.03;
      if (old) b += ((so.vet != null ? so.vet : 65) - 65) * 0.035;
      return b;
    };
    // 리더십 (2.00): 팀의 27세 이상 선수 중 가장 높은 리더십 - 10
    const leadOf = {};
    for (const p of league.players) {
      if (!p.teamId || p.teamId === 'FA' || p.teamId === 'DRAFT' || p.age < 27 || !p.persona) continue;
      leadOf[p.teamId] = Math.max(leadOf[p.teamId] == null ? -10 : leadOf[p.teamId], p.persona.lead - 10);
    }
    for (const p of league.players) {
      if (p.teamId === 'DRAFT') continue;
      const r = League.developPlayer(p, rng, minutes(p), devBonus(p.teamId, p.age + 1), Math.max(0, leadOf[p.teamId] || 0));
      if (p.teamId === me) off.dev.push({ id: p.id, name: p.name, pos: p.pos, age: p.age, before: r.before, after: r.after });
    }

    // 3-2) 코칭스태프: 경력 기록, 계약 1년 차감, AI 팀 경질·재계약·영입
    staffSeason(season, league, rng, st);

    // 4) 계약 1년 차감, 옵션, 만료
    for (const p of league.players) {
      if (!p.contract) continue;
      const team = teamOf(league, p.teamId);
      const c = p.contract;
      Market.ageContract(c); // 2.56: 연도별 연봉이면 다음 해 금액으로
      if (c.years === 1 && c.option) {
        if (c.option === '선수 옵션') {
          if (League.marketValue(p.ca) > c.salary * 1.15) { c.years = 0; off.optedOut.push({ name: p.name, team: p.teamId }); }
          c.option = null;
        } else if (c.option === '팀 옵션') {
          if (p.teamId === me) off.options.push(p.id); // 내가 결정
          else {
            if (Market.playerValue(p, Market.modeOf(team)) <= 0) c.years = 0;
            c.option = null;
          }
        }
      }
      if (c.years <= 0) {
        off.expired.push({ id: p.id, team: p.teamId });
        toFreeAgent(p, p.teamId);
      }
    }
    // 남아 있던 자유계약 선수도 새 요구 조건으로
    for (const p of league.players) {
      if (p.teamId === 'FA' && !p.bird) { p.fa = resignAsk(p); p.fa.base = r1(Math.max(CAP.minSalary(p.yearsPro), p.fa.base * 0.85)); }
    }

    // 5) 팀 상태: 방출 연봉 1년 차감, MLE 초기화
    for (const ts of Object.values(league.teamState)) {
      ts.dead = (ts.dead || []).map((d) => Market.ageContract(Object.assign({}, d, d.sched ? { sched: d.sched.slice() } : {}))).filter((d) => d.years > 0);
      ts.mleUsed = 0;
    }

    // 6) 드래프트 준비: 대상, 로터리, 순서
    const draftYear = season.year + 1;
    league.players.push(...League.makeDraftClass(league.seed, draftYear, league.players, Math.round(league.teams.length * 8 / 3)));
    const playoffTeams = new Set(season.playoffs ? Object.keys(season.playoffs.seedOf) : []);
    const worstFirst = st.slice().reverse();
    const non = worstFirst.filter((r) => !playoffTeams.has(r.id));
    const po = worstFirst.filter((r) => playoffTeams.has(r.id));
    const ODDS = non.length > 7 ? LOTTERY_ODDS_30 : LOTTERY_ODDS;
    const pool = non.map((r, i) => ({ id: r.id, w: ODDS[i] || 0.5 }));
    const winners = [];
    for (let k = 0; k < Math.min(4, pool.length); k++) {
      const pickd = rng.weighted(pool);
      winners.push(pickd.id);
      pool.splice(pool.indexOf(pickd), 1);
    }
    const firstRound = winners.concat(non.map((r) => r.id).filter((id) => !winners.includes(id))).concat(po.map((r) => r.id));
    const secondRound = worstFirst.map((r) => r.id);
    off.lottery = non.map((r, i) => ({ id: r.id, odds: ODDS[i] || 0.5, pre: i + 1, got: firstRound.indexOf(r.id) + 1 }));
    // 2.28: 보호 지명권(순번 안이면 원래 팀)·여러 팀 중 가장 늦은 순번 지명권까지 반영
    const own1 = Market.resolveOwners(league, draftYear, 1, firstRound);
    const own2 = Market.resolveOwners(league, draftYear, 2, secondRound);
    // 몰수된 순번(owner null)은 건너뛰고 번호를 다시 매김
    off.order = own1.map((o) => ({ round: 1, orig: o.orig, owner: o.owner, pid: null }))
      .concat(own2.map((o) => ({ round: 2, orig: o.orig, owner: o.owner, pid: null })))
      .filter((x) => x.owner).map((x, i) => Object.assign({ no: i + 1 }, x));
    league.picks = league.picks.filter((k) => k.year !== draftYear);
    const newYear = Math.max(...league.picks.map((k) => k.year), draftYear) + 1;
    for (const round of [1, 2]) for (const t of league.teams) league.picks.push({ id: `${newYear}-${round}-${t.id}`, year: newYear, round, orig: t.id, owner: t.id });

    League.refreshLeague(league);
    return off;
  }

  /* ---------- 단계 이동 ---------- */
  function toDraft(season) { season.off.step = 'draft'; }

  /* ---------- 드래프트 ---------- */
  const currentPick = (season) => season.off.order[season.off.pickIdx] || null;
  const prospects = (league) => league.players.filter((p) => p.teamId === 'DRAFT');
  // 1라운드 신인 연봉: 1순위 $11.5M에서 1라운드 마지막 순위 약 $3.1M까지 고르게 (30팀이면 30순위까지). 2라운드는 최소 연봉.
  // (예전에는 15팀 기준 0.6씩 깎아서 30팀 리그의 21순위 아래가 마이너스가 됐다)
  const rookieSalary = (no, round, firstCount) => {
    if (round !== 1) return CAP.minSalary(0);
    const n = Math.max(2, firstCount || 15);
    return r1(Math.max(CAP.minSalary(0), 11.5 - (no - 1) * (8.4 / (n - 1))));
  };

  function makePick(season, league, pid) {
    const pk = currentPick(season);
    const p = playerOf(league, pid);
    if (!pk || !p || p.teamId !== 'DRAFT') return null;
    const team = teamOf(league, pk.owner);
    p.teamId = pk.owner;
    p.draft = { year: season.year + 1, round: pk.round, no: pk.no };
    p.contract = { salary: rookieSalary(pk.no, pk.round, season.off.order.filter((x) => x.round === 1).length), years: pk.round === 1 ? 4 : 2, type: '신인 계약', option: null };
    p.number = Market.freeNumber(team, null);
    pk.pid = pid;
    season.off.pickIdx++;
    League.refreshLeague(league);
    if (pk.no <= 3 || pk.owner === season.myTeam) news(season, `드래프트 ${pk.no}순위: ${team.name}, ${p.name} 지명`, 'draft');
    return pk;
  }

  // AI 팀: 진짜 능력에 약간의 착오를 섞어 고른다 (리빌딩 팀일수록 잠재력 중시)
  function aiChoice(season, league, pk) {
    const team = teamOf(league, pk.owner);
    const mode = Market.modeOf(team);
    const rng = League.makeRng(Season.hashStr(`draft:${season.seed}:${season.year}:${pk.no}`));
    const w = mode === 'contend' ? 0.5 : mode === 'rebuild' ? 0.75 : 0.62;
    const scored = prospects(league).map((p) => ({ p, v: p.ca * (1 - w) + p.pa * w + rng.normal(0, 3) }));
    scored.sort((a, b) => b.v - a.v);
    return scored[0] && scored[0].p;
  }

  // 내 스카우트 평가로 가장 좋아 보이는 유망주
  function myBoard(league, myTeam) {
    return prospects(league).map((p) => {
      const e = estimate(p, league, myTeam);
      const mid = (r) => (r[0] + r[1]) / 2;
      return { p, e, v: mid(e.ca) * 0.35 + mid(e.pa) * 0.65 };
    }).sort((a, b) => b.v - a.v);
  }

  // 다음 지명 하나 (내 차례면 멈춘다. auto면 내 차례도 스카우트 평가 1위를 고른다)
  function step(season, league, auto) {
    const pk = currentPick(season);
    if (!pk) return null;
    if (pk.owner === season.myTeam && !auto) return 'mine';
    const p = pk.owner === season.myTeam ? myBoard(league, season.myTeam)[0].p : aiChoice(season, league, pk);
    return makePick(season, league, p.id);
  }

  function runDraft(season, league, untilMine) {
    let n = 0;
    while (currentPick(season)) {
      const pk = currentPick(season);
      if (untilMine && pk.owner === season.myTeam) break;
      step(season, league, !untilMine);
      if (++n > 100) break;
    }
  }

  function finishDraft(season, league) {
    runDraft(season, league, false);
    for (const p of prospects(league)) {
      p.teamId = 'FA';
      p.contract = null;
      p.bird = null;
      p.fa = { base: CAP.minSalary(0), years: 2, since: 0 };
    }
    season.off.step = 'resign';
    League.refreshLeague(league);
  }

  /* ---------- 재계약 ---------- */
  const myExpiring = (season, league) => league.players.filter((p) => p.teamId === 'FA' && p.bird === season.myTeam);

  function decideOption(season, league, pid, exercise) {
    const p = playerOf(league, pid);
    const off = season.off;
    off.options = off.options.filter((id) => id !== pid);
    if (!p || !p.contract) return;
    if (exercise) { p.contract.option = null; }
    else toFreeAgent(p, p.teamId);
    League.refreshLeague(league);
  }

  function aiResign(season, league) {
    const byTeam = {};
    for (const p of league.players) {
      if (p.teamId === 'FA' && p.bird && p.bird !== season.myTeam) (byTeam[p.bird] = byTeam[p.bird] || []).push(p);
    }
    for (const [tid, list] of Object.entries(byTeam)) {
      let team = teamOf(league, tid);
      const mode = Market.modeOf(team);
      const limit = Finance.payrollLimit(season, tid);
      const ranked = list.map((p) => ({ p, ask: Market.faAsk(p, season, tid) }))
        .map((x) => Object.assign(x, { v: Market.playerValue(Object.assign({}, x.p, { contract: { salary: x.ask.salary, years: x.ask.years } }), mode) }))
        .sort((a, b) => b.v - a.v);
      for (const x of ranked) {
        team = teamOf(league, tid);
        if ((x.v < 3 && x.p.ca < 55) || team.players.length >= 15) continue;
        if (team.payroll + x.ask.salary > limit) continue;
        Market.signFA(league, season, x.p, tid, { salary: x.ask.salary, years: x.ask.years }, { label: '버드 권리 재계약', bird: true });
      }
    }
  }

  function openFA(season, league) {
    (root.GLeague || req('./gleague.js')).addProspects(season, league); // 드래프트에 안 뽑힌 G리그급 유망주
    // 결정하지 않은 내 팀 옵션은 행사한 것으로 본다
    for (const pid of season.off.options.slice()) decideOption(season, league, pid, true);
    aiResign(season, league);
    season.off.step = 'fa';
    season.off.faDay = 0;
    news(season, 'FA 시장 개장', 'off');
  }

  /* ---------- FA 시장 ---------- */
  function faValue(p, mode, ask) {
    return Market.playerValue(Object.assign({}, p, { contract: { salary: ask.salary, years: ask.years } }), mode);
  }

  function faAdvance(season, league) {
    const off = season.off;
    off.faDay++;
    const rng = League.makeRng(Season.hashStr(`fa:${season.seed}:${season.year}:${off.faDay}`));
    const order = rng.shuffle(league.teams.map((t) => t.id).filter((id) => id !== season.myTeam));
    for (const tid of order.concat(order)) { // 하루에 팀마다 최대 두 명
      const team = teamOf(league, tid);
      if (team.players.length >= 15) continue;
      const mode = Market.modeOf(team);
      const pool = Market.freeAgents(league).map((p) => ({ p, ask: Market.faAsk(p, season) }))
        .map((x) => Object.assign(x, { v: faValue(x.p, mode, x.ask) }))
        .filter((x) => x.v > 2 || team.players.length < 13)
        .sort((a, b) => b.v - a.v)
        .slice(0, 10);
      for (const x of pool) {
        let salary = x.ask.salary;
        let path = Market.signingPath(league, team, salary, x.p.yearsPro, season, x.p);
        // 요구액이 안 되면 선수가 받아들이는 하한(floor)까지만 낮춘다 — 실력 있는 선수는 최소 연봉에 오지 않는다 (1.39 수정)
        if (!path.ok && x.ask.floor < salary && (team.players.length < 13 || off.faDay >= 3)) {
          salary = x.ask.floor;
          path = Market.signingPath(league, team, salary, x.p.yearsPro, season, x.p);
        }
        if (!path.ok) continue;
        const yrs = salary < x.ask.salary ? Math.min(2, x.ask.years) : x.ask.years;
        Market.signFA(league, season, x.p, tid, { salary, years: yrs }, path);
        if (x.p.ca >= 62) news(season, `FA 계약: ${x.p.name} → ${team.name} (${yrs}년 $${salary.toFixed(1)}M)`, 'move');
        break;
      }
    }
    Market.aiTradeDay(league, season, season.myTeam); // 오프시즌 트레이드와 제안
    if (off.faDay >= FA_DAYS) { clearMarket(season, league); (root.GLeague || req('./gleague.js')).aiFill(season, league); off.step = 'ready'; }
  }

  // FA 마지막 날 (1.39 수정): 남은 실력 있는 선수는 가장 많이 줄 수 있는 AI 팀과 계약한다.
  // 단, 시세의 35% 아래(헐값)로는 가지 않는다. 자리가 없으면 그 팀의 최소 연봉 벤치 선수를 방출하고 데려온다.
  const CLEAR_MIN = 0.35;
  function clearMarket(season, league) {
    const good = Market.freeAgents(league).filter((p) => League.marketValue(p.ca) > CAP.minSalary(p.yearsPro) * 1.8).sort((a, b) => b.ca - a.ca);
    for (const p of good) {
      const mv = League.marketValue(p.ca);
      const ask = Market.faAsk(p, season);
      let best = null;
      for (const team of league.teams) {
        if (team.id === season.myTeam) continue;
        let cut = null;
        if (team.players.length >= 15) {
          const low = team.players.slice().sort((a, b) => a.ca - b.ca)[0];
          if (!low || low.ca > p.ca - 10 || !low.contract || low.contract.salary > CAP.minSalary(low.yearsPro) + 0.6) continue;
          cut = low;
        }
        const offer = Math.min(ask.salary, Market.maxOffer(league, team, p.yearsPro, season, p));
        if (offer < mv * CLEAR_MIN) continue;
        const path = Market.signingPath(league, team, offer, p.yearsPro, season, p);
        if (!path.ok) continue;
        if (!best || offer > best.offer) best = { team, offer, path, cut };
      }
      if (!best) continue;
      if (best.cut) Market.waive(league, season, best.cut);
      const team = teamOf(league, best.team.id);
      const path = Market.signingPath(league, team, best.offer, p.yearsPro, season, p);
      if (!path.ok) continue;
      Market.signFA(league, season, p, team.id, { salary: r1(best.offer), years: best.offer < ask.salary ? Math.min(2, ask.years) : ask.years }, path);
      if (p.ca >= 62) news(season, `FA 계약: ${p.name} → ${team.name} ($${best.offer.toFixed(1)}M, ${path.label})`, 'move');
    }
  }

  /* ---------- 시즌 준비 ---------- */
  function rosterIssues(season, league) {
    const me = teamOf(league, season.myTeam);
    const n = me.players.length;
    if (n > 15) return [`로스터가 ${n}명이에요. 시즌 전에 15명 이하로 줄여야 해요 (선수 상세에서 방출).`];
    if (n < 13) return [`로스터가 ${n}명이에요. 시즌 전에 13명 이상이 필요해요 (이적시장에서 영입).`];
    return [];
  }

  function aiTidy(season, league) {
    for (const t of league.teams) {
      if (t.id === season.myTeam) continue;
      let team = teamOf(league, t.id);
      const mode = Market.modeOf(team);
      while (team.players.length > 15) {
        const worst = team.players.slice().sort((a, b) => Market.playerValue(a, mode) - Market.playerValue(b, mode))[0];
        Market.waive(league, season, worst);
        team = teamOf(league, t.id);
      }
    }
    Market.aiDaily(league, Object.assign({}, season, { day: 999 }), season.myTeam); // 14명 미만이면 최소 연봉으로라도 채운다
  }

  // 2.39: 시즌이 바뀔 때 선수마다 그 시즌 정규시즌 합계(분은 초 → 분)와 시즌을 마친 소속을 남긴다 (기록 탭 '지난 시즌')
  const LAST_KEYS = ['gp', 'pts', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta'];
  function snapshotLast(season, league, endTeams) {
    const K = Season.STAT_KEYS;
    for (const p of league.players) {
      const st = season.stats && season.stats[p.id];
      if (!st || !st[K.indexOf('gp')]) { delete p.last; continue; }
      const o = { year: season.year, team: (endTeams && endTeams[p.id]) || p.teamId, min: Math.round(st[K.indexOf('sec')] / 6) / 10 };
      for (const k of LAST_KEYS) o[k] = st[K.indexOf(k)];
      p.last = o;
    }
  }

  // 2.57: 은퇴 확률 — 34세부터 나이와 실력을 함께 (잘하는 노장은 계속 뛴다). 계약 2년 이상 남으면 ×0.4
  function retireChance(p) {
    let prob = 0;
    if (p.teamId === 'FA') prob = p.age >= 30 || p.ca < 46 ? 0.45 : 0.2; // 계약 못 한 선수는 해외 리그로 떠나거나 은퇴
    else if (p.age >= 34) prob = Math.min(0.95, 0.03 * (p.age - 33) + 0.12 * Math.max(0, p.age - 41) + Math.max(0, 60 - p.ca) / 25); // 42세부터는 잘해도 빠르게
    else if (p.age >= 31 && p.ca < 45) prob = 0.2;
    if (p.teamId !== 'FA' && p.contract && p.contract.years > 1) prob *= 0.4;
    return prob;
  }

  function nextSeason(season, league) {
    snapshotLast(season, league, season.off && season.off.endTeams);
    staffBeforeSeason(season, league);
    aiTidy(season, league);
    // 남은 자유계약 선수: 새 시즌 기준으로 다시
    for (const p of league.players) {
      if (p.teamId === 'FA') { p.bird = null; p.fa.since = 0; p.fa.base = r1(Math.max(CAP.minSalary(p.yearsPro), p.fa.base * 0.85)); }
      if (p.teamId === 'DRAFT') p.teamId = 'FA';
    }
    League.refreshLeague(league);
    // 최소 팀연봉에 못 미치면 부족분을 선수들에게 나눠 준다 (NBA 규정) → 연봉 총액에 포함
    for (const t of league.teams) {
      if (t.payroll < CAP.floor) {
        const short = r1(CAP.floor - t.payroll);
        league.teamState[t.id].dead.push({ pid: null, name: '최소 팀연봉 부족분', salary: short, years: 1 });
      }
    }
    League.refreshLeague(league);
    const carry = {
      confidence: season.fin && season.fin.owner ? (season.fin.owner.final ? season.fin.owner.final.confidence : season.fin.owner.confidence) : 60,
      pop: season.fin ? Object.fromEntries(Object.entries(season.fin.teams).map(([id, f]) => [id, f.pop])) : null,
    };
    const ns = Season.newSeason(league, season.myTeam, Math.floor(Math.random() * 1e9), season.year + 1);
    Finance.init(ns, league, carry);
    ns.news.unshift({ day: 0, text: `${seasonTag(ns.year)} 시즌 프리시즌 시작 (8월 1일)`, kind: 'phase' });
    (root.Preseason || req('./preseason.js')).init(ns); // 8월 1일부터 프리시즌
    return ns;
  }

  // 해임된 뒤 다른 구단을 맡는다
  function takeOver(season, league, teamId) {
    season.myTeam = teamId;
    if (season.fin) {
      season.fin.owner = Object.assign({}, season.fin.owner, { confidence: 50, final: Object.assign({}, season.fin.owner.final || {}, { confidence: 50, fired: false }) });
    }
    news(season, `${teamOf(league, teamId).city} ${teamOf(league, teamId).name}의 새 단장으로 부임`, 'phase');
  }

  const Offseason = {
    STEPS, STEP_NAME, FA_DAYS, SCOUT_TEXT, WIDTH,
    estimate, resignAsk, start, toDraft, currentPick, prospects, myBoard, makePick, step, runDraft, finishDraft, rookieSalary, retireChance,
    myExpiring, decideOption, openFA, faAdvance, rosterIssues, nextSeason, snapshotLast, takeOver, seasonTag,
    ROLE_NAME, fireStaff, hireStaff, resignStaff, releaseStaff, staffRecord, recordSince,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Offseason;
  else root.Offseason = Offseason;
})(typeof globalThis !== 'undefined' ? globalThis : this);
