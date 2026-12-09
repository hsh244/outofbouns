const test = require('node:test');
const assert = require('node:assert');
const { load, newLeague } = require('./helpers.js');
const { League } = load();

const KEYS = ['close', 'layup', 'ddunk', 'sdunk', 'post', 'mid', 'three', 'ft', 'intD', 'perD', 'stl', 'blk', 'pass', 'handle', 'dreb', 'oreb', 'spd', 'agi', 'str', 'vert'];
const players = (lg) => lg.teams.flatMap((t) => t.players);

test('능력치 20개와 6그룹', () => {
  assert.deepStrictEqual(League.ATTRS.map((a) => a.key), KEYS);
  assert.deepStrictEqual(Object.keys(League.GROUPS), ['fin', 'sht', 'def', 'pm', 'reb', 'phy']);
});

test('성향 7개', () => {
  assert.deepStrictEqual(League.PERSONA.map((x) => x.key), ['pro', 'train', 'loyal', 'money', 'lead', 'adapt', 'dur']);
  assert.deepStrictEqual(League.TEND_KEYS, ['three', 'mid', 'drive', 'post', 'pnr', 'iso', 'cut', 'trans', 'foul', 'pass']);
});

test('생성 선수의 값 범위', () => {
  const lg = newLeague(7);
  for (const p of players(lg)) {
    for (const k of KEYS) assert.ok(Number.isInteger(p.attrs[k]) && p.attrs[k] >= 25 && p.attrs[k] <= 99, `${p.name} ${k}=${p.attrs[k]}`);
    for (const x of League.PERSONA) assert.ok(Number.isInteger(p.persona[x.key]) && p.persona[x.key] >= 1 && p.persona[x.key] <= 20);
    for (const k of League.TEND_KEYS) assert.ok(Number.isInteger(p.tend[k]) && p.tend[k] >= 0 && p.tend[k] <= 100, `${k}=${p.tend[k]}`);
    assert.ok(p.clutch >= 1 && p.clutch <= 20);
    assert.strictEqual(p.hidden, undefined);
  }
});

test('CA 평균은 1.45 분포 근처', () => {
  const ps = players(newLeague(7));
  const avg = ps.reduce((s, p) => s + p.ca, 0) / ps.length;
  assert.ok(avg >= 52 && avg <= 62, String(avg));
});

test('센터는 슈팅가드보다 3점을 훨씬 덜 쏘는 성향', () => {
  const ps = players(newLeague(7));
  const m = (pos) => { const a = ps.filter((p) => p.pos === pos); return a.reduce((s, p) => s + p.tend.three, 0) / a.length; };
  assert.ok(m('C') < m('SG') / 2, `${m('C')} vs ${m('SG')}`);
});

test('특성은 최대 4개, 슈터는 슈팅 특성', () => {
  for (const p of players(newLeague(7))) assert.ok(League.traitsOf(p).length <= 4);
  const p = League.normalizePlayer({ id: 's', pos: 'SG', age: 26, attrs: { three: 92 }, tend: { three: 95 } });
  const keys = League.traitsOf(p).map((t) => t.key);
  assert.ok(keys.includes('catchShoot') || keys.includes('pullup'), keys.join(','));
});

test('표시 척도 25~99', () => {
  assert.strictEqual(League.toDisplay(10), 25);
  assert.strictEqual(League.toDisplay(120), 99);
  assert.strictEqual(League.toDisplay(70.4), 70);
});

test('normalizePlayer가 빠진 값을 채운다', () => {
  const p = League.normalizePlayer({ id: 'x', pos: 'C', attrs: { three: 80 }, age: 25 });
  assert.strictEqual(Object.keys(p.attrs).length, 20);
  assert.strictEqual(p.attrs.three, 80);
  assert.strictEqual(Object.keys(p.persona).length, 7);
  assert.strictEqual(Object.keys(p.tend).length, 10);
  assert.ok(p.clutch >= 1 && p.clutch <= 20);
});
