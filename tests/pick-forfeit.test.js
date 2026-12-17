// 2.51: 실제 징계 — 클리퍼스 1라운드 지명권 5장 몰수 (2029 IND 경유, 2030~2033 자기 것). 2026-09-02 NBA 발표
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market } = load();

const lacFirsts = (league) => league.picks.filter((k) => k.round === 1 && (k.orig === 'LAG' || (k.pool && k.pool.includes('LAG'))));

test('새 게임: 클리퍼스 2029(IND)~2033 1라운드는 몰수, 2031·2033 토론토 것은 클리퍼스', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  for (const y of [2030, 2031, 2032, 2033]) {
    const k = league.picks.find((x) => x.id === `${y}-1-LAG`);
    assert.ok(k, `${y} LAG 지명권`);
    assert.strictEqual(k.owner, null, `${y} 몰수`);
  }
  const ind = league.picks.find((x) => x.id === '2029-1-IND');
  assert.strictEqual(ind.owner, null, '2029 인디애나 것(클리퍼스 보유분) 몰수');
  for (const y of [2031, 2033]) assert.strictEqual(league.picks.find((x) => x.id === `${y}-1-TOR`).owner, 'LAG');
});

test('예전 세이브: 2032 클리퍼스 1라운드를 한 번만 몰수하고 알려 준다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const k = league.picks.find((x) => x.id === '2032-1-LAG');
  k.owner = 'LAG'; delete k.forfeit; // 2.50 이전 자료로 시작한 세이브
  league.pickFixesDone = [];
  const season = { year: 2026, day: 10, moves: [], news: [] };
  const notes = Market.applyPickFixes(league, season, 'SAC');
  assert.strictEqual(k.owner, null);
  assert.strictEqual(k.forfeit, true);
  assert.ok(notes.some((t) => /몰수/.test(t)));
  assert.strictEqual(Market.applyPickFixes(league, season, 'SAC').length, 0, '두 번째는 아무 일 없음');
});

test('예전 세이브: 이미 다른 팀에 넘긴 2032 지명권은 건드리지 않고 알려 준다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const k = league.picks.find((x) => x.id === '2032-1-LAG');
  k.owner = 'UTA'; delete k.forfeit;
  league.pickFixesDone = [];
  const notes = Market.applyPickFixes(league, { year: 2026, day: 10, moves: [], news: [] }, 'SAC');
  assert.strictEqual(k.owner, 'UTA');
  assert.ok(notes.some((t) => /넘긴/.test(t)));
});

test('저장했다 불러와도 실제 반영 기록이 남아서 안내가 반복되지 않는다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  league.realMovesDone = ['x'];
  league.pickFixesDone = ['y'];
  const back = Market.loadWorld(5, JSON.parse(JSON.stringify(Market.worldOf(league))));
  assert.deepStrictEqual(back.realMovesDone, ['x']);
  assert.deepStrictEqual(back.pickFixesDone, ['y']);
});
