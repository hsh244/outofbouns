// 2.24: OVR 표시 눈금 — 슈퍼스타 88 안팎, 평범한 주전 75 안팎으로 좁힘 (능력치·경기 계산은 그대로)
const test = require('node:test');
const assert = require('node:assert');
global.window = global;
require('../src/realdata.js');
const League = require('../src/league.js');

test('ovrOf compresses around the average starter', () => {
  assert.strictEqual(League.ovrOf(91), 88);
  assert.strictEqual(League.ovrOf(69), 75);
  assert.ok(League.ovrOf(57) >= 67 && League.ovrOf(57) <= 69);
  for (let v = 20; v < 120; v++) assert.ok(League.ovrOf(v + 1) >= League.ovrOf(v));
  assert.ok(League.ovrOf(200) <= 99 && League.ovrOf(-50) >= 25);
});

test('real league: stars near 88, average starter near 75', () => {
  const lg = League.generateRealLeague(1);
  const starters = [];
  for (const t of lg.teams) {
    const o = t.players.filter((p) => League.kindOf(p) === 'std').map((p) => League.ovrOf(League.caOf(p))).sort((a, b) => b - a);
    starters.push(...o.slice(0, 5));
  }
  starters.sort((a, b) => b - a);
  const avg = starters.reduce((s, v) => s + v, 0) / starters.length;
  assert.ok(starters[0] >= 86 && starters[0] <= 90, `1위 ${starters[0]}`);
  assert.ok(avg >= 74 && avg <= 77, `주전 평균 ${avg}`);
});
