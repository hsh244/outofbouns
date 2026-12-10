/* =========================================================
   OUT OF BOUNDS 2단계 — 보정 루프
   실제 로스터로 정규시즌을 돌려 선수별 기록을 2025-26 실제와 비교하고,
   플레이 성향(얼마나 자주)과 능력치(얼마나 잘)를 조금씩 고친다.
   - node data/calibrate.js [반복 수]  → src/realdata.js, docs/calibration/2026-12-10-calibration.md
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const League = require('../src/league.js');
const Sim = require('../src/sim.js');
const { build } = require('./build.js');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;
const ATTR_KEYS = League.ATTRS.map((a) => a.key);
const TEND_KEYS = League.TEND_KEYS;
const PERSONA_KEYS = League.PERSONA.map((x) => x.key);

/* ---------- 실제 로스터로 팀 만들기 ---------- */
// mpgOf: 선수 → 실제 경기당 출전 시간(있으면). 주면 그 비율대로 뛰게 한다(능력 맞추기용),
// 안 주면 게임의 AI 감독이 출전 시간을 정한다(실제 플레이 모습).
function teamsFrom(players, coaches, mpgOf) {
  return League.TEAMS.map((t) => {
    const ps = players.filter((p) => p.teamId === t.id && p.contract && League.kindOf(p) === 'std');
    const c = coaches[t.id];
    const team = { ...t, players: ps, active: ps, coach: null, staff: { coach: c.hc.lv, dev: c.dc.lv, cStyle: c.hc.style, dStyle: c.dc.style } };
    if (mpgOf) {
      const w = new Map(ps.map((p) => { const m = mpgOf(p); return [p.id, m != null ? m : Math.max(0, (p.ca - 46) * 1.3)]; }));
      const starters = ps.slice().sort((a, b) => w.get(b.id) - w.get(a.id)).slice(0, 5).map((p) => p.id);
      team.coach = { enabled: true, starters, minutes: Object.fromEntries(ps.map((p) => [p.id, Math.min(38, w.get(p.id))])), tactics: {} };
    }
    return team;
  });
}

// 82경기 일정: 매 라운드 무작위 짝, 홈·원정 번갈아
function seasonPairs(rng, n) {
  const pairs = [];
  for (let round = 0; round < 41; round++) {
    const ids = rng.shuffle([...Array(n).keys()]);
    for (let i = 0; i < n; i += 2) { pairs.push([ids[i], ids[i + 1]]); pairs.push([ids[i + 1], ids[i]]); }
  }
  return pairs;
}

const SUM_KEYS = ['sec', 'dnk', 'pu3A', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'rimA', 'rimM', 'pntA', 'pntM', 'midA', 'midM', 'c3A', 'c3M', 'a3A', 'a3M', 'gp'];
function runSeasons(players, coaches, seasons, seed, mpgOf) {
  const teams = teamsFrom(players, coaches, mpgOf);
  const acc = new Map(players.map((p) => [p.id, Object.fromEntries(SUM_KEYS.map((k) => [k, 0]))]));
  const lg = Object.fromEntries(SUM_KEYS.map((k) => [k, 0]));
  let games = 0;
  const rng = League.makeRng(seed);
  for (let s = 0; s < seasons; s++) {
    for (const [h, a] of seasonPairs(rng, teams.length)) {
      const r = Sim.simulateGame(teams[h], teams[a], { quiet: true, seed: (rng.next() * 4294967296) >>> 0 });
      games++;
      for (const side of ['home', 'away']) {
        for (const row of r.box[side].rows) {
          const x = acc.get(row.p.id);
          if (!x) continue;
          x.sec += row.min * 60;
          if (row.min > 0) x.gp++;
          for (const k of SUM_KEYS) if (k !== 'sec' && k !== 'gp') x[k] += row[k] || 0;
        }
        for (const k of SUM_KEYS) if (k !== 'sec' && k !== 'gp') lg[k] += r.box[side].tot[k] || 0;
      }
    }
  }
  for (const k of Object.keys(lg)) lg[k] /= games * 2; // 팀 한 경기당
  return { acc, lg, games };
}

/* ---------- 실제 목표치 (36분당, 적은 기록은 평균 쪽으로) ---------- */
function realTargets(s, lgPer36) {
  const k = 400; // 분
  const p36 = (key) => (((s[key] || 0) + (lgPer36[key] * k) / 36) / (s.min + k)) * 36;
  const pct = (m, a, prior, kk) => ((m || 0) + prior * kk) / ((a || 0) + kk);
  const prior3 = 0.28 + 0.08 * clamp(((s.tpa || 0) * 36) / Math.max(1, s.min) / 5, 0, 1);
  const has = s.raA != null;
  return {
    fga: p36('fga'), tpa: p36('tpa'), fta: p36('fta'), ast: p36('ast'), oreb: p36('oreb'), dreb: p36('dreb'), stl: p36('stl'), blk: p36('blk'), tov: p36('tov'),
    dnk: s.dunks != null || s.raA != null ? (((s.dunks || 0) + 0.6 * 400 / 36) / (s.min + 400)) * 36 : null,
    // 구역별 비중(슛 선택)과 성공률
    sh3: ((s.tpa || 0) + 0.38 * 20) / ((s.fga || 0) + 20),
    tpaN: s.tpa || 0,
    pu3: s.pu3a != null ? ((s.pu3a || 0) + 0.3 * 25) / ((s.tpa || 0) + 25) : null, // 3점 중 풀업 비중
    shMid: has ? ((s.midA || 0) + 0.12 * 20) / ((s.fga || 0) + 20) : null,
    p3: pct(s.tpm, s.tpa, prior3, 120),
    pMid: has ? pct(s.midM, s.midA, 0.41, 60) : null,
    pRim: has ? pct(s.raM, s.raA, 0.63, 50) : null,
    pPnt: has ? pct(s.pntM, s.pntA, 0.43, 40) : null,
    p2: pct((s.fgm || 0) - (s.tpm || 0), (s.fga || 0) - (s.tpa || 0), 0.53, 60),
    pFt: pct(s.ftm, s.fta, 0.75, 40),
  };
}
function simRates(x) {
  const m = x.sec / 60;
  const p36 = (k) => (x[k] * 36) / Math.max(1, m);
  return {
    min: m, dnk: p36('dnk'), fga: p36('fga'), tpa: p36('tpa'), fta: p36('fta'), ast: p36('ast'), oreb: p36('oreb'), dreb: p36('dreb'), stl: p36('stl'), blk: p36('blk'), tov: p36('tov'),
    sh3: x.fga ? x.tpa / x.fga : 0, pu3: x.tpa ? x.pu3A / x.tpa : 0, shMid: x.fga ? x.midA / x.fga : 0,
    p3: x.tpa ? x.tpm / x.tpa : null, pMid: x.midA ? x.midM / x.midA : null, pRim: x.rimA ? x.rimM / x.rimA : null, pPnt: x.pntA ? x.pntM / x.pntA : null,
    p2: x.fga - x.tpa > 0 ? (x.fgm - x.tpm) / (x.fga - x.tpa) : null, pFt: x.fta ? x.ftm / x.fta : null,
    n3: x.tpa, nMid: x.midA, nRim: x.rimA, nPnt: x.pntA, n2: x.fga - x.tpa, nFt: x.fta,
  };
}

/* ---------- 한 번 고치기 ---------- */
const OFF_TENDS = ['iso', 'pnr', 'post', 'three', 'mid', 'drive', 'cut'];
const oRebScore = (p) => p.attrs.oreb * 0.8 + p.attrs.vert * 0.1 + p.attrs.str * 0.05 + ((p.height || 200) - 200) * 0.15 + 3;
const dRebScore = (p) => p.attrs.dreb * 0.8 + p.attrs.vert * 0.05 + p.attrs.str * 0.1 + ((p.height || 200) - 200) * 0.15 + 3;
function adjust(p, T, S, damp) {
  const A = p.attrs, t = p.tend;
  const ratio = (real, sim, eps) => (real + eps) / (sim + eps);
  const addA = (k, d, lim) => { A[k] = clamp(A[k] + clamp(d, -lim, lim), 25, 99); };
  const mulT = (k, f) => { t[k] = clamp(t[k] * f, 0, 100); }; // 0은 0 그대로 (실제로 안 하는 플레이)

  // 1) 얼마나 자주: 전체 슛 시도, 3점·중거리·안쪽 비중, 자유투
  const u = Math.pow(ratio(T.fga, S.fga, 0.5), 0.5 * damp);
  for (const k of OFF_TENDS) mulT(k, u);
  const r3 = Math.pow(ratio(T.sh3, S.sh3, 0.02), 0.6 * damp);
  mulT('three', r3);
  if (T.shMid != null) {
    mulT('mid', Math.pow(ratio(T.shMid, S.shMid, 0.02), 0.6 * damp));
    const inReal = 1 - T.sh3 - T.shMid, inSim = 1 - S.sh3 - S.shMid;
    const ri = Math.pow(ratio(inReal, inSim, 0.02), 0.5 * damp);
    for (const k of ['drive', 'cut', 'post']) mulT(k, ri);
  }
  // 3점 중 풀업 비중 → 픽앤롤·1:1 (풀업은 더 어려운 슛이라 3점 능력치 맞추기에 중요하다)
  if (T.pu3 != null && T.tpaN >= 100 && S.n3 >= 40) { const rp = Math.pow(ratio(T.pu3, S.pu3, 0.05), 0.25 * damp); mulT('pnr', rp); mulT('iso', rp); }
  mulT('foul', Math.pow(ratio(T.fta / Math.max(1, T.fga), S.fta / Math.max(1, S.fga), 0.02), 0.6 * damp));

  // 2) 얼마나 잘: 구역별 성공률 (엔진에서 능력치 1점 ≈ 0.3%p)
  const eff = (real, sim, n, nMin) => (real != null && sim != null && n >= nMin ? ((real - sim) / 0.003) * 0.6 * damp * Math.min(1, n / 150) : 0);
  addA('three', eff(T.p3, S.p3, S.n3, 25), 8);
  if (T.pMid != null) {
    addA('mid', eff(T.pMid, S.pMid, S.nMid, 20), 8);
    const dr = eff(T.pRim, S.pRim, S.nRim, 20), dp = eff(T.pPnt, S.pPnt, S.nPnt, 15);
    addA('layup', dr, 8); // 덩크 능력치는 아래에서 덩크 횟수로 따로 맞춘다
    // 페인트 슛 중 포스트업 비중만큼만 포스트 컨트롤을 고친다 (나머지는 플로터 = 근거리 슛)
    const postShare = clamp(t.post / (t.post + t.drive + t.pnr + t.iso + 10), 0, 0.8);
    addA('post', dp * postShare * 1.5, 8);
    const w = (S.nRim + 1) / (S.nRim + S.nPnt + 2);
    addA('close', dr * w + dp * (1 - w) * (1 - postShare * 0.5), 8);
  } else {
    const d2 = eff(T.p2, S.p2, S.n2, 25);
    for (const k of ['layup', 'post', 'close', 'mid']) addA(k, d2, 6);
  }
  // 덩크 횟수 → 드라이빙·스탠딩 덩크 (덩크를 자주 하는 선수일수록 덩크로 마무리할 확률이 높다)
  if (T.dnk != null && S.min >= 150) {
    const lr = Math.log(ratio(T.dnk, S.dnk, 0.15));
    addA('ddunk', lr * 18 * damp, 8);
    addA('sdunk', lr * 14 * damp, 8);
  }
  if (S.pFt != null && S.nFt >= 15) addA('ft', ((T.pFt - S.pFt) / 0.007) * 0.6 * damp * Math.min(1, S.nFt / 80), 8);

  // 3) 어시스트 · 리바운드 · 스틸 · 블록 · 턴오버
  const ra = ratio(T.ast, S.ast, 0.3);
  A.pass = clamp(Math.round(A.pass * Math.pow(ra, 0.3 * damp)), 25, 99);
  mulT('pass', Math.pow(ra, 0.35 * damp));
  const ro = Math.pow(ratio(T.oreb, S.oreb, 0.2), (1 / 2.2) * damp), rd = Math.pow(ratio(T.dreb, S.dreb, 0.3), (1 / 2.2) * damp);
  addA('oreb', ((oRebScore(p) * ro - oRebScore(p)) / 0.8) * 0.8, 8);
  addA('dreb', ((dRebScore(p) * rd - dRebScore(p)) / 0.8) * 0.8, 8);
  A.stl = clamp(Math.round(A.stl * Math.pow(ratio(T.stl, S.stl, 0.1), (1 / 2.2) * damp)), 25, 99);
  A.blk = clamp(Math.round(A.blk * Math.pow(ratio(T.blk, S.blk, 0.1), (1 / 2.5) * damp)), 25, 99);
  // 볼 핸들링은 기록 계산식 값 그대로 둔다. 턴오버가 많은 건 대개 공을 많이 만져서라 엔진이 플레이 성향으로 나눈다
  for (const k of ATTR_KEYS) A[k] = clamp(Math.round(A[k]), 25, 99);
  for (const k of TEND_KEYS) t[k] = clamp(Math.round(t[k]), 0, 100);
}

/* ---------- 통계 도우미 ---------- */
function corr(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; }
  return sxy / Math.sqrt(sx * sy);
}

function realLeague(stats) {
  const tot = {};
  for (const s of stats.values()) if (!s.proxy) for (const k of ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'min']) tot[k] = (tot[k] || 0) + (s[k] || 0);
  const teamGames = tot.min / 240; // 팀 경기 수 (연장 포함 근사)
  const per = {}; for (const k of Object.keys(tot)) per[k] = tot[k] / teamGames;
  const per36 = {}; for (const k of Object.keys(tot)) per36[k] = (tot[k] / tot.min) * 36;
  return { per, per36 };
}

/* ---------- 비교표 ---------- */
function compare(players, stats, run) {
  const rows = [];
  for (const p of players) {
    const s = stats.get(p.id);
    const x = run.acc.get(p.id);
    if (!s || s.proxy || !x || x.gp === 0) continue;
    const g = x.gp;
    const sim = { mpg: x.sec / 60 / g, pts: x.pts / g, tpa: x.tpa / g, p3: x.tpa >= 20 ? x.tpm / x.tpa : null, reb: (x.oreb + x.dreb) / g, ast: x.ast / g, tov: x.tov / g, ts: x.pts / (2 * (x.fga + 0.44 * x.fta) || 1), usg: ((x.fga + 0.44 * x.fta + x.tov) * 36) / Math.max(1, x.sec / 60) };
    const rg = s.gp;
    const real = { mpg: s.min / rg, pts: s.pts / rg, tpa: s.tpa / rg, p3: s.tpa >= 20 ? s.tpm / s.tpa : null, reb: (s.oreb + s.dreb) / rg, ast: s.ast / rg, tov: s.tov / rg, ts: s.pts / (2 * (s.fga + 0.44 * s.fta) || 1), usg: ((s.fga + 0.44 * s.fta + s.tov) * 36) / Math.max(1, s.min) };
    const p36 = (o, min) => (k) => (o[k] * 36) / Math.max(1, min);
    const rm = p36(s, s.min), sm = p36(x, x.sec / 60);
    real.p36 = { pts: rm('pts'), tpa: rm('tpa'), reb: (s.oreb + s.dreb) * 36 / s.min, ast: rm('ast') };
    sim.p36 = { pts: sm('pts'), tpa: sm('tpa'), reb: ((x.oreb + x.dreb) * 36) / Math.max(1, x.sec / 60), ast: sm('ast') };
    rows.push({ p, s, real, sim, realMin: s.min });
  }
  return rows;
}

function main() {
  const iters = +(process.argv[2] || 12);
  const t0 = Date.now();
  const base = build({ quiet: true });
  const { loadStats, norm } = require('./build.js');
  const S = loadStats();
  // 대체 기록(결장 스타)도 목표에 넣는다
  const proxy = JSON.parse(fs.readFileSync(path.join(__dirname, 'manual', 'proxy.json'), 'utf8'));
  const statsById = new Map();
  for (const p of base.players.concat(base.fa)) {
    let s = S.get(norm(p.name));
    if (!s && proxy[p.name]) { const x = proxy[p.name], g = x.gp; s = { proxy: true, gp: g, min: x.mpg * g }; for (const k of ['pts', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta']) s[k] = x[k] * g; }
    if (s) statsById.set(p.id, s);
  }
  const RL = realLeague(S);
  const mpgOf = (p) => { const s = statsById.get(p.id); return s && s.gp ? s.min / s.gp : null; };
  const players = base.players;
  const caTarget = new Map(players.concat(base.fa).map((p) => [p.id, p.ca]));
  console.log(`실제 리그 평균(팀 경기당): 득점 ${RL.per.pts.toFixed(1)}, 슛 시도 ${RL.per.fga.toFixed(1)}, 3점 시도 ${RL.per.tpa.toFixed(1)}, 3P% ${(RL.per.tpm / RL.per.tpa * 100).toFixed(1)}`);

  for (let it = 0; it < iters; it++) {
    // 앞쪽은 크게, 뒤쪽은 시즌을 늘리고 작게 고쳐서 경기 운(잡음)이 능력치에 끼지 않게
    const run = runSeasons(players, base.coaches, it < 4 ? 2 : 4, 1000 + it, mpgOf);
    const damp = it < 3 ? 1 : it < 6 ? 0.7 : 0.45;
    let n = 0;
    for (const p of players) {
      const s = statsById.get(p.id), x = run.acc.get(p.id);
      if (!s || !x || x.sec / 60 < 150) continue;
      adjust(p, realTargets(s, RL.per36), simRates(x), damp);
      n++;
    }
    const L = run.lg;
    console.log(`반복 ${it + 1}/${iters}: 고친 선수 ${n}명 · 득점 ${L.pts.toFixed(1)} 3PA ${L.tpa.toFixed(1)} 3P% ${(L.tpm / L.tpa * 100).toFixed(1)} 어시스트 ${L.ast.toFixed(1)} 리바 ${(L.oreb + L.dreb).toFixed(1)} 턴오버 ${L.tov.toFixed(1)} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
  }
  // FA는 경기를 안 뛰니 처음 값 그대로. OVR은 영향력 목표를 유지하도록 caAdj를 다시 맞춘다
  for (const p of players.concat(base.fa)) {
    const tgt = caTarget.get(p.id);
    const raw = League.computeCA(p.attrs, p.pos);
    if (p.caAdj != null) { p.caAdj = r1(tgt - raw); p.ca = r1(tgt); } else p.ca = r1(raw);
    if (p.pa < p.ca) p.pa = p.ca;
  }

  // 최종 확인: 새 시드로 3시즌. (가) 실제 출전 시간으로 = 능력치가 실제를 얼마나 재현하나 (목표 기준)
  const fin = runSeasons(players, base.coaches, 5, 777, mpgOf);
  const rows = compare(players, statsById, fin);
  // (나) 게임 AI 감독이 출전 시간을 정할 때 = 실제로 플레이할 때의 모습 (참고)
  const aiRun = runSeasons(players, base.coaches, 2, 778);
  const aiRows = compare(players, statsById, aiRun).filter((r) => r.realMin >= 1000);
  const big = rows.filter((r) => r.realMin >= 1000);
  const metric = (k) => { const v = big.filter((r) => r.real[k] != null && r.sim[k] != null); return { n: v.length, r: corr(v.map((r) => r.real[k]), v.map((r) => r.sim[k])) }; };
  const METRICS = [['tov', '경기당 턴오버'], ['pts', '경기당 득점'], ['tpa', '경기당 3점 시도'], ['p3', '3점 성공률'], ['reb', '경기당 리바운드'], ['ast', '경기당 어시스트'], ['ts', 'TS%'], ['usg', '사용률(36분당 시도)'], ['mpg', '출전 시간']];
  const cors = METRICS.map(([k, name]) => ({ k, name, ...metric(k) }));
  const aiMetric = (k) => { const v = aiRows.filter((r) => r.real[k] != null && r.sim[k] != null); return corr(v.map((r) => r.real[k]), v.map((r) => r.sim[k])); };
  const aiCors = METRICS.map(([k, name]) => ({ k, name, r: aiMetric(k) }));
  const AL = aiRun.lg;
  const L = fin.lg;
  const lgRows = [
    ['득점', RL.per.pts, L.pts], ['슛 시도', RL.per.fga, L.fga], ['3점 시도', RL.per.tpa, L.tpa], ['3점 성공률', RL.per.tpm / RL.per.tpa, L.tpm / L.tpa],
    ['자유투 시도', RL.per.fta, L.fta], ['TS%', RL.per.pts / (2 * (RL.per.fga + 0.44 * RL.per.fta)), L.pts / (2 * (L.fga + 0.44 * L.fta))],
    ['리바운드', RL.per.oreb + RL.per.dreb, L.oreb + L.dreb], ['공격 리바운드', RL.per.oreb, L.oreb], ['수비 리바운드', RL.per.dreb, L.dreb], ['어시스트', RL.per.ast, L.ast], ['스틸', RL.per.stl, L.stl], ['블록', RL.per.blk, L.blk], ['턴오버', RL.per.tov, L.tov],
  ].map(([name, real, sim]) => ({ name, real, sim, diff: (sim - real) / real }));

  for (const x of lgRows) console.log(`  ${x.name}: 실제 ${fmt(x.real)} · 게임 ${fmt(x.sim)} (${(x.diff * 100).toFixed(1)}%)`);
  for (const c of cors) console.log(`  상관 ${c.name}: ${c.r.toFixed(3)} (n=${c.n}) · AI 감독 ${aiCors.find((x) => x.k === c.k).r.toFixed(3)}`);
  console.log(`  AI 감독 리그: 득점 ${AL.pts.toFixed(1)} 3PA ${AL.tpa.toFixed(1)} 3P% ${(AL.tpm / AL.tpa * 100).toFixed(1)} 리바 ${(AL.oreb + AL.dreb).toFixed(1)} 어시스트 ${AL.ast.toFixed(1)}`);

  writeRealData(base, players);
  writeReport(lgRows, cors, big, fin, aiCors, AL);
  console.log(`끝 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
  return { lgRows, cors };
}
const fmt = (v) => (v < 1 ? (v * 100).toFixed(1) + '%' : v.toFixed(1));

/* ---------- src/realdata.js (배열로 줄여서) ---------- */
function writeRealData(base, players) {
  const pack = (p) => [
    p.name, p.teamId, p.number, p.pos, p.age, p.height, p.weight, p.nation, p.yearsPro,
    ATTR_KEYS.map((k) => p.attrs[k]), TEND_KEYS.map((k) => p.tend[k]), PERSONA_KEYS.map((k) => p.persona[k]),
    p.clutch, r1(p.ca), r1(p.pa), p.caAdj != null ? p.caAdj : null,
    p.contract ? [p.contract.kind, p.contract.salary, p.contract.years, p.contract.type] : null,
    p.fa ? [p.fa.base, p.fa.years] : null,
    p.real ? ['gp', 'min', 'pts', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta'].map((k) => p.real[k]).concat([p.real.team]) : null,
    p.draft ? [p.draft.year, p.draft.round, p.draft.no] : null,
    p.college || null,
  ];
  const data = {
    season: base.season, statsSeason: base.statsSeason,
    fields: 'name,teamId,number,pos,age,height,weight,nation,yearsPro,attrs,tend,persona,clutch,ca,pa,caAdj,contract[kind,salary,years,type],fa[base,years],real[gp,min,pts,oreb,dreb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,team],draft[year,round,no],college',
    players: players.map(pack), fa: base.fa.map(pack), coaches: base.coaches,
  };
  const js = `/* 자동 생성: node data/calibrate.js — 손으로 고치지 마세요.
   2026-27 실제 로스터·계약·감독, 2025-26 기록으로 계산하고 경기 엔진에 맞춰 보정한 능력치 */
(function (root) {
  'use strict';
  const RealData = ${JSON.stringify(data)};
  if (typeof module !== 'undefined' && module.exports) module.exports = RealData;
  else root.RealData = RealData;
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'realdata.js'), js);
  console.log(`→ src/realdata.js (${(js.length / 1024).toFixed(0)}KB)`);
}

function writeReport(lgRows, cors, big, fin, aiCors, AL) {
  const pct = (v) => (v * 100).toFixed(1) + '%';
  const off = big.map((r) => ({ r, d: r.sim.p36.pts - r.real.p36.pts })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 15);
  const top = big.slice().sort((a, b) => b.real.pts - a.real.pts).slice(0, 25);
  const f1 = (v) => (v == null ? '-' : v.toFixed(1));
  const md = `# 보정 리포트 — 실제 2025-26 vs 게임 시뮬레이션

자동 생성: \`node data/calibrate.js\` · ${new Date().toISOString().slice(0, 10)} · 실제 2026-27 로스터로 정규시즌 2번(${fin.games}경기)

## 리그 평균 (팀 한 경기당)

| 항목 | 실제 2025-26 | 게임 | 차이 |
|---|---|---|---|
${lgRows.map((x) => `| ${x.name} | ${fmt(x.real)} | ${fmt(x.sim)} | ${(x.diff * 100).toFixed(1)}% |`).join('\n')}

목표: ±3% 이내.

## 선수별 상관 (2025-26에 1,000분 이상 뛴 ${big.length}명)

| 지표 | 실제 출전 시간으로 | AI 감독 출전 시간으로 | 선수 수 |
|---|---|---|---|
${cors.map((c) => `| ${c.name} | ${c.r.toFixed(3)} | ${aiCors.find((x) => x.k === c.k).r.toFixed(3)} | ${c.n} |`).join('\n')}

- **실제 출전 시간으로:** 각 선수를 2025-26 경기당 출전 시간 비율대로 뛰게 했을 때. 능력치·플레이 성향이 실제 기록을 얼마나 재현하는지 보는 값이고, 목표(0.8 이상)는 이쪽 기준이다.
- **AI 감독 출전 시간으로:** 게임을 그대로 진행할 때. 출전 시간은 게임의 AI 감독이 OVR과 포지션으로 정하므로 실제와 다를 수 있다(부상 없음, 새 팀에서의 역할, 감독 성향은 반영 안 됨). 이때 리그 평균: 득점 ${AL.pts.toFixed(1)}, 3점 시도 ${AL.tpa.toFixed(1)}, 3P% ${(AL.tpm / AL.tpa * 100).toFixed(1)}%, 리바운드 ${(AL.oreb + AL.dreb).toFixed(1)}, 어시스트 ${AL.ast.toFixed(1)}.

## 득점 상위 25명 (36분당)

새 팀에 주전이 몰려 출전 시간 합이 240분을 넘으면 모두 같은 비율로 줄여 뛰게 했다. 그래서 경기당 기록 대신 36분당으로 비교한다.

| 선수 | 팀 | 출전(실제/게임) | 득점 | 3점 시도 | 3P% | 리바운드 | 어시스트 | TS% |
|---|---|---|---|---|---|---|---|---|
${top.map(({ p, real, sim }) => `| ${p.name} | ${p.teamId} | ${f1(real.mpg)} / ${f1(sim.mpg)} | ${f1(real.p36.pts)} / ${f1(sim.p36.pts)} | ${f1(real.p36.tpa)} / ${f1(sim.p36.tpa)} | ${real.p3 == null ? '-' : pct(real.p3)} / ${sim.p3 == null ? '-' : pct(sim.p3)} | ${f1(real.p36.reb)} / ${f1(sim.p36.reb)} | ${f1(real.p36.ast)} / ${f1(sim.p36.ast)} | ${pct(real.ts)} / ${pct(sim.ts)} |`).join('\n')}

## 36분당 득점이 실제와 가장 많이 다른 15명

| 선수 | 팀 | 출전(실제/게임) | 36분당 득점(실제/게임) |
|---|---|---|---|
${off.map(({ r }) => `| ${r.p.name} | ${r.p.teamId} | ${f1(r.real.mpg)} / ${f1(r.sim.mpg)} | ${f1(r.real.p36.pts)} / ${f1(r.sim.p36.pts)} |`).join('\n')}

각 칸은 "실제 / 게임"이다. 게임을 실제로 진행하면 AI 감독이 스타에게 34~38분을 준다(예: 길저스알렉산더·돈치치·웸반야마 경기당 28~32점).
`;
  const dir = path.join(__dirname, '..', 'docs', 'calibration');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '2026-12-10-calibration.md'), md);
  console.log('→ docs/calibration/2026-12-10-calibration.md');
}

module.exports = { runSeasons, teamsFrom, realTargets, simRates, adjust, corr };
if (require.main === module) main();
