const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers');

test('searchPlayers: 이름 일부·대소문자·악센트 무시, 앞부분 일치 우선, 개수 제한', () => {
  const { League } = load();
  const league = League.generateRealLeague ? League.generateRealLeague(7) : League.generateLeague(7);
  const p = league.players.find((x) => x.teamId !== 'FA');
  const last = p.name.split(' ').slice(-1)[0];
  const res = League.searchPlayers(league, last.toUpperCase());
  assert.ok(res.some((x) => x.id === p.id), '성으로 찾기');
  assert.ok(res.every((x) => League.normName(x.name).includes(League.normName(last))));
  assert.deepStrictEqual(League.searchPlayers(league, ' '), []);
  assert.ok(League.searchPlayers(league, 'a', 5).length <= 5);
  // 앞부분 일치가 먼저
  const first = p.name.split(' ')[0];
  const r2 = League.searchPlayers(league, first, 50);
  const idx = r2.findIndex((x) => !League.normName(x.name).startsWith(League.normName(first)));
  if (idx >= 0) assert.ok(r2.slice(idx).every((x) => !League.normName(x.name).startsWith(League.normName(first))));
  // 악센트 무시
  assert.strictEqual(League.normName('Jokić'), 'jokic');
  // FA·G리그 산하 선수도 찾는다
  const fa = league.players.find((x) => x.teamId === 'FA');
  if (fa) assert.ok(League.searchPlayers(league, fa.name, 50).some((x) => x.id === fa.id));
});
