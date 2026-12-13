// 2.50: 계약 제안 확장 — 역할 약속 · 마지막 해 옵션 · 트레이드 거부권 (docs/superpowers/specs/2026-12-14-contract-promises-design.md)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market, Season } = load();

const ME = 'LAG';
function setup(seed = 5) {
  const league = Market.initWorld(League.generateRealLeague(seed));
  const season = Season.newSeason(league, ME, 0);
  const me = league.teams.find((t) => t.id === ME);
  // 로스터 자리를 비워 둔다 (15명이면 계약 자체가 안 된다)
  me.players.slice(13).forEach((p) => { p.teamId = 'FA'; p.fa = { base: 1.5, years: 1, since: 0 }; });
  League.refreshLeague(league);
  return { league, season, me };
}
// 요구액 근처에서 수락·거절이 갈리는 평범한 FA
const pickFA = (league, lo = 52, hi = 62) => league.players.filter((p) => p.teamId === 'FA' && p.fa && !p.glTeam && p.ca >= lo && p.ca < hi && (p.persona.money || 10) < 15)
  .sort((a, b) => b.ca - a.ca)[0];
const score = (league, season, p, extra) => {
  const ask = Market.faAsk(p, season, ME);
  return Market.faRespond(league, season, p, ME, Object.assign({ salary: Math.max(ask.min, Math.round(ask.salary * 0.9 * 10) / 10), years: Math.max(2, ask.years) }, extra)).score;
};

test('원하는 역할: CA가 높을수록 큰 역할', () => {
  assert.strictEqual(Market.wantRole({ ca: 70 }), 'start');
  assert.strictEqual(Market.wantRole({ ca: 58 }), 'six');
  assert.strictEqual(Market.wantRole({ ca: 50 }), 'rot');
  assert.strictEqual(Market.wantRole({ ca: 40 }), 'none');
  assert.deepStrictEqual(Object.keys(Market.PROMISE), ['none', 'rot', 'six', 'start']);
  assert.strictEqual(Market.PROMISE.start.min, 30);
});

test('역할 약속·옵션·거부권이 수락 점수를 바꾼다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  assert.ok(p, '평범한 FA');
  const base = score(league, season, p, {});
  assert.ok(score(league, season, p, { promise: 'start' }) > base, '주전 약속은 더 좋아한다');
  assert.ok(score(league, season, p, { promise: 'start' }) > score(league, season, p, { promise: Market.wantRole(p) }) - 1e-9, '더 큰 역할일수록 더');
  assert.ok(score(league, season, p, { option: '선수 옵션' }) > base, '선수 옵션은 좋아한다');
  assert.ok(score(league, season, p, { option: '팀 옵션' }) < base, '팀 옵션은 싫어한다');
  assert.ok(score(league, season, p, { ntc: true }) > base, '거부권은 좋아한다');
});

test('옵션은 2년 이상 계약에서만', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  const ask = Market.faAsk(p, season, ME);
  const r = Market.faRespond(league, season, p, ME, { salary: ask.salary, years: 1, option: '선수 옵션' });
  assert.strictEqual(r.result, 'invalid');
});

test('약속을 어긴 팀의 약속은 절반만 믿는다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  const base = score(league, season, p, {});
  const full = score(league, season, p, { promise: 'start' }) - base;
  league.teamState[ME].brokenYear = season.year;
  const half = score(league, season, p, { promise: 'start' }) - base;
  assert.ok(half < full - 1e-9, `${half} < ${full}`);
  const ask = Market.faAsk(p, season, ME);
  const r = Market.faRespond(league, season, p, ME, { salary: ask.min, years: 2, promise: 'start' });
  assert.match(r.text, /약속/);
});

test('계약하면 옵션·거부권·약속이 계약에 남는다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, option: '선수 옵션', ntc: true, promise: 'six' }, { ok: true, label: '캡 여유' });
  assert.strictEqual(p.contract.option, '선수 옵션');
  assert.strictEqual(p.contract.ntc, true);
  assert.deepStrictEqual(p.contract.promise, { role: 'six', min: 24 });
});

test('트레이드 거부권: 트레이드를 요구하지 않았으면 우리 팀도 보낼 수 없다', () => {
  const { league, season, me } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, ntc: true }, { ok: true, label: '캡 여유' });
  assert.strictEqual(Market.tradeLocked(p), true);
  const other = league.teams.find((t) => t.id !== ME);
  const ev = Market.evaluate(league, Object.assign({}, season, { day: 60 }), ME, other.id, { players: [p.id], picks: [] }, { players: [other.players[other.players.length - 1].id], picks: [] });
  assert.ok(ev.issues.some((x) => /거부권/.test(x)), ev.issues.join(' / '));
  p.unhappy = { kind: 'trade', team: ME, year: season.year };
  assert.strictEqual(Market.tradeLocked(p), false);
  assert.ok(me.players.includes(p));
});

// 우리 팀 경기 n개를 치른 것으로 만들고, 그 선수의 출전 시간(분/경기)을 정한다
function fakeGames(season, league, p, n, mpg) {
  const mine = season.games.filter((g) => g.h === ME || g.a === ME).sort((a, b) => a.d - b.d).slice(0, n);
  mine.forEach((g) => { g.hs = 100; g.as = 90; });
  const row = new Array(Season.STAT_KEYS.length).fill(0);
  row[Season.STAT_KEYS.indexOf('gp')] = n;
  row[Season.STAT_KEYS.indexOf('sec')] = Math.round(n * mpg * 60);
  season.stats[p.id] = row;
  season.day = mine[mine.length - 1].d + 1;
}

test('시즌 중간: 약속보다 4분 넘게 모자라면 트레이드 요구', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'start' }, { ok: true, label: '캡 여유' });
  p.acqY = null; // 개막 전에 계약한 것으로
  fakeGames(season, league, p, 40, 12);
  Market.checkPromises(league, season, ME);
  assert.ok(!p.unhappy, '40경기 전에는 아직');
  fakeGames(season, league, p, 41, 12);
  Market.checkPromises(league, season, ME);
  assert.strictEqual(p.unhappy && p.unhappy.kind, 'trade');
  assert.ok(season.news.some((n) => /트레이드를 요구/.test(n.text)));
  const before = season.news.length;
  Market.checkPromises(league, season, ME);
  assert.strictEqual(season.news.length, before, '한 번만');
});

test('시즌 중간: 약속을 지키고 있으면 아무 일 없음', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'six' }, { ok: true, label: '캡 여유' });
  p.acqY = null;
  fakeGames(season, league, p, 41, 22); // 24 − 2분: 4분 안쪽
  Market.checkPromises(league, season, ME);
  assert.ok(!p.unhappy);
});

test('시즌 끝: 약속보다 적게 뛰면 약속 어김 → 재계약 거절, 팀 신뢰 하락', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'six' }, { ok: true, label: '캡 여유' });
  p.acqY = null;
  fakeGames(season, league, p, 82, 20);
  Market.promiseSeasonEnd(league, season, ME);
  assert.strictEqual(p.unhappy.kind, 'broken');
  assert.strictEqual(league.teamState[ME].brokenYear, season.year);
  assert.ok(season.news.some((n) => /약속/.test(n.text)));
  // 재계약 대상이 되어도 거절
  p.teamId = 'FA'; p.bird = ME; p.fa = { base: 5, years: 2, since: 0 }; League.refreshLeague(league);
  const r = Market.faRespond(league, season, p, ME, { salary: 30, years: 2 });
  assert.strictEqual(r.result, 'reject');
  assert.match(r.text, /약속/);
});

test('시즌 끝: 약속을 지켰으면 중간에 낸 트레이드 요구도 풀린다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'rot' }, { ok: true, label: '캡 여유' });
  p.acqY = null;
  p.unhappy = { kind: 'trade', team: ME, year: season.year };
  fakeGames(season, league, p, 82, 20);
  Market.promiseSeasonEnd(league, season, ME);
  assert.ok(!p.unhappy);
});

test('트레이드되면 약속과 불만은 끝난다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'start', ntc: true }, { ok: true, label: '캡 여유' });
  p.unhappy = { kind: 'trade', team: ME, year: season.year };
  Market.markAcquired(p, season);
  assert.ok(!p.unhappy);
  assert.ok(!p.contract.promise);
});

test('오프시즌이 시작되면 시즌 끝 약속 점검이 돌아간다', () => {
  const { Offseason } = load();
  const { league, season } = setup();
  const p = pickFA(league);
  Market.signFA(league, season, p, ME, { salary: 5, years: 3, promise: 'start' }, { ok: true, label: '캡 여유' });
  p.acqY = null;
  fakeGames(season, league, p, 82, 10);
  season.games.forEach((g) => { if (g.hs == null) { g.hs = 100; g.as = 99; } });
  Offseason.start(season, league);
  assert.strictEqual(p.unhappy && p.unhappy.kind, 'broken');
});
