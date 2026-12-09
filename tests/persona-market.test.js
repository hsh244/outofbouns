const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market, Offseason } = load();

function mk(persona, extra) {
  const p = League.normalizePlayer(Object.assign({ id: 'f1', pos: 'SF', age: 27, ca: 66, attrs: {}, yearsPro: 6 }, extra || {}));
  Object.assign(p.persona, persona);
  return p;
}
const season = { year: 2026, day: 10, off: null };

test('충성심이 높으면 원래 팀에 연봉을 깎아 준다', () => {
  const hi = mk({ loyal: 18 }), lo = mk({ loyal: 3 });
  for (const p of [hi, lo]) { p.fa = Offseason.resignAsk(p); p.fa.since = 10; p.bird = 'BOS'; p.teamId = 'FA'; }
  const a = Market.faAsk(hi, season, 'BOS').salary, b = Market.faAsk(lo, season, 'BOS').salary;
  assert.ok(b / a >= 1.15, `${a} vs ${b}`);
  // 다른 팀에는 깎아 주지 않는다
  assert.ok(Math.abs(Market.faAsk(hi, season, 'LAL').salary - Market.faAsk(lo, season, 'LAL').salary) < 0.2);
});

test('금전선호도가 높으면 더 많이 요구한다', () => {
  const hi = mk({ money: 18 }), lo = mk({ money: 3 });
  for (const p of [hi, lo]) { p.fa = Offseason.resignAsk(p); p.fa.since = 10; p.teamId = 'FA'; }
  const a = Market.faAsk(hi, season).salary, b = Market.faAsk(lo, season).salary;
  assert.ok(a / b >= 1.12, `${a} vs ${b}`);
});

test('적응력에 따라 적응 기간이 정해진다', () => {
  const fast = mk({ adapt: 20 }), slow = mk({ adapt: 2 });
  Market.markAcquired(fast, season); Market.markAcquired(slow, season);
  assert.strictEqual(fast.adapt.games, 2);
  assert.strictEqual(slow.adapt.games, 20);
});

test('돈 덜 따지는 선수는 강팀의 조금 낮은 제안을 받고, 돈 중시 선수는 안 받는다', () => {
  const easy = mk({ money: 3 }), greedy = mk({ money: 18 });
  const ctx = { ratio: 0.96, appeal: 0.85, minF: 0.05, yrF: 0.03, bird: false };
  assert.strictEqual(Market.faDecision(easy, ctx).result, 'accept');
  assert.notStrictEqual(Market.faDecision(greedy, ctx).result, 'accept');
});
