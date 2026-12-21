// 2.58: 등번호 — 투웨이·E10 계약 때 자동 배정, 오프시즌에 내가 정하기(겹치면 맞바꾸기)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market, GLeague, Preseason } = load();

function setup() {
  const league = Market.initWorld(League.generateRealLeague(5));
  const season = Season.newSeason(league, 'LAO', 0);
  return { league, season, me: league.teams.find((t) => t.id === 'LAO') };
}
const nums = (t, league) => (league ? league.players.filter((p) => p.teamId === t.id) : t.players).map((p) => p.number);

test('투웨이 계약하면 팀에서 안 쓰는 번호가 생긴다', () => {
  const { league, season, me } = setup();
  const p = league.players.find((x) => x.teamId === 'FA' && x.number == null);
  assert.ok(p, 'G리그 출신처럼 번호 없는 FA');
  GLeague.signTwoWay(league, season, p, 'LAO', 2, true);
  assert.ok(Number.isInteger(p.number), String(p.number));
  assert.strictEqual(nums(me, league).filter((n) => n === p.number).length, 1, '투웨이 포함 팀 전체에서 하나');
});

test('Exhibit 10 계약도 번호가 생긴다', () => {
  const { league, season } = setup();
  const p = league.players.filter((x) => x.teamId === 'FA' && x.number == null)[1];
  GLeague.signE10(league, season, p, 'LAO', true);
  assert.ok(Number.isInteger(p.number));
});

test('예전 세이브: 번호가 빈 선수는 불러올 때 채운다', () => {
  const { league, me } = setup();
  me.players[0].number = null;
  const back = Market.loadWorld(5, JSON.parse(JSON.stringify(Market.worldOf(league))));
  const t = back.teams.find((x) => x.id === 'LAO');
  assert.ok(t.players.every((p) => Number.isInteger(p.number)));
  assert.strictEqual(new Set(nums(t)).size, t.players.length, '겹치지 않음');
});

test('바꿀 수 있는 때: 정규시즌 중엔 안 되고, 플레이오프 뒤·오프시즌·프리시즌엔 된다', () => {
  const { season } = setup();
  season.phase = 'regular'; season.pre = { done: true };
  assert.strictEqual(Market.numberWindow(season), false);
  season.phase = 'playoffs'; assert.strictEqual(Market.numberWindow(season), true);
  season.phase = 'regular'; season.off = { step: 'fa' }; assert.strictEqual(Market.numberWindow(season), true);
  delete season.off; season.pre = { done: false }; assert.strictEqual(Market.numberWindow(season), true);
});

test('번호 바꾸기: 빈 번호는 바로, 겹치면 물어보고 맞바꾼다, 0~99만', () => {
  const { league, season, me } = setup();
  season.off = { step: 'resign' };
  const [a, b] = me.players;
  const free = Array.from({ length: 100 }, (_, i) => i).find((n) => !nums(me).includes(n));
  assert.deepStrictEqual(Market.setNumber(league, season, a, free), { ok: true });
  assert.strictEqual(a.number, free);
  const bn = b.number;
  const r = Market.setNumber(league, season, a, bn);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.clash, b);
  assert.strictEqual(a.number, free, '묻기 전엔 안 바뀜');
  assert.deepStrictEqual(Market.setNumber(league, season, a, bn, true), { ok: true });
  assert.strictEqual(a.number, bn); assert.strictEqual(b.number, free);
  for (const bad of [-1, 100, 3.5, NaN]) assert.strictEqual(Market.setNumber(league, season, a, bad).ok, false, String(bad));
  delete season.off; season.phase = 'regular'; season.pre = { done: true };
  assert.match(Market.setNumber(league, season, a, free).reason, /오프시즌/);
});
