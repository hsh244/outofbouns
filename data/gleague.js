/* =========================================================
   2.38 실제 G리그 선수 → src/realgleague.js  (node data/gleague.js)
   자료: data/raw/gleague/ (stats.gleague.nba.com 표, 사용자 드라이브 STATDATA/gleague)
     2526gleague_reg_*  : 2025-26 레귤러 시즌 (합계)
     2627gleague_tip_*  : 2026-27 팁오프 토너먼트 (합계)
     2627gleague_roster : 2026-27 로스터 (Bio 표: 키·몸무게·출신·국적·드래프트)
   방법
   1) 두 시즌 합계를 더해 NBA 선수와 같은 공식(data/build.js initialAttrs)으로 능력치를 낸다.
      G리그 사이트에 없는 추적 기록(돌파·허슬·속도 등)은 비워 둔다(평균으로 계산됨).
   2) NBA 자료(realdata.js)에도 있고 G리그 기록도 있는 선수들로 능력치마다 'G리그 값 → NBA 값' 직선을 맞춘다.
   3) 이미 NBA 로스터·자유계약 자료에 있는 선수는 건너뛴다 (투웨이·G리그 배정 선수).
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const League = require('../src/league.js');
const B = require('./build.js');
const RD = require('../src/realdata.js');

const DIR = path.join(__dirname, 'raw', 'gleague');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;
const { norm, num, ATTR_KEYS } = B;

// 실제 G리그 약자 → 게임의 NBA 팀 ID (산하). 멕시코시티는 NBA 산하가 아니라 자유계약.
const GL_PARENT = {
  WIS: 'MIL', WES: 'NYB', WCB: 'CHI', VAL: 'PHX', TEX: 'DAL', SXF: 'MIA', STO: 'SAC', SLC: 'UTA', SDC: 'LAG', SCW: 'GSS',
  RGV: 'HOU', RCR: 'POR', RAP: 'TOR', OSC: 'ORL', OKL: 'OKC', NOB: 'IND', MNE: 'BOS', MHU: 'MEM', MCC: 'DET', LTN: 'NOH',
  LIN: 'BKN', IWA: 'MIN', GRG: 'DEN', GBO: 'CHA', DEL: 'PHI', CVL: 'LAO', CPS: 'ATL', CLC: 'CLE', CCG: 'WAS', AUS: 'SAL',
  MXC: 'FA', SBL: 'LAO', BHM: 'NOH',
};

// 2.49: 사용자가 직접 정한 선수 (자료를 다시 만들어도 남는다). ovr = 지금 OVR, pot = 잠재 OVR (화면 99점 눈금)
// ovr을 맞출 때는 능력치를 모두 같은 만큼 올려서(경기 엔진은 능력치를 쓴다) CA가 그 OVR이 되게 한다.
const OVERRIDES = {
  'Hyunjung Lee': { ovr: 65, pot: 75 }, // 사용자 요청 "이현중 선수의 포텐을 좀 높게" (2026-12-13)
};
const caForOvr = (ovr) => League.OVR_SCALE.pivotCa + (ovr - League.OVR_SCALE.pivotOvr) / League.OVR_SCALE.slope;

const read = (f) => B.parseCSV(fs.readFileSync(path.join(DIR, f), 'utf8'));
function byHeader(file, fn) {
  if (!fs.existsSync(path.join(DIR, file))) return;
  const rows = read(file);
  const head = rows[0].map((h) => h.trim());
  const ix = (h) => head.indexOf(h);
  for (const r of rows.slice(1)) { const name = r[ix('PLAYER')]; if (name) fn(name, (h) => num(r[ix(h)]), r, ix); }
}
function byPos(file, fn) {
  if (!fs.existsSync(path.join(DIR, file))) return;
  for (const r of read(file).slice(1)) if (r[0]) fn(r[0], r);
}

const BOX = ['gp', 'min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'tov', 'stl', 'blk', 'pf'];
const RATES = ['astPct', 'astTo', 'orebPct', 'drebPct', 'toRatio', 'usg', 'pie', 'defrtg'];
// 한 시즌 기록: 이름 → 합계 (팀을 옮긴 선수는 줄을 더한다)
function loadSeason(pre) {
  const S = new Map();
  const get = (name) => { const k = norm(name); if (!S.has(k)) S.set(k, { name, teams: [] }); return S.get(k); };
  byHeader(`${pre}_trad.csv`, (name, g, r, ix) => {
    const s = get(name);
    const add = { gp: g('GP'), min: g('MIN'), pts: g('PTS'), fgm: g('FGM'), fga: g('FGA'), tpm: g('3PM'), tpa: g('3PA'), ftm: g('FTM'), fta: g('FTA'), oreb: g('OREB'), dreb: g('DREB'), ast: g('AST'), tov: g('TOV'), stl: g('STL'), blk: g('BLK'), pf: g('PF') };
    for (const k of BOX) s[k] = (s[k] || 0) + add[k];
    s.age = g('AGE');
    s.teams.push([r[ix('TEAM')], add.min]);
  });
  // 비율 기록: 출전 시간 가중 평균
  const wavg = (s, k, v, w) => { s[`_${k}w`] = (s[`_${k}w`] || 0) + w; s[`_${k}`] = (s[`_${k}`] || 0) + v * w; };
  byHeader(`${pre}_advanced.csv`, (name, g) => {
    const s = S.get(norm(name)); if (!s) return;
    const w = Math.max(1, g('MIN') * g('GP'));
    wavg(s, 'astPct', g('AST%'), w); wavg(s, 'astTo', g('AST/TO'), w); wavg(s, 'orebPct', g('OREB%'), w); wavg(s, 'drebPct', g('DREB%'), w);
    wavg(s, 'toRatio', g('TO RATIO'), w); wavg(s, 'usg', g('USG%'), w); wavg(s, 'pie', g('PIE'), w); wavg(s, 'defrtg', g('DEFRTG'), w);
  });
  const triple = (s, keys, r, at) => keys.forEach(([m, a], i) => { s[m] = (s[m] || 0) + num(r[at + i * 3]); s[a] = (s[a] || 0) + num(r[at + 1 + i * 3]); });
  byPos(`${pre}_shoot_zone.csv`, (name, r) => { const s = S.get(norm(name)); if (s) triple(s, [['raM', 'raA'], ['pntM', 'pntA'], ['midM', 'midA'], ['lc3M', 'lc3A'], ['rc3M', 'rc3A'], ['a3M', 'a3A']], r, 3); });
  byPos(`${pre}_shoot_5ft.csv`, (name, r) => { const s = S.get(norm(name)); if (s) triple(s, [['lt5M', 'lt5A'], ['f59M', 'f59A'], ['f1014M', 'f1014A'], ['f1519M', 'f1519A']], r, 3); });
  return S;
}
function finishRates(s) {
  for (const k of RATES) if (s[`_${k}w`]) s[k] = s[`_${k}`] / s[`_${k}w`];
  return s;
}
// 두 시즌을 더한 하나의 기록 (능력치 계산용)
function combine(a, b) {
  if (!a) return finishRates(Object.assign({}, b));
  if (!b) return finishRates(Object.assign({}, a));
  const s = { name: a.name, teams: a.teams.concat(b.teams) };
  for (const k of Object.keys(a).concat(Object.keys(b))) {
    if (k === 'name' || k === 'teams' || k === 'age') continue;
    s[k] = (a[k] || 0) + (b[k] || 0);
  }
  return finishRates(s);
}
const statRow = (s, team) => (s ? [s.gp, r1(s.min), s.pts, s.oreb, s.dreb, s.ast, s.stl, s.blk, s.tov, s.fgm, s.fga, s.tpm, s.tpa, s.ftm, s.fta, team] : null);
const mainTeam = (s) => (s && s.teams.length ? s.teams.slice().sort((x, y) => y[1] - x[1])[0][0] : null);

// 'WADE TAYLOR IV' → 'Wade Taylor IV', 'CJ HUNTLEY' → 'CJ Huntley', "JOHNNY O'NEIL" → "Johnny O'Neil"
function properName(n) {
  const word = (w) => {
    if (/^(II|III|IV|V|JR\.?|SR\.?)$/i.test(w)) return /^(JR|SR)/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toUpperCase();
    if (/^[A-Z]{2}$/.test(w) && (!/[AEIOU]/.test(w) || /J$/.test(w))) return w; // CJ, DJ, JD, KJ, PJ, TJ, MJ
    if (/^([A-Z]\.)+$/.test(w)) return w; // A.J.
    return w.split('-').map((part) => part.split(/(['’])/).map((x, i) => (i % 2 ? x : x.charAt(0).toUpperCase() + x.slice(1).toLowerCase())).join('')
      .replace(/^Mc(\p{L})/u, (m, c) => `Mc${c.toUpperCase()}`)).join('-');
  };
  return n.replace(/,\s*/g, ' ').split(/\s+/).filter(Boolean).map(word).join(' ');
}
function heightCm(s) { const m = /^(\d+)-(\d+)/.exec(s || ''); return m ? Math.round((+m[1] * 12 + +m[2]) * 2.54) : null; }
function rposOf(h) { return h >= 211 ? 'C' : h >= 206 ? 'F-C' : h >= 201 ? 'F' : h >= 196 ? 'G-F' : 'G'; }

function build(opts) {
  opts = opts || {};
  const log = opts.quiet ? () => {} : console.log;
  const REG = loadSeason('2526gleague_reg');
  const TIP = loadSeason('2627gleague_tip');
  const all = new Map();
  for (const k of new Set([...REG.keys(), ...TIP.keys()])) all.set(k, combine(REG.get(k), TIP.get(k)));

  // 비교 분포: G리그 300분 이상
  const pool = [...all.values()].filter((s) => s.min >= 300);
  const refs = {
    lTpa: (s) => Math.log1p(B.per36(s, 'tpa')), cs: () => 0.36, lMid: (s) => Math.log1p(B.per36(s, 'midA')), pu: () => 0.4,
    lDrv: () => 0, lDd: () => 0, lSd: () => 0, lPost: () => 0,
    blk: (s) => B.per36(s, 'blk'), stl: (s) => B.per36(s, 'stl'), dreb: (s) => s.drebPct || 0, oreb: (s) => s.orebPct || 0, defrtg: (s) => s.defrtg || 113, defl: () => 0,
    con3: () => 0, con2: () => 0, ast: (s) => s.astPct || 0, astTo: (s) => Math.min(s.astTo || 0, 6), pot: () => 0, sec: () => 0,
    drib: () => 0, lUse: () => 0, toR: (s) => s.toRatio || 12, usg: (s) => s.usg || 18,
    boxD: () => 0, boxO: () => 0, cReb: () => 0, spdOff: () => 4.6, boxAll: () => 0,
    ftr: (s) => (s.fga ? s.fta / s.fga : 0.25), charges: () => 0, lDunk: () => 0,
    pie: (s) => s.pie || 0, mpg: (s) => s.min / Math.max(1, s.gp),
  };
  const R = {};
  for (const [k, f] of Object.entries(refs)) R[k] = B.makeRef(pool, f);

  const glAttrs = (s, pos, h, w) => B.initialAttrs(s, pos, h, w, R);

  // NBA 자료 선수 (이름 → 배열 줄)
  const nba = new Map();
  for (const a of RD.players.concat(RD.fa || [])) nba.set(norm(a[0]), a);
  const posIdx = 3, hIdx = 5, wIdx = 6, attrIdx = 9;

  // 1) 'G리그 값 → NBA 값' 맞추기: NBA 자료에도 있는, G리그 250분 이상 선수
  const pairs = [];
  for (const [k, s] of all) {
    const a = nba.get(k);
    if (!a || s.min < 250) continue;
    const x = glAttrs(s, a[posIdx], a[hIdx], a[wIdx]);
    pairs.push({ name: a[0], pos: a[posIdx], ca: a[13], adj: a[15] || 0, x, y: Object.fromEntries(ATTR_KEYS.map((key, i) => [key, a[attrIdx][i]])), w: Math.min(1, s.min / 800) });
  }
  const FIT = {};
  const SLOPE = opts.slope || 0.7;
  for (const key of ATTR_KEYS) {
    let sw = 0, sx = 0, sy = 0;
    for (const p of pairs) { sw += p.w; sx += p.w * p.x[key]; sy += p.w * p.y[key]; }
    const mx = sx / sw, my = sy / sw;
    let sxx = 0, sxy = 0;
    for (const p of pairs) { sxx += p.w * (p.x[key] - mx) ** 2; sxy += p.w * (p.x[key] - mx) * (p.y[key] - my); }
    // 짝 선수만으로 기울기를 정하면(상관이 약한 능력치) 모두 짝 평균 쪽으로 몰린다 → 기울기는 SLOPE로 고정하고 높이만 짝으로 맞춘다
    void sxy; void sxx;
    const b = SLOPE;
    FIT[key] = { a: my - b * mx, b };
  }
  const ADJ0 = pairs.reduce((t, p) => t + p.w * p.adj, 0) / pairs.reduce((t, p) => t + p.w, 0);
  const toNBA = (x) => Object.fromEntries(ATTR_KEYS.map((k) => [k, clamp(Math.round(FIT[k].a + FIT[k].b * x[k]), 25, 99)]));
  // 맞춤 확인: 짝 선수의 CA 차이
  const caErr = pairs.map((p) => {
    const a = nba.get(norm(p.name || ''));
    void a;
    return 0;
  });
  void caErr;

  // 2) 로스터
  const ro = read('2627gleague_roster.csv');
  const head = ro[0].map((h) => h.trim());
  const ix = (h) => head.indexOf(h);
  const out = [];
  const skipped = [];
  const seen = new Set();
  const report = [];
  for (const r of ro.slice(1)) {
    const name = r[ix('PLAYER')];
    if (!name) continue;
    const k = norm(name);
    if (nba.has(k)) { skipped.push(name); continue; }
    if (seen.has(k)) continue;
    seen.add(k);
    const abbr = r[ix('TEAM')];
    const glTeam = GL_PARENT[abbr] || 'FA';
    const age = num(r[ix('AGE')]) || 23;
    const height = heightCm(r[ix('HEIGHT')]) || 198;
    const weight = Math.round((num(r[ix('WEIGHT')]) || 210) * 0.4536);
    const dy = num(r[ix('DRAFT YEAR')]), dr = num(r[ix('DRAFT ROUND')]), dn = num(r[ix('DRAFT NUMBER')]);
    const yearsPro = dy ? clamp(2026 - dy, 0, 15) : clamp(Math.round((age - 23) * 0.5), 0, 8);
    const s = all.get(k);
    const sReg = REG.get(k), sTip = TIP.get(k);
    const pos = B.pickPos(rposOf(height), height, s || null);
    let attrs;
    const gen = (target) => {
      const rng = B.rngFor(name, 'glgen');
      return League.makePlayer(rng, { pos, target, age: clamp(age, 19, 36), used: new Set(), id: 'tmp', teamId: 'FA', number: null }).attrs;
    };
    if (s && s.min >= 1) {
      attrs = toNBA(glAttrs(s, pos, height, weight));
      if (s.min < 250) { // 기록이 적으면 G리그 평균급(생성 값)과 섞는다
        const g = gen(41);
        const wv = s.min / 250;
        for (const key of ATTR_KEYS) attrs[key] = clamp(Math.round(attrs[key] * wv + g[key] * (1 - wv)), 25, 99);
      }
    } else {
      attrs = gen(dn && dr === 1 ? 46 : 40);
      report.push(`기록 없음 → 생성 값: ${name} (${abbr})`);
    }
    // 키·몸무게로 정해지는 신체 능력은 NBA 선수와 같은 방식이라 위 맞춤에 이미 들어 있다
    // NBA 선수 CA = 능력치 CA + caAdj(영향력). 짝 선수 caAdj 평균에 G리그 영향력(PIE·출전 시간)을 조금 더한다
    const imp = s && s.min >= 100 ? 0.5 * R.pie.z(((s.pie || 0) * s.min + 9 * 300) / (s.min + 300)) + 0.5 * R.mpg.z(s.min / Math.max(1, s.gp)) : -0.5;
    const caAdj = r1(ADJ0 + clamp(imp, -2, 2) * 1.5);
    const ov = OVERRIDES[properName(name)];
    if (ov && ov.ovr != null) { // 목표 OVR이 될 때까지 능력치를 1씩 함께 올리거나 내린다
      const want = caForOvr(ov.ovr - 0.49) + 0.05;  // 반올림해서 정확히 그 OVR이 되는 가장 낮은 CA 근처
      const step = League.computeCA(attrs, pos) + caAdj < want ? 1 : -1;
      for (let k = 0; k < 40 && League.ovrOf(League.computeCA(attrs, pos) + caAdj) !== ov.ovr; k++) {
        for (const key of ATTR_KEYS) attrs[key] = clamp(attrs[key] + step, 25, 99);
      }
      report.push(`사용자 지정 OVR ${ov.ovr}: ${properName(name)}`);
    }
    const ca = r1(League.computeCA(attrs, pos) + caAdj);
    const persona = B.makePersona(name, age, yearsPro, null, '', 0);
    const base = League.makeTend(pos, attrs, null, null);
    const tend = Object.assign({}, base);
    if (s && s.fga >= 40) {
      const t0 = B.initialTend(s, attrs);
      for (const key of ['three', 'mid', 'foul', 'pass']) tend[key] = Math.round((base[key] + t0[key]) / 2);
    }
    const pick = dr === 1 ? dn : null;
    let pa = B.potentialOf(name, age, ca, persona.train, pick);
    if (ov && ov.pot != null) { // 잠재 OVR이 정확히 pot이 되게 (반올림 기준 가운데)
      pa = Math.max(ca, r1(caForOvr(ov.pot)));
      report.push(`사용자 지정 잠재 ${ov.pot}: ${properName(name)}`);
    }
    const clutch = clamp(Math.round(B.rngFor(name, 'clutch').normal(10, 3) + (ca - 45) * 0.08), 1, 20);
    const draft = dy ? [dy, dr || null, dn || null] : null;
    const college = r[ix('COLLEGE')] && r[ix('COLLEGE')] !== 'None' ? r[ix('COLLEGE')].toUpperCase() : null;
    const row = [
      properName(name),
      'FA', null, pos, age, height, weight, B.countryKo(r[ix('COUNTRY')]), yearsPro,
      ATTR_KEYS.map((key) => attrs[key]), League.TEND_KEYS.map((key) => tend[key]), League.PERSONA.map((x) => persona[x.key]),
      clutch, ca, pa, caAdj, null, [r1(League.CAP.minSalary(yearsPro)), 2], null, draft, college,
      glTeam,
      [statRow(sReg, mainTeam(sReg)), statRow(sTip, mainTeam(sTip))],
    ];
    out.push(row);
  }
  log(`짝 caAdj 평균 ${r1(ADJ0)}`);
  log(`G리그 선수 ${out.length}명 (NBA 자료에 이미 있어 건너뜀 ${skipped.length}명), 맞춤 짝 ${pairs.length}명`);
  const cas = out.map((x) => x[13]).sort((a, b) => a - b);
  const q = (p) => cas[Math.floor(p * (cas.length - 1))];
  log(`CA 분포: 최저 ${q(0)} · 10% ${q(0.1)} · 중간 ${q(0.5)} · 90% ${q(0.9)} · 최고 ${q(1)}`);
  if (opts.debug) {
    const m = (xs) => r1(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length));
    const gca = (x, pos) => League.computeCA(x, pos);
    const allX = [...all.values()].filter((s) => s.min >= 250).map((s) => gca(glAttrs(s, 'SG', 198, 95), 'SG'));
    log(`맞춘 뒤 짝 CA ${m(pairs.map((p) => gca(toNBA(p.x), p.pos)))} · 짝 NBA CA를 다시 계산 ${m(pairs.map((p) => gca(p.y, p.pos)))}`);
    log(`G리그 공식 CA: 짝 평균 ${m(pairs.map((p) => gca(p.x, p.pos)))} (NBA 자료 CA ${m(pairs.map((p) => p.ca))}) · 250분 이상 전체 ${m(allX)} (SG 가정)`);
  }
  return { players: out, fit: FIT, pairs: pairs.length, report, skipped };
}

function write(res) {
  const data = {
    season: '2026-27', source: 'stats.gleague.nba.com (2025-26 레귤러 시즌 + 2026-27 팁오프)',
    fields: 'name,teamId,number,pos,age,height,weight,nation,yearsPro,attrs,tend,persona,clutch,ca,pa,caAdj,contract,fa[base,years],real,draft[year,round,no],college,glTeam,greal[2025-26 레귤러, 2026-27 팁오프][gp,min,pts,oreb,dreb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,team]',
    players: res.players,
  };
  const js = `/* 2.38 자동 생성 (node data/gleague.js) — 실제 G리그 선수 (NBA 자료에 없는 선수만). 새 게임에만 쓰인다 */\n(function (root) {\n  'use strict';\n  const RealGLeague = ${JSON.stringify(data)};\n  if (typeof module !== 'undefined' && module.exports) module.exports = RealGLeague;\n  else root.RealGLeague = RealGLeague;\n})(typeof globalThis !== 'undefined' ? globalThis : this);\n`;
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'realgleague.js'), js);
}

if (require.main === module) { const res = build(); write(res); console.log('→ src/realgleague.js'); }
module.exports = { build, GL_PARENT };
