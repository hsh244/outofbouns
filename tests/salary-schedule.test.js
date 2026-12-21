// 2.56: 연도별 연봉 — 계약 해마다 연봉을 따로 정하고 총액으로 (인상·감액은 해마다 첫해의 8%(재계약)·5%까지)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market, Season, Offseason } = load();

const ME = 'LAG';
function setup(seed = 5) {
  const league = Market.initWorld(League.generateRealLeague(seed));
  const season = Season.newSeason(league, ME, 0);
  const me = league.teams.find((t) => t.id === ME);
  me.players.slice(13).forEach((p) => { p.teamId = 'FA'; p.fa = { base: 1.5, years: 1, since: 0 }; });
  League.refreshLeague(league);
  return { league, season, me };
}
const pickFA = (league) => league.players.filter((p) => p.teamId === 'FA' && p.fa && !p.glTeam && p.ca >= 50 && p.ca < 60).sort((a, b) => b.ca - a.ca)[0];

test('인상·감액 한도: 재계약 8%, 다른 FA 5% (첫해 연봉 기준, 해마다)', () => {
  assert.ok(Market.schedCheck([10, 10.8, 11.6], true).ok);
  assert.ok(!Market.schedCheck([10, 11, 12], true).ok);
  assert.ok(Market.schedCheck([10, 10.5, 11], false).ok);
  assert.ok(!Market.schedCheck([10, 10.8], false).ok);
  assert.ok(Market.schedCheck([10, 9.5, 9], false).ok, '감액도 같은 한도');
  assert.ok(!Market.schedCheck([10, 8], false).ok);
  assert.match(Market.schedCheck([10, 12], false).reason, /5%/);
});

test('제안 평가는 연평균, 샐러리캡 확인은 첫해 연봉', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  const ask = Market.faAsk(p, season, ME);
  const s = Math.max(ask.min, Math.round(ask.salary * 10) / 10);
  const flat = Market.faRespond(league, season, p, ME, { salary: s, years: 3 });
  const sched = Market.faRespond(league, season, p, ME, { salary: s, years: 3, sched: [s, s, s] });
  assert.strictEqual(sched.score, flat.score, '같은 금액이면 같은 평가');
  const low = Math.max(ask.min, Math.round(s * 0.9 * 10) / 10);
  const lowFlat = Market.faRespond(league, season, p, ME, { salary: low, years: 3 });
  const r1 = (x) => Math.floor(x * 10) / 10;
  const lowSched = Market.faRespond(league, season, p, ME, { years: 3, sched: [low, r1(low * 1.05), r1(low * 1.1)] });
  assert.ok(lowSched.score > lowFlat.score, '평균이 높으면 더 좋아함');
  const bad = Market.faRespond(league, season, p, ME, { years: 3, sched: [s, s * 1.5, s * 2] });
  assert.strictEqual(bad.result, 'invalid');
  const short = Market.faRespond(league, season, p, ME, { years: 3, sched: [s, s] });
  assert.strictEqual(short.result, 'invalid');
});

test('계약하면 해마다 연봉이 바뀌고 총액이 기록된다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  const ask = Market.faAsk(p, season, ME);
  const s0 = Math.max(ask.min, Math.round(ask.salary * 10) / 10);
  const sched = [s0, Math.round(s0 * 1.05 * 10) / 10, Math.round(s0 * 1.1 * 10) / 10].map((x, i) => (i ? Math.floor(Math.min(x, s0 + s0 * 0.05 * i) * 10) / 10 : x));
  const r = Market.faRespond(league, season, p, ME, { years: 3, sched });
  assert.notStrictEqual(r.result, 'invalid', r.text);
  Market.signFA(league, season, p, ME, { years: 3, sched, salary: sched[0] }, r.path || Market.signingPath(league, league.teams.find((t) => t.id === ME), sched[0], p.yearsPro, season, p));
  assert.strictEqual(p.contract.salary, sched[0]);
  assert.deepStrictEqual(p.contract.sched, sched);
  assert.ok(season.moves.some((m) => /총/.test(m.text)), '이적 기록에 총액');
  // 다음 시즌으로: 연봉이 2년차 금액으로
  Market.ageContract(p.contract);
  assert.strictEqual(p.contract.years, 2);
  assert.strictEqual(p.contract.salary, sched[1]);
  assert.deepStrictEqual(p.contract.sched, sched.slice(1));
});

test('방출하면 남은 해마다의 연봉이 잔여 연봉으로 남는다', () => {
  const { league, season } = setup();
  const p = pickFA(league);
  p.teamId = ME; p.fa = null; p.contract = { salary: 5, years: 3, sched: [5, 5.4, 5.8], type: '재계약', option: null };
  League.refreshLeague(league);
  Market.waive(league, season, p);
  const d = league.teamState[ME].dead.find((x) => x.pid === p.id);
  assert.deepStrictEqual(d.sched, [5, 5.4, 5.8]);
  Market.ageContract(d);
  assert.strictEqual(d.salary, 5.4);
});
