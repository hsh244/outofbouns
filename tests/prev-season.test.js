const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market, Offseason } = load();

test('지난 시즌 기록: 시즌이 바뀔 때 선수마다 그 시즌 정규시즌 합계와 소속을 남긴다', () => {
  const league = Market.initWorld(League.generateLeague(9));
  const season = Season.newSeason(league, league.teams[0].id, 0);
  for (let i = 0; i < 6; i++) Season.advanceDay(season, league);
  const played = league.players.find((p) => season.stats[p.id] && season.stats[p.id][0] > 0);
  const team = played.teamId;
  Offseason.snapshotLast(season, league, { [played.id]: team });
  const st = season.stats[played.id];
  assert.strictEqual(played.last.year, season.year);
  assert.strictEqual(played.last.team, team);
  assert.strictEqual(played.last.gp, st[Season.STAT_KEYS.indexOf('gp')]);
  assert.strictEqual(played.last.pts, st[Season.STAT_KEYS.indexOf('pts')]);
  assert.ok(played.last.min > 0);
  // 출전하지 않은 선수는 지난 기록을 지운다
  const idle = league.players.find((p) => !season.stats[p.id]);
  idle.last = { year: 1999, gp: 1 };
  Offseason.snapshotLast(season, league, {});
  assert.strictEqual(idle.last, undefined);
});

test('기록 탭의 지난 시즌: 2026-27에는 실제 2025-26, 그 뒤로는 게임 속 n-1 시즌', () => {
  const p = { real: { gp: 70, min: 2000, pts: 1000, team: 'BOS' }, last: null };
  assert.deepStrictEqual(League.prevSeasonStats(p, 2026), { year: 2025, src: 'real', s: p.real });
  assert.strictEqual(League.prevSeasonStats(p, 2027), null); // 2026-27 기록이 없으면 보여줄 게 없다
  p.last = { year: 2026, gp: 60, min: 1500, pts: 700, team: 'NYB' };
  assert.deepStrictEqual(League.prevSeasonStats(p, 2027), { year: 2026, src: 'game', s: p.last });
  assert.strictEqual(League.prevSeasonStats(p, 2028), null); // 오래된 기록은 n-1이 아니다
});
