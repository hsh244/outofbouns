const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market } = load();

function runTo(season, league, stop) {
  let guard = 0;
  while (!stop(season) && guard++ < 400) Season.advanceDay(season, league);
}

test('포스트시즌 최근 경기: 정규시즌 중에는 없음, 이후엔 가장 최근 날 경기 전부 + 시리즈 상황 + 박스스코어', { timeout: 300000 }, () => {
  const league = Market.initWorld(League.generateLeague(7));
  const season = Season.newSeason(league, league.teams[0].id, 0);
  runTo(season, league, (s) => s.day > 20);
  assert.strictEqual(Season.postRecent(season), null);

  runTo(season, league, (s) => s.phase === 'playoffs' && s.playoffs.series.some((x) => x.games.length >= 2));
  const pr = Season.postRecent(season);
  assert.ok(pr && pr.items.length > 0);
  const maxD = Math.max(...Season.allGames(season).filter((g) => g.hs != null && !g.id.startsWith('R')).map((g) => g.d));
  assert.strictEqual(pr.d, maxD);
  for (const it of pr.items) {
    assert.strictEqual(it.g.d, maxD);
    assert.ok(season.boxes[it.g.id], `박스스코어 ${it.g.id}`);
    if (it.series) assert.ok(it.series.games.includes(it.g));
  }

  runTo(season, league, (s) => s.phase === 'done');
  const all = Season.allGames(season).filter((g) => !g.id.startsWith('R'));
  for (const g of all) assert.ok(season.boxes[g.id], `박스스코어 ${g.id}`);
  const fin = Season.postRecent(season);
  assert.ok(fin.items.some((it) => it.series && it.series.winner === season.champion));
});
