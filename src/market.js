/* =========================================================
   서부 리그 단장실 — 이적시장 (4단계)
   - 트레이드: 선수·지명권 가치 평가(팀 상황별), 연봉 매칭, 로스터 규칙, AI 단장의 수락/거절
   - 자유계약: 요구 조건, 계약 방식(캡 여유·MLE·최소 연봉), 선수의 결정
   - 방출, AI 팀의 빈자리 영입
   ========================================================= */
(function (root) {
  'use strict';
  const League = root.League || (typeof require === 'function' ? require('./league.js') : null);
  const Sim = root.Sim || (typeof require === 'function' ? require('./sim.js') : null);
  const Season = root.Season || (typeof require === 'function' ? require('./season.js') : null);
  const Finance = root.Finance || (typeof require === 'function' ? require('./finance.js') : null);
  const RealPicks = root.RealPicks || (typeof require === 'function' ? require('./realpicks.js') : null);
  const CAP = League.CAP;

  // 2026-27 예외 조항 금액 (NBA 발표)
  const EXC = { ntMle: 15.044, tpMle: 6.064 };
  const DEADLINE_DAY = 108; // 2월 5일
  const ROSTER_MAX = 15;
  const ROSTER_MIN = 13;
  const r1 = (v) => Math.round(v * 10) / 10;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const money = (m) => `$${m.toFixed(1)}M`;
  const jo = (w, a, b) => Season.jo(w, a, b);

  /* =========================================================
     리그 상태 준비 (지명권, 자유계약 선수, 팀별 상태)
     ========================================================= */
  function initWorld(league) {
    league.confs = league.confs || ['W'];
    const TEAMS = League.teamsFor(league.confs);
    const fresh = !(league.picks && league.picks.length);
    if (fresh && league.real && RealPicks) league.picks = buildRealPicks(league, RealPicks);
    ensurePicks(league);
    if (!league.players.some((p) => p.teamId === 'FA' || p.fa)) {
      league.players.push(...League.makeFreeAgents(league.seed, league.players, Math.round(TEAMS.length / 15)));
    }
    league.teamState = league.teamState || {};
    league.teamNames = league.teamNames || {};
    league.history = league.history || [];
    TEAMS.forEach((t) => { league.teamState[t.id] = league.teamState[t.id] || { dead: [], mleUsed: 0 }; });
    TEAMS.forEach((t) => { if (league.teamState[t.id].scout == null) league.teamState[t.id].scout = 2; });
    TEAMS.forEach((t) => { if (!league.teamState[t.id].staff) league.teamState[t.id].staff = League.defaultStaff(t); });
    League.ensureStaff(league); // 감독·코치 인물 (버전 38)
    if (!league.teams.length) League.refreshLeague(league);
    (root.GLeague || require('./gleague.js')).ensurePool(league); // G리그급 유망주 (1.43)
    League.refreshLeague(league);
    // 2.52: 새 리그는 실제 트레이드 반영으로 15명을 넘는 팀이 있을 수 있다 → 시즌 전 정리처럼 FA로 (잔여 연봉 없음)
    if (fresh) for (const t of league.teams) trimRoster(league, null, t.id);
    for (const p of league.players) if (!p.dev) League.assignDev(p);
    // 2.58: 팀 선수인데 등번호가 빈 경우(예전 투웨이·E10 계약) 채운다
    for (const t of league.teams) {
      const all = league.players.filter((x) => x.teamId === t.id); // 투웨이 포함
      for (const p of all) if (!Number.isInteger(p.number)) p.number = freeNumber({ players: all.filter((x) => x !== p && Number.isInteger(x.number)) });
    } // 2.57: 숨겨진 성장·노화 유형 (새 게임·예전 세이브 모두)
    return League.refreshLeague(league);
  }

  // 2.52: 정식 계약이 15명을 넘으면 가치가 가장 낮은 선수부터 정리 (keep: 남겨야 할 선수 — 방금 데려온 선수 등)
  // season이 있으면 시즌 중 방출(잔여 연봉 남음, 이적 기록), 없으면 새 리그 정리(그냥 FA)
  function trimRoster(league, season, teamId, keep = []) {
    const team = teamOf(league, teamId);
    const std = () => team.players.filter((p) => League.kindOf(p) === 'std');
    const extra = std().length - ROSTER_MAX;
    if (extra <= 0) return [];
    const mode = modeOf(team);
    const cut = std().filter((p) => !keep.includes(p)).sort((a, b) => playerValue(a, mode) - playerValue(b, mode)).slice(0, extra);
    for (const p of cut) {
      if (season) { waive(league, season, p); continue; }
      p.teamId = 'FA'; p.contract = null; p.bird = null;
      p.fa = { base: r1(Math.max(CAP.minSalary(p.yearsPro), League.marketValue(p.ca) * 0.7)), years: 1, since: 0 };
    }
    League.refreshLeague(league);
    return cut;
  }

  // 2.27: 미래 지명권 10년치 (1·2라운드). 드래프트가 끝나면 오프시즌에서 한 해씩 더해져 늘 10년치가 유지된다.
  // 예전 세이브(2년치)는 비어 있는 해만 채운다 — 이미 거래된 지명권의 주인은 그대로.
  const PICK_YEARS = 10;
  function ensurePicks(league) {
    league.picks = league.picks || [];
    const TEAMS = League.teamsFor(league.confs || ['W']);
    const years = league.picks.map((k) => k.year);
    const first = years.length ? Math.min(...years) : CAP.startYear + 1;
    const have = new Set(league.picks.map((k) => k.id));
    // 이미 다른 모양(순번 구간·여러 팀 묶음·몰수)으로 들어 있는 지명권은 다시 만들지 않는다
    const covered = new Set();
    for (const k of league.picks) for (const t of k.pool || [k.orig]) covered.add(`${k.year}-${k.round}-${t}`);
    for (let year = first; year < first + PICK_YEARS; year++) for (const round of [1, 2]) for (const t of TEAMS) {
      const id = `${year}-${round}-${t.id}`;
      if (!have.has(id) && !covered.has(id)) league.picks.push({ id, year, round, orig: t.id, owner: t.id });
    }
    league.picks.sort((a, b) => a.year - b.year || a.round - b.round);
    return league;
  }

  // 2.29: 실제 미래 지명권 현황(src/realpicks.js)으로 새 게임 지명권 만들기
  //  지명권 모양: { id, year, round, orig, owner }  + 선택
  //    range: [lo, hi]   — 그 라운드 안 순번(1~30)이 이 구간일 때만 이 주인 (2.28 prot N = [N+1, 30])
  //    pool: [팀…], rank — 여러 팀 지명권을 순번 순으로 줄 세워 rank번째(1 = 가장 앞)
  //    owner: null       — 몰수 (그 순번은 건너뜀)
  //    frozen: true      — 동결 (거래 불가)
  function buildRealPicks(league, data) {
    const TEAMS = League.teamsFor(league.confs || ['W']).map((t) => t.id);
    const out = [];
    for (const [key, rules] of Object.entries(data.years)) {
      const [year, round] = key.split('-').map(Number);
      const off = round === 2 ? 30 : 0;
      const base = new Map(TEAMS.map((t) => [t, [{ id: `${year}-${round}-${t}`, year, round, orig: t, owner: t }]]));
      const groups = [];
      for (const r of rules) {
        if (r.startsWith('G:')) {
          const [mem, own] = r.slice(2).split('>').map((x) => x.split(','));
          mem.forEach((t) => base.delete(t));
          const gid = `${year}-${round}-${mem.join('+')}`;
          own.forEach((o, i) => groups.push({ id: `${gid}#${i + 1}`, year, round, orig: mem[0], pool: mem.slice(), rank: i + 1, owner: o }));
        } else if (r.endsWith('!')) {
          base.get(r.slice(0, -1))[0].frozen = true;
        } else if (r.includes(':')) {
          const [t, spec] = r.split(':');
          base.set(t, spec.split(',').map((seg) => {
            const [rg, o] = seg.split('>');
            const [lo, hi] = rg.split('-').map((x) => +x - off);
            return { id: `${year}-${round}-${t}@${lo}-${hi}`, year, round, orig: t, owner: o, range: [lo, hi] };
          }));
        } else {
          const [t, o] = r.split('>');
          base.get(t)[0].owner = o === '-' ? null : o;
          if (o === '-') base.get(t)[0].forfeit = true;
        }
      }
      for (const arr of base.values()) out.push(...arr);
      out.push(...groups);
    }
    return out.sort((a, b) => a.year - b.year || a.round - b.round);
  }

  const rangeOf = (k) => (k.range ? k.range : k.prot ? [k.prot + 1, 99] : null);
  // 드래프트 때 실제 주인: 라운드 순서(orig 배열)를 받아 [{orig, owner, pick}] (owner null = 몰수)
  function resolveOwners(league, draftYear, round, order) {
    const ks = league.picks.filter((x) => x.year === draftYear && x.round === round);
    return order.map((orig, i) => {
      const slot = i + 1;
      const g = ks.find((k) => k.pool && k.pool.includes(orig));
      if (g) {
        const mem = g.pool.filter((t) => order.includes(t)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
        const rank = mem.indexOf(orig) + 1;
        const k = ks.find((x) => x.pool && x.pool.join('+') === g.pool.join('+') && (x.rank || x.pool.length) === rank);
        if (k) return { orig, owner: k.owner, pick: k };
        // 그 순위의 묶음 지명권이 없으면(예전 세이브에 일부만 넣은 경우) 원래 지명권대로
      }
      const mine = ks.filter((k) => k.orig === orig && !k.pool);
      const k = mine.find((x) => { const r = rangeOf(x); return !r || (slot >= r[0] && slot <= r[1]); });
      return k ? { orig, owner: k.owner, pick: k } : { orig, owner: orig, pick: null };
    });
  }

  /* 2.31: 실제 트레이드를 진행 중인 세이브에도 반영
     - 새 게임은 realdata.js·realpicks.js에 이미 들어 있음 → 선수가 이미 옮겨져 있으면 '끝난 것'으로 표시만
     - 선수 모두가 아직 원래 팀에 있을 때만 옮긴다 (게임 안에서 이미 다른 곳으로 갔으면 건너뜀)
     - 2.53: 내 팀이 끼어도 적용한다 (사용자 요청). 내 팀이 15명을 넘으면 자동 방출 없이 안내
     - 지명권: 아직 원래 팀 것(넘기지 않은 것)만 바꾼다 */
  const REAL_MOVES = [
    {
      id: '2026-12-11 BKN-NOH', date: '2026-12-11', season: 2026, teams: ['BKN', 'NOH'],
      players: [['Trey Murphy III', 'NOH', 'BKN'], ['Jordan Poole', 'NOH', 'BKN'], ['Michael Porter Jr.', 'BKN', 'NOH'], ['Terance Mann', 'BKN', 'NOH']],
      picks: [
        { year: 2027, round: 1, orig: 'NYB', range: [17, 30], to: 'NOH' },
        { year: 2029, round: 1, pool: ['DAL', 'HOU', 'PHX'], rank: 3, to: 'NOH' },
        { year: 2027, round: 2, orig: 'LAO', to: 'NOH' },
        { year: 2028, round: 2, orig: 'BKN', to: 'NOH' },
      ],
    },
    {
      // 2.52 — Nuggets 공식 발표(2026-12-16). 두 지명권은 덴버가 갖고 있던 것(from)
      id: '2026-12-16 DEN-LAG', date: '2026-12-16', season: 2026, teams: ['DEN', 'LAG'],
      players: [['Rui Hachimura', 'LAG', 'DEN'], ['Derrick Jones Jr.', 'LAG', 'DEN'], ['Kris Dunn', 'LAG', 'DEN'], ['Aaron Gordon', 'DEN', 'LAG'], ['Zeke Nnaji', 'DEN', 'LAG']],
      picks: [
        { year: 2031, round: 1, orig: 'CLE', from: 'DEN', to: 'LAG' },
        { year: 2032, round: 2, orig: 'SAC', from: 'DEN', to: 'LAG' },
      ],
    },
  ];
  /* 2.51: 실제 지명권 징계를 진행 중인 세이브에도 (한 번만). 새 게임은 realpicks.js에 이미 들어 있음 */
  const PICK_FIXES = [
    { id: '2026-09-02 LAC 2032-1', year: 2032, round: 1, orig: 'LAG',
      why: '클리퍼스 징계(2026-09-02 NBA 발표, 카와이 레너드 샐러리캡 우회): 2029~2033 1라운드 5장 몰수' },
  ];
  function applyPickFixes(league, season, userTeam, fixes = PICK_FIXES) {
    if (!league.real) return [];
    league.pickFixesDone = league.pickFixesDone || [];
    const notes = [];
    for (const fx of fixes) {
      if (league.pickFixesDone.includes(fx.id)) continue;
      league.pickFixesDone.push(fx.id);
      const k = league.picks.find((x) => x.id === `${fx.year}-${fx.round}-${fx.orig}`);
      if (!k || k.forfeit) continue; // 이미 반영됐거나 지난 드래프트
      const team = teamOf(league, fx.orig);
      if (k.owner !== fx.orig) {
        notes.push(`${fx.why} — ${fx.year} ${team.name} 1라운드는 이 게임에서 이미 ${teamOf(league, k.owner).name}에 넘긴 지명권이라 그대로 뒀어요.`);
        continue;
      }
      k.owner = null; k.forfeit = true;
      const text = `지명권 몰수 반영: ${fx.year} ${team.name} 1라운드 — ${fx.why}`;
      if (season && season.moves) addMove(season, text, 'trade');
      notes.push(text);
    }
    return notes;
  }
  function applyRealMoves(league, season, userTeam, moves = REAL_MOVES) {
    if (!league.real) return [];
    league.realMovesDone = league.realMovesDone || [];
    const notes = [];
    // 2.53: 2.52까지는 내 팀이 낀 트레이드를 건너뛰고 '끝남'으로 표시했다 → 선수가 모두 아직 원래 팀이면 다시 시도
    for (const mv of moves) {
      if (!league.realMovesDone.includes(mv.id) || !season || season.year !== mv.season || !mv.teams.includes(userTeam)) continue;
      const still = mv.players.every(([name, from]) => { const p = league.players.find((x) => x.name === name); return p && p.teamId === from; });
      if (still) league.realMovesDone = league.realMovesDone.filter((id) => id !== mv.id);
    }
    for (const mv of moves) {
      if (league.realMovesDone.includes(mv.id)) continue;
      const ps = mv.players.map(([name, from, to]) => ({ p: league.players.find((x) => x.name === name), from, to }));
      if (ps.every((x) => x.p && x.p.teamId === x.to)) { league.realMovesDone.push(mv.id); continue; } // 새 게임: 이미 반영됨
      if (!season || season.year !== mv.season) { league.realMovesDone.push(mv.id); continue; } // 다른 시즌이면 늦었음
      const teamName = (id) => teamOf(league, id).name;
      const what = `${mv.teams.map(teamName).join(' ↔ ')} (${mv.date})`;
      if (!ps.every((x) => x.p && x.p.teamId === x.from)) { notes.push(`실제 트레이드 ${what}는 선수가 이미 다른 팀으로 옮겨서 적용하지 않았어요.`); league.realMovesDone.push(mv.id); continue; }
      for (const x of ps) { x.p.teamId = x.to; markAcquired(x.p, season); }
      League.refreshLeague(league);
      // 2.52: 15명 넘으면 정리 (방금 온 선수는 남김). 2.53: 내 팀은 자동 방출하지 않고 내가 고르게 안내
      for (const t of mv.teams) if (t !== userTeam) trimRoster(league, season, t, ps.map((x) => x.p));
      const gotPicks = [];
      for (const d of mv.picks) {
        if (d.pool) {
          const plain = d.pool.map((t) => league.picks.find((k) => k.id === `${d.year}-${d.round}-${t}`));
          const id = `${d.year}-${d.round}-${d.pool.join('+')}#${d.rank}`;
          if (plain.every((k) => k && k.owner === k.orig) && !league.picks.some((k) => k.id === id)) {
            const k = { id, year: d.year, round: d.round, orig: d.pool[0], pool: d.pool.slice(), rank: d.rank, owner: d.to };
            league.picks.push(k); gotPicks.push(k);
          }
          continue;
        }
        const k = league.picks.find((x) => x.id === `${d.year}-${d.round}-${d.orig}`);
        // 지금 주인이 보내는 팀일 때만 (기본은 원래 팀, from이 있으면 그 팀 — 2.52)
        if (!k || k.owner !== (d.from || k.orig) || k.pool || k.range) continue;
        if (d.range) {
          // 한 장을 순번 구간 두 장으로: 나머지 구간은 원래 팀
          const lo = d.range[0], hi = d.range[1];
          const keep = lo > 1 ? [1, lo - 1] : [hi + 1, 30];
          league.picks.splice(league.picks.indexOf(k), 1,
            { id: `${k.id}@${keep[0]}-${keep[1]}`, year: k.year, round: k.round, orig: k.orig, owner: k.orig, range: keep },
            { id: `${k.id}@${lo}-${hi}`, year: k.year, round: k.round, orig: k.orig, owner: d.to, range: [lo, hi] });
          gotPicks.push(league.picks.find((x) => x.id === `${k.id}@${lo}-${hi}`));
        } else { k.owner = d.to; gotPicks.push(k); }
      }
      league.picks.sort((a, b) => a.year - b.year || a.round - b.round);
      League.refreshLeague(league);
      for (const x of ps) {
        const t = teamOf(league, x.p.teamId);
        if (t.players.some((y) => y !== x.p && y.number === x.p.number)) x.p.number = freeNumber({ players: t.players.filter((y) => y !== x.p) });
      }
      const side = (to) => ps.filter((x) => x.to === to).map((x) => x.p.name).concat(gotPicks.filter((k) => k.owner === to).map((k) => pickShort(league, k)));
      const text = `실제 트레이드 반영 (${mv.date}): ${mv.teams.map((t) => `${teamName(t)} 영입 ${side(t).join(', ') || '없음'}`).join(' / ')}`;
      addMove(season, text, 'trade');
      notes.push(text);
      if (mv.teams.includes(userTeam)) {
        const over = teamOf(league, userTeam).players.filter((p) => League.kindOf(p) === 'std').length - ROSTER_MAX;
        if (over > 0) notes.push(`이 트레이드로 내 팀 정식 계약 선수가 ${ROSTER_MAX + over}명이 됐어요. 다음 경기 전에 ${over}명을 방출하거나 트레이드해 주세요.`);
      }
      league.realMovesDone.push(mv.id);
      aiDaily(league, season, userTeam); // 로스터 인원 맞추기
    }
    return notes;
  }

  // 트레이드에 쓸 수 있는 지명권 (동결·몰수 제외)
  const tradablePicks = (league, teamId) => league.picks.filter((k) => k.owner === teamId && !k.frozen);

  function worldOf(league) {
    return { real: !!league.real, confs: league.confs || ['W'], players: league.players, picks: league.picks, teamState: league.teamState, teamNames: league.teamNames || {}, history: league.history || [], coachPool: league.coachPool || [], staffSeq: league.staffSeq || 0, bargainFixV: league.bargainFixV || 0, glPoolV: league.glPoolV || 0,
      realMovesDone: league.realMovesDone || [], pickFixesDone: league.pickFixesDone || [] }; // 2.51: 실제 반영 기록도 저장 (안내 반복 방지)
  }

  function loadWorld(seed, world) {
    const league = { seed, real: !!world.real, season: CAP.season, confs: world.confs || ['W'], teams: [], players: world.players, picks: world.picks, teamState: world.teamState, teamNames: world.teamNames || {}, history: world.history || [], coachPool: world.coachPool || [], staffSeq: world.staffSeq || 0, bargainFixV: world.bargainFixV || 0, glPoolV: world.glPoolV || 0,
      realMovesDone: world.realMovesDone || [], pickFixesDone: world.pickFixesDone || [] };
    return initWorld(league);
  }

  const teamOf = (league, id) => league.teams.find((t) => t.id === id);
  const playerOf = (league, id) => league.players.find((p) => p.id === id);
  const pickOf = (league, id) => league.picks.find((k) => k.id === id);

  /* 2.58: 등번호 — 정규시즌이 끝난 뒤부터 다음 개막 전까지 내가 바꿀 수 있다 */
  function numberWindow(season) {
    if (!season) return false;
    if (season.off) return true;
    if (season.pre && !season.pre.done) return true; // 프리시즌(서머리그·캠프)
    return season.phase !== 'regular';
  }
  function setNumber(league, season, p, n, swap) {
    if (!numberWindow(season)) return { ok: false, reason: '등번호는 오프시즌에만 바꿀 수 있어요.' };
    if (!Number.isInteger(n) || n < 0 || n > 99) return { ok: false, reason: '0부터 99까지 정수로 적어 주세요.' };
    if (!teamOf(league, p.teamId)) return { ok: false, reason: '팀 소속 선수만 바꿀 수 있어요.' };
    const other = league.players.find((x) => x !== p && x.teamId === p.teamId && x.number === n); // 투웨이 포함
    if (other && !swap) return { ok: false, clash: other };
    if (other) other.number = p.number;
    p.number = n;
    return { ok: true };
  }
  function freeNumber(team, wanted) {
    const used = new Set(team.players.map((p) => p.number));
    if (wanted != null && !used.has(wanted)) return wanted;
    for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 55, 77, 88, 99]) {
      if (!used.has(n)) return n;
    }
    return 98;
  }

  // 2.42: 이적 기록 거르기 (전체 · 방출 · 트레이드 · 계약). kind가 없는 예전 기록은 문장 앞부분으로
  const MOVE_KINDS = ['trade', 'waive', 'sign'];
  function moveKind(m) {
    if (m && MOVE_KINDS.includes(m.kind)) return m.kind;
    const t = String((m && m.text) || '');
    if (/^트레이드/.test(t)) return 'trade';
    if (/^방출/.test(t)) return 'waive';
    return 'sign';
  }
  function filterMoves(moves, kind) {
    return !kind || kind === 'all' ? (moves || []).slice() : (moves || []).filter((m) => moveKind(m) === kind);
  }
  function addMove(season, text, kind) {
    if (!season) return;
    season.moves = season.moves || [];
    season.moves.unshift({ day: season.day, text, kind });
    season.news.unshift({ day: season.day, text, kind: 'move' });
    if (season.news.length > 60) season.news.length = 60;
  }

  /* =========================================================
     가치 평가 — 팀 상황(우승 도전 / 플레이오프 경쟁 / 리빌딩)에 따라 다르다
     ========================================================= */
  const MODE_LABEL = {
    contend: '즉시 전력을 원해요',
    middle: '전력과 미래를 고루 봐요',
    rebuild: '젊은 선수와 지명권을 원해요',
  };
  const modeOf = (team) => (team.status === '우승 도전' ? 'contend' : team.status === '리빌딩' ? 'rebuild' : 'middle');

  function playerValue(p, mode) {
    const now = Math.pow(Math.max(0, p.ca - 42), 1.9) / 10;
    const fut = Math.pow(Math.max(0, p.pa - 42), 1.9) / 10;
    const youth = p.age <= 21 ? 1 : p.age <= 23 ? 0.8 : p.age <= 25 ? 0.5 : p.age <= 27 ? 0.25 : 0;
    const W = { contend: [1.0, 0.3], middle: [0.85, 0.55], rebuild: [0.65, 1.0] }[mode];
    let v = W[0] * now + W[1] * fut * youth;
    if (mode === 'rebuild' && p.age >= 30) v *= 0.7;
    if (mode === 'contend' && p.age <= 22 && p.ca < 60) v *= 0.8;
    // 계약: 몸값보다 싸게 받으면 플러스, 비싸게 받으면 마이너스
    const surplus = (League.marketValue(p.ca) - p.contract.salary) * Math.min(p.contract.years, 4);
    v += surplus * (mode === 'rebuild' ? 0.5 : mode === 'middle' ? 0.35 : 0.2);
    return v;
  }

  // 1 = 가장 앞 순번(가장 약한 팀) ~ 15 = 가장 뒤 순번.
  // 2.27: 팀 수와 상관없이 1~15로 맞춤 (예전 식은 15팀 기준이라 30팀이면 강팀 지명권이 0 이하 순번 → 너무 비싸게 매겨졌음)
  const slotCache = new WeakMap();
  function projectedSlot(league, season, teamId) {
    const played = season ? season.games.filter((g) => g.hs != null).length : 0;
    const key = `${season ? season.year : 0}:${season ? season.day : 0}:${played}:${league.teams.map((t) => t.rank).join(',')}`;
    let c = season ? slotCache.get(season) : null;
    if (!c || c.key !== key) {
      const order = played >= 60
        ? Season.standings(season, league).map((r) => r.id)
        : league.teams.slice().sort((a, b) => a.rank - b.rank).map((t) => t.id);
      c = { key, order };
      if (season) slotCache.set(season, c);
    }
    const n = c.order.length, idx = c.order.indexOf(teamId);
    return n <= 1 || idx < 0 ? 8 : 15 - (idx * 14) / (n - 1);
  }

  // 지명권의 예상 순번(1~15 눈금). 여러 팀 중 가장 늦은 순번이면 그중 가장 큰 값.
  function pickSlot(league, season, pick) {
    if (!pick.pool) return projectedSlot(league, season, pick.orig);
    const sl = pick.pool.map((t) => projectedSlot(league, season, t)).sort((a, b) => a - b);
    return sl[Math.min(sl.length, pick.rank || sl.length) - 1];
  }
  // 라운드 순번(1~30)을 1~15 눈금으로
  const toScale = (league, x) => 1 + ((Math.min(x, league.teams.length) - 1) * 14) / Math.max(1, league.teams.length - 1);
  const MODE_PICK = { contend: 0.7, middle: 1.0, rebuild: 1.3 };
  function pickValue(pick, mode, league, season) {
    if (pick.round === 2) return 3 * MODE_PICK[mode];
    const slot = pickSlot(league, season, pick);
    let v = 6 + (15 - slot) * (39 / 14); // 1순위 예상 45 ~ 15순위 예상 6
    const nextDraft = (season ? season.year : CAP.startYear) + 1;
    const ahead = Math.max(0, pick.year - nextDraft);
    if (ahead > 0) {
      // 2.27: 먼 미래일수록 지금 전력과 상관이 없어지고(평균 22에 가까워짐) 조금씩 덜 쳐준다 (10년치)
      const b = Math.min(0.85, 0.45 + 0.08 * (ahead - 1));
      v = ((1 - b) * v + b * 22) * 0.9 * Math.pow(0.97, ahead - 1);
    }
    const rg = rangeOf(pick);
    if (rg) {
      // 순번 구간 지명권: 예상 순번이 구간 안이면 거의 제값, 아니면 받을 가능성만큼. 먼 미래는 구간 넓이 비율 쪽으로.
      const n = league.teams.length, lo = toScale(league, rg[0]), hi = toScale(league, rg[1]);
      const inside = slot >= lo - 0.01 && slot <= hi + 0.01;
      const share = (Math.min(rg[1], n) - rg[0] + 1) / n;
      const p = ahead === 0 ? (inside ? 0.92 : 0.12) : ahead === 1 ? (inside ? 0.6 : 0.15) + 0.3 * share : share;
      const at = Math.max(lo, Math.min(hi, slot)); // 구간 안 순번으로 값 매김
      let w = 6 + (15 - at) * (39 / 14);
      if (ahead > 0) { const b = Math.min(0.85, 0.45 + 0.08 * (ahead - 1)); w = ((1 - b) * w + b * 22) * 0.9 * Math.pow(0.97, ahead - 1); }
      v = w * Math.min(1, p);
    }
    return v * MODE_PICK[mode];
  }

  function pickLabel(pick, league, season) {
    const slot = pickSlot(league, season, pick);
    const nextDraft = (season ? season.year : CAP.startYear) + 1;
    const band = pick.round === 2 ? '' : pick.year - nextDraft >= 2 ? ' · 먼 미래' : slot <= 5 ? ' · 예상 상위 순번' : slot <= 10 ? ' · 예상 중간 순번' : ' · 예상 하위 순번';
    return { title: `${pick.year} ${pick.round}라운드 지명권`, sub: `${pickFrom(league, pick)}${condText(league, pick)}${band}`, short: pickShort(league, pick) };
  }
  // ' · 16순위까지 보호' / ' · 16순위 이내일 때만' / ' · 동결(거래 불가)'
  function condText(league, pick) {
    const rg = rangeOf(pick); const off = pick.round === 2 ? 30 : 0; const n = league.teams.length;
    let t = '';
    if (rg) {
      const lo = rg[0] + off, hi = Math.min(rg[1], n) + off;
      t = rg[0] === 1 ? ` · ${hi}순위 이내일 때만` : rg[1] >= n ? (pick.owner !== pick.orig ? ` · ${lo - 1}순위까지 보호` : ` · ${lo}순위 이후일 때만`) : ` · ${lo}~${hi}순위일 때만`;
    }
    if (pick.frozen) t += ' · 동결(거래 불가)';
    return t;
  }
  function rankWord(pick) {
    const n = pick.pool.length, r = pick.rank || n;
    if (n === 2) return r === 1 ? '더 앞 순번' : '더 늦은 순번';
    return r === 1 ? '가장 앞 순번' : r === n ? '가장 늦은 순번' : `${r}번째 순번`;
  }
  // '뉴욕 닉스 원래 지명권' / '피닉스·휴스턴·댈러스 중 가장 늦은 순번'
  function pickFrom(league, pick) {
    if (pick.pool) return `${pick.pool.map((id) => teamOf(league, id).city).join('·')} 중 ${rankWord(pick)}`;
    const t = teamOf(league, pick.orig);
    return `${t.city} ${t.name} 원래 지명권`;
  }
  // 트레이드 요약·기록용 짧은 이름: '2027 1라운드 (닉스, 16순위 보호)'
  function pickShort(league, pick) {
    const who = pick.pool ? pick.pool.map((id) => teamOf(league, id).name).join('·') + ' 중 ' + rankWord(pick) : teamOf(league, pick.orig).name;
    return `${pick.year} ${pick.round}라운드 (${who}${condText(league, pick).replace(' · ', ', ')})`;
  }

  /* =========================================================
     트레이드
     ========================================================= */
  function tradeOpen(season) {
    if (!season) return { open: false, reason: '시즌이 시작되면 트레이드할 수 있어요.' };
    if (season.off) {
      if (season.off.step === 'fa' || season.off.step === 'ready') return { open: true, daysLeft: null, offseason: true };
      return { open: false, reason: '오프시즌 트레이드는 FA 시장이 열리면 다시 할 수 있어요.' };
    }
    if (season.phase !== 'regular') return { open: false, reason: '정규시즌이 끝나 트레이드가 닫혔어요. 오프시즌(6단계)에 다시 열려요.' };
    if (season.day > DEADLINE_DAY) return { open: false, reason: '트레이드 마감(2월 5일)이 지났어요. 오프시즌(6단계)에 다시 열려요.' };
    return { open: true, daysLeft: DEADLINE_DAY - season.day };
  }

  // 받을 수 있는 최대 연봉 (2023 단체협약을 단순화)
  const TPE_MAX = 13.2;
  function salaryCheck(team, outSal, inSal) {
    const after = r1(team.payroll - outSal + inSal);
    if (inSal <= outSal + 0.001 || after <= CAP.cap) return { ok: true, after, max: null };
    // 2.60: 트레이드 예외(TPE)를 단순화 — 아무것도 보내지 않고 받기만 할 때, 논택스 MLE 크기까지·1차 에이프런 아래면 흡수 가능
    if (outSal < 0.001 && inSal <= TPE_MAX + 0.001 && after <= CAP.apron1) return { ok: true, after, max: null, tpe: true };
    let max;
    if (after > CAP.apron1) max = outSal;
    else if (outSal <= 7.5) max = outSal * 2 + 0.25;
    else if (outSal <= 29) max = outSal + 7.5;
    else max = outSal * 1.25 + 0.25;
    return { ok: inSal <= max + 0.001, after, max: r1(max) };
  }

  /* 2.60: 돈 계산 — 사치세 $1M ≈ 가치 0.45, 에이프런 한 칸 위/아래 ±5.
     세금 내는 팀은 연봉을 덜면 이득, 사치세 아래 팀은 세금 구간으로 넘어가면 손해 */
  const TAX_W = 0.45, APRON_W = 5;
  function moneyValue(team, outSal, inSal) {
    const before = team.payroll, after = r1(before - outSal + inSal);
    if (Math.abs(after - before) < 0.01) return 0;
    const tax = (x) => (Finance && Finance.luxuryTax ? Finance.luxuryTax(x).tax : 0);
    const step = (x) => (x > CAP.apron2 ? 2 : x > CAP.apron1 ? 1 : 0);
    return (tax(before) - tax(after)) * TAX_W + (step(before) - step(after)) * APRON_W;
  }

  function evaluate(league, season, mineId, otherId, give, get) {
    const me = teamOf(league, mineId), ot = teamOf(league, otherId);
    const gp = give.players.map((id) => playerOf(league, id));
    const gk = give.picks.map((id) => pickOf(league, id));
    const tp = get.players.map((id) => playerOf(league, id));
    const tk = get.picks.map((id) => pickOf(league, id));
    const issues = [];
    const open = tradeOpen(season);
    if (!open.open) issues.push(open.reason);
    // 2.60: 연봉 정리(한쪽만 주는 거래)도 가능 — 둘 다 비었을 때만 막는다
    if (!gp.length && !gk.length && !tp.length && !tk.length) issues.push('주고받을 선수나 지명권을 고르세요.');
    gp.filter(tradeLocked).forEach((p) => issues.push(`${p.name}: 트레이드 거부권이 있어 보낼 수 없어요 (본인이 트레이드를 요구했을 때만 가능).`));

    const outMe = r1(sum(gp, (p) => p.contract.salary));
    const inMe = r1(sum(tp, (p) => p.contract.salary));
    const sMe = salaryCheck(me, outMe, inMe);
    const sOt = salaryCheck(ot, inMe, outMe);
    if (!sMe.ok) issues.push(`${me.name}: 받는 연봉이 너무 많아요. 이 조건이면 최대 ${money(sMe.max)}까지 받을 수 있어요.`);
    if (!sOt.ok) issues.push(`${ot.name}: 받는 연봉이 너무 많아요. 상대는 최대 ${money(sOt.max)}까지 받을 수 있어요.`);
    // 구단주 연봉 한도 (5단계)
    const limMe = Finance && season && season.fin ? Finance.limitCheck(season, me, sMe.after) : { ok: true };
    const limOt = Finance && season && season.fin ? Finance.limitCheck(season, ot, sOt.after) : { ok: true };
    if (!limMe.ok) issues.push(`${me.name}: ${limMe.text}`);
    if (!limOt.ok) issues.push(`${ot.name}: 상대 구단주가 연봉 증가를 허락하지 않아요. ${limOt.text}`);
    const rosterMe = me.players.length - gp.length + tp.length;
    const rosterOt = ot.players.length - tp.length + gp.length;
    if (rosterMe > ROSTER_MAX) issues.push(`트레이드 후 ${me.name} 로스터가 ${rosterMe}명이 돼요. 먼저 선수를 방출하거나 받는 선수를 줄이세요 (최대 ${ROSTER_MAX}명).`);
    if (rosterMe < ROSTER_MIN) issues.push(`트레이드 후 ${me.name} 로스터가 ${rosterMe}명이 돼요. 최소 ${ROSTER_MIN}명이 필요해요.`);
    if (rosterOt < ROSTER_MIN - 1) issues.push(`${ot.name} 로스터가 ${rosterOt}명으로 너무 줄어요.`);

    // 상대 단장의 계산
    const mode = modeOf(ot);
    // 상대 로스터가 15명을 넘으면 가치가 가장 낮은 선수를 방출한다 (그 선수의 연봉은 남는다)
    const aiWaive = rosterOt > ROSTER_MAX
      ? ot.players.filter((p) => !tp.includes(p)).sort((a, b) => playerValue(a, mode) - playerValue(b, mode)).slice(0, rosterOt - ROSTER_MAX)
      : [];
    const waiveCost = sum(aiWaive, (p) => Math.max(0, playerValue(p, mode)) + p.contract.salary * 0.3);
    const moneyV = moneyValue(ot, inMe, outMe); // 2.60 사치세·에이프런 (방출 선수 연봉은 잔여 연봉으로 그대로 남음)
    const valueIn = sum(gp, (p) => playerValue(p, mode)) + sum(gk, (k) => pickValue(k, mode, league, season)) - waiveCost + moneyV;
    const valueOut = sum(tp, (p) => playerValue(p, mode)) + sum(tk, (k) => pickValue(k, mode, league, season));
    const best = ot.players.slice().sort((a, b) => b.ca - a.ca)[0];
    const takesBest = tp.includes(best);
    const margin = takesBest ? 1.25 : 1.06;
    const clutter = Math.max(0, gp.length - tp.length - 1) * 4; // 한꺼번에 많이 받으면 로스터 정리 부담
    const got = valueIn - clutter;
    const need = valueOut > 0 ? valueOut * margin + 1 : valueOut + 1;
    const pct = need <= 0 ? (got >= need ? 100 : 0) : clamp((got / need) * 100, 0, 150);

    let verdict, text;
    if (pct >= 100) { verdict = 'accept'; text = '좋아요. 그 조건이면 거래하죠.'; }
    else if (pct >= 85) { verdict = 'close'; text = '거의 다 왔어요. 조금만 더 얹어 주세요.'; }
    else if (pct >= 60) {
      verdict = 'far';
      text = takesBest ? '우리 팀의 핵심 선수예요. 훨씬 큰 대가가 필요해요.'
        : mode === 'rebuild' ? '우리는 젊은 선수나 지명권이 더 필요해요.'
          : mode === 'contend' ? '우리에겐 당장 뛸 수 있는 선수가 더 필요해요.'
            : '아직 가치 차이가 커요.';
    } else {
      verdict = 'no';
      text = takesBest ? '그 선수는 쉽게 내줄 수 없어요.' : '이 제안은 받을 수 없어요.';
    }
    return { legal: issues.length === 0, issues, verdict, text, pct, mode, outMe, inMe, sMe, sOt, limMe, limOt, rosterMe, rosterOt, valueIn: got, need, takesBest, aiWaive, money: moneyV };
  }

  // "무엇을 원하나요?" — 상대 기준으로 내 쪽 자산을 채우고, 연봉이 안 맞으면 상대 선수를 연봉 맞추기용으로 받아 온다
  // opts.protect: 내 쪽에서 절대 내주지 않을 선수 id (AI 제안용), 최근 영입 선수는 자동으로 제외
  function suggest(league, season, mineId, otherId, give, get, opts) {
    opts = opts || {};
    const me = teamOf(league, mineId), ot = teamOf(league, otherId);
    const mode = modeOf(ot);
    const usable = (p) => !(opts.protect && opts.protect.includes(p.id)) && !(opts.avoidRecent && recent(p, season));
    const cur = { players: give.players.slice(), picks: give.picks.slice() };
    const want = { players: get.players.slice(), picks: get.picks.slice() };
    const assetVal = (a) => (a.kind === 'p' ? playerValue(a.p, mode) : pickValue(a.k, mode, league, season));
    // costMode가 있으면(AI가 거래를 꾸밀 때) 내주는 쪽이 느끼는 아까움
    const cost = (a) => (opts.costMode ? Math.max(0.5, a.kind === 'p' ? playerValue(a.p, opts.costMode) : pickValue(a.k, opts.costMode, league, season)) : assetVal(a));
    // 성립한 뒤에는 빼도 되는 자산을 덜어 낸다 (가치가 큰 것, AI라면 아까운 것부터)
    const prune = (g, w, ev) => {
      const added = g.players.filter((id) => !give.players.includes(id)).map((id) => ({ kind: 'p', id, p: playerOf(league, id) }))
        .concat(g.picks.filter((id) => !give.picks.includes(id)).map((id) => ({ kind: 'k', id, k: pickOf(league, id) })))
        .map((x) => Object.assign(x, { v: cost(x) })).sort((x, y) => y.v - x.v);
      for (const x of added) {
        const trial = { players: g.players.filter((id) => !(x.kind === 'p' && id === x.id)), picks: g.picks.filter((id) => !(x.kind === 'k' && id === x.id)) };
        const e = evaluate(league, season, mineId, otherId, trial, w);
        if (e.pct >= 100 && e.legal) { g = trial; ev = e; }
      }
      return { give: g, get: w, ev };
    };
    for (let step = 0; step < 8; step++) {
      const ev = evaluate(league, season, mineId, otherId, cur, want);
      if (ev.pct >= 100 && ev.legal) return prune(cur, want, ev);
      let addMine = null, addTheirs = null;
      if (ev.pct < 100) {
        // 가치가 부족하다 → 상대가 원하는 자산을 더한다. 연봉이 맞춰지는 쪽을 우선
        const pool = me.players.filter((p) => !cur.players.includes(p.id) && usable(p)).map((p) => ({ kind: 'p', id: p.id, p }))
          .concat(tradablePicks(league, mineId).filter((k) => !cur.picks.includes(k.id)).map((k) => ({ kind: 'k', id: k.id, k })))
          .map((a) => Object.assign(a, { v: assetVal(a) }));
        const gap = ev.need - ev.valueIn;
        const salaryFits = (a) => {
          const out = ev.outMe + (a.kind === 'p' ? a.p.contract.salary : 0);
          return salaryCheck(me, out, ev.inMe).ok && salaryCheck(ot, ev.inMe, out).ok;
        };
        if (opts.costMode) {
          // AI가 직접 거래를 꾸밀 때: 상대에겐 가치가 크고 자기에겐 덜 아까운 자산부터 (유망주·지명권 등)
          addMine = pool.filter((a) => a.v > 0)
            .map((a) => Object.assign(a, { score: (Math.min(a.v, gap) / cost(a)) * (salaryFits(a) ? 1.15 : 1) }))
            .sort((a, b) => b.score - a.score)[0];
        } else {
          const enough = pool.filter((a) => a.v >= gap).sort((a, b) => (salaryFits(b) - salaryFits(a)) || a.v - b.v);
          addMine = enough[0] || pool.filter((a) => a.v > 0).sort((a, b) => b.v - a.v)[0];
        }
      } else if (!ev.sOt.ok || !ev.limOt.ok) {
        // 상대가 받는 연봉이 너무 많다 → 상대의 연봉 큰 선수(상대가 덜 아끼는 선수)를 함께 받는다
        const gap = !ev.sOt.ok ? ev.outMe - ev.sOt.max : ev.sOt.after - ev.limOt.limit;
        const pool = ot.players.filter((p) => !want.players.includes(p.id) && !(opts.avoidRecent && recent(p, season)));
        addTheirs = pool.filter((p) => p.contract.salary >= gap * 0.5)
          .sort((a, b) => playerValue(a, mode) / a.contract.salary - playerValue(b, mode) / b.contract.salary)[0]
          || pool.sort((a, b) => b.contract.salary - a.contract.salary)[0];
      } else if (!ev.sMe.ok || !ev.limMe.ok || ev.rosterMe > ROSTER_MAX) {
        // 내가 받는 연봉이나 인원이 너무 많다 → 상대가 덜 아끼는 내 선수를 더 보낸다
        const pool = me.players.filter((p) => !cur.players.includes(p.id) && usable(p))
          .map((p) => ({ kind: 'p', id: p.id, p, v: playerValue(p, mode) }));
        if (opts.costMode) {
          // 연봉을 맞춰 줄 수 있는 선수 중 가장 덜 아까운 선수, 없으면 연봉 대비 덜 아까운 선수
          pool.forEach((a) => { a.c = cost(a); a.fits = salaryCheck(me, ev.outMe + a.p.contract.salary, ev.inMe).ok && salaryCheck(ot, ev.inMe, ev.outMe + a.p.contract.salary).ok; });
          const fit = pool.filter((a) => a.fits).sort((a, b) => a.c - b.c)[0];
          addMine = ev.sMe.ok ? pool.sort((a, b) => a.c - b.c)[0] : (fit || pool.sort((a, b) => a.c / a.p.contract.salary - b.c / b.p.contract.salary)[0]);
        } else {
          addMine = pool.sort((a, b) => (ev.sMe.ok ? a.v - b.v : b.p.contract.salary - a.p.contract.salary + (b.v - a.v) * 0.2))[0];
        }
      } else {
        return null; // 로스터 하한 등 자동으로 풀 수 없는 문제
      }
      if (addTheirs) want.players.push(addTheirs.id);
      else if (addMine) { if (addMine.kind === 'p') cur.players.push(addMine.id); else cur.picks.push(addMine.id); }
      else return null;
    }
    const ev = evaluate(league, season, mineId, otherId, cur, want);
    return ev.pct >= 100 && ev.legal ? { give: cur, get: want, ev } : null;
  }

  /* =========================================================
     삼각 트레이드: 내 팀 + 상대 두 팀. moves = [{kind:'p'|'k', id, from, to}]
     - 팀마다 최소 하나는 보내고 하나는 받아야 한다
     - 연봉 맞추기·구단주 한도·로스터는 팀마다 따로 확인
     - 두 AI 단장이 각자 자기 기준(팀 상황)으로 이득이어야 성립
     ========================================================= */
  function evaluate3(league, season, mineId, ids, moves) {
    const teams = [mineId].concat(ids).map((id) => teamOf(league, id));
    const issues = [];
    const open = tradeOpen(season);
    if (!open.open) issues.push(open.reason);
    const asset = (m) => (m.kind === 'p' ? playerOf(league, m.id) : pickOf(league, m.id));
    moves.filter((m) => m.kind === 'p' && m.from === mineId).map(asset).filter(tradeLocked)
      .forEach((p) => issues.push(`${p.name}: 트레이드 거부권이 있어 보낼 수 없어요 (본인이 트레이드를 요구했을 때만 가능).`));
    const per = teams.map((t) => {
      const outM = moves.filter((m) => m.from === t.id), inM = moves.filter((m) => m.to === t.id);
      const outP = outM.filter((m) => m.kind === 'p').map(asset), inP = inM.filter((m) => m.kind === 'p').map(asset);
      const outSal = r1(sum(outP, (p) => p.contract.salary)), inSal = r1(sum(inP, (p) => p.contract.salary));
      const sc = salaryCheck(t, outSal, inSal);
      const lim = Finance && season && season.fin ? Finance.limitCheck(season, t, sc.after) : { ok: true };
      const roster = t.players.length - outP.length + inP.length;
      return { team: t, outM, inM, outP, inP, outSal, inSal, sc, lim, roster };
    });
    per.forEach((x, i) => {
      const t = x.team, mine = i === 0;
      if (!x.outM.length) issues.push(`${t.name}: 보내는 선수나 지명권이 없어요. 세 팀 모두 하나 이상 보내야 해요.`);
      if (!x.inM.length) issues.push(`${t.name}: 받는 선수나 지명권이 없어요. 세 팀 모두 하나 이상 받아야 해요.`);
      if (!x.sc.ok) issues.push(`${t.name}: 받는 연봉이 너무 많아요. 이 조건이면 최대 ${money(x.sc.max)}까지 받을 수 있어요.`);
      if (!x.lim.ok) issues.push(`${t.name}: ${mine ? '' : '구단주가 연봉 증가를 허락하지 않아요. '}${x.lim.text}`);
      if (mine && x.roster > ROSTER_MAX) issues.push(`트레이드 후 ${t.name} 로스터가 ${x.roster}명이 돼요. 먼저 선수를 방출하거나 받는 선수를 줄이세요 (최대 ${ROSTER_MAX}명).`);
      if (mine && x.roster < ROSTER_MIN) issues.push(`트레이드 후 ${t.name} 로스터가 ${x.roster}명이 돼요. 최소 ${ROSTER_MIN}명이 필요해요.`);
      if (!mine && x.roster < ROSTER_MIN - 1) issues.push(`${t.name} 로스터가 ${x.roster}명으로 너무 줄어요.`);
    });
    // 두 AI 단장의 계산 (1:1 트레이드와 같은 기준)
    const ai = per.slice(1).map((x) => {
      const t = x.team, mode = modeOf(t);
      const aiWaive = x.roster > ROSTER_MAX
        ? t.players.filter((p) => !x.outP.includes(p)).sort((a, b) => playerValue(a, mode) - playerValue(b, mode)).slice(0, x.roster - ROSTER_MAX)
        : [];
      const val = (m) => (m.kind === 'p' ? playerValue(asset(m), mode) : pickValue(asset(m), mode, league, season));
      const waiveCost = sum(aiWaive, (p) => Math.max(0, playerValue(p, mode)) + p.contract.salary * 0.3);
      const valueIn = sum(x.inM, val) - waiveCost;
      const valueOut = sum(x.outM, val);
      const best = t.players.slice().sort((a, b) => b.ca - a.ca)[0];
      const takesBest = x.outP.includes(best);
      const margin = (takesBest ? 1.25 : 1.06) + 0.03; // 세 팀 거래는 조금 더 따진다
      const clutter = Math.max(0, x.inP.length - x.outP.length - 1) * 4;
      const got = valueIn - clutter;
      const need = valueOut > 0 ? valueOut * margin + 1 : valueOut + 1;
      const pct = need <= 0 ? (got >= need ? 100 : 0) : clamp((got / need) * 100, 0, 150);
      let verdict, text;
      if (pct >= 100) { verdict = 'accept'; text = '좋아요. 우리 몫은 이 정도면 충분해요.'; }
      else if (pct >= 85) { verdict = 'close'; text = '거의 다 왔어요. 우리 쪽에 조금만 더 얹어 주세요.'; }
      else if (pct >= 60) {
        verdict = 'far';
        text = takesBest ? '우리 핵심 선수가 빠지는데 받는 게 너무 적어요.'
          : mode === 'rebuild' ? '우리는 젊은 선수나 지명권이 더 필요해요.'
            : mode === 'contend' ? '우리에겐 당장 뛸 수 있는 선수가 더 필요해요.' : '아직 우리 쪽 손해가 커요.';
      } else { verdict = 'no'; text = takesBest ? '그 선수는 쉽게 내줄 수 없어요.' : '이 조건으로는 받을 수 없어요.'; }
      return { team: t, mode, pct, verdict, text, aiWaive, takesBest };
    });
    const allAccept = ai.every((a) => a.verdict === 'accept');
    return { legal: issues.length === 0, issues, per, ai, allAccept, pct: Math.min(...ai.map((a) => a.pct)) };
  }

  function executeTrade3(league, season, mineId, ids, moves) {
    const ev = evaluate3(league, season, mineId, ids, moves);
    const teams = [mineId].concat(ids).map((id) => teamOf(league, id));
    const label = (m) => (m.kind === 'p' ? playerOf(league, m.id).name : (() => { const k = pickOf(league, m.id); return pickShort(league, k); })());
    const text = `삼각 트레이드: ${teams.map((t) => t.name).join(' · ')} — ${teams.map((t) => `${t.name} 영입 ${moves.filter((m) => m.to === t.id).map(label).join(', ')}`).join(' / ')}`;
    const moved = [];
    for (const m of moves) {
      if (m.kind === 'p') { const p = playerOf(league, m.id); p.teamId = m.to; markAcquired(p, season); moved.push(p); }
      else pickOf(league, m.id).owner = m.to;
    }
    League.refreshLeague(league);
    for (const p of moved) {
      const t = teamOf(league, p.teamId);
      if (t.players.some((x) => x !== p && x.number === p.number)) p.number = freeNumber({ players: t.players.filter((x) => x !== p) });
    }
    addMove(season, text, 'trade');
    ev.ai.forEach((a) => a.aiWaive.forEach((p) => waive(league, season, p)));
    aiDaily(league, season, mineId);
    return text;
  }

  // userTeam: 사용자의 팀 (AI끼리 거래할 때 사용자 로스터를 건드리지 않게)
  function executeTrade(league, season, mineId, otherId, give, get, userTeam, tag) {
    const me = teamOf(league, mineId), ot = teamOf(league, otherId);
    const gp = give.players.map((id) => playerOf(league, id));
    const tp = get.players.map((id) => playerOf(league, id));
    const describe = (players, picks) => players.map((p) => p.name)
      .concat(picks.map((id) => { const k = pickOf(league, id); return pickShort(league, k); })).join(', ') || '없음';
    const text = `트레이드${tag ? ` (${tag})` : ''}: ${me.name} ↔ ${ot.name} · ${me.name} 영입 ${describe(tp, get.picks)} / 보냄 ${describe(gp, give.picks)}`;
    const ev = evaluate(league, season, mineId, otherId, give, get);
    gp.forEach((p) => { p.teamId = otherId; markAcquired(p, season); });
    tp.forEach((p) => { p.teamId = mineId; markAcquired(p, season); });
    give.picks.forEach((id) => { pickOf(league, id).owner = otherId; });
    get.picks.forEach((id) => { pickOf(league, id).owner = mineId; });
    League.refreshLeague(league);
    // 등번호가 겹치면 바꿔 준다
    for (const p of gp.concat(tp)) {
      const t = teamOf(league, p.teamId);
      const clash = t.players.some((x) => x !== p && x.number === p.number);
      if (clash) p.number = freeNumber({ players: t.players.filter((x) => x !== p) });
    }
    addMove(season, text, 'trade');
    ev.aiWaive.forEach((p) => waive(league, season, p));
    aiDaily(league, season, userTeam || mineId); // 상대 로스터가 줄었으면 빈자리를 채운다
    return text;
  }

  /* =========================================================
     AI끼리의 트레이드 · AI가 보내는 제안 (7단계)
     ========================================================= */
  function markAcquired(p, season) {
    p.gl = false; delete p.glTeam; delete p.e10bonus; // 팀을 옮기면 NBA 로스터로 (G리그 배정·산하 권리 끝)
    delete p.unhappy; // 2.50: 팀을 옮기면 출전 약속·불만은 끝 (거부권은 계약에 남는다)
    if (p.contract) delete p.contract.promise;
    if (!season) return;
    p.acqY = season.year;
    p.acqD = season.off ? 999 : season.day;
    // 2.00 적응력: 새 팀에서 적응하는 경기 수 (경기에 뛸 때마다 1씩 준다)
    const g = Math.max(0, 22 - ((p.persona && p.persona.adapt) || 10));
    p.adapt = { games: g, total: g };
  }
  // 최근 20일 안에 데려온 선수는 다시 트레이드하지 않는다
  function recent(p, season) {
    if (!season || p.acqY !== season.year) return false;
    if (p.acqD === 999) return !!season.off;
    return !season.off && season.day - (p.acqD || 0) < 20;
  }
  const coreIds = (team, n) => team.players.slice().sort((a, b) => b.ca - a.ca).slice(0, n).map((p) => p.id);

  // 이 거래로 팀이 얻는 가치 (그 팀의 상황 기준)
  function gainFor(league, season, teamId, give, get) {
    const mode = modeOf(teamOf(league, teamId));
    const val = (sel) => sum(sel.players.map((id) => playerOf(league, id)), (p) => playerValue(p, mode))
      + sum(sel.picks.map((id) => pickOf(league, id)), (k) => pickValue(k, mode, league, season));
    return val(get) - val(give);
  }

  function rngFor(season, tag) {
    const key = `${tag}:${season.seed}:${season.year}:${season.salt || 0}:${season.day}:${season.off ? season.off.faDay : '-'}`;
    return League.makeRng(Season.hashStr(key));
  }

  // 구매 팀(buyer)이 판매 팀(seller)의 선수 한 명을 데려오는 거래를 찾는다.
  // 연봉이 맞는 1~2명 조합을 시험하고, 모자라면 지명권을 얹는다. 두 팀 모두 이득일 때만 성립.
  function findDeal(league, season, buyerId, sellerId, targets, sellerStrict, sellerBlocked) {
    const buyer = teamOf(league, buyerId), seller = teamOf(league, sellerId);
    const bMode = modeOf(buyer), sMode = modeOf(seller);
    const core = coreIds(buyer, 3);
    const avail = buyer.players.filter((p) => !core.includes(p.id) && !recent(p, season));
    // 가치 대비 연봉이 큰 선수 8명 + (2.27) 연봉이 꽉 찬 팀과도 맞출 수 있게 덜 아끼는 저연봉 선수 4명
    const outs = avail.slice().sort((a, b) => playerValue(a, bMode) / Math.max(1, a.contract.salary) - playerValue(b, bMode) / Math.max(1, b.contract.salary)).slice(0, 8);
    avail.filter((p) => !outs.includes(p)).sort((a, b) => playerValue(a, bMode) - playerValue(b, bMode)).slice(0, 4).forEach((p) => outs.push(p));
    const combos = outs.map((p) => [p]);
    for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) combos.push([outs[i], outs[j]]);
    // 2.27: 큰 연봉 선수를 원할 때는 세 명 조합까지 (연봉이 꽉 찬 팀끼리도 맞출 수 있게)
    for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) for (let k = j + 1; k < outs.length; k++) combos.push([outs[i], outs[j], outs[k]]);
    const picks = tradablePicks(league, buyerId)
      .map((k) => ({ k, eff: pickValue(k, sMode, league, season) / Math.max(0.5, pickValue(k, bMode, league, season)) }))
      .sort((a, b) => b.eff - a.eff).map((x) => x.k);
    let best = null;
    for (const t of targets) {
      if (sellerBlocked && sellerBlocked.has(t.id)) continue;
      const get = { players: [t.id], picks: [] };
      for (const combo of combos) {
        const give = { players: combo.map((p) => p.id), picks: [] };
        let ev = evaluate(league, season, buyerId, sellerId, give, get);
        if (!ev.sMe.ok || !ev.sOt.ok || !ev.limMe.ok || !ev.limOt.ok || ev.rosterMe > ROSTER_MAX || ev.rosterMe < ROSTER_MIN) continue;
        if (sellerStrict && (ev.rosterOt > ROSTER_MAX || ev.rosterOt < ROSTER_MIN)) continue; // 사용자 로스터는 자동 방출하지 않는다
        for (let i = 0; ev.pct < 100 && i < Math.min(2, picks.length); i++) {
          give.picks.push(picks[i].id);
          ev = evaluate(league, season, buyerId, sellerId, give, get);
        }
        if (ev.pct < 100 || !ev.legal) continue;
        const g = gainFor(league, season, buyerId, give, get);
        if (g >= 1 && (!best || g > best.g)) best = { give, get, g, ev, target: t };
      }
    }
    return best;
  }

  /* ---------- 2.60: 연봉 정리(샐러리 덤프) ----------
     사치세·1차·2차 에이프런 팀이 가치에 비해 비싼 선수를 캡 아래·캡 초과 팀에 넘긴다.
     받는 팀이 수락할 때까지 지명권(2라운드 → 먼 1라운드)이나 유망주를 얹고, 보내는 팀은 아끼는 세금보다 많이 얹지 않는다. */
  const DUMP_W = { tax: 1, apron1: 1.6, apron2: 2.2 };
  const zoneOf = (team) => League.payrollZone(team.payroll).key;
  function dumpers(league, userTeam) {
    return league.teams.filter((t) => t.id !== userTeam && DUMP_W[zoneOf(t)]);
  }
  // 정리 대상: 핵심 3명·최근 영입·거부권 제외, 연봉 $5M 이상, 연봉 대비 가치가 낮은 순
  function dumpCandidates(league, season, team) {
    const mode = modeOf(team), core = coreIds(team, 3);
    return team.players.filter((p) => !core.includes(p.id) && !recent(p, season) && !tradeLocked(p) && p.contract.salary >= 5)
      .sort((a, b) => playerValue(a, mode) / a.contract.salary - playerValue(b, mode) / b.contract.salary).slice(0, 3);
  }
  // 얹어 줄 것: 보내는 팀이 덜 아끼는 순 (2라운드 → 먼 미래 1라운드 → 유망주)
  function sweeteners(league, season, team, exclude) {
    const mode = modeOf(team), core = coreIds(team, 3);
    const picks = tradablePicks(league, team.id).map((k) => ({ kind: 'k', id: k.id, v: pickValue(k, mode, league, season) }));
    const young = team.players.filter((p) => !exclude.includes(p.id) && !core.includes(p.id) && p.age <= 23 && !recent(p, season) && !tradeLocked(p) && p.contract.salary <= 6)
      .map((p) => ({ kind: 'p', id: p.id, v: playerValue(p, mode) + 2 }));
    return picks.concat(young).sort((a, b) => a.v - b.v).slice(0, 6);
  }
  // 보내는 팀(from)이 받는 팀(to)에 cand를 넘기는 거래를 꾸민다. accept(give) = 받는 쪽이 수락하는지
  function buildDump(league, season, from, cand, accept) {
    const fMode = modeOf(from);
    const sw = sweeteners(league, season, from, [cand.id]);
    const give = { players: [cand.id], picks: [] };
    for (let i = 0; i <= Math.min(3, sw.length); i++) {
      if (i > 0) { const x = sw[i - 1]; (x.kind === 'k' ? give.picks : give.players).push(x.id); }
      const outSal = sum(give.players.map((id) => playerOf(league, id)), (p) => p.contract.salary);
      const cost = sum(give.players.map((id) => playerOf(league, id)), (p) => playerValue(p, fMode)) + sum(give.picks.map((id) => pickOf(league, id)), (k) => pickValue(k, fMode, league, season));
      if (cost > moneyValue(from, outSal, 0)) return null; // 아끼는 세금보다 비싸면 그만
      if (accept(give)) return { players: give.players.slice(), picks: give.picks.slice() };
    }
    return null;
  }
  function aiDumpAttempt(league, season, userTeam, rng) {
    const pool = dumpers(league, userTeam);
    // 에이프런이 높을수록 먼저 나선다 (가중치 무작위 순서로 세 팀까지)
    const order = pool.map((t) => ({ t, k: Math.pow(rng.next(), 1 / DUMP_W[zoneOf(t)]) })).sort((a, b) => b.k - a.k).slice(0, 3).map((x) => x.t);
    for (const from of order) {
    for (const cand of dumpCandidates(league, season, from)) {
      // 받는 팀: 사용자·세금 팀 제외, 받고 나서도 사치세 아래
      const tos = league.teams.filter((t) => t.id !== userTeam && t.id !== from.id && !DUMP_W[zoneOf(t)] && t.payroll + cand.contract.salary <= CAP.tax)
        .map((t) => ({ t, r: rng.next() })).sort((a, b) => a.r - b.r).map((x) => x.t).slice(0, 8);
      for (const to of tos) {
        const give = buildDump(league, season, from, cand, (g) => {
          const ev = evaluate(league, season, from.id, to.id, g, { players: [], picks: [] });
          return ev.legal && ev.verdict === 'accept' && teamOf(league, to.id).payroll + ev.outMe <= CAP.tax + 0.001; // 15명을 넘으면 받는 팀이 가장 덜 아끼는 선수를 방출 (evaluate가 비용으로 셈)
        });
        if (!give) continue;
        executeTrade(league, season, from.id, to.id, give, { players: [], picks: [] }, userTeam, '연봉 정리');
        return { from: from.id, to: to.id, give };
      }
    }
    }
    return null;
  }
  // 사용자 팀에 보내는 연봉 정리 제안 — 받고 나서도 사치세 아래일 때만. 사용자에게도 이득(가치 +2 이상)이어야 보낸다
  function makeDumpOffer(league, season, userTeam, rng) {
    if (!tradeOpen(season).open) return null;
    season.offers = season.offers || [];
    const open = season.offers.filter((o) => o.status === 'open');
    if (open.length >= 2) return null;
    const me = teamOf(league, userTeam), myMode = modeOf(me);
    const pool = dumpers(league, userTeam).filter((t) => !open.some((o) => o.from === t.id));
    if (!pool.length) return null;
    const from = rng.pick(pool);
    for (const cand of dumpCandidates(league, season, from)) {
      if (me.payroll + cand.contract.salary > CAP.tax) continue;
      const give = buildDump(league, season, from, cand, (g) => {
        const ev = evaluate(league, season, userTeam, from.id, { players: [], picks: [] }, g); // 보내는 팀(AI)의 판단
        if (!ev.legal || ev.verdict !== 'accept' || ev.rosterMe > ROSTER_MAX) return false;
        const forMe = sum(g.players.map((id) => playerOf(league, id)), (p) => playerValue(p, myMode)) + sum(g.picks.map((id) => pickOf(league, id)), (k) => pickValue(k, myMode, league, season)) + moneyValue(me, 0, ev.inMe);
        return forMe >= 2;
      });
      if (!give) continue;
      const offer = {
        id: `O${season.year}-${season.off ? 'off' + season.off.faDay : season.day}-${from.id}-d`,
        from: from.id, target: cand.id, kind: 'dump',
        give, get: { players: [], picks: [] },
        day: season.day, expires: season.off ? null : season.day + 3, expFa: season.off ? season.off.faDay + 2 : null,
        status: 'open',
      };
      season.offers.unshift(offer);
      if (season.offers.length > 12) season.offers.length = 12;
      season.news.unshift({ day: Math.max(0, season.day - 1), text: `연봉 정리 제안 도착: ${from.city} ${from.name}, ${cand.name}을(를) 넘기고 싶어해요`, kind: 'offer' });
      return offer;
    }
    return null;
  }

  // 우승을 노리는 팀이 리빌딩·중위권 팀의 선수를 사 온다
  function aiTradeAttempt(league, season, userTeam, rng) {
    const teams = league.teams.filter((t) => t.id !== userTeam);
    const buyers = teams.filter((t) => modeOf(t) !== 'rebuild');
    if (!buyers.length) return null;
    const buyer = rng.pick(buyers);
    const sellers = teams.filter((t) => t.id !== buyer.id && modeOf(t) !== 'contend');
    if (!sellers.length) return null;
    const seller = rng.pick(sellers);
    const bMode = modeOf(buyer), sMode = modeOf(seller);
    const eighth = buyer.players.slice().sort((a, b) => b.ca - a.ca)[7];
    const bar = Math.max(56, eighth ? eighth.ca + 1 : 0);
    const targets = seller.players.filter((p) => p.ca >= bar && p.age >= 23 && !recent(p, season))
      .map((p) => ({ p, v: playerValue(p, bMode) - playerValue(p, sMode) }))
      .sort((a, b) => b.v - a.v).slice(0, 4).map((x) => x.p);
    if (!targets.length) return null;
    const d = findDeal(league, season, buyer.id, seller.id, targets);
    if (!d) return null;
    return executeTrade(league, season, buyer.id, seller.id, d.give, d.get, userTeam);
  }

  /* ---------- 2.27: 트레이드 블록 · 트레이드 불가 ---------- */
  // teamState[팀].block = 매물로 내놓은 선수, .untouch = 트레이드 불가(AI가 요구하지 않음). 다른 팀으로 간 선수는 자동으로 빠짐
  function tradeStatusOf(league, teamId) {
    const ts = league.teamState[teamId] || (league.teamState[teamId] = { dead: [], mleUsed: 0 });
    const mine = (id) => { const p = playerOf(league, id); return p && p.teamId === teamId; };
    ts.block = (ts.block || []).filter(mine);
    ts.untouch = (ts.untouch || []).filter(mine);
    return { block: ts.block.slice(), untouch: ts.untouch.slice() };
  }
  function setTradeStatus(league, teamId, playerId, status) {
    tradeStatusOf(league, teamId);
    const ts = league.teamState[teamId];
    ts.block = ts.block.filter((id) => id !== playerId);
    ts.untouch = ts.untouch.filter((id) => id !== playerId);
    if (status === 'block') ts.block.push(playerId);
    else if (status === 'untouch') ts.untouch.push(playerId);
  }

  /* ---------- 2.27: 원하는 패키지로 역제안 받기 ----------
     내가 내놓은 선수(ids)에 대해 다른 팀들이 "이 정도 주겠다"는 거래를 만든다.
     kind: now(즉시 전력) · young(유망주) · picks(지명권) · dump(연봉 정리) · any(가장 좋은 조건)
     상대 단장이 실제로 수락하는(evaluate: accept + 규정 통과) 조합 중 나에게 가장 좋은 것을 팀마다 하나. 같은 날엔 같은 답. */
  const SHOP_KINDS = ['any', 'now', 'young', 'picks', 'dump'];
  const subsets = (arr, k) => (k === 0 ? [[]] : arr.flatMap((x, i) => subsets(arr.slice(i + 1), k - 1).map((r) => [x].concat(r))));
  function shopOffers(league, season, userTeam, ids, kind, max) {
    max = max || 6;
    if (!ids || !ids.length || !tradeOpen(season).open) return [];
    const me = teamOf(league, userTeam);
    const mine = ids.map((id) => playerOf(league, id));
    if (!mine.every((p) => p && p.teamId === userTeam)) return [];
    if (mine.some(tradeLocked)) return []; // 2.50 트레이드 거부권
    const myMode = modeOf(me);
    const give = { players: ids.slice(), picks: [] };
    const outSal = r1(sum(mine, (p) => p.contract.salary));
    const giveMine = sum(mine, (p) => playerValue(p, myMode));
    const lim = (team, after) => (Finance && season && season.fin ? Finance.limitCheck(season, team, after).ok : true);
    const res = [];
    for (const T of league.teams) {
      if (T.id === userTeam) continue;
      const tMode = modeOf(T);
      const wantVal = sum(mine, (p) => playerValue(p, tMode)); // 상대가 보는 내 선수 가치
      if (wantVal <= 2) continue; // 관심 없음
      const core = coreIds(T, 2);
      const asset = (kindA, x) => {
        const a = kindA === 'p' ? { kind: 'p', id: x.id, p: x, sal: x.contract.salary } : { kind: 'k', id: x.id, k: x, sal: 0 };
        a.tv = kindA === 'p' ? playerValue(x, tMode) : pickValue(x, tMode, league, season);
        a.mv = kindA === 'p' ? playerValue(x, myMode) : pickValue(x, myMode, league, season);
        return a;
      };
      const tps = T.players.filter((p) => !core.includes(p.id) && !recent(p, season)).map((p) => asset('p', p));
      const tks = tradablePicks(league, T.id).map((k) => asset('k', k));
      // 후보 선수 12명: 원하는 종류에 맞는 선수 먼저, 나머지는 상대가 덜 아끼는(가치 대비 연봉 큰) 선수로 연봉 맞추기
      const rank = { now: (a, b) => b.p.ca - a.p.ca, young: (a, b) => (b.p.age <= 24) - (a.p.age <= 24) || b.p.pa - a.p.pa,
        dump: (a, b) => a.p.contract.years - b.p.contract.years || a.sal - b.sal, picks: (a, b) => a.tv / Math.max(1, a.sal) - b.tv / Math.max(1, b.sal),
        any: (a, b) => b.mv - a.mv }[kind] || ((a, b) => b.mv - a.mv);
      const lead = tps.slice().sort(rank).slice(0, 7);
      const fill = tps.filter((a) => !lead.includes(a)).sort((a, b) => a.tv / Math.max(1, a.sal) - b.tv / Math.max(1, b.sal)).slice(0, 12 - lead.length);
      const ps = lead.concat(fill);
      const ks = tks.sort((a, b) => b.mv / Math.max(0.5, a.tv) - a.mv / Math.max(0.5, b.tv)).slice(0, kind === 'picks' ? 8 : 4);
      const pSets = [0, 1, 2, 3].flatMap((k) => subsets(ps, k));
      const kSets = [0, 1, 2].flatMap((k) => subsets(ks, k));
      let best = null;
      for (const pp of pSets) {
        const inSal = sum(pp, (a) => a.sal);
        if (kind === 'dump' && inSal >= outSal) continue;
        if (kind === 'young' && !pp.some((a) => a.p.age <= 24)) continue;
        if (kind === 'now' && !pp.length) continue;
        // 빠른 연봉 확인 (지명권은 연봉이 없어서 선수 조합만 보면 됨)
        const sMe = salaryCheck(me, outSal, inSal), sT = salaryCheck(T, inSal, outSal);
        if (!sMe.ok || !sT.ok || !lim(me, sMe.after) || !lim(T, sT.after)) continue;
        const pOut = sum(pp, (a) => a.tv);
        for (const kk of kSets) {
          if (!pp.length && !kk.length) continue;
          if (kind === 'picks' && !kk.length) continue;
          const out = pOut + sum(kk, (a) => a.tv);
          if (out > 0 && out * 1.06 + 1 > wantVal + 0.001) continue; // 상대가 손해 → 계산할 필요 없음
          const gain = sum(pp, (a) => a.mv) + sum(kk, (a) => a.mv) - giveMine;
          const score = kind === 'dump' ? (outSal - inSal) * 3 + gain : gain;
          if (best && score <= best.score + 1e-9) continue;
          const get = { players: pp.map((a) => a.id), picks: kk.map((a) => a.id) };
          const ev = evaluate(league, season, userTeam, T.id, give, get);
          if (!ev.legal || ev.verdict !== 'accept') continue;
          best = { score, get };
        }
      }
      if (best) res.push({ id: `S-${season.year}-${season.day}-${T.id}`, from: T.id, kind, give: best.get, get: { players: ids.slice(), picks: [] }, score: Math.round(best.score * 10) / 10 });
    }
    return res.sort((a, b) => b.score - a.score || (a.from < b.from ? -1 : 1)).slice(0, max);
  }

  // 사용자에게 보내는 제안: 상대 단장이 내 선수 한 명을 원하고, 내 팀 기준으로도 받아들일 만한 조합을 만든다
  function makeOffer(league, season, userTeam, rng) {
    season.offers = season.offers || [];
    const open = season.offers.filter((o) => o.status === 'open');
    if (open.length >= 2) return null;
    const me = teamOf(league, userTeam);
    const ais = league.teams.filter((t) => t.id !== userTeam && !open.some((o) => o.from === t.id));
    if (!ais.length) return null;
    let ai = rng.pick(ais);
    const aMode = modeOf(ai), myMode = modeOf(me);
    const myBest = coreIds(me, 1);
    // 2.27: 트레이드 불가 선수는 절대 요구하지 않고, 트레이드 블록 선수에게 먼저 관심을 보인다
    const st = tradeStatusOf(league, userTeam);
    const blocked = new Set(st.untouch.concat(me.players.filter(tradeLocked).map((p) => p.id))); // 2.50: 거부권 선수도 요구하지 않음
    const wants = me.players.filter((p) => !blocked.has(p.id) && !recent(p, season) && playerValue(p, aMode) > 6 && (!myBest.includes(p.id) || rng.next() < 0.25))
      .map((p) => ({ p, v: playerValue(p, aMode) - playerValue(p, myMode) * 0.6 }))
      .sort((a, b) => b.v - a.v).slice(0, 4).map((x) => x.p);
    let d = null;
    // 블록 선수: 다섯 팀까지 차례로 관심을 확인 (그 선수가 필요하고 연봉이 맞는 팀이 제안)
    if (st.block.length && rng.next() < 0.85) {
      const order = [ai].concat(ais.filter((t) => t !== ai).map((t) => ({ t, r: rng.next() })).sort((a, b) => a.r - b.r).map((x) => x.t)).slice(0, 5);
      for (const cand of order) {
        const cm = modeOf(cand);
        const onBlock = me.players.filter((p) => st.block.includes(p.id) && !recent(p, season) && playerValue(p, cm) > 2);
        if (!onBlock.length) continue;
        d = findDeal(league, season, cand.id, userTeam, onBlock, true, blocked);
        if (d) { ai = cand; break; }
      }
    }
    if (!d && wants.length) d = findDeal(league, season, ai.id, userTeam, wants, true, blocked);
    if (!d) return null;
    // 사용자가 수락했을 때 그대로 성립해야 한다 (내 쪽 로스터·연봉 규칙, 상대 수락)
    const check = evaluate(league, season, userTeam, ai.id, d.get, d.give);
    if (!check.legal || check.verdict !== 'accept') return null;
    const target = d.target;
    const offer = {
      id: `O${season.year}-${season.off ? 'off' + season.off.faDay : season.day}-${ai.id}`,
      from: ai.id, target: target.id,
      give: d.give,   // 상대가 주는 것 (내가 받음)
      get: d.get,     // 상대가 원하는 것 (내가 줌)
      day: season.day, expires: season.off ? null : season.day + 3, expFa: season.off ? season.off.faDay + 2 : null,
      status: 'open',
    };
    season.offers.unshift(offer);
    if (season.offers.length > 12) season.offers.length = 12;
    season.news.unshift({ day: Math.max(0, season.day - 1), text: `트레이드 제안 도착: ${ai.city} ${ai.name}, ${target.name}에 관심`, kind: 'offer' });
    return offer;
  }

  function offerStillValid(league, season, o, userTeam) {
    const mineOk = o.get.players.every((id) => (playerOf(league, id) || {}).teamId === userTeam) && o.get.picks.every((id) => (pickOf(league, id) || {}).owner === userTeam);
    const theirsOk = o.give.players.every((id) => (playerOf(league, id) || {}).teamId === o.from) && o.give.picks.every((id) => (pickOf(league, id) || {}).owner === o.from);
    return mineOk && theirsOk;
  }

  function expireOffers(league, season, userTeam) {
    for (const o of season.offers || []) {
      if (o.status !== 'open') continue;
      const timeUp = season.off ? (season.off.faDay > o.expFa) : (season.day > o.expires);
      if (timeUp || !tradeOpen(season).open || !offerStillValid(league, season, o, userTeam)) o.status = 'expired';
    }
  }

  function acceptOffer(league, season, offerId, userTeam) {
    const o = (season.offers || []).find((x) => x.id === offerId);
    if (!o || o.status !== 'open') return { ok: false, text: '이미 끝난 제안이에요.' };
    if (!offerStillValid(league, season, o, userTeam)) { o.status = 'expired'; return { ok: false, text: '그사이 선수 구성이 바뀌어 제안이 사라졌어요.' }; }
    const ev = evaluate(league, season, userTeam, o.from, o.get, o.give);
    if (!ev.legal) return { ok: false, text: ev.issues[0] };
    if (ev.verdict !== 'accept') { o.status = 'expired'; return { ok: false, text: '상대가 마음을 바꿨어요.' }; }
    const text = executeTrade(league, season, userTeam, o.from, o.get, o.give, userTeam);
    o.status = 'accepted';
    return { ok: true, text };
  }

  function declineOffer(season, offerId) {
    const o = (season.offers || []).find((x) => x.id === offerId);
    if (o && o.status === 'open') o.status = 'declined';
  }

  // 하루가 끝날 때: 만료 정리 → AI끼리 거래 → 사용자에게 제안
  function aiTradeDay(league, season, userTeam) {
    checkPromises(league, season, userTeam); // 2.50 출전 약속 중간 점검
    const out = { trades: [], offers: [] };
    expireOffers(league, season, userTeam);
    const o = tradeOpen(season);
    if (!o.open) return out;
    const rng = rngFor(season, 'aitrade');
    const pTrade = season.off ? 0.3 : o.daysLeft <= 7 ? 0.35 : 0.09;
    const tries = Math.max(1, Math.round(league.teams.length / 15)); // 30팀이면 두 번
    for (let i = 0; i < tries; i++) {
      if (rng.next() < pTrade) {
        const t = aiTradeAttempt(league, season, userTeam, rng);
        if (t) out.trades.push(t);
      }
    }
    // 2.60: 세금 팀의 연봉 정리 (오프시즌·마감 직전에 더 자주)
    const pDump = season.off ? 0.45 : o.daysLeft <= 10 ? 0.4 : 0.12;
    if (rng.next() < pDump) {
      const d = aiDumpAttempt(league, season, userTeam, rng);
      if (d) out.trades.push(d);
    }
    const blockBoost = tradeStatusOf(league, userTeam).block.length ? 1.6 : 1; // 2.27: 블록에 선수를 올리면 제안이 더 자주 온다
    const pOffer = Math.min(0.7, (season.off ? 0.4 : o.daysLeft <= 7 ? 0.25 : 0.12) * blockBoost);
    if (rng.next() < pOffer) {
      // 2.60: 사용자 팀에 여유가 있으면 가끔 연봉 정리 제안
      const me = teamOf(league, userTeam);
      const of = (me && me.payroll < CAP.tax - 5 && rng.next() < 0.3 && makeDumpOffer(league, season, userTeam, rng)) || makeOffer(league, season, userTeam, rng);
      if (of) out.offers.push(of);
    }
    return out;
  }

  /* =========================================================
     자유계약
     ========================================================= */
  const freeAgents = (league) => league.players.filter((p) => p.teamId === 'FA');

  // 선수가 받아들이는 가장 낮은 연봉 (1.39 수정): 실력 있는 선수는 최소 연봉 계약을 받지 않는다.
  // 시세가 최소 연봉의 1.8배 이하인 벤치 선수만 최소 연봉도 OK. 그 밖에는 시세의 80%에서 시작해
  // 오프시즌 FA는 날마다 5%p씩 45%까지(예외 조항 계약 수준), 시즌 중에는 70%에서 시작해 날마다 0.4%p씩 50%까지 내려간다.
  function faFloor(p, season) {
    const min = CAP.minSalary(p.yearsPro);
    const mv = League.marketValue(p.ca);
    if (mv <= min * 1.8) return min;
    let f;
    if (season && season.off) f = Math.max(0.45, 0.8 - (season.off.faDay || 0) * 0.05);
    else f = Math.max(0.5, 0.7 - Math.max(0, (season ? season.day : 0) - ((p.fa && p.fa.since) || 0)) * 0.004);
    return r1(Math.min(CAP.maxSalary(p.yearsPro), Math.max(min, mv * f * moneyF(p))));
  }
  // 2.00 성향: 금전선호도는 요구액을, 충성심은 원래 팀(버드 권리)에 주는 할인을 정한다
  const moneyF = (p) => 1 + (((p.persona && p.persona.money) || 10) - 10) * 0.01;
  const loyalF = (p) => 1 - (((p.persona && p.persona.loyal) || 10) - 10) * 0.012;
  // teamId: 제안하는 팀. 원래 팀이면 충성심 할인
  /* ---------- 2.50 계약 제안 확장: 역할 약속 · 마지막 해 옵션 · 트레이드 거부권 ---------- */
  const PROMISE = {
    none: { min: 0, label: '약속 없음' },
    rot: { min: 16, label: '로테이션' },
    six: { min: 24, label: '식스맨' },
    start: { min: 30, label: '주전' },
  };
  const PROMISE_KEYS = Object.keys(PROMISE);
  const OPTIONS = ['선수 옵션', '팀 옵션'];
  // 선수가 원하는 역할 (CA 69 ≈ 평범한 주전 OVR 75)
  function wantRole(p) {
    return p.ca >= 64 ? 'start' : p.ca >= 56 ? 'six' : p.ca >= 48 ? 'rot' : 'none';
  }
  // 지난 시즌·이번 시즌에 약속을 어긴 팀이면 약속을 절반만 믿는다
  function promiseTrust(league, season, teamId) {
    const ts = league.teamState && league.teamState[teamId];
    const y = ts && ts.brokenYear;
    return y != null && season && season.year <= y + 1 ? 0.5 : 1;
  }
  // 트레이드 거부권이 있고 트레이드를 요구하지 않은 선수는 보낼 수 없다
  function tradeLocked(p) {
    return !!(p && p.contract && p.contract.ntc && !p.unhappy);
  }
  // 이 팀에서 치른 경기 수와 경기당 출전 시간 (이번 시즌에 데려왔으면 그 뒤만)
  function promiseStats(season, p, teamId) {
    const since = p.acqY === season.year && p.acqD !== 999 ? p.acqD || 0 : -1;
    const games = season.games.filter((g) => g.hs != null && (g.h === teamId || g.a === teamId) && g.d >= since).length;
    const row = season.stats && season.stats[p.id];
    const sec = row ? row[Season.STAT_KEYS.indexOf('sec')] || 0 : 0;
    return { games, mpg: games ? sec / 60 / games : 0 };
  }
  // 시즌 중간 (우리 팀 41경기 무렵): 약속보다 4분 넘게 모자라면 트레이드 요구 — 한 번만
  function checkPromises(league, season, userTeam) {
    if (!season || season.off || season.phase !== 'regular' || !userTeam) return;
    const team = teamOf(league, userTeam);
    for (const p of team.players) {
      const pr = p.contract && p.contract.promise;
      if (!pr || p.unhappy) continue;
      const st = promiseStats(season, p, userTeam);
      if (st.games < 41) continue;
      if (st.mpg < pr.min - 4) {
        p.unhappy = { kind: 'trade', team: userTeam, year: season.year, mpg: Math.round(st.mpg * 10) / 10 };
        season.news.unshift({ day: season.day, text: `${p.name}, 트레이드를 요구했어요: ${PROMISE[pr.role].label}(${pr.min}분) 약속을 받았는데 경기당 ${st.mpg.toFixed(1)}분만 뛰었어요`, kind: 'offer' });
      }
    }
  }
  // 시즌 끝: 약속보다 적게 뛰면 '약속 어김' (재계약 거절 + 한 시즌 동안 다른 FA도 약속을 절반만 믿음). 지켰으면 트레이드 요구도 풀린다
  function promiseSeasonEnd(league, season, userTeam) {
    if (!userTeam) return;
    const team = teamOf(league, userTeam);
    for (const p of team.players) {
      const pr = p.contract && p.contract.promise;
      if (!pr) continue;
      const st = promiseStats(season, p, userTeam);
      if (st.games < 20) continue;
      if (st.mpg < pr.min) {
        p.unhappy = { kind: 'broken', team: userTeam, year: season.year, mpg: Math.round(st.mpg * 10) / 10 };
        league.teamState[userTeam].brokenYear = season.year;
        season.news.unshift({ day: Math.max(0, season.day - 1), text: `약속 어김: ${p.name} — ${PROMISE[pr.role].label}(${pr.min}분) 약속, 실제 경기당 ${st.mpg.toFixed(1)}분. 우리 팀과는 재계약하지 않겠대요`, kind: 'off' });
      } else if (p.unhappy && p.unhappy.kind === 'trade') {
        delete p.unhappy;
      }
    }
  }

  function faAsk(p, season, teamId) {
    let decay;
    if (season && season.off) decay = Math.min(0.3, (season.off.faDay || 0) * 0.05); // 오프시즌 FA는 날마다 조금씩
    else decay = Math.min(0.5, Math.max(0, (season ? season.day : 0) - (p.fa.since || 0)) * 0.004); // 시즌 중엔 시간이 지날수록
    const min = CAP.minSalary(p.yearsPro);
    const floor = faFloor(p, season);
    // min = 리그 최소 연봉(제안 입력의 하한), floor = 이 선수가 받아들이는 하한 (AI 팀은 이 아래로 못 데려간다)
    const own = teamId && p.bird && p.bird === teamId ? loyalF(p) : 1;
    const fl = r1(Math.max(min, floor * own));
    return { salary: r1(Math.max(fl, p.fa.base * (1 - decay) * own)), years: p.fa.years, min, floor: fl };
  }

  // FA가 제안을 받아들일지: ratio = 제안액 ÷ 요구액, appeal = 팀 매력(0~1), minF·yrF = 출전 시간·계약 기간 보정
  function faDecision(p, ctx) {
    const ps = p.persona || {};
    const mf = ((ps.money || 10) - 10) / 10; // -0.9 ~ 1
    const salaryTerm = ctx.ratio < 1 ? 1 - (1 - ctx.ratio) * (1 + mf) : ctx.ratio;
    const appealBonus = (ctx.appeal - 0.5) * 0.16 * (1 - mf * 0.8);
    const loyal = ctx.bird ? 0.06 * ((ps.loyal || 10) / 10) : 0; // 원래 팀에 대한 애착
    const bonus = appealBonus + ctx.minF + ctx.yrF + loyal;
    const score = salaryTerm + bonus;
    if ((ps.money || 10) >= 15 && ctx.ratio < 0.999) return { result: 'counter', bonus, score, greedy: true };
    return { result: score >= 1 ? 'accept' : score >= 0.85 ? 'counter' : 'reject', bonus, score, greedy: false };
  }

  function exceptionsLeft(league, teamId) {
    const used = league.teamState[teamId].mleUsed || 0;
    return { nt: r1(Math.max(0, EXC.ntMle - used)), tp: r1(Math.max(0, EXC.tpMle - used)) };
  }

  // 이 금액으로 계약할 수 있는 방법
  function signingPath(league, team, salary, yearsPro, season, player) {
    const min = CAP.minSalary(yearsPro);
    const after = team.payroll + salary;
    const left = exceptionsLeft(league, team.id);
    const limit = Finance && season && season.fin ? Finance.payrollLimit(season, team.id) : Infinity;
    // 버드 권리: 자기 팀 선수와는 캡을 넘어도 재계약할 수 있다 (구단주 한도·최대 연봉은 지킨다)
    if (player && player.bird === team.id) {
      if (salary > CAP.maxSalary(yearsPro) + 0.001) return { ok: false, reason: `최대 연봉은 ${money(CAP.maxSalary(yearsPro))}이에요.` };
      if (salary > min + 0.001 && after > limit + 0.001) return { ok: false, reason: `구단주 연봉 한도($${limit.toFixed(1)}M)를 넘어요.` };
      return { ok: true, label: '버드 권리 재계약', bird: true };
    }
    if (salary > min + 0.001 && after > limit + 0.001) {
      return { ok: false, reason: `구단주 연봉 한도($${limit.toFixed(1)}M)를 넘어요. 최소 연봉 계약만 가능해요.` };
    }
    if (after <= CAP.cap + 0.001) return { ok: true, label: '캡 여유' };
    if (salary <= min + 0.001) return { ok: true, label: '최소 연봉 예외' };
    if (after <= CAP.apron1 && salary <= left.nt + 0.001) return { ok: true, label: '논택스 MLE', mle: true };
    if (after <= CAP.apron2 && salary <= left.tp + 0.001) return { ok: true, label: '택스페이어 MLE', mle: true };
    return { ok: false, reason: `캡 여유와 예외 조항이 부족해요. 최대 ${money(maxOffer(league, team, yearsPro, season))}까지 제안할 수 있어요.` };
  }

  function maxOffer(league, team, yearsPro, season, player) {
    const min = CAP.minSalary(yearsPro);
    if (player && player.bird === team.id) {
      const limit = Finance && season && season.fin ? Finance.payrollLimit(season, team.id) : Infinity;
      return Math.floor(Math.max(min, Math.min(CAP.maxSalary(yearsPro), limit - team.payroll)) * 10) / 10;
    }
    const left = exceptionsLeft(league, team.id);
    let best = Math.max(min, CAP.cap - team.payroll);
    if (team.payroll + left.nt <= CAP.apron1) best = Math.max(best, left.nt);
    else if (team.payroll + left.tp <= CAP.apron2) best = Math.max(best, Math.min(left.tp, CAP.apron2 - team.payroll));
    if (team.payroll + left.nt > CAP.apron1 && team.payroll < CAP.apron1) best = Math.max(best, Math.min(left.nt, CAP.apron1 - team.payroll));
    const limit = Finance && season && season.fin ? Finance.payrollLimit(season, team.id) : Infinity;
    if (team.payroll + best > limit) best = Math.max(min, limit - team.payroll);
    return Math.floor(Math.min(best, CAP.maxSalary(yearsPro)) * 10) / 10;
  }

  function expectedMinutes(team, p) {
    const test = Object.assign({}, team, { players: team.players.concat([p]) });
    const x = Sim.planRotation(test).byId.get(p.id);
    return x ? x : { min: 0, role: '출전 제외' };
  }

  function teamAppeal(league, season, teamId) {
    const order = season && season.games.some((g) => g.hs != null)
      ? Season.standings(season, league).map((r) => r.id)
      : league.teams.slice().sort((a, b) => a.rank - b.rank).map((t) => t.id);
    return 1 - order.indexOf(teamId) / 14; // 1위 1.0 ~ 15위 0.0
  }

  /* 2.56: 연도별 연봉 — 해마다 바뀌는 폭은 첫해 연봉의 8%(재계약·버드 권리)·5%(그 밖)까지 (NBA 인상·감액 규칙) */
  const RAISE = { bird: 0.08, other: 0.05 };
  function schedCheck(sched, bird) {
    const r = bird ? RAISE.bird : RAISE.other;
    const lim = sched[0] * r + 0.051; // 0.1 단위 반올림 여유
    for (let i = 1; i < sched.length; i++) {
      if (Math.abs(sched[i] - sched[i - 1]) > lim) return { ok: false, reason: `해마다 연봉은 첫해 연봉의 ${Math.round(r * 100)}%(${money(sched[0] * r)})까지만 올리거나 내릴 수 있어요.` };
    }
    return { ok: true };
  }
  const sumOf = (a) => a.reduce((x, y) => x + y, 0);
  // 다음 시즌으로: 계약 1년 차감 (연도별 연봉이면 다음 해 금액으로) — 선수 계약·잔여 연봉 모두
  function ageContract(c) {
    c.years -= 1;
    if (Array.isArray(c.sched)) { c.sched = c.sched.slice(1); if (c.sched.length) c.salary = c.sched[0]; else delete c.sched; }
    return c;
  }
  function faRespond(league, season, p, teamId, offer) {
    // 2.56: 연도별 연봉이면 평가는 연평균, 샐러리캡·최소 연봉은 해마다/첫해
    if (Array.isArray(offer.sched)) {
      if (offer.sched.length !== offer.years) return { result: 'invalid', text: `계약 기간(${offer.years}년)만큼 해마다 연봉을 적어 주세요.` };
      const sc = schedCheck(offer.sched, p.bird === teamId);
      if (!sc.ok) return { result: 'invalid', text: sc.reason };
      const minA = faAsk(p, season, teamId).min;
      if (offer.sched.some((x) => !(x >= minA - 0.001))) return { result: 'invalid', text: `해마다 최소 연봉 ${money(minA)} 이상이어야 해요.` };
      const avg = sumOf(offer.sched) / offer.years;
      const r = faRespondCore(league, season, p, teamId, Object.assign({}, offer, { salary: avg, first: offer.sched[0] }));
      if (r.result === 'counter') r.counterSched = offer.sched.map((x) => r1(x * r.counter / avg)), r.text = r.text.replace(/^(\$[\d.]+M)이면/, '연평균 $1이면');
      return r;
    }
    return faRespondCore(league, season, p, teamId, offer);
  }
  function faRespondCore(league, season, p, teamId, offer) {
    const team = teamOf(league, teamId);
    const ask = faAsk(p, season, teamId);
    if (team.players.length >= ROSTER_MAX) return { result: 'invalid', text: '로스터가 15명이라 자리가 없어요. 먼저 선수를 방출하세요.' };
    if (offer.salary < ask.min - 0.001) return { result: 'invalid', text: `최소 연봉은 ${money(ask.min)}이에요.` };
    if (season && season.off && season.off.step === 'resign' && p.bird !== teamId) return { result: 'invalid', text: 'FA 시장은 재계약 기간이 끝나면 열려요.' };
    if (season && season.off && (season.off.step === 'review' || season.off.step === 'draft')) return { result: 'invalid', text: '계약은 드래프트가 끝난 뒤 재계약 기간부터 할 수 있어요.' };
    if (offer.option && !OPTIONS.includes(offer.option)) return { result: 'invalid', text: '알 수 없는 옵션이에요.' };
    if (offer.option && offer.years < 2) return { result: 'invalid', text: '옵션은 2년 이상 계약에만 넣을 수 있어요.' };
    // 2.50: 우리 팀이 한 약속을 어긴 선수는 우리 팀과 다시 계약하지 않는다
    if (p.unhappy && p.unhappy.kind === 'broken' && p.unhappy.team === teamId) {
      return { result: 'reject', score: 0, text: '출전 시간 약속을 지키지 않았잖아요. 이 팀과는 다시 계약하지 않을래요.' };
    }
    const path = signingPath(league, team, offer.first != null ? offer.first : offer.salary, p.yearsPro, season, p);
    if (!path.ok) return { result: 'invalid', text: path.reason };
    const appeal = teamAppeal(league, season, teamId);
    const role = expectedMinutes(team, p);
    const want = wantRole(p);
    const wi = PROMISE_KEYS.indexOf(want);
    const pi = PROMISE_KEYS.indexOf(offer.promise && PROMISE[offer.promise] ? offer.promise : 'none');
    const trust = promiseTrust(league, season, teamId);
    const reasons = [];
    let minF;
    if (pi > 0 && pi >= wi) {
      // 원하는 만큼 약속하면 +, 더 크게 약속할수록 조금 더 (약속을 어긴 팀이면 절반)
      minF = (0.05 + 0.03 * (pi - wi)) * trust;
      if (trust < 1) reasons.push('이 팀은 약속을 어긴 적이 있어서 다 믿기는 어려워요');
    } else {
      // 약속이 없거나 원하는 역할보다 작으면: 우리 팀에서 실제로 받을 출전 시간으로 판단
      const got = Math.max(role.min, pi > 0 ? PROMISE[PROMISE_KEYS[pi]].min : 0);
      minF = got >= PROMISE[want].min ? 0.05 : -0.1;
      if (minF < 0) reasons.push(want !== 'none' ? `${PROMISE[want].label}(${PROMISE[want].min}분) 역할을 약속해 주면 좋겠어요` : '출전 시간이 부족할 것 같아요');
    }
    const yrF = offer.years === ask.years ? 0.03 : -0.03 * Math.abs(offer.years - ask.years);
    // 옵션·거부권: 선수 옵션·거부권은 좋아하고(나이 들수록 더) 팀 옵션은 싫어한다
    const old = p.age >= 30;
    const optF = offer.option === '선수 옵션' ? 0.04 + (old ? 0.03 : 0) : offer.option === '팀 옵션' ? -0.07 : 0;
    const ntcF = offer.ntc ? 0.02 + (old ? 0.03 : 0) : 0;
    const dec = faDecision(p, { ratio: offer.salary / ask.salary, appeal, minF: minF + optF + ntcF, yrF, bird: p.bird === teamId });
    const bonus = dec.bonus;
    if (dec.greedy) reasons.unshift('연봉이 가장 중요해요');
    if (appeal >= 0.7) reasons.push('우승을 노릴 수 있는 팀이라 끌려요');
    else if (appeal <= 0.3) reasons.push('팀 성적이 아쉬워요');
    if (offer.option === '팀 옵션') reasons.push('팀 옵션은 싫어요');
    if (yrF < 0) reasons.push(`계약 기간은 ${ask.years}년을 원해요`);
    if (dec.result === 'accept') return { result: 'accept', score: dec.score, text: `좋아요, 계약할게요.${reasons.length ? ' ' + reasons[0] + '.' : ''}`, path };
    if (dec.result === 'counter') {
      const counter = dec.greedy ? ask.salary : Math.max(r1(Math.ceil((1 - bonus) * ask.salary * 10) / 10), r1(offer.salary + 0.1));
      return { result: 'counter', score: dec.score, counter, text: `${money(counter)}이면 계약할게요.${reasons.length ? ' ' + reasons.join(', ') + '.' : ''}`, path };
    }
    return { result: 'reject', score: dec.score, text: `조건이 맞지 않아요.${reasons.length ? ' ' + reasons.join(', ') + '.' : ''}`, path };
  }

  function signFA(league, season, p, teamId, offer, path) {
    const team = teamOf(league, teamId);
    p.teamId = teamId;
    const sched = Array.isArray(offer.sched) && offer.sched.length === offer.years ? offer.sched.map(r1) : null; // 2.56 연도별 연봉
    const first = sched ? sched[0] : r1(offer.salary);
    p.contract = { salary: first, years: offer.years, type: path.bird ? '재계약' : path.label === '최소 연봉 예외' ? '최소 연봉' : 'FA 계약', option: null };
    if (sched && sched.some((x) => x !== first)) p.contract.sched = sched;
    markAcquired(p, season);
    // 2.50: 제안에 넣은 옵션 · 트레이드 거부권 · 역할 약속
    if (offer.option && OPTIONS.includes(offer.option) && offer.years >= 2) p.contract.option = offer.option;
    if (offer.ntc) p.contract.ntc = true;
    if (offer.promise && offer.promise !== 'none' && PROMISE[offer.promise]) p.contract.promise = { role: offer.promise, min: PROMISE[offer.promise].min };
    p.fa = null;
    p.bird = null;
    p.number = freeNumber({ players: league.players.filter((x) => x !== p && x.teamId === teamId) }, p.number); // 투웨이 번호와도 안 겹치게
    if (path.mle) league.teamState[teamId].mleUsed = r1((league.teamState[teamId].mleUsed || 0) + first);
    League.refreshLeague(league);
    const extra = [p.contract.option, p.contract.ntc ? '트레이드 거부권' : '', p.contract.promise ? `${PROMISE[p.contract.promise.role].label} 약속` : ''].filter(Boolean);
    addMove(season, `${path.bird ? '재계약' : '자유계약'}: ${p.name}, ${team.city} ${jo(team.name, '과', '와')} ${sched && p.contract.sched ? `${offer.years}년 총 ${money(sumOf(sched))} (${sched.map(money).join(' → ')})` : `${offer.years}년 ${money(first)}`} 계약 (${path.label}${extra.length ? ' · ' + extra.join(' · ') : ''})`, 'sign');
  }

  function canWaive(league, p) {
    const team = teamOf(league, p.teamId);
    if (!team) return { ok: false, reason: '' };
    if (p.contract && p.contract.kind && p.contract.kind !== 'std') return { ok: true }; // 투웨이·Exhibit 10은 정식 로스터 수와 상관없음
    if (team.players.length <= ROSTER_MIN) return { ok: false, reason: `로스터가 ${ROSTER_MIN}명이라 더 방출할 수 없어요. 먼저 선수를 영입하세요.` };
    return { ok: true };
  }

  function waive(league, season, p) {
    if (p.contract && p.contract.kind && p.contract.kind !== 'std') { const G = root.GLeague || require('./gleague.js'); G.release(league, season, p); return; } // 투웨이·Exhibit 10
    const team = teamOf(league, p.teamId);
    const ts = league.teamState[team.id];
    ts.dead.push(Object.assign({ pid: p.id, name: p.name, salary: p.contract.salary, years: p.contract.years }, p.contract.sched ? { sched: p.contract.sched.slice() } : {}));
    p.teamId = 'FA';
    p.fa = { base: r1(Math.max(CAP.minSalary(p.yearsPro), League.marketValue(p.ca) * 0.7)), years: 1, since: season ? season.day : 0 };
    const sal = p.contract.salary;
    p.contract = null;
    League.refreshLeague(league);
    addMove(season, `방출: ${team.name}, ${p.name} 방출 (잔여 연봉 ${money(sal)}은 연봉 총액에 남음)`, 'waive');
  }

  // AI 팀: 로스터가 14명 미만이면 데려올 수 있는 가장 좋은 자유계약 선수를 영입
  function aiDaily(league, season, myTeam) {
    const signed = [];
    for (const team of league.teams.slice()) {
      if (team.id === myTeam) continue;
      let t = teamOf(league, team.id);
      while (t.players.length < 14) {
        const pool = freeAgents(league).sort((a, b) => b.ca - a.ca);
        let done = false;
        for (const p of pool) {
          const ask = faAsk(p, season);
          for (const salary of [...new Set([ask.salary, ask.floor])]) { // 선수가 받아들이는 하한 아래로는 안 된다
            const path = signingPath(league, t, salary, p.yearsPro, season, p);
            if (!path.ok) continue;
            signFA(league, season, p, t.id, { salary, years: salary < ask.salary ? 1 : ask.years }, path);
            signed.push(p);
            done = true;
            break;
          }
          if (done) break;
        }
        if (!done) break;
        t = teamOf(league, team.id);
      }
    }
    return signed;
  }

  const Market = {
    moveKind, filterMoves, applyPickFixes, trimRoster, schedCheck, ageContract, RAISE,
    PROMISE, OPTIONS, wantRole, promiseTrust, tradeLocked, promiseStats, checkPromises, promiseSeasonEnd,
    EXC, DEADLINE_DAY, ROSTER_MAX, ROSTER_MIN, MODE_LABEL,
    initWorld, worldOf, loadWorld,
    modeOf, playerValue, pickValue, pickLabel, projectedSlot,
    tradeOpen, salaryCheck, evaluate, suggest, executeTrade, evaluate3, executeTrade3,
    freeAgents, faAsk, faFloor, exceptionsLeft, signingPath, maxOffer, expectedMinutes, faRespond, signFA,
    faDecision, markAcquired, canWaive, waive, aiDaily, moneyValue, aiDumpAttempt, makeDumpOffer, freeNumber, numberWindow, setNumber, teamAppeal, playerOf, teamOf,
    ensurePicks, PICK_YEARS, buildRealPicks, applyRealMoves, REAL_MOVES, resolveOwners, tradablePicks, pickSlot, pickShort, tradeStatusOf, setTradeStatus, shopOffers, SHOP_KINDS,
    aiTradeDay, aiTradeAttempt, makeOffer, findDeal, acceptOffer, declineOffer, expireOffers, offerStillValid, gainFor, recent,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Market;
  else root.Market = Market;
})(typeof globalThis !== 'undefined' ? globalThis : this);
