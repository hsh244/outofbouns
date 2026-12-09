const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League } = load();

function mk(age, ca, pa, persona) {
  const p = League.normalizePlayer({ id: 'd', pos: 'SF', age, ca, attrs: {}, yearsPro: 2 });
  p.pa = pa;
  Object.assign(p.persona, persona || {});
  return p;
}
function avgDelta(age, ca, pa, persona, lead, n = 200) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = mk(age, ca, pa, persona);
    const rng = League.makeRng(1000 + i);
    s += League.developPlayer(p, rng, 25, 0, lead || 0).delta;
  }
  return s / n;
}

test('훈련태도가 높으면 더 성장한다', () => {
  const hi = avgDelta(20, 50, 75, { train: 18 });
  const lo = avgDelta(20, 50, 75, { train: 3 });
  assert.ok(hi - lo >= 0.8, `${hi} vs ${lo}`);
});

test('프로의식이 높으면 노화 하락이 작다', () => {
  const hi = avgDelta(33, 65, 65, { pro: 18 });
  const lo = avgDelta(33, 65, 65, { pro: 3 });
  assert.ok(hi - lo >= 0.6, `${hi} vs ${lo}`);
});

test('리더십 보너스는 어린 선수 성장을 돕는다', () => {
  const hi = avgDelta(21, 50, 75, {}, 8);
  const lo = avgDelta(21, 50, 75, {}, 0);
  assert.ok(hi - lo >= 0.3, `${hi} vs ${lo}`);
});

test('성장 뒤 능력치는 25~99 정수', () => {
  for (let i = 0; i < 50; i++) {
    const p = mk(20 + (i % 15), 40 + i, 90, { train: (i % 20) + 1 });
    League.developPlayer(p, League.makeRng(i), 20, 2, 3);
    for (const a of League.ATTRS) assert.ok(Number.isInteger(p.attrs[a.key]) && p.attrs[a.key] >= 25 && p.attrs[a.key] <= 99);
  }
});
