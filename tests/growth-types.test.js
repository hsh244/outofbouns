// 2.57: 숨겨진 성장 유형·노화 유형 (docs/superpowers/specs/2026-12-21-growth-types-design.md)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Offseason } = load();

let seq = 0;
const mk = (age, ca, pa = ca, extra = {}) => League.normalizePlayer(Object.assign({ id: `t${++seq}`, name: `Test Player ${seq}`, pos: 'SF', age, ca, pa, yearsPro: Math.max(0, age - 20) }, extra));
const share = (arr, k, v) => arr.filter((x) => x[k] === v).length / arr.length;

test('배정 비율: 성장·노화 유형이 목표 비율 근처', () => {
  const ps = Array.from({ length: 3000 }, () => mk(20, 50, 65).dev);
  const G = { steady: 0.30, early: 0.20, step: 0.15, late: 0.15, burst: 0.10, sustain: 0.10 };
  for (const [k, v] of Object.entries(G)) assert.ok(Math.abs(share(ps, 'g', k) - v) < 0.04, `${k} ${share(ps, 'g', k)}`);
  const non = ps.filter((d) => d.g !== 'sustain');
  const A = { early: 0.20, normal: 0.50, long: 0.25, run: 0.05 };
  for (const [k, v] of Object.entries(A)) assert.ok(Math.abs(share(non, 'a', k) - v) < 0.04, `${k} ${share(non, 'a', k)}`);
  const sus = ps.filter((d) => d.g === 'sustain');
  assert.ok(share(sus, 'a', 'long') + share(sus, 'a', 'run') > 0.45, '지속형은 오래 버팀·롱런이 더 많이');
});

test('노장 추정: 잘하는 노장은 오래 버팀·롱런', () => {
  const old = Array.from({ length: 200 }, () => mk(41, 80).dev);
  assert.strictEqual(share(old, 'a', 'run') + share(old, 'a', 'long'), 1);
  assert.ok(share(old, 'a', 'run') >= 0.45, `run ${share(old, 'a', 'run')}`);
  const mid = Array.from({ length: 200 }, () => mk(34, 60).dev);
  assert.strictEqual(share(mid, 'a', 'early'), 0);
});

test('도약 해: 단계형 2~3번(20~27세), 집중형 1~2번(21~26세), 지난 나이는 없음', () => {
  for (let i = 0; i < 600; i++) {
    const age = 19 + (i % 6);
    const d = mk(age, 45, 70).dev;
    if (d.g === 'step') { assert.ok(d.jumps.every((a) => a >= 20 && a <= 27 && a > age)); assert.ok(d.jumps.length <= 3); if (age <= 20) assert.ok(d.jumps.length >= 2); }
    else if (d.g === 'burst') { assert.ok(d.jumps.every((a) => a >= 21 && a <= 26 && a > age)); assert.ok(d.jumps.length <= 2); if (age <= 20) assert.ok(d.jumps.length >= 1); }
    else assert.deepStrictEqual(d.jumps, []);
  }
});

test('결정적: 같은 선수는 같은 유형, 이미 있으면 바꾸지 않음', () => {
  const a = { id: 'x1', name: 'Same Guy', pos: 'PG', age: 22, ca: 50, pa: 70 };
  const b = { id: 'x1', name: 'Same Guy', pos: 'PG', age: 22, ca: 50, pa: 70 };
  assert.deepStrictEqual(League.normalizePlayer(a).dev, League.normalizePlayer(b).dev);
  const c = mk(25, 55, 60); c.dev = { g: 'late', a: 'run', jumps: [] };
  League.normalizePlayer(c);
  assert.deepStrictEqual(c.dev, { g: 'late', a: 'run', jumps: [] });
});

// 같은 출발점·같은 rng에서 유형만 바꿔 커리어를 돌린다
function career(g, a, startAge, ca, pa, years, n = 200, jumps) {
  const sum = Array(years + 1).fill(0), maxUp = [];
  for (let s = 0; s < n; s++) {
    const p = mk(startAge, ca, pa);
    p.dev = { g, a, jumps: jumps || (g === 'step' ? [21, 23, 25] : g === 'burst' ? [23] : []) };
    const rng = League.makeRng(1000 + s);
    sum[0] += p.ca; let mu = 0;
    for (let y = 1; y <= years; y++) { const r = League.developPlayer(p, rng, null, 0, 0); mu = Math.max(mu, r.delta); sum[y] += p.ca; }
    maxUp.push(mu);
  }
  return { avg: sum.map((x) => x / n), maxUp: maxUp.reduce((x, y) => x + y, 0) / n };
}

test('성장 곡선: 선행형은 일찍, 후반형은 늦게, 집중형은 한 해에 크게', () => {
  const at = (g, age) => career(g, 'normal', 19, 45, 75, 9).avg[age - 19];
  assert.ok(at('early', 22) > at('steady', 22) + 1, `early ${at('early', 22)} steady ${at('steady', 22)}`);
  assert.ok(at('steady', 22) > at('late', 22) + 1, `steady ${at('steady', 22)} late ${at('late', 22)}`);
  assert.ok(at('late', 27) >= at('early', 27) - 1, `late27 ${at('late', 27)} early27 ${at('early', 27)}`);
  assert.ok(career('burst', 'normal', 19, 45, 75, 9).maxUp > career('steady', 'normal', 19, 45, 75, 9).maxUp + 3);
  for (const g of League.DEV_G) assert.ok(career(g, 'normal', 19, 45, 75, 9).avg[9] <= 75.6, `${g} PA 천장`);
});

test('노화: 롱런 > 오래 버팀 > 보통 > 일찍 꺾임, 롱런은 38세에도 거의 유지', () => {
  const at38 = (a) => career('steady', a, 30, 75, 75, 8).avg[8];
  const r = { run: at38('run'), long: at38('long'), normal: at38('normal'), early: at38('early') };
  assert.ok(r.run > r.long && r.long > r.normal && r.normal > r.early, JSON.stringify(r));
  assert.ok(r.run >= 68, JSON.stringify(r));
});

test('은퇴: 나이와 실력으로 (잘하는 노장은 계속 뛴다)', () => {
  const team = (age, ca, years = 1) => Object.assign(mk(age, ca), { teamId: 'LAO', contract: { salary: 5, years } });
  assert.ok(Offseason.retireChance(team(42, 78)) < 0.4);
  assert.ok(Offseason.retireChance(team(36, 48)) > 0.4);
  assert.strictEqual(Offseason.retireChance(team(40, 30)), 0.95);
  assert.strictEqual(Offseason.retireChance(team(31, 44)), 0.2);
  assert.ok(Math.abs(Offseason.retireChance(team(36, 48, 3)) - Offseason.retireChance(team(36, 48)) * 0.4) < 1e-9);
  assert.strictEqual(Offseason.retireChance(Object.assign(mk(30, 50), { teamId: 'FA' })), 0.45);
  assert.strictEqual(Offseason.retireChance(team(25, 60)), 0);
});

test('은퇴: 44세 이상은 잘해도 대부분 은퇴', () => {
  const p = Object.assign(mk(45, 75), { teamId: 'LAO', contract: { salary: 5, years: 1 } });
  assert.ok(Offseason.retireChance(p) > 0.8, String(Offseason.retireChance(p)));
});

test('저장 후 불러와도 유형이 그대로', () => {
  const { Market } = load();
  const league = Market.initWorld(League.generateRealLeague(5));
  const lb = league.players.find((p) => p.name === 'LeBron James');
  assert.ok(lb.dev && ['long', 'run'].includes(lb.dev.a), JSON.stringify(lb.dev));
  const back = Market.loadWorld(5, JSON.parse(JSON.stringify(Market.worldOf(league))));
  assert.deepStrictEqual(back.players.find((p) => p.name === 'LeBron James').dev, lb.dev);
});
