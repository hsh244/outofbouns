// 2.60: 사치세·에이프런 팀의 연봉 정리(샐러리 덤프) — 캡 아래·캡 초과 팀에 선수 + 지명권/유망주를 얹어 넘긴다
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market, Finance, Preseason } = load();

function setup(user = 'MEM', seed = 5) {
  const league = Market.initWorld(League.generateRealLeague(seed));
  const season = Season.newSeason(league, user, 0);
  Finance.init(season, league); Preseason.init(season); Preseason.finishAll(season, league, 'balance');
  // 사용자 로스터에 한 자리 비워 둔다 (연봉 정리는 선수를 받기만 하니까)
  const me = league.teams.find((t) => t.id === user);
  const cut = me.players.slice().sort((a, b) => a.ca - b.ca)[0];
  Market.waive(league, season, cut);
  return { league, season };
}
const T = (league, id) => league.teams.find((t) => t.id === id);
const zone = (t) => League.payrollZone(t.payroll).key;

test('돈 계산: 세금 내는 팀이 연봉을 덜면 플러스, 사치세 아래 팀이 세금 구간으로 넘어가면 마이너스', () => {
  const { league } = setup();
  const nyk = T(league, 'NYB');
  assert.strictEqual(zone(nyk), 'apron2');
  assert.ok(Market.moneyValue(nyk, 20, 0) > 15, String(Market.moneyValue(nyk, 20, 0)));
  assert.ok(Market.moneyValue(nyk, 20, 0) > Market.moneyValue(T(league, 'DEN'), 20, 0), '2차 에이프런이 더 절박');
  const lao = T(league, 'LAO'); // 캡 초과, 사치세 바로 아래
  assert.ok(Market.moneyValue(lao, 0, 15) < -5, String(Market.moneyValue(lao, 0, 15)));
  assert.strictEqual(Market.moneyValue(T(league, 'MEM'), 0, 15), 0, '캡 아래 팀이 캡 안에서 받으면 0');
});

test('사용자가 세금 팀의 비싼 선수를 공짜로 받아 주겠다고 하면 세금 팀은 더 쉽게 수락한다', () => {
  const { league, season } = setup('MEM');
  const nyk = T(league, 'NYB');
  const core = nyk.players.slice().sort((a, b) => b.ca - a.ca).slice(0, 3);
  const x = nyk.players.filter((p) => !core.includes(p) && p.contract.salary >= 8 && !p.contract.ntc)
    .sort((a, b) => Market.playerValue(a, 'contend') / a.contract.salary - Market.playerValue(b, 'contend') / b.contract.salary)[0];
  assert.ok(x, '정리할 만한 연봉');
  const ev = Market.evaluate(league, season, 'MEM', 'NYB', { players: [], picks: [] }, { players: [x.id], picks: [] });
  assert.ok(ev.legal, ev.issues.join(' / '));
  assert.ok(ev.money > 0, '세금 절감을 계산에 넣음');
});

test('AI 세금 팀끼리 연봉 정리 트레이드가 실제로 일어나고, 받는 팀은 사치세를 넘지 않는다', () => {
  const { league, season } = setup('MEM');
  const before = Object.fromEntries(league.teams.map((t) => [t.id, t.payroll]));
  const rng = League.makeRng(42);
  const dumps = [];
  for (let i = 0; i < 80 && dumps.length < 4; i++) { const d = Market.aiDumpAttempt(league, season, 'MEM', rng); if (d) dumps.push(d); }
  assert.ok(dumps.length >= 2, `dumps ${dumps.length}`);
  for (const d of dumps) {
    assert.ok(['tax', 'apron1', 'apron2'].includes(League.payrollZone(before[d.from]).key), `${d.from} 세금 팀`);
    assert.ok(T(league, d.to).payroll <= League.CAP.tax + 0.01, `${d.to} 사치세 넘지 않음 ${T(league, d.to).payroll}`);
    assert.ok(T(league, d.from).payroll < before[d.from], '보낸 팀 연봉 줄어듦');
  }
  assert.ok(season.moves.some((m) => /연봉 정리/.test(m.text)), '이적 기록에 연봉 정리 표시');
});

test('여유 있는 사용자 팀(캡 아래)에도 연봉 정리 제안이 온다 — 선수 + 얹어 주는 자산, 수락하면 그대로 성립', () => {
  const { league, season } = setup('MEM');
  const rng = League.makeRng(7);
  let o = null;
  for (let i = 0; i < 40 && !o; i++) o = Market.makeDumpOffer(league, season, 'MEM', rng);
  assert.ok(o, '제안');
  assert.strictEqual(o.kind, 'dump');
  assert.ok(o.give.players.length >= 1 && o.give.players.length + o.give.picks.length >= 2, '선수 + 얹어 주는 것');
  const ev = Market.evaluate(league, season, 'MEM', o.from, o.get, o.give);
  assert.ok(ev.legal && ev.verdict === 'accept', ev.issues.join(' / '));
  const r = Market.acceptOffer(league, season, o.id, 'MEM');
  assert.ok(r.ok, r.text);
});

test('사치세 근처 사용자 팀에는 연봉 정리 제안을 보내지 않는다', () => {
  const { league, season } = setup('NYB');
  const rng = League.makeRng(7);
  for (let i = 0; i < 30; i++) assert.strictEqual(Market.makeDumpOffer(league, season, 'NYB', rng), null);
});
