const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Sim } = load();
const T = Sim._test || {};

let n = 0;
function mk(pos, o) {
  o = o || {};
  const p = League.normalizePlayer({ id: 'm' + (++n), pos, age: 26, ca: o.ca || 65, attrs: Object.assign({}, o.attrs), tend: Object.assign({}, o.tend), height: o.height || 200 });
  if (o.all != null) for (const a of League.ATTRS) p.attrs[a.key] = o.all;
  if (o.tendAll != null) for (const k of League.TEND_KEYS) p.tend[k] = o.tendAll;
  return p;
}
const ctx0 = { fatigue: 1, homeEdge: 0, edge: 0, dEdge: 0, clutch: 0, leadRelax: 0, press: 0 };

test('3점 성향 높은 슈터가 spot을 훨씬 많이 맡는다', () => {
  const shooter = mk('SG', { tend: { three: 95 } });
  const center = mk('C', { tend: { three: 3 } });
  const court = [mk('PG'), shooter, mk('SF'), mk('PF'), center];
  const rng = League.makeRng(5);
  let s = 0, c = 0;
  for (let i = 0; i < 5000; i++) {
    const r = T.pickPlay(rng, court, { focus: 'balanced' }, false);
    if (r.type === 'spot' && r.player === shooter) s++;
    if (r.type === 'spot' && r.player === center) c++;
  }
  assert.ok(s >= 10 * Math.max(1, c), `${s} vs ${c}`);
});

test('spot은 대부분 3점, post는 3점이 없다', () => {
  const p = mk('SF'); const rng = League.makeRng(9);
  let three = 0, postThree = 0;
  for (let i = 0; i < 5000; i++) {
    const z = T.zoneFor(rng, p, 'spot'); if (z === 'c3' || z === 'a3') three++;
    const z2 = T.zoneFor(rng, p, 'post'); if (z2 === 'c3' || z2 === 'a3') postThree++;
  }
  assert.ok(three / 5000 >= 0.7, String(three / 5000));
  assert.strictEqual(postThree, 0);
});

test('3점 능력과 외곽 수비가 성공 확률을 바꾼다', () => {
  const d60 = mk('SF', { attrs: { perD: 60 } }), d90 = mk('SF', { attrs: { perD: 90 } });
  const rp = mk('C');
  const s90 = mk('SG', { attrs: { three: 90 } }), s60 = mk('SG', { attrs: { three: 60 } });
  assert.ok(T.makeProb(s90, d60, rp, 'a3', 'jumper', ctx0) - T.makeProb(s60, d60, rp, 'a3', 'jumper', ctx0) >= 0.06);
  assert.ok(T.makeProb(s90, d60, rp, 'a3', 'jumper', ctx0) - T.makeProb(s90, d90, rp, 'a3', 'jumper', ctx0) >= 0.03);
});

test('골밑 수비수가 림 성공 확률을 낮춘다', () => {
  const s = mk('SF'); const d = mk('SF');
  const strong = mk('C', { attrs: { intD: 95, blk: 95 } }), weak = mk('C', { attrs: { intD: 40, blk: 40 } });
  assert.ok(T.makeProb(s, d, weak, 'rim', 'layup', ctx0) - T.makeProb(s, d, strong, 'rim', 'layup', ctx0) >= 0.06);
});

test('센터 5명 라인업도 공격이 돈다', () => {
  const court = [0, 1, 2, 3, 4].map(() => mk('C', { attrs: { handle: 32 } }));
  const rng = League.makeRng(3);
  for (let i = 0; i < 1000; i++) {
    const r = T.pickPlay(rng, court, { focus: 'balanced' }, i % 7 === 0);
    assert.ok(r.player && T.PLAY_TYPES.includes(r.type));
    const z = T.zoneFor(rng, r.player, r.type);
    assert.ok(T.ZONES.includes(z));
    assert.ok(typeof T.finishKind(rng, r.player, r.type, z) === 'string');
  }
});

test('극단값 선수도 확률이 범위 안', () => {
  const lo = mk('PG', { all: 25, tendAll: 0 }), hi = mk('C', { all: 99, tendAll: 100 });
  const rng = League.makeRng(1);
  for (const [s, d] of [[lo, hi], [hi, lo], [lo, lo], [hi, hi]]) {
    for (const z of T.ZONES) for (const kind of ['layup', 'ddunk', 'sdunk', 'close', 'post', 'jumper']) {
      const pr = T.makeProb(s, d, d, z, kind, ctx0);
      assert.ok(Number.isFinite(pr) && pr >= 0.12 && pr <= 0.85, `${z} ${kind} ${pr}`);
    }
    const r = T.pickPlay(rng, [s, s, d, d, s], { focus: 'outside' }, false);
    assert.ok(r.player);
  }
});
