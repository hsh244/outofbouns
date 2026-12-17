// 2.52: 실제 트레이드 2026-12-16 덴버 ↔ 클리퍼스
// DEN 영입: Rui Hachimura, Derrick Jones Jr., Kris Dunn / LAG 영입: Aaron Gordon, Zeke Nnaji, 2031 1R(CLE), 2032 2R(SAC)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market } = load();
const team = (league, n) => league.players.find((p) => p.name === n).teamId;
const pick = (league, id) => league.picks.find((k) => k.id === id);

test('새 게임: 선수 5명과 지명권 2장이 이미 옮겨져 있다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  for (const n of ['Rui Hachimura', 'Derrick Jones Jr.', 'Kris Dunn']) assert.strictEqual(team(league, n), 'DEN', n);
  for (const n of ['Aaron Gordon', 'Zeke Nnaji']) assert.strictEqual(team(league, n), 'LAG', n);
  assert.strictEqual(pick(league, '2031-1-CLE').owner, 'LAG');
  assert.strictEqual(pick(league, '2032-2-SAC').owner, 'LAG');
});

// 2.51 이하로 시작한 세이브 흉내: 선수는 원래 팀, 두 지명권은 덴버 것
function oldSave(user) {
  const league = Market.initWorld(League.generateRealLeague(5));
  for (const n of ['Rui Hachimura', 'Derrick Jones Jr.', 'Kris Dunn']) league.players.find((p) => p.name === n).teamId = 'LAG';
  for (const n of ['Aaron Gordon', 'Zeke Nnaji']) league.players.find((p) => p.name === n).teamId = 'DEN';
  pick(league, '2031-1-CLE').owner = 'DEN';
  pick(league, '2032-2-SAC').owner = 'DEN';
  League.refreshLeague(league);
  league.realMovesDone = [];
  return { league, season: Season.newSeason(league, user, 0) };
}

test('예전 세이브: 덴버가 가진 지명권도 클리퍼스로 옮겨진다', () => {
  const { league, season } = oldSave('SAC');
  const notes = Market.applyRealMoves(league, season, 'SAC');
  assert.ok(notes.some((t) => /덴버|너기츠|Nuggets|DEN/.test(t) || /Gordon/.test(t)), notes.join(' / '));
  assert.strictEqual(team(league, 'Aaron Gordon'), 'LAG');
  assert.strictEqual(team(league, 'Rui Hachimura'), 'DEN');
  assert.strictEqual(pick(league, '2031-1-CLE').owner, 'LAG');
  assert.strictEqual(pick(league, '2032-2-SAC').owner, 'LAG');
});

test('예전 세이브: 게임 안에서 그 지명권을 덴버가 이미 다른 팀에 넘겼으면 건드리지 않는다', () => {
  const { league, season } = oldSave('SAC');
  pick(league, '2031-1-CLE').owner = 'UTA';
  Market.applyRealMoves(league, season, 'SAC');
  assert.strictEqual(pick(league, '2031-1-CLE').owner, 'UTA');
  assert.strictEqual(team(league, 'Aaron Gordon'), 'LAG');
});

test('15명을 넘는 AI 팀은 가치가 가장 낮은 선수를 방출한다 (새 게임·예전 세이브 모두)', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const std = (id) => league.teams.find((t) => t.id === id).players.filter((p) => League.kindOf(p) === 'std').length;
  assert.ok(std('DEN') <= Market.ROSTER_MAX, `새 게임 DEN ${std('DEN')}`);
  const { league: lg2, season } = oldSave('SAC');
  Market.applyRealMoves(lg2, season, 'SAC');
  const den = lg2.teams.find((t) => t.id === 'DEN').players.filter((p) => League.kindOf(p) === 'std').length;
  assert.ok(den <= Market.ROSTER_MAX, `예전 세이브 DEN ${den}`);
  for (const n of ['Rui Hachimura', 'Derrick Jones Jr.', 'Kris Dunn']) assert.strictEqual(team(lg2, n), 'DEN', `${n}는 방출 안 됨`);
});

// 2.53: 내 팀이 끼어도 실제 트레이드를 적용한다 (사용자 요청)
test('예전 세이브 · 내 팀이 클리퍼스: 트레이드가 적용된다', () => {
  const { league, season } = oldSave('LAG');
  const notes = Market.applyRealMoves(league, season, 'LAG');
  assert.strictEqual(team(league, 'Aaron Gordon'), 'LAG');
  assert.strictEqual(team(league, 'Kris Dunn'), 'DEN');
  assert.strictEqual(pick(league, '2031-1-CLE').owner, 'LAG');
  assert.ok(notes.some((t) => /실제 트레이드 반영/.test(t)), notes.join(' / '));
});

test('예전 세이브 · 내 팀이 덴버: 적용하되 내 선수는 자동 방출하지 않고 안내한다', () => {
  const { league, season } = oldSave('DEN');
  const before = league.players.filter((p) => p.teamId === 'DEN').map((p) => p.name);
  const notes = Market.applyRealMoves(league, season, 'DEN');
  assert.strictEqual(team(league, 'Rui Hachimura'), 'DEN');
  for (const n of before.filter((n) => !['Aaron Gordon', 'Zeke Nnaji'].includes(n))) assert.strictEqual(team(league, n), 'DEN', `${n} 그대로`);
  const std = league.teams.find((t) => t.id === 'DEN').players.filter((p) => League.kindOf(p) === 'std').length;
  if (std > Market.ROSTER_MAX) assert.ok(notes.some((t) => /방출/.test(t)), notes.join(' / '));
});

test('2.52에서 내 팀이라 건너뛴 세이브도 다시 불러오면 적용된다', () => {
  const { league, season } = oldSave('LAG');
  league.realMovesDone = ['2026-12-11 BKN-NOH', '2026-12-16 DEN-LAG']; // 2.52가 건너뛰고 표시만 한 상태
  Market.applyRealMoves(league, season, 'LAG');
  assert.strictEqual(team(league, 'Aaron Gordon'), 'LAG');
  assert.strictEqual(pick(league, '2032-2-SAC').owner, 'LAG');
  // 한 번만
  const again = Market.applyRealMoves(league, season, 'LAG');
  assert.strictEqual(again.length, 0);
});

test('새 게임에서 덴버·클리퍼스를 골라도 트레이드 상태로 시작한다', () => {
  for (const user of ['DEN', 'LAG']) {
    const league = Market.initWorld(League.generateRealLeague(5));
    const season = Season.newSeason(league, user, 0);
    league.realMovesDone = [];
    const notes = Market.applyRealMoves(league, season, user);
    assert.strictEqual(team(league, 'Aaron Gordon'), 'LAG', user);
    assert.strictEqual(team(league, 'Rui Hachimura'), 'DEN', user);
    assert.ok(!notes.some((t) => /적용하지 않았/.test(t)), notes.join(' / '));
  }
});
