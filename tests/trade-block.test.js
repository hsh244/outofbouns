// 2.27: 트레이드 블록 · 트레이드 불가 · 원하는 패키지로 역제안 받기 · 미래 10년 지명권
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Finance, Market } = load();

function setup(seed, me) {
  const league = Market.initWorld(League.generateRealLeague(seed));
  const season = Season.newSeason(league, me, 0);
  Finance.init(season, league);
  return { league, season };
}

test('지명권: 팀마다 1·2라운드 10년치(2027~2036), 저장했다 불러와도 그대로', () => {
  const { league } = setup(3, 'DEN');
  const years = [...new Set(league.picks.map((k) => k.year))].sort();
  assert.deepStrictEqual(years, [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036]);
  // 실제 현황(2.29)이라 순번 구간·묶음 지명권도 있음 → (해, 라운드, 원래 팀)마다 한 번씩만 덮이는지
  const cover = new Map();
  for (const k of league.picks) if (!k.range || k.range[0] === 1) for (const t of k.pool && k.rank === 1 ? k.pool : k.pool ? [] : [k.orig]) { const key = `${k.year}-${k.round}-${t}`; cover.set(key, (cover.get(key) || 0) + 1); }
  assert.strictEqual(cover.size, 30 * 2 * 10);
  assert.ok([...cover.values()].every((n) => n === 1));
  // 예전 세이브(2년치)도 불러오면 10년치로 채움, 이미 거래된 지명권 주인은 그대로
  const world = JSON.parse(JSON.stringify(Market.worldOf(league)));
  world.picks = world.picks.filter((k) => k.year <= 2028);
  world.picks.find((k) => k.id === '2028-1-DEN').owner = 'BOS';
  const kept = world.picks.length;
  const back = Market.loadWorld(3, world);
  assert.strictEqual(back.picks.filter((k) => k.year <= 2028).length, kept); // 남아 있던 해는 모양 그대로
  assert.strictEqual(back.picks.filter((k) => k.year > 2028).length, 8 * 60); // 빈 해는 원래 팀 지명권으로 채움
  assert.strictEqual(back.picks.find((k) => k.id === '2028-1-DEN').owner, 'BOS');
});

test('지명권 가치: 30팀에서도 약팀 지명권이 강팀보다 비싸고, 먼 미래일수록 덜 확실', () => {
  const { league, season } = setup(3, 'DEN');
  // 2.52: 묶음·순번 구간 지명권(실제 자료)이 있는 팀은 '그 팀 지명권 한 장'이 없으니, 한 장짜리를 가진 팀 중에서 고른다
  const plain = (y, t) => league.picks.find((k) => k.year === y && k.round === 1 && k.orig === t && !k.pool && !k.range);
  const sorted = league.teams.slice().filter((t) => plain(2027, t.id) && plain(2036, t.id)).sort((a, b) => a.rank - b.rank);
  const best = sorted[0].id, worst = sorted[sorted.length - 1].id;
  const pv = (y, t) => Market.pickValue(plain(y, t), 'middle', league, season);
  assert.ok(pv(2027, worst) > pv(2027, best), `약팀 ${pv(2027, worst)} > 강팀 ${pv(2027, best)}`);
  assert.ok(pv(2027, best) < 30, `강팀 지명권이 비정상적으로 비싸지 않음 ${pv(2027, best)}`);
  assert.ok(pv(2036, worst) < pv(2027, worst));
  for (const t of league.teams) { const s = Market.projectedSlot(league, season, t.id); assert.ok(s >= 1 && s <= 15, `${t.id} ${s}`); }
});

test('트레이드 블록 · 불가 표시: 저장되고, 다른 팀으로 간 선수는 빠짐', () => {
  const { league } = setup(3, 'DEN');
  const den = league.teams.find((t) => t.id === 'DEN');
  const [a, b] = den.players;
  Market.setTradeStatus(league, 'DEN', a.id, 'block');
  Market.setTradeStatus(league, 'DEN', b.id, 'untouch');
  assert.deepStrictEqual(Market.tradeStatusOf(league, 'DEN'), { block: [a.id], untouch: [b.id] });
  Market.setTradeStatus(league, 'DEN', a.id, 'untouch');
  assert.deepStrictEqual(Market.tradeStatusOf(league, 'DEN'), { block: [], untouch: [b.id, a.id] });
  Market.setTradeStatus(league, 'DEN', a.id, null);
  assert.deepStrictEqual(Market.tradeStatusOf(league, 'DEN'), { block: [], untouch: [b.id] });
  b.teamId = 'BOS';
  assert.deepStrictEqual(Market.tradeStatusOf(league, 'DEN'), { block: [], untouch: [] });
});

test('역제안: 고른 패키지 종류에 맞고, 상대가 실제로 수락하는 거래만 온다', () => {
  const { league, season } = setup(3, 'LAO');
  assert.ok(Market.tradeOpen(season).open);
  const lal = league.teams.find((t) => t.id === 'LAO');
  // 주전급이지만 핵심은 아닌 선수 한 명
  const sell = lal.players.slice().sort((x, y) => y.ca - x.ca)[3];
  const kinds = { now: 0, young: 0, picks: 0, dump: 0, any: 0 };
  for (const kind of Object.keys(kinds)) {
    const offers = Market.shopOffers(league, season, 'LAO', [sell.id], kind);
    kinds[kind] = offers.length;
    assert.ok(offers.length <= 6);
    for (const o of offers) {
      assert.notStrictEqual(o.from, 'LAO');
      assert.deepStrictEqual(o.get.players, [sell.id]);
      const ev = Market.evaluate(league, season, 'LAO', o.from, o.get, o.give);
      assert.ok(ev.legal, ev.issues.join(' / '));
      assert.strictEqual(ev.verdict, 'accept');
      const ps = o.give.players.map((id) => league.players.find((p) => p.id === id));
      if (kind === 'picks') assert.ok(o.give.picks.length >= 1, '지명권 포함');
      if (kind === 'young') assert.ok(ps.some((p) => p.age <= 24), '24세 이하 포함');
      if (kind === 'dump') assert.ok(ev.inMe < ev.outMe, `연봉 줄어듦 ${ev.inMe} < ${ev.outMe}`);
    }
  }
  assert.ok(kinds.any >= 3, `아무거나 ${kinds.any}개`);
  assert.ok(kinds.picks >= 1 && kinds.young >= 1 && kinds.now >= 1, JSON.stringify(kinds));
  // 같은 날 다시 물어도 같은 답 (다시 눌러 더 좋은 조건 뽑기 방지)
  assert.deepStrictEqual(Market.shopOffers(league, season, 'LAO', [sell.id], 'any'), Market.shopOffers(league, season, 'LAO', [sell.id], 'any'));
  // 연봉 한도가 꽉 찬 팀(덴버)도 역제안은 받을 수 있음
  const d = setup(3, 'DEN');
  const cj = d.league.players.find((p) => p.name === 'Cameron Johnson');
  assert.ok(Market.shopOffers(d.league, d.season, 'DEN', [cj.id], 'any').length >= 1);
});

test('AI 제안은 트레이드 불가 선수를 절대 요구하지 않고, 블록 선수에 더 자주 관심', () => {
  const { league, season } = setup(4, 'MEM');
  const den = league.teams.find((t) => t.id === 'MEM');
  const sorted = den.players.slice().sort((x, y) => y.ca - x.ca);
  sorted.slice(0, 6).forEach((p) => Market.setTradeStatus(league, 'MEM', p.id, 'untouch'));
  Market.setTradeStatus(league, 'MEM', sorted[7].id, 'block');
  const untouch = new Set(sorted.slice(0, 6).map((p) => p.id));
  let n = 0, onBlock = 0;
  for (let d = 1; d <= 60; d++) {
    season.day = d; season.offers = [];
    const o = Market.makeOffer(league, season, 'MEM', League.makeRng(1000 + d));
    if (!o) continue;
    n++;
    assert.ok(o.get.players.every((id) => !untouch.has(id)), '불가 선수 요구');
    if (o.target === sorted[7].id) onBlock++;
  }
  assert.ok(n >= 5, `제안 ${n}개`);
  assert.ok(onBlock / n >= 0.4, `블록 선수 관심 ${onBlock}/${n}`);
  // "상대가 원하는 조건 묻기"도 불가 선수를 넣지 않음
  const ot = league.teams.find((t) => t.id !== 'MEM');
  const target = ot.players.slice().sort((x, y) => y.ca - x.ca)[2];
  const r = Market.suggest(league, season, 'MEM', ot.id, { players: [], picks: [] }, { players: [target.id], picks: [] }, { protect: [...untouch] });
  if (r) assert.ok(r.give.players.every((id) => !untouch.has(id)));
});
