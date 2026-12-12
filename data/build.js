/* =========================================================
   OUT OF BOUNDS 2단계 — 실제 선수 변환 스크립트
   data/raw/ (드라이브 원본 사본) → 선수·계약·감독 자료
   - node data/build.js        : data/out/base.json, data/out/match-report.txt
   - require('./build.js').build() : 결과 객체 (테스트·보정 스크립트가 씀)
   능력치는 2025-26 기록으로 '처음 값'을 계산한다. 경기 엔진에 맞춘 마무리 보정은 calibrate.js가 한다.
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const League = require('../src/league.js');

const RAW = path.join(__dirname, 'raw');
const MANUAL = path.join(__dirname, 'manual');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;
const ATTR_KEYS = League.ATTRS.map((a) => a.key);

/* ---------- CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}
const readCSV = (rel) => parseCSV(fs.readFileSync(path.join(RAW, rel), 'utf8'));
const num = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(/[$,%]/g, '')); return Number.isFinite(x) ? x : 0; };

/* ---------- 이름 · 팀 ---------- */
function norm(n) {
  return String(n).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[.'’,]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}
// NBA 약자 → 게임 팀 ID
const TEAM_ID = { GSW: 'GSS', LAC: 'LAG', LAL: 'LAO', NOP: 'NOH', SAS: 'SAL', NYK: 'NYB', BRK: 'BKN', CHO: 'CHA', PHO: 'PHX' };
const gameTeam = (abbr) => TEAM_ID[abbr] || abbr;

// 이름 하나로 정해지는 랜덤 (같은 선수는 늘 같은 값)
function hashOf(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const rngFor = (name, salt) => League.makeRng((hashOf(name) ^ hashOf(salt || '')) >>> 0);

/* ---------- 2025-26 기록 모으기 ---------- */
function loadStats() {
  const S = new Map();
  const get = (name) => { const k = norm(name); if (!S.has(k)) S.set(k, { name }); return S.get(k); };
  const has = (name) => S.has(norm(name));
  const tableByHeader = (rel, nameCol, fn) => {
    const rows = readCSV(rel);
    const head = rows[0].map((h) => h.trim());
    const ix = (h) => head.indexOf(h);
    for (const r of rows.slice(1)) {
      const name = r[ix(nameCol)];
      if (!name || !has(name)) continue;
      fn(get(name), (h) => num(r[ix(h)]), r, ix);
    }
  };

  // 기본 기록 (누적) — 선수 명단의 기준
  {
    const rows = readCSV('stats/traditional.csv');
    const head = rows[0].map((h) => h.trim());
    const ix = (h) => head.indexOf(h);
    for (const r of rows.slice(1)) {
      const name = r[ix('PLAYER')];
      if (!name) continue;
      const g = (h) => num(r[ix(h)]);
      const prev = S.get(norm(name));
      if (prev && prev.min >= g('MIN')) continue;
      const s = get(name);
      Object.assign(s, {
        team: r[ix('TEAM')], age: g('AGE'), gp: g('GP'), min: g('MIN'), pts: g('PTS'), fgm: g('FGM'), fga: g('FGA'), tpm: g('3PM'), tpa: g('3PA'),
        ftm: g('FTM'), fta: g('FTA'), oreb: g('OREB'), dreb: g('DREB'), ast: g('AST'), tov: g('TOV'), stl: g('STL'), blk: g('BLK'), pf: g('PF'),
      });
    }
  }
  tableByHeader('stats/advanced.csv', 'PLAYER', (s, g) => Object.assign(s, {
    astPct: g('AST%'), astTo: g('AST/TO'), orebPct: g('OREB%'), drebPct: g('DREB%'), toRatio: g('TO RATIO'), ts: g('TS%'), usg: g('USG%'), pie: g('PIE'), poss: g('POSS'), defrtg: g('DEFRTG'), netrtg: g('NETRTG'),
  }));
  // 구역별 슛: 이름, 팀, 나이 뒤로 (성공, 시도, %) × 구역
  {
    const rows = readCSV('stats/byzone.csv');
    for (const r of rows.slice(1)) {
      if (!r[0] || !has(r[0])) continue;
      const s = get(r[0]);
      const z = (i) => [num(r[3 + i * 3]), num(r[4 + i * 3])];
      [s.raM, s.raA] = z(0); [s.pntM, s.pntA] = z(1); [s.midM, s.midA] = z(2);
      [s.c3M, s.c3A] = z(5); [s.a3M, s.a3A] = z(6);
    }
  }
  {
    const rows = readCSV('stats/5ftrange.csv');
    for (const r of rows.slice(1)) {
      if (!r[0] || !has(r[0])) continue;
      const s = get(r[0]);
      s.lt5M = num(r[3]); s.lt5A = num(r[4]); s.f59M = num(r[6]); s.f59A = num(r[7]); s.f1014M = num(r[9]); s.f1014A = num(r[10]); s.f1519M = num(r[12]); s.f1519A = num(r[13]);
    }
  }
  tableByHeader('stats/drives.csv', 'PLAYER', (s, g) => Object.assign(s, { drives: g('DRIVES'), drFgm: g('FGM'), drFga: g('FGA'), drFta: g('FTA'), drPts: g('PTS'), drAst: g('AST'), drTo: g('TO') }));
  tableByHeader('stats/catchshoot.csv', 'PLAYER', (s, g) => Object.assign(s, { csFga: g('FGA'), cs3m: g('3PM'), cs3a: g('3PA') }));
  tableByHeader('stats/pullup.csv', 'PLAYER', (s, g) => Object.assign(s, { puFga: g('FGA'), puFgm: g('FGM'), pu3m: g('3PM'), pu3a: g('3PA') }));
  tableByHeader('stats/offensivepost.csv', 'PLAYER', (s, g) => Object.assign(s, { postPoss: g('POSS'), postPpp: g('PPP'), postFgm: g('FGM'), postFga: g('FGA'), postTov: g('TOV FREQ%') }));
  tableByHeader('stats/deffensivepost.csv', 'PLAYER', (s, g) => Object.assign(s, { dpostPoss: g('POSS'), dpostPpp: g('PPP') }));
  tableByHeader('stats/isol.csv', 'PLAYER', (s, g) => Object.assign(s, { isoPoss: g('POSS'), isoPpp: g('PPP'), isoTov: g('TOV FREQ%') }));
  tableByHeader('stats/PnRballhandle.csv', 'PLAYER', (s, g) => Object.assign(s, { pnrPoss: g('POSS'), pnrPpp: g('PPP'), pnrTov: g('TOV FREQ%') }));
  tableByHeader('stats/touch.csv', 'PLAYER', (s, g) => Object.assign(s, { touches: g('TOUCHES'), top: g('TIME OF POSS'), secTouch: g('AVG SEC PER TOUCH'), dribTouch: g('AVG DRIB PER TOUCH'), postUps: g('POST UPS'), paintTouch: g('PAINT TOUCHES'), elbow: g('ELBOW TOUCHES') }));
  tableByHeader('stats/passing.csv', 'PLAYER', (s, g) => Object.assign(s, { passes: g('PASSES MADE'), potAst: g('POTENTIAL AST'), astPtsCr: g('AST PTS CREATED'), secAst: g('SECONDARY AST') }));
  tableByHeader('stats/rebounds.csv', 'PLAYER', (s, g) => Object.assign(s, { cReb: g('CONTESTED REB'), rebCh: g('REB CHANCES'), trMin: g('MIN') }));
  tableByHeader('stats/boxout.csv', 'PLAYER', (s, g) => Object.assign(s, { boxO: g('OFF BOX OUTS'), boxD: g('DEF BOX OUTS'), boxMin: g('MIN') }));
  tableByHeader('stats/hutsle.csv', 'PLAYER', (s, g) => Object.assign(s, { defl: g('DEFLECTIONS'), loose: g('LOOSE BALLS RECOVERED'), charges: g('CHARGES DRAWN'), con2: g('CONTESTED 2PT SHOTS'), con3: g('CONTESTED 3PT SHOTS'), screenAst: g('SCREEN ASSISTS'), huMin: g('MIN') }));
  tableByHeader('stats/def6ft.csv', 'PLAYER', (s, g) => Object.assign(s, { d6Fga: g('DFGA'), d6Diff: g('DIFF%') }));
  tableByHeader('stats/def3pt.csv', 'PLAYER', (s, g) => Object.assign(s, { d3Fga: g('DFGA'), d3Diff: g('DIFF%') }));
  tableByHeader('stats/spddis.csv', 'PLAYER', (s, g) => Object.assign(s, { spdOff: g('AVG SPEED OFF'), spdDef: g('AVG SPEED DEF'), spd: g('AVG SPEED'), miles: g('DIST. MILES'), spdMin: g('MIN') }));
  tableByHeader('stats/bios.csv', 'PLAYER', (s, g, r, ix) => Object.assign(s, { country: r[ix('COUNTRY')], draftYear: g('DRAFT YEAR'), draftRound: g('DRAFT ROUND'), draftNo: g('DRAFT NUMBER'), bioWeight: g('WEIGHT') }));
  // 덩크: 한 줄 = 덩크 하나. 열 5 덩크 점수, 10 점프 높이(인치), 12 도약 거리(피트), 18 풋백
  {
    const rows = readCSV('stats/dunk.csv');
    for (const r of rows.slice(1)) {
      if (!r[0] || !has(r[0])) continue;
      const s = get(r[0]);
      s.dunks = (s.dunks || 0) + 1;
      const takeoff = num(r[12]);
      if (takeoff >= 4) s.dDunks = (s.dDunks || 0) + 1; else s.sDunks = (s.sDunks || 0) + 1;
      const vert = num(r[10]);
      if (vert > 0) { s.vertSum = (s.vertSum || 0) + vert; s.vertN = (s.vertN || 0) + 1; }
    }
  }
  for (const s of S.values()) if (s.min == null) S.delete(norm(s.name)); // 기본 기록 없는 줄은 버린다
  return S;
}

/* ---------- 로스터 · 계약 ---------- */
const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
function ageAt(birth, y, m, d) { // birth "MAR 30, 2003"
  const mm = /^([A-Z]{3}) (\d+), (\d{4})/.exec(birth || '');
  if (!mm) return null;
  const by = +mm[3], bm = MONTHS[mm[1]], bd = +mm[2];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
function heightCm(s) { const m = /^(\d+)-(\d+)/.exec(s || ''); return m ? Math.round((+m[1] * 12 + +m[2]) * 2.54) : null; }
function loadRosters() {
  const out = [];
  for (const f of fs.readdirSync(path.join(RAW, 'roster')).filter((x) => x.endsWith('_player.csv')).sort()) {
    const team = gameTeam(f.slice(0, 3));
    for (const r of readCSV('roster/' + f).slice(1)) {
      const how = r[9] || '';
      out.push({
        name: r[0].trim(), teamId: team, number: /\d/.test(r[1] || '') ? +r[1].replace('#', '') : null, rpos: r[2], height: heightCm(r[3]), weight: Math.round(num(r[4]) * 0.4536),
        birth: r[5], rosterAge: num(r[6]), yearsPro: r[7] === 'R' ? 0 : num(r[7]), college: r[8], how,
      });
    }
  }
  return out;
}
function loadContracts() {
  const rows = readCSV('stats/playercontract.csv');
  const head = rows[1];
  const C = new Map();
  for (const r of rows.slice(2)) {
    if (!r[1]) continue;
    const years = [];
    for (let i = 3; i <= 8; i++) { const v = num(r[i]); if (v > 0) years.push(v / 1e6); else break; }
    if (!years.length) continue;
    C.set(norm(r[1]), { team: gameTeam(r[2]), salaries: years.map(r1), guaranteed: num(r[9]) / 1e6, bbref: r[10] });
  }
  void head;
  return C;
}

/* ---------- 비교용 통계 ---------- */
function makeRef(list, f) {
  const xs = list.map(f).filter((v) => Number.isFinite(v));
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length) || 1;
  return { m, sd, z: (v) => (Number.isFinite(v) ? (v - m) / sd : 0) };
}
const per36 = (s, k) => (s.min > 0 ? ((s[k] || 0) * 36) / s.min : 0);
const rate = (made, att, prior, k) => ((made || 0) + prior * k) / ((att || 0) + k);
const toAttr = (z, mid, sd) => clamp(Math.round(mid + z * sd), 25, 99);

/* ---------- 포지션 ---------- */
function pickPos(rpos, h, s) {
  const astP = s ? s.astPct || 0 : 0;
  const tpaRate = s && s.fga > 0 ? s.tpa / s.fga : 0.3;
  if (rpos === 'C' || rpos === 'C-F') return 'C';
  if (rpos === 'F-C') return h >= 211 && tpaRate < 0.25 ? 'C' : 'PF';
  if (rpos === 'F') return h >= 208 ? 'PF' : h <= 201 ? 'SF' : tpaRate > 0.38 && astP < 14 ? 'SF' : 'PF';
  if (rpos === 'G') return astP >= 22 || h <= 190 ? 'PG' : 'SG';
  if (rpos === 'G-F' || rpos === 'F-G') return h <= 198 ? 'SG' : 'SF';
  return h >= 210 ? 'C' : h >= 205 ? 'PF' : h >= 199 ? 'SF' : h >= 193 ? 'SG' : 'PG';
}

/* ---------- 능력치 (처음 값) ---------- */
// ref: 500분 이상 선수들의 분포. 기록이 적은 선수는 리그 평균(또는 볼륨에 맞는 기대값) 쪽으로 당긴다.
function initialAttrs(s, pos, h, w, R) {
  const z = (k, v) => R[k].z(v);
  const tpa36 = per36(s, 'tpa');
  // 3점: 적게 쏘는 선수는 못 쏜다고 본다 (기대 성공률이 볼륨에 따라 0.28~0.36)
  const prior3 = 0.28 + 0.08 * clamp(tpa36 / 5, 0, 1);
  const p3 = rate(s.tpm, s.tpa, prior3, 120);
  const three = 0.85 * (p3 - 0.355) / 0.035 + 0.45 * z('lTpa', Math.log1p(tpa36)) + 0.15 * z('cs', rate(s.cs3m, s.cs3a, prior3, 80));
  const midRate = rate(s.midM, s.midA, 0.40, 60);
  const mid = 0.8 * (midRate - 0.42) / 0.05 + 0.35 * z('lMid', Math.log1p(per36(s, 'midA'))) + 0.2 * z('pu', rate(s.puFgm, s.puFga, 0.40, 60));
  const ft = (rate(s.ftm, s.fta, 0.74, 40) - 0.78) / 0.08;
  const raRate = rate(s.raM, s.raA, 0.62, 50);
  const pntRate = rate(s.pntM, s.pntA, 0.43, 40);
  const close = 0.55 * (pntRate - 0.44) / 0.06 + 0.45 * (rate(s.lt5M, s.lt5A, 0.6, 50) - 0.62) / 0.07;
  const layup = 0.45 * (rate(s.drFgm, s.drFga, 0.48, 40) - 0.49) / 0.06 + 0.3 * (raRate - 0.64) / 0.07 + 0.35 * z('lDrv', Math.log1p(per36(s, 'drives')));
  const dunk36 = per36(s, 'dunks');
  const vertIn = s.vertN ? s.vertSum / s.vertN : null;
  const ddunk = 0.6 * z('lDd', Math.log1p(per36(s, 'dDunks'))) + 0.25 * (vertIn != null ? (vertIn - 28) / 4 : -0.3) + 0.15 * (raRate - 0.64) / 0.07;
  const sdunk = 0.55 * z('lSd', Math.log1p(per36(s, 'sDunks'))) + 0.25 * (raRate - 0.64) / 0.07 + 0.2 * (h - 203) / 8;
  const postPpp = s.postPoss ? (s.postPpp * s.postPoss + 0.95 * 25) / (s.postPoss + 25) : 0.85;
  const post = 0.5 * (postPpp - 0.95) / 0.12 + 0.35 * z('lPost', Math.log1p(per36(s, 'postUps'))) + 0.15 * (w - 105) / 12;

  const blk36 = per36(s, 'blk'), stl36 = per36(s, 'stl');
  const d6 = s.d6Fga ? (s.d6Diff * s.d6Fga) / (s.d6Fga + 150) : 0;
  const d3 = s.d3Fga ? (s.d3Diff * s.d3Fga) / (s.d3Fga + 150) : 0;
  const dpost = s.dpostPoss ? ((s.dpostPpp - 0.95) * s.dpostPoss) / (s.dpostPoss + 30) : 0;
  const intD = 0.35 * (-d6 / 4) + 0.3 * z('blk', blk36) + 0.1 * (-dpost / 0.12) + 0.15 * (h - 203) / 8 + 0.15 * z('dreb', s.drebPct || 0) - 0.1 * z('defrtg', s.defrtg || 113);
  const perD = 0.25 * (-d3 / 4) + 0.3 * z('defl', per36(s, 'defl')) + 0.2 * z('stl', stl36) + 0.15 * z('con3', per36(s, 'con3')) - 0.15 * z('defrtg', s.defrtg || 113);
  const stl = 0.75 * z('stl', stl36) + 0.25 * z('defl', per36(s, 'defl'));
  const blk = 0.85 * z('blk', blk36) + 0.15 * z('con2', per36(s, 'con2'));

  const pass = 0.45 * z('ast', s.astPct || 0) + 0.2 * z('astTo', Math.min(s.astTo || 0, 6)) + 0.2 * z('pot', per36(s, 'potAst')) + 0.15 * z('sec', per36(s, 'secAst'));
  const ballUse = (s.pnrPoss || 0) + (s.isoPoss || 0);
  const handle = 0.4 * z('drib', s.dribTouch || 0) + 0.35 * z('lUse', Math.log1p((ballUse * 36) / Math.max(1, s.min))) - 0.1 * z('toR', s.toRatio || 12) + 0.2 * z('usg', s.usg || 18) + 0.15 * z('ast', s.astPct || 0) + 0.1 * z('lDrv', Math.log1p(per36(s, 'drives')));

  const dreb = 0.75 * z('dreb', s.drebPct || 0) + 0.15 * z('boxD', per36(s, 'boxD')) + 0.1 * z('cReb', per36(s, 'cReb'));
  const oreb = 0.85 * z('oreb', s.orebPct || 0) + 0.15 * z('boxO', per36(s, 'boxO'));

  const spd = 0.4 * z('spdOff', s.spdOff || 4.6) - 0.35 * (w - 100) / 12 + 0.25 * z('lDrv', Math.log1p(per36(s, 'drives')));
  const agi = -0.35 * (h - 201) / 8 - 0.2 * (w - 100) / 12 + 0.25 * z('defl', per36(s, 'defl')) + 0.2 * z('stl', stl36);
  const str = 0.55 * (w - 100) / 12 + 0.2 * z('boxAll', per36(s, 'boxD') + per36(s, 'boxO')) + 0.15 * z('ftr', s.fga ? s.fta / s.fga : 0.25) + 0.1 * z('charges', per36(s, 'charges'));
  const vert = 0.35 * (vertIn != null ? (vertIn - 28) / 4 : -0.3) + 0.25 * z('lDunk', Math.log1p(dunk36)) + 0.2 * (z('blk', blk36) - (h - 203) / 8 * 0.6) + 0.2 * (z('oreb', s.orebPct || 0) - (h - 203) / 8 * 0.6);

  const raw = { close, layup, ddunk, sdunk, post, mid, three, ft, intD, perD, stl, blk, pass, handle, dreb, oreb, spd, agi, str, vert };
  // 2K식 분포: 평균 약 60, 1표준편차 약 13
  const SD = { three: 14, ft: 12, pass: 14, handle: 13, dreb: 14, oreb: 14, blk: 14, stl: 13 };
  const MID = { three: 70, mid: 70 }; // 2.10 엔진 기준점(슈팅 약 80)에 가깝게 시작
  const attrs = {};
  for (const k of ATTR_KEYS) attrs[k] = toAttr(raw[k], MID[k] || 60, SD[k] || 12);
  return attrs;
}

/* ---------- 플레이 성향 (처음 값, 0~100) ---------- */
function initialTend(s, attrs) {
  const fga = Math.max(1, s.fga);
  const t36 = (k) => per36(s, k);
  const cutRim = Math.max(0, (s.raA || 0) - (s.drFga || 0) * 0.6 - (s.postFga || 0) * 0.4);
  const t = {
    three: (s.tpa / fga) * 150,
    mid: ((s.midA || 0) / fga) * 260,
    drive: t36('drives') * 4.2,
    post: t36('postUps') * 9,
    pnr: (((s.pnrPoss || 0) * 36) / Math.max(1, s.min)) * 9,
    iso: (((s.isoPoss || 0) * 36) / Math.max(1, s.min)) * 16,
    cut: ((cutRim * 36) / Math.max(1, s.min)) * 9,
    trans: 35 + (attrs.spd - 60) * 0.8 + t36('stl') * 6,
    foul: (s.fta / fga) * 150,
    pass: (s.astPct || 10) * 2.2,
  };
  for (const k of League.TEND_KEYS) t[k] = clamp(Math.round(t[k]), 0, 100);
  return t;
}

/* ---------- 성향 7개 ---------- */
function tenureOf(how, teamCode) {
  const m = /(\d{2})\/(\d{2})\/(\d{2})$/.exec(how);
  const pick = /PICK IN (\d{4}) DRAFT/.exec(how);
  if (pick) return { years: 2026 - +pick[1], drafted: true };
  if (m) return { years: Math.max(0, 2026 - (2000 + +m[3])), drafted: false };
  void teamCode;
  return { years: 0, drafted: false };
}
function makePersona(name, age, yearsPro, s, how, impact) {
  const rng = rngFor(name, 'persona');
  const c20 = (v) => clamp(Math.round(v), 1, 20);
  const ten = tenureOf(how);
  const gp = s ? s.gp : null, mpg = s && s.gp ? s.min / s.gp : null;
  const dur = gp != null ? 3 + 12 * (gp / 82) + (mpg - 22) * 0.18 - Math.max(0, age - 30) * 0.4 + rng.normal(0, 1.2) : rng.normal(9, 2.5);
  return {
    pro: c20(rng.normal(10.5, 3) + (yearsPro >= 10 ? 2 : 0) + (impact || 0) * 0.8),
    train: c20(rng.normal(11, 3.5) + (age <= 24 ? 1 : 0)),
    loyal: c20(6.5 + Math.min(ten.years, 8) * 1.1 + (ten.drafted && ten.years >= 3 ? 2.5 : 0) + rng.normal(0, 2.5)),
    money: c20(rng.normal(10, 3.8)),
    lead: c20(3 + (age - 21) * 0.55 + Math.min(yearsPro, 15) * 0.25 + Math.max(0, impact || 0) * 1.6 + rng.normal(0, 2)),
    adapt: c20(rng.normal(10, 3.3)),
    dur: c20(dur),
  };
}

/* ---------- 신상 · 국적 ---------- */
const COUNTRY_KO = {
  USA: '미국', CANADA: '캐나다', FRANCE: '프랑스', AUSTRALIA: '호주', SERBIA: '세르비아', GERMANY: '독일', SPAIN: '스페인', NIGERIA: '나이지리아',
  LITHUANIA: '리투아니아', GREECE: '그리스', SLOVENIA: '슬로베니아', BRAZIL: '브라질', JAPAN: '일본', 'SOUTH KOREA': '대한민국', CAMEROON: '카메룬',
  CROATIA: '크로아티아', TURKEY: '튀르키예', TURKIYE: '튀르키예', LATVIA: '라트비아', 'DOMINICAN REPUBLIC': '도미니카공화국', ITALY: '이탈리아',
  ISRAEL: '이스라엘', 'BOSNIA AND HERZEGOVINA': '보스니아', MONTENEGRO: '몬테네그로', SENEGAL: '세네갈', SUDAN: '수단', 'SOUTH SUDAN': '남수단',
  'NEW ZEALAND': '뉴질랜드', FINLAND: '핀란드', SWITZERLAND: '스위스', UKRAINE: '우크라이나', 'CZECH REPUBLIC': '체코', CZECHIA: '체코', GEORGIA: '조지아',
  BAHAMAS: '바하마', JAMAICA: '자메이카', 'UNITED KINGDOM': '영국', 'GREAT BRITAIN': '영국', ENGLAND: '영국', AUSTRIA: '오스트리아', CHINA: '중국',
  'DR CONGO': '콩고민주공화국', 'DEMOCRATIC REPUBLIC OF THE CONGO': '콩고민주공화국', CONGO: '콩고', ANGOLA: '앙골라', MALI: '말리', SWEDEN: '스웨덴',
  NETHERLANDS: '네덜란드', BELGIUM: '벨기에', POLAND: '폴란드', RUSSIA: '러시아', ARGENTINA: '아르헨티나', 'PUERTO RICO': '푸에르토리코', HAITI: '아이티',
  'SAINT LUCIA': '세인트루시아', GUINEA: '기니', GHANA: '가나', 'IVORY COAST': '코트디부아르', EGYPT: '이집트', PORTUGAL: '포르투갈', DENMARK: '덴마크',
  ESTONIA: '에스토니아', NORWAY: '노르웨이', MEXICO: '멕시코', VENEZUELA: '베네수엘라', PHILIPPINES: '필리핀', 'BURKINA FASO': '부르키나파소', ICELAND: '아이슬란드',
};
const countryKo = (c) => (c ? COUNTRY_KO[String(c).toUpperCase()] || c : '미국');

/* ---------- 잠재력 · 클러치 ---------- */
function potentialOf(name, age, ca, train, pick) {
  const rng = rngFor(name, 'pa');
  let g = 0;
  if (age <= 20) g = rng.uni(10, 24);
  else if (age <= 22) g = rng.uni(5, 16);
  else if (age <= 24) g = rng.uni(2, 9);
  else if (age <= 26) g = rng.uni(0, 4);
  else if (age <= 28) g = rng.uni(0, 1.5);
  if (g > 0) g += (train - 10) * 0.5 + (pick ? Math.max(0, 15 - pick) * 0.35 : 0);
  return r1(clamp(ca + g, ca, 97));
}

/* ---------- 기록 없는 선수 (신인 · 결장) ---------- */
function rookieTarget(pick) {
  if (!pick) return 41;
  if (pick <= 30) return 56 - (pick - 1) * 0.36; // 1순위 56 → 30순위 45.6
  return 45 - (pick - 31) * 0.18; // 2라운드
}

/* ---------- 메인 ---------- */
function build(opts) {
  opts = opts || {};
  const log = opts.quiet ? () => {} : console.log;
  const S = loadStats();
  const roster = loadRosters();
  const C = loadContracts();
  const proxy = JSON.parse(fs.readFileSync(path.join(MANUAL, 'proxy.json'), 'utf8'));
  const coachMeta = JSON.parse(fs.readFileSync(path.join(MANUAL, 'coaches.json'), 'utf8'));
  const report = [];

  // 결장 선수의 대체 기록 → 같은 모양(누적)으로
  for (const [name, x] of Object.entries(proxy)) {
    if (name.startsWith('_')) continue;
    const k = norm(name);
    if (S.has(k)) continue;
    const g = x.gp, tot = (v) => v * g;
    S.set(k, {
      name, proxy: true, gp: g, min: tot(x.mpg), pts: tot(x.pts), fgm: tot(x.fgm), fga: tot(x.fga), tpm: tot(x.tpm), tpa: tot(x.tpa), ftm: tot(x.ftm), fta: tot(x.fta),
      oreb: tot(x.oreb), dreb: tot(x.dreb), ast: tot(x.ast), tov: tot(x.tov), stl: tot(x.stl), blk: tot(x.blk), astPct: x.astPct, usg: x.usg,
      astTo: x.ast / Math.max(0.1, x.tov), toRatio: (x.tov / (x.fga + 0.44 * x.fta + x.ast + x.tov)) * 100,
      orebPct: x.oreb * 2.3, drebPct: x.dreb * 2.6 * (36 / x.mpg),
    });
  }

  // 비교 분포: 500분 이상
  const pool = [...S.values()].filter((s) => s.min >= 500 && !s.proxy);
  const R = {};
  const refs = {
    lTpa: (s) => Math.log1p(per36(s, 'tpa')), cs: (s) => rate(s.cs3m, s.cs3a, 0.34, 80), lMid: (s) => Math.log1p(per36(s, 'midA')), pu: (s) => rate(s.puFgm, s.puFga, 0.4, 60),
    lDrv: (s) => Math.log1p(per36(s, 'drives')), lDd: (s) => Math.log1p(per36(s, 'dDunks')), lSd: (s) => Math.log1p(per36(s, 'sDunks')), lPost: (s) => Math.log1p(per36(s, 'postUps')),
    blk: (s) => per36(s, 'blk'), stl: (s) => per36(s, 'stl'), dreb: (s) => s.drebPct || 0, oreb: (s) => s.orebPct || 0, defrtg: (s) => s.defrtg || 113, defl: (s) => per36(s, 'defl'),
    con3: (s) => per36(s, 'con3'), con2: (s) => per36(s, 'con2'), ast: (s) => s.astPct || 0, astTo: (s) => Math.min(s.astTo || 0, 6), pot: (s) => per36(s, 'potAst'), sec: (s) => per36(s, 'secAst'),
    drib: (s) => s.dribTouch || 0, lUse: (s) => Math.log1p((((s.pnrPoss || 0) + (s.isoPoss || 0)) * 36) / Math.max(1, s.min)), toR: (s) => s.toRatio || 12, usg: (s) => s.usg || 18,
    boxD: (s) => per36(s, 'boxD'), boxO: (s) => per36(s, 'boxO'), cReb: (s) => per36(s, 'cReb'), spdOff: (s) => s.spdOff || 4.6, boxAll: (s) => per36(s, 'boxD') + per36(s, 'boxO'),
    ftr: (s) => (s.fga ? s.fta / s.fga : 0.25), charges: (s) => per36(s, 'charges'), lDunk: (s) => Math.log1p(per36(s, 'dunks')),
    pie: (s) => s.pie || 0, mpg: (s) => s.min / Math.max(1, s.gp),
  };
  for (const [k, f] of Object.entries(refs)) R[k] = makeRef(pool, f);
  // 영향력: PIE(출전 시간으로 당김) 45% + 경기당 출전 시간 55%
  const impactOf = (s) => {
    if (!s) return -1;
    const pie = (s.pie != null ? s.pie * s.min + 9 * 400 : 9 * 400) / (s.min + 400);
    // 감독이 주는 출전 시간이 수비·궂은일처럼 기록에 덜 잡히는 가치를 담는다
    return 0.45 * R.pie.z(pie) + 0.55 * R.mpg.z(s.min / Math.max(1, s.gp));
  };

  const used = new Set();
  const players = [];
  let seq = 0;
  function makeFromStats(base, s) {
    const pos = pickPos(base.rpos, base.height, s);
    const attrs = initialAttrs(s, pos, base.height, base.weight, R);
    const tend = initialTend(s, attrs);
    if (s.proxy) { // 대체 기록엔 추적 자료가 없다 → 박스스코어로 알 수 있는 것만 쓰고 나머지는 연봉 수준의 생성 값
      const c = base.salary || 10;
      const g = makeGeneric(base, clamp(invMarket(c) - 10, 45, 78), pos);
      const BOX = ['three', 'ft', 'stl', 'blk', 'pass', 'dreb', 'oreb'];
      for (const k of ATTR_KEYS) if (!BOX.includes(k)) attrs[k] = g.attrs[k];
      attrs.handle = clamp(Math.round(g.attrs.handle + ((s.usg || 20) - 20) * 0.8 + ((s.astPct || 15) - 15) * 0.3), 25, 99);
      const b = League.makeTend(pos, attrs, null, null);
      for (const k of ['mid', 'drive', 'post', 'pnr', 'iso', 'cut']) tend[k] = b[k];
    }
    return { pos, attrs, tend };
  }
  function makeGeneric(base, target, pos) {
    const rng = rngFor(base.name, 'gen');
    const p = League.makePlayer(rng, { pos, target, age: clamp(base.age, 19, 36), used: new Set(), id: 'tmp', teamId: base.teamId, number: null });
    return { pos, attrs: p.attrs, tend: p.tend };
  }

  function finish(base, s, made, extra) {
    const imp = impactOf(s);
    const persona = makePersona(base.name, base.age, base.yearsPro, s && !s.proxy ? s : null, base.how || '', imp);
    const ca = r1(League.computeCA(made.attrs, made.pos));
    const pick = extra && extra.pick;
    const clutch = clamp(Math.round(rngFor(base.name, 'clutch').normal(10, 3) + (ca - 60) * 0.08 + imp * 0.6), 1, 20);
    const p = {
      id: `r${++seq}`, name: base.name, teamId: base.teamId, number: base.number, pos: made.pos, age: base.age, height: base.height, weight: base.weight,
      nation: countryKo(s && s.country), college: base.college || null, how: base.how || null,
      archetype: null, attrs: made.attrs, ca, pa: potentialOf(base.name, base.age, ca, persona.train, pick),
      persona, tend: made.tend, clutch, yearsPro: base.yearsPro, real: null,
    };
    if (s && !s.proxy) p.real = { gp: s.gp, min: r1(s.min), pts: s.pts, oreb: s.oreb, dreb: s.dreb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov, fgm: s.fgm, fga: s.fga, tpm: s.tpm, tpa: s.tpa, ftm: s.ftm, fta: s.fta, team: gameTeam(s.team) };
    if (s && s.draftYear) p.draft = { year: s.draftYear, round: s.draftRound || null, no: s.draftNo || null };
    else if (pick) p.draft = { year: extra.draftYear, round: pick <= 30 ? 1 : 2, no: pick };
    used.add(p.name);
    Object.defineProperty(p, '_s', { value: s || null, enumerable: false, writable: true });
    return p;
  }
  const faList = [];
  const fa0 = () => faList;

  for (const b of roster) {
    b.age = ageAt(b.birth, 2026, 9, 20) || b.rosterAge;
    const s = S.get(norm(b.name));
    const con0 = C.get(norm(b.name));
    if (con0) b.salary = con0.salaries[0];
    const pickM = /#(\d+) PICK IN (\d{4}) DRAFT/.exec(b.how);
    const pick = pickM ? +pickM[1] : null;
    let made, extra = null;
    if (s && s.min >= 1) {
      made = makeFromStats(b, s);
      if (s.min < 250) { // 기록이 너무 적으면 생성 값과 섞는다
        const g = makeGeneric(b, 46, made.pos);
        const wv = s.min / 250;
        for (const k of ATTR_KEYS) made.attrs[k] = clamp(Math.round(made.attrs[k] * wv + g.attrs[k] * (1 - wv)), 25, 99);
      }
    } else {
      const pos = pickPos(b.rpos, b.height, null);
      const con = C.get(norm(b.name));
      let target;
      if (pickM && +pickM[2] >= 2025) { target = rookieTarget(pick); extra = { pick, draftYear: +pickM[2] }; }
      else if (con && con.salaries[0] > 3) target = clamp(invMarket(con.salaries[0]) - 3, 45, 80);
      else target = 44 + Math.min(b.yearsPro, 6) * 0.8;
      made = makeGeneric(b, target, pos);
      report.push(`기록 없음 → ${pickM && +pickM[2] >= 2025 ? `${pickM[2]} ${pick}순위 신인` : '연봉/경력 추정'}: ${b.name} (${b.teamId}) 목표 ${r1(target)}`);
    }
    // 키·몸무게를 실제 값에 맞춘 뒤 마무리
    const p = finish(b, s, made, extra);
    players.push(p);
  }

  // FA: 2025-26 출전, 2026-27 로스터에 없음
  const onRoster = new Set(players.map((p) => norm(p.name)));
  const fa = faList;
  for (const s of S.values()) {
    if (s.proxy || onRoster.has(norm(s.name)) || s.min < 300 || s.age + 1 > 37) continue;
    const b = { name: s.name, teamId: 'FA', number: null, rpos: null, height: null, weight: null, age: s.age + 1, yearsPro: 0, how: '' };
    // 신상이 없으니 기록으로 추정: 키는 리바운드·블록·3점 비중으로
    const big = clamp(0.5 * R.dreb.z(s.drebPct || 0) + 0.3 * R.blk.z(per36(s, 'blk')) - 0.3 * R.lTpa.z(Math.log1p(per36(s, 'tpa'))) + 0.2 * R.oreb.z(s.orebPct || 0), -2, 2.5);
    b.height = Math.round(201 + big * 6.5);
    b.weight = Math.round(s.bioWeight ? s.bioWeight * 0.4536 : 100 + big * 8);
    b.yearsPro = s.draftYear ? clamp(2026 - s.draftYear, 1, 20) : clamp(s.age - 21, 1, 18);
    b.rpos = b.height >= 210 ? 'C' : b.height >= 205 ? 'F-C' : b.height >= 199 ? 'F' : b.height >= 194 ? 'G-F' : 'G';
    const made = makeFromStats(b, s);
    const p = finish(b, s, made, null);
    p.contract = null;
    p.id = `rf${fa.length + 1}`;
    fa.push(p);
  }

  // 영향력 → OVR: 기록 있는 선수를 영향력 순으로 세워, 가상 리그의 OVR 분포에 그대로 옮긴다
  const genCA = [];
  for (const seed of [11, 22, 33, 44, 55]) for (const q of League.generateLeague(seed).players) genCA.push(q.ca);
  genCA.sort((a, b) => b - a);
  const withStats = players.concat(fa).filter((p) => p._s && !p._s.proxy);
  withStats.sort((a, b) => impactOf(b._s) - impactOf(a._s));
  // 가상 리그 450명 = 실제 로스터의 기록 있는 선수들. 그 아래(주로 FA)는 가장 낮은 값에서 조금씩 더 낮게
  const nRoster = players.filter((p) => p._s && !p._s.proxy).length;
  withStats.forEach((p, i) => {
    const idx = Math.floor((i * genCA.length) / nRoster);
    p._target = idx < genCA.length ? genCA[idx] : genCA[genCA.length - 1] - (idx - genCA.length) * 0.01;
  });
  for (const p of players) {
    if (p._s && p._s.proxy) { const c = C.get(norm(p.name)); p._target = clamp(invMarket(c ? c.salaries[0] : 10) - 2, 50, 88); }
  }
  for (const p of players.concat(fa)) {
    if (p._target == null) continue;
    const ca0 = League.computeCA(p.attrs, p.pos);
    p.caAdj = r1(p._target - ca0);
    p.ca = r1(p._target);
    p.pa = potentialOf(p.name, p.age, p.ca, p.persona.train, p.draft && p.draft.year >= 2024 ? p.draft.no : null);
    p.clutch = clamp(Math.round(rngFor(p.name, 'clutch').normal(10, 3) + (p.ca - 60) * 0.08), 1, 20);
  }

  fa.sort((a, b) => b.ca - a.ca);
  for (const p of fa) p.fa = { base: r1(Math.max(League.CAP.minSalary(p.yearsPro), League.marketValue(p.ca) * 0.75)), years: p.age >= 32 ? 1 : 2 };
  for (const p of players.concat(fa)) delete p._target;

  // 계약
  for (const t of new Set(players.map((p) => p.teamId))) {
    const ps = players.filter((p) => p.teamId === t);
    const withC = ps.filter((p) => C.has(norm(p.name))).sort((a, b) => C.get(norm(b.name)).salaries[0] - C.get(norm(a.name)).salaries[0]);
    const std = withC.slice(0, 15);
    const rest = ps.filter((p) => !std.includes(p));
    for (const p of std) {
      const c = C.get(norm(p.name));
      const rookie = p.draft && p.draft.round === 1 && p.draft.year >= 2023 && p.yearsPro <= 3;
      p.contract = { salary: c.salaries[0], years: c.salaries.length, type: rookie ? '신인 계약' : '일반 계약', option: null, kind: 'std', future: c.salaries.slice(1) };
      if (!rookie) {
        const yp = p.yearsPro;
        if (c.salaries[0] >= League.CAP.maxSalary(yp) - 0.6) p.contract.type = '맥스 계약';
        else if (c.salaries[0] <= League.CAP.minSalary(yp) + 0.4 || c.salaries[0] < 3) p.contract.type = '최소 연봉';
      }
    }
    // 정식이 13명보다 적으면 경력 많은 순으로 최소 연봉 정식 계약
    rest.sort((a, b) => b.ca - a.ca);
    while (std.length < 13 && rest.length) {
      const i = rest.findIndex((p) => p.yearsPro > 4);
      const p = rest.splice(i >= 0 ? i : 0, 1)[0];
      p.contract = { salary: League.CAP.minSalary(p.yearsPro), years: 1, type: '최소 연봉', option: null, kind: 'std' };
      std.push(p);
      report.push(`정식 계약 보충(최소 연봉): ${p.name} (${t})`);
    }
    let tw = 0;
    for (const p of rest) {
      if (tw < League.TWO_WAY.slots && p.yearsPro <= League.TWO_WAY.maxYearsPro) {
        p.contract = { salary: League.TWO_WAY.salary(), full: League.TWO_WAY.salary(), years: p.yearsPro === 0 ? 2 : 1, type: '투웨이', kind: 'tw', option: null };
        tw++;
      } else {
        p.contract = { salary: League.CAP.minSalary(p.yearsPro), years: 1, type: 'Exhibit 10', kind: 'e10', option: null, bonus: League.E10.bonus() };
      }
    }
  }

  // 감독
  const coaches = {};
  for (const f of fs.readdirSync(path.join(RAW, 'roster')).filter((x) => x.endsWith('_coach.csv')).sort()) {
    const team = gameTeam(f.slice(0, 3));
    const rows = readCSV('roster/' + f).slice(1);
    const find = (re) => rows.find((r) => re.test(r[0]));
    const hcRow = find(/^HEAD COACH$/) || find(/INTERIM HEAD COACH/) || rows[0];
    const dcRow = find(/PLAYER DEVELOPMENT/) || find(/^TRAINER$|HEAD ATHLETIC TRAINER/) || rows.find((r) => r !== hcRow);
    const meta = coachMeta[f.slice(0, 3)] || { lv: 3, style: 'balance', age: 50 };
    const title = (n) => String(n).toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bJj\b/, 'JJ').replace(/\bDj\b/, 'DJ').replace(/\bTj\b/, 'TJ').replace(/\bMc([a-z])/g, (m, c) => 'Mc' + c.toUpperCase());
    const rngD = rngFor(dcRow[1], 'dc');
    coaches[team] = {
      hc: { name: title(hcRow[1]), lv: meta.lv, style: meta.style, age: meta.age, interim: /INTERIM/.test(hcRow[0]) },
      dc: { name: title(dcRow[1]), lv: r1(clamp(rngD.normal(3, 0.6), 1.8, 4.3)), style: rngD.pick(['youth', 'veteran', 'fitness']), age: rngD.int(32, 58), role: /TRAINER/.test(dcRow[0]) ? '트레이너' : '육성 코치' },
    };
  }

  log(`선수 ${players.length}명 (정식 ${players.filter((p) => p.contract.kind === 'std').length}, 투웨이 ${players.filter((p) => p.contract.kind === 'tw').length}, E10 ${players.filter((p) => p.contract.kind === 'e10').length}), FA ${fa.length}명, 감독 ${Object.keys(coaches).length}팀`);
  return { season: '2026-27', statsSeason: '2025-26', players, fa, coaches, report };
}

// 연봉 → 그 연봉을 받을 만한 현재 능력 (시세 곡선 거꾸로)
function invMarket(sal) {
  let lo = 30, hi = 95;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (League.marketValue(m) < sal) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

module.exports = { build, norm, parseCSV, loadStats, TEAM_ID, gameTeam, loadRosters, initialAttrs, initialTend, pickPos, makePersona, potentialOf, countryKo, makeRef, per36, rate, rngFor, num, heightCm, ATTR_KEYS };

if (require.main === module) {
  const out = build();
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'out', 'base.json'), JSON.stringify(out));
  fs.writeFileSync(path.join(__dirname, 'out', 'match-report.txt'), out.report.join('\n') + '\n');
  console.log('→ data/out/base.json, data/out/match-report.txt');
}
