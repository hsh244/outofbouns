/* =========================================================
   서부 리그 단장실 — 시즌 엔진 (3단계)
   - 82경기 일정: 같은 디비전 4팀과 6경기, 다른 디비전 8팀과 6경기·2팀과 5경기 (홈 41 / 원정 41)
   - 순위: 승률 → 상대 전적 → 득실차
   - 포스트시즌: 1~6위 직행, 7~10위 플레이인, 8팀 7전 4선승제 3라운드
   - 시즌 상태는 순수 데이터(JSON)라서 그대로 저장할 수 있다.
   ========================================================= */
(function (root) {
  'use strict';
  const League = root.League || (typeof require === 'function' ? require('./league.js') : null);
  const Sim = root.Sim || (typeof require === 'function' ? require('./sim.js') : null);

  const STAT_KEYS = ['gp', 'gs', 'sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pm',
    'rimA', 'rimM', 'pntA', 'pntM', 'midA', 'midM', 'c3A', 'c3M', 'a3A', 'a3M', 'astd', 'dnk', // 2.00: 구역별 기록
    'onPts', 'onOpp', 'oPoss', 'dPoss']; // 2.54: 코트에 있는 동안 팀 득점·실점·포제션 (공격·수비·넷 레이팅)
  const ON_KEYS = ['onPts', 'onOpp', 'oPoss', 'dPoss'];
  const SI = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i]));
  const BOX_KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pm',
    'rimA', 'rimM', 'pntA', 'pntM', 'midA', 'midM', 'c3A', 'c3M', 'a3A', 'a3M', 'astd', 'dnk'];
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const REG_DAYS = 172; // 개막 ~ 4월 초

  // 받침에 따라 조사를 고른다: jo('솔즈', '이', '가') → '솔즈가'
  function jo(word, withBatchim, without) {
    const c = word.charCodeAt(word.length - 1);
    const has = c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0;
    return word + (has ? withBatchim : without);
  }

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }

  /* ---------- 날짜 ---------- */
  function dateOf(season, day) {
    const [y, m, d] = season.startDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + day));
  }
  function dateLabel(season, day, withWeekday) {
    const dt = dateOf(season, day);
    return `${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일${withWeekday === false ? '' : ` (${WD[dt.getUTCDay()]})`}`;
  }
  const monthOf = (season, day) => dateOf(season, day).getUTCMonth() + 1;

  /* ---------- 일정 만들기 ---------- */
  // 30팀 (NBA 방식): 같은 디비전 4팀×4경기 16 + 같은 컨퍼런스 다른 디비전 6팀×4경기·4팀×3경기 36 + 다른 컨퍼런스 15팀×2경기 30 = 82
  function buildPairs30(league, rng) {
    const pairs = [];
    const add = (h, a, n) => { for (let i = 0; i < n; i++) pairs.push([h, a]); };
    const ids = league.teams.map((t) => t.id);
    const tOf = Object.fromEntries(league.teams.map((t) => [t.id, t]));
    const three = new Set();
    for (const conf of league.confs) {
      const divs = League.DIVISIONS.filter((d) => d.conf === conf).map((d) => rng.shuffle(league.teams.filter((t) => t.div === d.id).map((t) => t.id)));
      // 다른 디비전 두 개 사이: 각 팀이 상대 디비전 2팀과 3경기 (i ↔ i, i ↔ i+1). 한 번은 홈 2, 한 번은 홈 1
      for (let x = 0; x < divs.length; x++) for (let y = x + 1; y < divs.length; y++) {
        const A = divs[x], B = rng.shuffle(divs[y]);
        for (let i = 0; i < A.length; i++) {
          const b1 = B[i], b2 = B[(i + 1) % B.length];
          add(A[i], b1, 2); add(b1, A[i], 1);
          add(b2, A[i], 2); add(A[i], b2, 1);
          three.add(`${A[i]}|${b1}`); three.add(`${b1}|${A[i]}`); three.add(`${A[i]}|${b2}`); three.add(`${b2}|${A[i]}`);
        }
      }
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j], ta = tOf[a], tb = tOf[b];
      if (ta.conf !== tb.conf) { add(a, b, 1); add(b, a, 1); continue; }
      if (ta.div === tb.div) { add(a, b, 2); add(b, a, 2); continue; }
      if (three.has(`${a}|${b}`)) continue;
      add(a, b, 2); add(b, a, 2);
    }
    return pairs;
  }

  function buildPairs(league, rng) {
    if ((league.confs || ['W']).length > 1) return buildPairs30(league, rng);
    const byDiv = {};
    league.teams.forEach((t) => { (byDiv[t.div] = byDiv[t.div] || []).push(t.id); });
    const divOf = Object.fromEntries(league.teams.map((t) => [t.id, t.div]));
    const pairs = [];
    const add = (h, a, n) => { for (let i = 0; i < n; i++) pairs.push([h, a]); };

    // 같은 디비전: 6경기 (홈 3 / 원정 3)
    for (const ids of Object.values(byDiv)) {
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { add(ids[i], ids[j], 3); add(ids[j], ids[i], 3); }
    }
    // 다른 디비전 5경기 상대: 디비전마다 섞은 뒤 같은 순번끼리 삼각형으로 묶는다 (매 시즌 바뀜)
    const divs = League.DIVISIONS.filter((d) => byDiv[d.id]).map((d) => rng.shuffle(byDiv[d.id]));
    const five = new Set();
    for (let i = 0; i < 5; i++) {
      const [A, B, C] = [divs[0][i], divs[1][i], divs[2][i]];
      add(A, B, 3); add(B, A, 2);
      add(B, C, 3); add(C, B, 2);
      add(C, A, 3); add(A, C, 2);
      [[A, B], [B, C], [C, A]].forEach(([x, y]) => { five.add(`${x}|${y}`); five.add(`${y}|${x}`); });
    }
    // 나머지 다른 디비전 상대: 6경기 (홈 3 / 원정 3)
    const ids = league.teams.map((t) => t.id);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j];
      if (divOf[a] === divOf[b] || five.has(`${a}|${b}`)) continue;
      add(a, b, 3); add(b, a, 3);
    }
    return pairs;
  }

  function assignDays(pairs, rng, teamIds) {
    let remaining = rng.shuffle(pairs).map(([h, a]) => ({ h, a }));
    const played = Object.fromEntries(teamIds.map((id) => [id, 0]));
    const last = Object.fromEntries(teamIds.map((id) => [id, -9]));
    const out = [];
    let day = 0;
    while (remaining.length) {
      const daysLeft = Math.max(1, REG_DAYS - day);
      const target = Math.max(1, Math.min(Math.floor(teamIds.length / 2), Math.round(remaining.length / daysLeft + rng.uni(-1.2, 1.2))));
      const order = remaining.map((g, i) => ({ g, i, k: played[g.h] + played[g.a] + rng.next() * 2 })).sort((x, y) => x.k - y.k);
      const busy = new Set();
      const taken = new Set();
      for (const { g, i } of order) {
        if (taken.size >= target) break;
        if (busy.has(g.h) || busy.has(g.a)) continue;
        const backToBack = last[g.h] === day - 1 || last[g.a] === day - 1;
        if (backToBack && rng.next() > 0.2) continue; // 연전은 가끔만
        busy.add(g.h); busy.add(g.a); taken.add(i);
        out.push({ d: day, h: g.h, a: g.a });
        played[g.h]++; played[g.a]++;
        last[g.h] = day; last[g.a] = day;
      }
      remaining = remaining.filter((_, i) => !taken.has(i));
      day++;
      if (day > 400) throw new Error('일정 생성 실패');
    }
    return out;
  }

  /* ---------- 새 시즌 ---------- */
  function newSeason(league, myTeam, salt, startYear) {
    const year = startYear || League.CAP.startYear;
    salt = salt || 0;
    const rng = League.makeRng(hashStr(`schedule:${league.seed}:${year}:${salt}`));
    const sched = assignDays(buildPairs(league, rng), rng, league.teams.map((t) => t.id));
    const games = sched.map((g, i) => ({ id: `R${i + 1}`, d: g.d, h: g.h, a: g.a, hs: null, as: null, ot: 0 }));
    return {
      v: 3,
      seed: league.seed,
      confs: (league.confs || ['W']).slice(),
      salt,
      myTeam,
      year,
      startDate: `${year}-10-20`,
      phase: 'regular', // regular → playin → playoffs → done
      day: 0,           // 다음에 진행할 날
      lastRegDay: Math.max(...games.map((g) => g.d)),
      games,
      playin: null,
      playoffs: null,
      champion: null,
      seeds: null,
      stats: {},   // 정규시즌 선수 누적 기록
      tstats: {},  // 2.54 정규시즌 팀 누적 기록 (ptstats: 포스트시즌)
      pstats: {},  // 플레이인·플레이오프 기록
      boxes: {},   // 내 팀 경기 박스스코어 (따로 저장)
      streaks: {},
      news: [],
    };
  }

  /* ---------- 순위 ---------- */
  function streakOf(res) {
    if (!res.length) return { type: '', n: 0 };
    const last = res[res.length - 1];
    let n = 0;
    for (let i = res.length - 1; i >= 0 && res[i] === last; i--) n++;
    return { type: last ? '승' : '패', n };
  }

  // conf를 주면 그 컨퍼런스만 (pos = 컨퍼런스 순위). 안 주면 리그 전체 (pos = 전체 순위, cpos = 컨퍼런스 순위)
  function standings(season, league, conf) {
    const rec = {};
    league.teams.filter((t) => !conf || t.conf === conf).forEach((t) => { rec[t.id] = { id: t.id, team: t, w: 0, l: 0, hw: 0, hl: 0, aw: 0, al: 0, dw: 0, dl: 0, pf: 0, pa: 0, gp: 0, res: [] }; });
    const divOf = Object.fromEntries(league.teams.map((t) => [t.id, t.div]));
    const h2h = {};
    for (const g of season.games) {
      if (g.hs == null) continue;
      const homeWon = g.hs > g.as;
      const H = rec[g.h], A = rec[g.a];
      if (!H || !A) {
        if (H) { H.gp++; H.pf += g.hs; H.pa += g.as; if (homeWon) { H.w++; H.hw++; } else { H.l++; H.hl++; } H.res.push(homeWon ? 1 : 0); }
        if (A) { A.gp++; A.pf += g.as; A.pa += g.hs; if (homeWon) { A.l++; A.al++; } else { A.w++; A.aw++; } A.res.push(homeWon ? 0 : 1); }
        continue;
      }
      H.gp++; A.gp++;
      H.pf += g.hs; H.pa += g.as; A.pf += g.as; A.pa += g.hs;
      if (homeWon) { H.w++; H.hw++; A.l++; A.al++; } else { A.w++; A.aw++; H.l++; H.hl++; }
      H.res.push(homeWon ? 1 : 0); A.res.push(homeWon ? 0 : 1);
      if (divOf[g.h] === divOf[g.a]) { if (homeWon) { H.dw++; A.dl++; } else { A.dw++; H.dl++; } }
      const key = homeWon ? `${g.h}|${g.a}` : `${g.a}|${g.h}`;
      h2h[key] = (h2h[key] || 0) + 1;
    }
    const vs = (a, b) => h2h[`${a.id}|${b.id}`] || 0;
    const list = Object.values(rec).map((r) => {
      r.pct = r.gp ? r.w / r.gp : 0;
      r.diff = r.gp ? (r.pf - r.pa) / r.gp : 0;
      r.l10 = r.res.slice(-10).reduce((s, x) => s + x, 0);
      r.l10n = Math.min(10, r.res.length);
      r.streak = streakOf(r.res);
      return r;
    });
    list.sort((a, b) => b.pct - a.pct || (vs(b, a) - vs(a, b)) || b.diff - a.diff || a.team.rank - b.team.rank);
    const lead = list[0];
    list.forEach((r, i) => { r.pos = i + 1; r.gb = ((lead.w - r.w) + (r.l - lead.l)) / 2; });
    const cn = {}, clead = {};
    list.forEach((r) => {
      const c = r.team.conf || 'W';
      cn[c] = (cn[c] || 0) + 1; r.cpos = cn[c];
      if (!clead[c]) clead[c] = r;
      r.cgb = ((clead[c].w - r.w) + (r.l - clead[c].l)) / 2;
    });
    return list;
  }

  /* ---------- 경기 진행 ---------- */
  const teamOf = (league, id) => league.teams.find((t) => t.id === id);
  const winnerOf = (g) => (g.hs > g.as ? g.h : g.a);
  const loserOf = (g) => (g.hs > g.as ? g.a : g.h);
  const isMine = (season, g) => g.h === season.myTeam || g.a === season.myTeam;

  function pushNews(season, text, kind) {
    season.news.unshift({ day: season.day, text, kind: kind || '' });
    if (season.news.length > 60) season.news.length = 60;
  }

  function addStats(bucket, rows) {
    for (const r of rows) {
      if (r.min <= 0) continue;
      const s = bucket[r.p.id] || (bucket[r.p.id] = new Array(STAT_KEYS.length).fill(0));
      while (s.length < STAT_KEYS.length) s.push(0); // 예전 세이브 줄은 짧다
      s[SI.gp]++;
      if (r.starter) s[SI.gs]++;
      s[SI.sec] += Math.round(r.min * 60);
      if (r.p.adapt && r.p.adapt.games > 0) r.p.adapt.games--; // 2.00 적응 기간
      for (const k of BOX_KEYS) s[SI[k]] += r[k];
      for (const k of ON_KEYS) s[SI[k]] += r[k] || 0;
    }
  }
  // 2.54: 팀 누적 기록 (레이팅·페이스). 이 기능 전 경기는 없음
  const TEAM_KEYS = ['fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov'];
  function addTeamStats(bucket, mine, opp) {
    const t = bucket[mine.team.id] || (bucket[mine.team.id] = { gp: 0, pts: 0, opp: 0, poss: 0, oppPoss: 0 });
    t.gp++; t.pts += mine.score; t.opp += opp.score; t.poss += mine.poss || 0; t.oppPoss += opp.poss || 0;
    for (const k of TEAM_KEYS) t[k] = (t[k] || 0) + (mine.tot[k] || 0);
  }

  function compactBox(res, g) {
    const side = (b) => ({
      q: b.quarters,
      rows: b.rows.filter((r) => r.min > 0).map((r) => [r.p.id, r.starter ? 1 : 0, Math.round(r.min * 60)].concat(BOX_KEYS.map((k) => r[k]))),
      bench: b.rows.filter((r) => r.min <= 0).map((r) => r.p.id),
    });
    return { id: g.id, h: g.h, a: g.a, home: side(res.box.home), away: side(res.box.away), mvp: res.mvp.p.id };
  }

  // 저장된 박스스코어를 경기 화면이 쓰는 모양으로 되살린다
  function expandBox(season, league, gameId) {
    const c = season.boxes[gameId];
    if (!c) return null;
    const byId = new Map(league.players.map((p) => [p.id, p]));
    const side = (s, teamId) => {
      const rows = s.rows.map((a) => {
        const r = { p: byId.get(a[0]), starter: !!a[1], dnp: false, min: a[2] / 60 };
        BOX_KEYS.forEach((k, i) => { r[k] = a[3 + i]; });
        r.reb = r.oreb + r.dreb;
        return r;
      }).concat(s.bench.map((id) => ({ p: byId.get(id), starter: false, dnp: true, min: 0, reb: 0, ...Object.fromEntries(BOX_KEYS.map((k) => [k, 0])) })));
      const tot = {};
      for (const k of BOX_KEYS) tot[k] = rows.reduce((t, r) => t + r[k], 0);
      return { team: teamOf(league, teamId), score: s.q.reduce((x, y) => x + y, 0), quarters: s.q, rows: rows.filter((r) => r.p), tot };
    };
    const home = side(c.home, c.h), away = side(c.away, c.a);
    const winner = home.score > away.score ? 'home' : 'away';
    const mvpRow = [...home.rows, ...away.rows].find((r) => r.p && r.p.id === c.mvp);
    return {
      home: home.team, away: away.team, winner,
      score: { home: home.score, away: away.score },
      ot: home.quarters.length - 4,
      box: { home, away }, events: [],
      mvp: { p: mvpRow ? mvpRow.p : home.rows[0].p, side: winner, row: mvpRow || home.rows[0] },
    };
  }

  function gameNews(season, league, g, res, kind) {
    for (const side of ['home', 'away']) {
      const b = res.box[side];
      const opp = res.box[side === 'home' ? 'away' : 'home'].team;
      for (const r of b.rows) {
        if (r.min <= 0) continue;
        const tens = [r.pts, r.reb, r.ast, r.stl, r.blk].filter((v) => v >= 10).length;
        if (r.pts >= 40) pushNews(season, `${r.p.name}(${b.team.name}) ${r.pts}득점 폭발, ${opp.name}전`, 'star');
        else if (tens >= 3) pushNews(season, `${r.p.name}(${b.team.name}) 트리플더블: ${r.pts}득점 ${r.reb}리바운드 ${r.ast}어시스트`, 'star');
      }
    }
    if (kind !== 'regular') return;
    // 연승·연패
    const w = winnerOf(g), l = loserOf(g);
    const st = season.streaks;
    st[w] = st[w] > 0 ? st[w] + 1 : 1;
    st[l] = st[l] < 0 ? st[l] - 1 : -1;
    const wt = teamOf(league, w), lt = teamOf(league, l);
    if ([5, 8, 10, 12, 15, 20].includes(st[w])) pushNews(season, `${wt.city} ${wt.name} ${st[w]}연승 질주`, 'streak');
    if ([7, 10, 13, 16].includes(-st[l])) pushNews(season, `${lt.city} ${lt.name} ${-st[l]}연패 늪`, 'streak');
  }

  function playGame(season, league, g, kind, hooks) {
    const mine = isMine(season, g);
    const res = Sim.simulateGame(teamOf(league, g.h), teamOf(league, g.a), {
      seed: hashStr(`${season.seed}:${season.year}:${season.salt || 0}:${g.id}`),
      quiet: !mine,
      homeEdge: hooks && hooks.homeEdge ? hooks.homeEdge(g.h) : undefined,
    });
    g.hs = res.score.home;
    g.as = res.score.away;
    g.ot = res.ot;
    const bucket = kind === 'regular' ? season.stats : season.pstats;
    addStats(bucket, res.box.home.rows);
    addStats(bucket, res.box.away.rows);
    const tb = kind === 'regular' ? (season.tstats = season.tstats || {}) : (season.ptstats = season.ptstats || {});
    addTeamStats(tb, res.box.home, res.box.away);
    addTeamStats(tb, res.box.away, res.box.home);
    if (mine || kind !== 'regular') season.boxes[g.id] = compactBox(res, g); // 2.37: 포스트시즌은 모든 경기 기록을 남긴다
    gameNews(season, league, g, res, kind);
    return { g, res, mine, kind };
  }

  // 예전(서부만) 저장 데이터를 컨퍼런스별 모양으로 바꾼다. 여러 번 불러도 안전.
  function migrate(season) {
    if (!season) return season;
    season.confs = season.confs || ['W'];
    if (Array.isArray(season.seeds)) season.seeds = { W: season.seeds };
    const pi = season.playin;
    if (pi) {
      pi.games.forEach((g) => { g.conf = g.conf || 'W'; });
      if (pi.seed7 == null || typeof pi.seed7 === 'string') pi.seed7 = pi.seed7 ? { W: pi.seed7 } : {};
      if (pi.seed8 == null || typeof pi.seed8 === 'string') pi.seed8 = pi.seed8 ? { W: pi.seed8 } : {};
    }
    if (season.playoffs) season.playoffs.series.forEach((x) => { if (x.conf === undefined) x.conf = 'W'; });
    return season;
  }
  const multi = (season) => (season.confs || ['W']).length > 1;
  const confName = (c) => (League.CONFERENCES.find((x) => x.id === c) || { name: '' }).name;
  // 팀의 컨퍼런스 시드 (정규시즌이 끝난 뒤)
  function seedIn(season, league, id) {
    if (!season.seeds) return 0;
    const t = teamOf(league, id);
    const arr = season.seeds[(t && t.conf) || 'W'] || [];
    return arr.indexOf(id) + 1;
  }
  const FINAL_ROUND = (season) => (multi(season) ? 4 : 3);
  function roundName(season, r) {
    if (multi(season)) return { 1: '1라운드', 2: '컨퍼런스 준결승', 3: '컨퍼런스 결승', 4: '파이널' }[r];
    return ROUND_NAME[r];
  }

  function setupPlayIn(season, league) {
    season.seeds = {};
    const d = season.day + 1;
    season.playin = { games: [], seed7: {}, seed8: {} };
    for (const conf of season.confs) {
      const st = standings(season, league, conf);
      season.seeds[conf] = st.map((r) => r.id);
      const s = (n) => season.seeds[conf][n - 1];
      const suf = multi(season) ? conf : '';
      const pre = multi(season) ? `${confName(conf)} ` : '';
      season.playin.games.push(
        { id: `PI1${suf}`, conf, label: `${pre}7위 vs 8위`, d, h: s(7), a: s(8), hs: null, as: null, ot: 0 },
        { id: `PI2${suf}`, conf, label: `${pre}9위 vs 10위`, d, h: s(9), a: s(10), hs: null, as: null, ot: 0 },
      );
      const top = teamOf(league, s(1));
      pushNews(season, `정규시즌 종료. ${top.city} ${jo(top.name, '이', '가')} ${st[0].w}승 ${st[0].l}패로 ${pre}1위`, 'phase');
    }
    season.phase = 'playin';
  }

  const R1 = [[1, 8], [4, 5], [2, 7], [3, 6]];
  // conf: null = 예전 서부만 리그, 'W'/'E' = 컨퍼런스 시리즈, 'F' = 파이널. better(a, b): 홈 코트를 가질 팀 (파이널은 정규시즌 성적)
  function makeSeries(round, slot, a, b, seedOf, start, conf, better) {
    const [hi, lo] = (better ? better(a, b) : seedOf[a] <= seedOf[b]) ? [a, b] : [b, a];
    const tag = conf ? `${conf}${slot}` : `${slot}`;
    return { id: `S${round}-${tag}`, conf: conf || 'W', round, slot, hi, lo, hiSeed: seedOf[hi], loSeed: seedOf[lo], w: [0, 0], games: [], next: start, winner: null };
  }

  function setupPlayoffs(season, league) {
    const seedOf = {};
    const series = [];
    const start = season.day + 1;
    for (const conf of season.confs) {
      const seedTeams = season.seeds[conf].slice(0, 6).concat([season.playin.seed7[conf], season.playin.seed8[conf]]);
      seedTeams.forEach((id, i) => { seedOf[id] = i + 1; });
      R1.forEach(([x, y], slot) => series.push(makeSeries(1, slot, seedTeams[x - 1], seedTeams[y - 1], seedOf, start, multi(season) ? conf : null)));
    }
    season.playoffs = { round: 1, seedOf, series };
    season.phase = 'playoffs';
    pushNews(season, '플레이오프 대진 확정', 'phase');
  }

  const ROUND_NAME = { 1: '1라운드', 2: '준결승', 3: '결승' };

  // hooks.homeEdge(teamId): 팀별 홈 이점 (재정 단계의 관중·고지대 반영)
  function advanceDay(season, league, hooks) {
    const day = season.day;
    const played = [];
    if (season.phase === 'regular') {
      for (const g of season.games) if (g.d === day && g.hs == null) played.push(playGame(season, league, g, 'regular', hooks));
      season.day++;
      if (day >= season.lastRegDay && season.games.every((g) => g.hs != null)) setupPlayIn(season, league);
    } else if (season.phase === 'playin') {
      const pi = season.playin;
      for (const g of pi.games) if (g.d === day && g.hs == null) played.push(playGame(season, league, g, 'playin', hooks));
      season.day++;
      for (const conf of season.confs) {
        const [g1, g2, g3] = pi.games.filter((g) => g.conf === conf);
        const suf = multi(season) ? conf : '';
        const pre = multi(season) ? `${confName(conf)} ` : '';
        if (!g3 && g1.hs != null && g2.hs != null) {
          pi.seed7[conf] = winnerOf(g1);
          pi.games.push({ id: `PI3${suf}`, conf, label: `${pre}8번 시드 결정전`, d: season.day + 1, h: loserOf(g1), a: winnerOf(g2), hs: null, as: null, ot: 0 });
          const t7 = teamOf(league, pi.seed7[conf]);
          pushNews(season, `${t7.city} ${t7.name}, 플레이인 승리로 ${pre}7번 시드 확보`, 'phase');
        } else if (g3 && g3.hs != null && !pi.seed8[conf]) {
          pi.seed8[conf] = winnerOf(g3);
          const t8 = teamOf(league, pi.seed8[conf]);
          pushNews(season, `${t8.city} ${t8.name}, ${pre}마지막 8번 시드 차지`, 'phase');
        }
      }
      if (season.confs.every((c) => pi.seed8[c])) setupPlayoffs(season, league);
    } else if (season.phase === 'playoffs') {
      const po = season.playoffs;
      for (const s of po.series) {
        if (s.round !== po.round || s.winner || s.next !== day) continue;
        const k = s.games.length;
        const hiHome = [0, 1, 4, 6].includes(k); // 2-2-1-1-1
        const g = { id: `P${s.id.slice(1)}-${k + 1}`, d: day, h: hiHome ? s.hi : s.lo, a: hiHome ? s.lo : s.hi, hs: null, as: null, ot: 0 };
        s.games.push(g);
        played.push(playGame(season, league, g, 'playoffs', hooks));
        if (winnerOf(g) === s.hi) s.w[0]++; else s.w[1]++;
        if (s.w[0] === 4 || s.w[1] === 4) {
          s.winner = s.w[0] === 4 ? s.hi : s.lo;
          const wt = teamOf(league, s.winner), lt = teamOf(league, s.winner === s.hi ? s.lo : s.hi);
          const score = `${Math.max(...s.w)}-${Math.min(...s.w)}`;
          if (s.round < FINAL_ROUND(season)) pushNews(season, `${roundName(season, s.round + 1)} 진출: ${wt.city} ${wt.name} (${lt.name}에 ${score} 승)`, 'phase');
        } else {
          s.next = day + 2;
        }
      }
      season.day++;
      const cur = po.series.filter((s) => s.round === po.round);
      if (cur.every((s) => s.winner)) {
        if (po.round === FINAL_ROUND(season)) {
          season.champion = cur[0].winner;
          season.phase = 'done';
          const ct = teamOf(league, season.champion);
          pushNews(season, `${ct.city} ${ct.name}, ${season.year}-${String((season.year + 1) % 100).padStart(2, '0')} 시즌 우승!`, 'champion');
        } else {
          po.round++;
          const start = season.day + 1;
          if (multi(season) && po.round === 4) {
            // 파이널: 두 컨퍼런스 우승팀, 정규시즌 성적이 좋은 팀이 홈 코트
            const rec = Object.fromEntries(standings(season, league).map((r) => [r.id, r]));
            const better = (a, b) => rec[a].pct > rec[b].pct || (rec[a].pct === rec[b].pct && rec[a].diff >= rec[b].diff);
            po.series.push(makeSeries(4, 0, cur[0].winner, cur[1].winner, po.seedOf, start, 'F', better));
          } else {
            for (const conf of (multi(season) ? season.confs : [null])) {
              const inConf = cur.filter((x) => !conf || x.conf === conf).sort((a, b) => a.slot - b.slot);
              for (let slot = 0; slot < inConf.length / 2; slot++) {
                po.series.push(makeSeries(po.round, slot, inConf[slot * 2].winner, inConf[slot * 2 + 1].winner, po.seedOf, start, conf));
              }
            }
          }
        }
      }
    }
    return played;
  }

  /* ---------- 조회 도우미 ---------- */
  function allGames(season) {
    const out = season.games.slice();
    if (season.playin) out.push(...season.playin.games);
    if (season.playoffs) season.playoffs.series.forEach((s) => out.push(...s.games));
    return out;
  }

  // 2.37: 정규시즌이 끝난 뒤 가장 최근에 열린 포스트시즌 날의 경기들 (단장실 '최근 경기')
  function postRecent(season) {
    if (season.phase === 'regular' || !season.playin) return null;
    const items = [];
    for (const g of season.playin.games) if (g.hs != null) items.push({ g, series: null });
    if (season.playoffs) for (const s of season.playoffs.series) for (const g of s.games) if (g.hs != null) items.push({ g, series: s });
    if (!items.length) return null;
    const d = Math.max(...items.map((it) => it.g.d));
    const mine = (it) => isMine(season, it.g) ? 0 : 1;
    return { d, items: items.filter((it) => it.g.d === d).sort((a, b) => mine(a) - mine(b)) };
  }

  function myGames(season) {
    return allGames(season).filter((g) => isMine(season, g)).sort((a, b) => a.d - b.d);
  }

  // 내 팀의 다음 경기 (아직 안 치른 것). 플레이오프는 다음 경기 날이 정해진 경우만.
  function nextMyGame(season) {
    const id = season.myTeam;
    if (season.phase === 'regular') return season.games.find((g) => g.hs == null && (g.h === id || g.a === id)) || null;
    if (season.phase === 'playin') return season.playin.games.find((g) => g.hs == null && (g.h === id || g.a === id)) || null;
    if (season.phase === 'playoffs') {
      const s = season.playoffs.series.find((x) => x.round === season.playoffs.round && !x.winner && (x.hi === id || x.lo === id));
      if (!s) return null;
      const k = s.games.length;
      const hiHome = [0, 1, 4, 6].includes(k);
      return { id: 'next', d: s.next, h: hiHome ? s.hi : s.lo, a: hiHome ? s.lo : s.hi, hs: null, as: null, series: s };
    }
    return null;
  }

  // 내 팀이 아직 시즌에 살아 있는가
  function myAlive(season) {
    const id = season.myTeam;
    if (season.phase === 'regular') return true;
    if (season.phase === 'done') return false;
    const conf = Object.keys(season.seeds).find((c) => season.seeds[c].includes(id)) || 'W';
    const seed = season.seeds[conf].indexOf(id) + 1;
    if (seed > 10) return false;
    const lost = (g) => g && g.hs != null && loserOf(g) === id;
    const [, g2, g3] = season.playin.games.filter((g) => g.conf === conf);
    if (lost(g2) || lost(g3)) return false;
    if (season.phase === 'playin') return true;
    const po = season.playoffs;
    if (!po.seedOf[id]) return false;
    return po.series.every((x) => !(x.hi === id || x.lo === id) || !x.winner || x.winner === id);
  }

  function perGame(arr) {
    const gp = arr[SI.gp] || 1;
    return {
      gp: arr[SI.gp], gs: arr[SI.gs],
      min: arr[SI.sec] / 60 / gp,
      pts: arr[SI.pts] / gp, reb: (arr[SI.oreb] + arr[SI.dreb]) / gp, ast: arr[SI.ast] / gp,
      stl: arr[SI.stl] / gp, blk: arr[SI.blk] / gp, tov: arr[SI.tov] / gp, tpm: arr[SI.tpm] / gp,
      fg: arr[SI.fga] ? arr[SI.fgm] / arr[SI.fga] : 0,
      tp: arr[SI.tpa] ? arr[SI.tpm] / arr[SI.tpa] : 0,
      ft: arr[SI.fta] ? arr[SI.ftm] / arr[SI.fta] : 0,
      pm: arr[SI.pm] / gp,
      // 2.00: 구역별 [성공, 시도] (시즌 합계), 어시스트 받은 성공 비율, 덩크
      zones: { rim: [arr[SI.rimM] || 0, arr[SI.rimA] || 0], paint: [arr[SI.pntM] || 0, arr[SI.pntA] || 0], mid: [arr[SI.midM] || 0, arr[SI.midA] || 0], c3: [arr[SI.c3M] || 0, arr[SI.c3A] || 0], a3: [arr[SI.a3M] || 0, arr[SI.a3A] || 0] },
      astdPct: arr[SI.fgm] ? (arr[SI.astd] || 0) / arr[SI.fgm] : 0,
      dnk: (arr[SI.dnk] || 0) / gp,
      // 2.54: 진짜 슈팅(TS%), 코트 위 레이팅 (100포제션당) — 예전 세이브 기록 줄엔 없을 수 있음
      ts: arr[SI.fga] + arr[SI.fta] ? arr[SI.pts] / (2 * (arr[SI.fga] + 0.44 * arr[SI.fta])) : 0,
      ortg: arr[SI.oPoss] ? (arr[SI.onPts] / arr[SI.oPoss]) * 100 : null,
      drtg: arr[SI.dPoss] ? (arr[SI.onOpp] / arr[SI.dPoss]) * 100 : null,
      net: arr[SI.oPoss] && arr[SI.dPoss] ? (arr[SI.onPts] / arr[SI.oPoss] - arr[SI.onOpp] / arr[SI.dPoss]) * 100 : null,
      poss: (arr[SI.oPoss] || 0) + (arr[SI.dPoss] || 0),
    };
  }

  // 2.54: 기록 탭 — 팀마다 치른 경기 (정규시즌 / 포스트시즌)
  function playedGames(season, playoffs) {
    return allGames(season).filter((g) => g.hs != null && (playoffs ? !g.id.startsWith('R') : g.id.startsWith('R')));
  }
  function playerStats(season, league, playoffs) {
    const bucket = (playoffs ? season.pstats : season.stats) || {};
    const teamGames = {};
    playedGames(season, playoffs).forEach((g) => { teamGames[g.h] = (teamGames[g.h] || 0) + 1; teamGames[g.a] = (teamGames[g.a] || 0) + 1; });
    const byId = new Map(league.players.map((p) => [p.id, p]));
    return Object.entries(bucket)
      .map(([id, arr]) => ({ p: byId.get(id), s: perGame(arr) }))
      .filter((x) => x.p)
      .map((x) => Object.assign(x, { qualified: x.p.teamId !== 'FA' && x.s.min >= 15 && x.s.gp >= Math.max(1, Math.floor((teamGames[x.p.teamId] || 0) * 0.5)) })); // 경기당 15분: 레이팅·슈팅이 몇 분짜리 표본에 휘둘리지 않게
  }
  function teamStats(season, league, playoffs) {
    const rec = {};
    league.teams.forEach((t) => { rec[t.id] = { gp: 0, w: 0, l: 0, pf: 0, pa: 0 }; });
    for (const g of playedGames(season, playoffs)) {
      for (const [me, my, op] of [[g.h, g.hs, g.as], [g.a, g.as, g.hs]]) {
        const r = rec[me]; if (!r) continue;
        r.gp++; r.pf += my; r.pa += op; if (my > op) r.w++; else r.l++;
      }
    }
    const tb = (playoffs ? season.ptstats : season.tstats) || {};
    return league.teams.map((team) => {
      const r = rec[team.id], t = tb[team.id];
      const row = { team, gp: r.gp, w: r.w, l: r.l, pts: r.gp ? r.pf / r.gp : 0, opp: r.gp ? r.pa / r.gp : 0, rgp: t ? t.gp : 0,
        ortg: null, drtg: null, net: null, pace: null, efg: null, tp: null, ts: null, reb: null, ast: null, tov: null, stl: null, blk: null };
      if (t && t.gp && t.poss && t.oppPoss) {
        row.ortg = (t.pts / t.poss) * 100; row.drtg = (t.opp / t.oppPoss) * 100; row.net = row.ortg - row.drtg;
        row.pace = (t.poss + t.oppPoss) / 2 / t.gp;
        row.efg = t.fga ? (t.fgm + 0.5 * t.tpm) / t.fga : 0;
        row.tp = t.tpa ? t.tpm / t.tpa : 0;
        row.ts = t.fga + t.fta ? t.pts / (2 * (t.fga + 0.44 * t.fta)) : 0;
        row.reb = (t.oreb + t.dreb) / t.gp; row.ast = t.ast / t.gp; row.tov = t.tov / t.gp; row.stl = t.stl / t.gp; row.blk = t.blk / t.gp;
      }
      return row;
    });
  }

  function leaders(season, league, key, n, playoffs) {
    const bucket = playoffs ? season.pstats : season.stats;
    const teamGames = {};
    allGames(season).filter((g) => g.hs != null && (playoffs ? !g.id.startsWith('R') : g.id.startsWith('R'))).forEach((g) => {
      teamGames[g.h] = (teamGames[g.h] || 0) + 1;
      teamGames[g.a] = (teamGames[g.a] || 0) + 1;
    });
    const byId = new Map(league.players.map((p) => [p.id, p]));
    return Object.entries(bucket)
      .map(([id, arr]) => ({ p: byId.get(id), s: perGame(arr), arr }))
      .filter((x) => x.p && x.p.teamId !== 'FA' && x.s.gp >= Math.max(1, Math.floor((teamGames[x.p.teamId] || 0) * 0.5)))
      .sort((a, b) => b.s[key] - a.s[key])
      .slice(0, n);
  }

  const Season = {
    STAT_KEYS, ROUND_NAME, roundName, migrate, seedIn, confName, FINAL_ROUND,
    newSeason, advanceDay, standings,
    dateLabel, monthOf, allGames, postRecent, myGames, nextMyGame, myAlive,
    expandBox, perGame, leaders, playerStats, teamStats, winnerOf, hashStr, jo,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Season;
  else root.Season = Season;
})(typeof globalThis !== 'undefined' ? globalThis : this);
