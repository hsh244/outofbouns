// 2.20: 경기 중계 — 문자중계 이벤트마다 박스스코어 변화(d)와 코트 위 선수(c)를 남긴다
const test = require('node:test');
const assert = require('node:assert');
global.window = global;
require('../src/realdata.js');
const League = require('../src/league.js');
const Sim = require('../src/sim.js');

const KEYS = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pm'];

test('replaying event deltas reproduces the final box score', () => {
  const lg = League.generateRealLeague(3);
  for (let i = 0; i < 4; i++) {
    const r = Sim.simulateGame(lg.teams[i], lg.teams[i + 10], { seed: 50 + i });
    const st = [new Map(), new Map()];
    let courtSeen = [false, false];
    for (const ev of r.events) {
      for (const [si, id, ch] of ev.d || []) {
        const cur = st[si].get(id) || {};
        Object.assign(cur, ch);
        st[si].set(id, cur);
      }
      if (ev.c) ev.c.forEach((ids, si) => { if (ids) { assert.strictEqual(ids.length, 5); courtSeen[si] = true; } });
    }
    assert.deepStrictEqual(courtSeen, [true, true]);
    ['home', 'away'].forEach((k, si) => {
      for (const row of r.box[k].rows) {
        const s = st[si].get(row.p.id) || {};
        for (const key of KEYS) assert.strictEqual(s[key] || 0, row[key], `${row.p.name} ${key}`);
        assert.ok(Math.abs((s.sec || 0) / 60 - row.min) < 0.05, `${row.p.name} 출전 시간`);
      }
    });
    const last = r.events[r.events.length - 1];
    assert.strictEqual(last.kind, 'final');
    assert.deepStrictEqual([last.home, last.away], [r.score.home, r.score.away]);
  }
});

test('quiet games carry no live deltas', () => {
  const lg = League.generateRealLeague(3);
  const r = Sim.simulateGame(lg.teams[0], lg.teams[1], { seed: 9, quiet: true });
  assert.ok(r.events.every((e) => !e.d && !e.c));
});
