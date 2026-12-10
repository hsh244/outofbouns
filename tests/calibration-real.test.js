// 2단계 보정 확인: 실제 로스터(src/realdata.js)로 한 시즌 → 실제 2025-26과 비교
const test = require('node:test');
const assert = require('node:assert');
const League = require('../src/league.js');
const RealData = require('../src/realdata.js');
const { runSeasons, corr } = require('../data/calibrate.js');
const { loadStats, norm } = require('../data/build.js');

const S = loadStats();
const players = RealData.players.map((a, i) => League.unpackReal(a, `r${i + 1}`));
const real = new Map();
for (const p of players) { const s = S.get(norm(p.name)); if (s) real.set(p.id, s); }
const mpgOf = (p) => { const s = real.get(p.id); return s && s.gp ? s.min / s.gp : null; };
const run = runSeasons(players, RealData.coaches, 2, 4242, mpgOf); // 두 시즌: 한 시즌은 3P% 잡음이 커서

test('리그 평균이 실제 2025-26과 ±4% 안', () => {
  let tot = { pts: 0, fga: 0, tpa: 0, tpm: 0, ast: 0, oreb: 0, dreb: 0, min: 0 };
  for (const s of S.values()) for (const k of Object.keys(tot)) tot[k] += s[k] || 0;
  const g = tot.min / 240;
  const want = { pts: tot.pts / g, fga: tot.fga / g, tpa: tot.tpa / g, ast: tot.ast / g, reb: (tot.oreb + tot.dreb) / g };
  const L = run.lg;
  const got = { pts: L.pts, fga: L.fga, tpa: L.tpa, ast: L.ast, reb: L.oreb + L.dreb };
  const bad = Object.keys(want).filter((k) => Math.abs(got[k] / want[k] - 1) > 0.04);
  assert.deepStrictEqual(bad, [], JSON.stringify({ want, got }));
  assert.ok(Math.abs(L.tpm / L.tpa - tot.tpm / tot.tpa) < 0.01, `3P% ${L.tpm / L.tpa} vs ${tot.tpm / tot.tpa}`);
});

test('1,000분 이상 선수: 실제와 상관 (득점·리바운드·어시스트·3점 시도 0.85, 3P%·TS% 0.7)', () => {
  const rows = [];
  for (const p of players) {
    const s = real.get(p.id), x = run.acc.get(p.id);
    if (!s || s.min < 1000 || !x || !x.gp) continue;
    rows.push({ s, x });
  }
  const pg = (o, k, g) => o[k] / g;
  const c = (f) => corr(rows.map((r) => f(r.s, r.s.gp)), rows.map((r) => f(r.x, r.x.gp)));
  const out = {
    pts: c((o, g) => pg(o, 'pts', g)),
    reb: c((o, g) => (o.oreb + o.dreb) / g),
    ast: c((o, g) => pg(o, 'ast', g)),
    tpa: c((o, g) => pg(o, 'tpa', g)),
  };
  const shooters = rows.filter((r) => r.s.tpa >= 100 && r.x.tpa >= 40);
  out.p3 = corr(shooters.map((r) => r.s.tpm / r.s.tpa), shooters.map((r) => r.x.tpm / r.x.tpa));
  out.ts = c((o) => o.pts / (2 * (o.fga + 0.44 * o.fta)));
  for (const k of ['pts', 'reb', 'ast', 'tpa']) assert.ok(out[k] >= 0.85, `${k} ${out[k]}`);
  for (const k of ['p3', 'ts']) assert.ok(out[k] >= 0.7, `${k} ${out[k]}`);
});

test('3점 안 쏘는 빅맨은 게임에서도 거의 안 쏜다', () => {
  for (const p of players) {
    const s = real.get(p.id), x = run.acc.get(p.id);
    if (!s || s.min < 1000 || !x || x.sec < 600 * 60) continue;
    const real36 = (s.tpa * 36) / s.min, sim36 = (x.tpa * 36) / (x.sec / 60);
    if (real36 < 0.5) assert.ok(sim36 < 1.5, `${p.name} 실제 ${real36.toFixed(2)} → 게임 ${sim36.toFixed(2)}`);
  }
});
