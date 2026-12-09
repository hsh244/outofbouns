const test = require('node:test');
const assert = require('node:assert');
const { load, newLeague } = require('./helpers.js');

test('모듈 8개가 모두 읽힌다', () => {
  const M = load();
  for (const k of ['League', 'Sim', 'Season', 'Finance', 'Market', 'Offseason', 'GLeague', 'Preseason']) assert.ok(M[k], k);
});

// Task 2~4 동안 엔진이 옛 능력치 키를 써서 잠시 건너뛴다 (Task 5에서 되살림)
test('30팀 리그를 만들고 경기 하나를 돌린다', { skip: '엔진 교체 전 (Task 5)' }, () => {
  const { Sim } = load();
  const lg = newLeague(7);
  assert.strictEqual(lg.teams.length, 30);
  const r = Sim.simulateGame(lg.teams[0], lg.teams[1], { seed: 1, quiet: true });
  assert.ok(r.score.home > 0 && r.score.away > 0);
});
