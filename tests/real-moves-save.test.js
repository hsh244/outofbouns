// 2.31: 2.28 이전에 시작한 세이브에도 실제 트레이드(브루클린 ↔ 뉴올리언스) 반영
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market } = load();

// 2.28 이전 세이브 흉내: 네 선수가 원래 팀, 지명권은 모두 원래 팀 것
function oldSave(seed = 11, user = 'LAO') {
  const league = Market.initWorld(League.generateRealLeague(seed));
  const back = [['Trey Murphy III', 'NOH'], ['Jordan Poole', 'NOH'], ['Michael Porter Jr.', 'BKN'], ['Terance Mann', 'BKN']];
  for (const [n, t] of back) league.players.find((p) => p.name === n).teamId = t;
  league.picks = [];
  Market.ensurePicks(league);
  League.refreshLeague(league);
  const season = Season.newSeason(league, user, 0);
  return { league, season };
}
const teamOf = (league, n) => league.players.find((p) => p.name === n).teamId;

test('예전 세이브: 불러오면 선수 4명·지명권 4장이 옮겨지고 소식이 남음, 두 번째는 아무 일 없음', () => {
  const { league, season } = oldSave();
  const notes = Market.applyRealMoves(league, season, 'LAO');
  assert.strictEqual(notes.length, 1);
  assert.strictEqual(teamOf(league, 'Trey Murphy III'), 'BKN');
  assert.strictEqual(teamOf(league, 'Jordan Poole'), 'BKN');
  assert.strictEqual(teamOf(league, 'Michael Porter Jr.'), 'NOH');
  assert.strictEqual(teamOf(league, 'Terance Mann'), 'NOH');
  const k = (id) => league.picks.find((x) => x.id === id);
  assert.strictEqual(k('2027-1-NYB@17-30').owner, 'NOH');
  assert.strictEqual(k('2027-1-NYB@1-16').owner, 'NYB');
  assert.strictEqual(k('2029-1-DAL+HOU+PHX#3').owner, 'NOH');
  assert.strictEqual(k('2029-1-DAL').owner, 'DAL'); // 세 팀 원래 지명권은 그대로 거래 가능
  assert.strictEqual(k('2027-2-LAO').owner, 'NOH');
  assert.strictEqual(k('2028-2-BKN').owner, 'NOH');
  assert.ok(season.moves.some((m) => /실제 트레이드 반영/.test(m.text)));
  assert.deepStrictEqual(Market.applyRealMoves(league, season, 'LAO'), []);
  // 드래프트: 2029 세 팀 중 가장 늦은 순번만 뉴올리언스, 나머지는 각자
  const ids = league.teams.map((t) => t.id);
  const o = ids.filter((x) => !['PHX', 'HOU', 'DAL'].includes(x));
  o.splice(2, 0, 'PHX'); o.splice(11, 0, 'DAL'); o.splice(24, 0, 'HOU');
  const r = Market.resolveOwners(league, 2029, 1, o);
  assert.strictEqual(r[24].owner, 'NOH'); assert.strictEqual(r[2].owner, 'PHX'); assert.strictEqual(r[11].owner, 'DAL');
  const r27 = Market.resolveOwners(league, 2027, 1, ids);
  assert.strictEqual(r27.find((x) => x.orig === 'NYB').owner, ids.indexOf('NYB') + 1 >= 17 ? 'NOH' : 'NYB');
});

test('내 팀이 브루클린이나 뉴올리언스면 건너뛰고 알려 줌', () => {
  const { league, season } = oldSave(12, 'BKN');
  const notes = Market.applyRealMoves(league, season, 'BKN');
  assert.match(notes[0], /내 팀이 포함돼 있어 적용하지 않았어요/);
  assert.strictEqual(teamOf(league, 'Trey Murphy III'), 'NOH');
});

test('새 게임(이미 반영)과 선수가 이미 떠난 세이브', () => {
  const league = Market.initWorld(League.generateRealLeague(13));
  const season = Season.newSeason(league, 'LAO', 0);
  assert.deepStrictEqual(Market.applyRealMoves(league, season, 'LAO'), []);
  const o = oldSave(14);
  o.league.players.find((p) => p.name === 'Jordan Poole').teamId = 'MIA';
  const notes = Market.applyRealMoves(o.league, o.season, 'LAO');
  assert.match(notes[0], /이미 다른 팀으로 옮겨서/);
  assert.strictEqual(teamOf(o.league, 'Trey Murphy III'), 'NOH');
});
