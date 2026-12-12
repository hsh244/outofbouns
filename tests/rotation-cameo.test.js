const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Sim, Market } = load();

// 2.43: "SG가 자주 0점" 확인용 — 제대로 뛴 선수(20분 이상)가 0점인 경기는 아주 드물어야 하고, 포지션마다 차이가 없어야 한다
test('득점: 20분 이상 뛴 선수가 0점인 경기는 포지션마다 2% 미만', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const T = league.teams; const agg = {};
  for (let i = 0; i < 90; i++) {
    const h = T[i % 30], a = T[(i * 7 + 3) % 30]; if (h === a) continue;
    const r = Sim.simulateGame(h, a, { seed: 900 + i, quiet: true });
    for (const s of ['home', 'away']) for (const row of r.box[s].rows) {
      if (row.min < 20) continue;
      const k = (agg[row.p.pos] = agg[row.p.pos] || { g: 0, z: 0 }); k.g++; if (row.pts === 0) k.z++;
    }
  }
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) assert.ok(agg[pos].z / agg[pos].g < 0.02, `${pos} ${agg[pos].z}/${agg[pos].g}`);
});
