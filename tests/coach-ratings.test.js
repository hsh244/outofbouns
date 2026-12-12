// 2.30: 감독·코치 별점 → 능력치 (감독은 실제 기록으로 계산)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Sim, Market } = load();

const fresh = () => Market.initWorld(League.generateRealLeague(9));

test('실제 감독: 실제 기록으로 계산한 능력치와 실제 통산 기록', () => {
  const league = fresh();
  const spo = league.teamState.MIA.hc;
  assert.strictEqual(spo.name, 'Erik Spoelstra');
  assert.deepStrictEqual(Object.keys(spo.rt).sort(), ['def', 'dev', 'game', 'lead', 'off']);
  assert.strictEqual(spo.ovr, League.staffOvrOf('hc', spo.rt));
  assert.ok(spo.realCareer && spo.realCareer.w === 845 && spo.realCareer.l === 619);
  // 리그 평균 65 근처, 차이는 있음
  const ovrs = league.teams.map((t) => league.teamState[t.id].hc.ovr);
  const avg = ovrs.reduce((a, b) => a + b) / ovrs.length;
  assert.ok(avg > 62 && avg < 68, `평균 ${avg}`);
  assert.ok(Math.max(...ovrs) - Math.min(...ovrs) >= 15);
});

test('모든 감독·코치·후보에 능력치, lv는 OVR에서', () => {
  const league = fresh();
  const all = Object.values(league.teamState).flatMap((ts) => [ts.hc, ts.dc]).concat(league.coachPool);
  for (const x of all) {
    const keys = (x.role === 'hc' ? League.HC_KEYS : League.DC_KEYS).map((k) => k[0]);
    assert.deepStrictEqual(Object.keys(x.rt).sort(), keys.slice().sort(), x.name);
    keys.forEach((k) => assert.ok(x.rt[k] >= 25 && x.rt[k] <= 99, `${x.name} ${k} ${x.rt[k]}`));
    assert.ok(x.lv >= 1 && x.lv <= 5);
  }
});

test('예전 세이브(별점만): 불러오면 능력치가 생기고 실제 감독은 실제 값', () => {
  const league = fresh();
  const world = JSON.parse(JSON.stringify(Market.worldOf(league)));
  for (const ts of Object.values(world.teamState)) for (const r of ['hc', 'dc']) if (ts[r]) { delete ts[r].rt; delete ts[r].ovr; }
  world.coachPool.forEach((x) => { delete x.rt; delete x.ovr; });
  const back = Market.loadWorld(9, world);
  assert.deepStrictEqual(back.teamState.MIA.hc.rt, league.teamState.MIA.hc.rt);
  assert.ok(back.coachPool.every((x) => x.rt && x.ovr));
  assert.ok(back.teamState.MIA.dc.rt.fit > 0);
});

test('공격 전술이 높은 감독의 팀이 더 많이 넣음 (같은 선수, 400경기)', () => {
  const league = fresh();
  const base = league.teams.find((t) => t.id === 'CHI');
  const mk = (off) => Object.assign({}, base, { staff: Object.assign({}, base.staff, { off, def: 65, game: 65 }) });
  let hi = 0, lo = 0;
  for (let i = 0; i < 400; i++) {
    const a = Sim.simulateGame(mk(95), mk(35), { seed: 1000 + i, quiet: true });
    hi += a.score.home; lo += a.score.away;
  }
  assert.ok(hi / 400 - lo / 400 > 1.5, `${(hi / 400).toFixed(1)} vs ${(lo / 400).toFixed(1)}`);
});
