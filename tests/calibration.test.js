const test = require('node:test');
const assert = require('node:assert');
const { load, newLeague } = require('./helpers.js');
const { Sim, League } = load();

function run(lg, n, seed, focusTeam) {
  const rng = League.makeRng(seed);
  const acc = { g: 0, pts: 0, fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, tov: 0, oreb: 0, ast: 0, rimA: 0, midA: 0 };
  const mine = { tpa: 0, tpm: 0 };
  for (let i = 0; i < n; i++) {
    let h = lg.teams[Math.floor(rng.next() * 30)], a = lg.teams[Math.floor(rng.next() * 30)];
    if (focusTeam) h = focusTeam;
    if (a === h) a = lg.teams[(lg.teams.indexOf(h) + 1) % 30];
    const r = Sim.simulateGame(h, a, { seed: Math.floor(rng.next() * 1e9), quiet: true });
    for (const b of [r.box.home, r.box.away]) {
      acc.g++;
      acc.pts += b.score;
      for (const k of Object.keys(acc)) if (k !== 'g' && k !== 'pts') acc[k] += b.tot[k];
    }
    mine.tpa += r.box.home.tot.tpa; mine.tpm += r.box.home.tot.tpm;
  }
  return { acc, mine };
}

test('리그 평균이 NBA 근처 (팀·경기당)', () => {
  const { acc } = run(newLeague(11), 300, 7);
  const g = acc.g, pg = (k) => acc[k] / g;
  const out = { pts: pg('pts'), fga: pg('fga'), tpa: pg('tpa'), tp: acc.tpm / acc.tpa, fta: pg('fta'), ft: acc.ftm / acc.fta, tov: pg('tov'), oreb: pg('oreb'), ast: pg('ast'), rim: acc.rimA / acc.fga, mid: acc.midA / acc.fga };
  const R = { pts: [108, 120], fga: [84, 92], tpa: [33, 42], tp: [0.345, 0.38], fta: [19, 25], ft: [0.76, 0.81], tov: [12.5, 15.5], oreb: [9.5, 12.5], ast: [24, 29], rim: [0.28, 0.38], mid: [0.07, 0.15] };
  const bad = Object.keys(R).filter((k) => !(out[k] >= R[k][0] && out[k] <= R[k][1]));
  assert.deepStrictEqual(bad, [], JSON.stringify(out));
});

test('3점 능력을 올리면 3점 성공률이 오른다', () => {
  const lg = newLeague(11);
  const t = lg.teams[4];
  const before = run(lg, 200, 9, t).mine;
  for (const p of t.players) p.attrs.three = Math.min(99, p.attrs.three + 14); // 2.10: 3점 눈금 1점 = 0.26%p (예전 0.3%p의 12점과 같은 세기)
  const after = run(lg, 200, 9, t).mine;
  assert.ok(after.tpm / after.tpa - before.tpm / before.tpa >= 0.025, `${before.tpm / before.tpa} → ${after.tpm / after.tpa}`);
});
