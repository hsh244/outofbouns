// 2.10: 실제 선수 리그로 게임을 시작해 시즌을 돌린다
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Finance, Market, Offseason, GLeague, Preseason } = load();

test('실제 리그: 30팀 실제 로스터 · 감독 · FA로 시작한다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  assert.equal(league.real, true);
  assert.equal(league.teams.length, 30);
  const gsw = league.teams.find((t) => t.id === 'GSS');
  assert.ok(gsw.players.some((p) => p.name === 'Stephen Curry'), '골든스테이트에 커리');
  const den = league.teams.find((t) => t.id === 'DEN');
  assert.ok(den.players.some((p) => p.name === 'Nikola Jokić'), '덴버에 요키치');
  for (const t of league.teams) {
    assert.ok(t.players.length >= 13 && t.players.length <= 15, `${t.id} 정식 ${t.players.length}`);
    assert.ok(t.twoWay.length <= 3, `${t.id} 투웨이 ${t.twoWay.length}`);
    const ts = league.teamState[t.id];
    assert.ok(ts.hc && ts.hc.real && ts.dc, `${t.id} 감독`);
  }
  assert.equal(league.teamState.GSS.hc.name, 'Steve Kerr');
  assert.ok(league.players.filter((p) => p.teamId === 'FA').length >= 30, 'FA 풀');
  // 같은 자료 → 같은 리그
  const again = League.generateRealLeague(9);
  assert.deepStrictEqual(again.players.map((p) => p.name).slice(0, 50), league.players.map((p) => p.name).slice(0, 50));
});

test('실제 리그: 저장했다 불러와도 실제 리그 그대로', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const world = JSON.parse(JSON.stringify(Market.worldOf(league)));
  const back = Market.loadWorld(5, world);
  assert.equal(back.real, true);
  assert.ok(back.players.some((p) => p.name === 'Stephen Curry' && p.real && p.real.gp > 0));
  const cur = back.players.find((p) => p.name === 'Stephen Curry');
  assert.equal(cur.ca, league.players.find((p) => p.name === 'Stephen Curry').ca);
});

test('실제 리그: 2시즌을 오프시즌까지 돌려도 멈추지 않고 로스터 정상', { timeout: 600000 }, () => {
  const league = Market.initWorld(League.generateRealLeague(7));
  const me = 'GSS';
  let season = Season.newSeason(league, me, 0);
  Finance.init(season, league);
  Preseason.init(season);
  for (let y = 0; y < 2; y++) {
    if (Preseason.active(season)) Preseason.finishAll(season, league, 'balance');
    const hooks = { homeEdge: (id) => Finance.homeEdge(season, league, id) };
    let guard = 0;
    while (season.phase !== 'done' && guard++ < 400) {
      const played = Season.advanceDay(season, league, hooks);
      Market.aiDaily(league, season, season.myTeam);
      Finance.afterDay(season, league, played);
      GLeague.afterDay(season, league, played);
    }
    assert.strictEqual(season.phase, 'done');
    Offseason.start(season, league);
    Offseason.toDraft(season);
    Offseason.runDraft(season, league, false);
    Offseason.finishDraft(season, league);
    Offseason.openFA(season, league);
    let n = 0; while (season.off.step === 'fa' && n++ < 30) Offseason.faAdvance(season, league);
    season = Offseason.nextSeason(season, league);
    for (const t of league.teams) {
      if (t.id === me) continue;
      assert.ok(t.players.length >= 13 && t.players.length <= 15, `${t.id} ${t.players.length}`);
    }
    // 실제 선수의 OVR은 caAdj를 지킨 채 성장·노화한다 (OVR = 능력치 평균 + caAdj)
    for (const p of league.players.filter((q) => q.caAdj != null).slice(0, 40)) {
      assert.ok(Math.abs(p.ca - League.caOf(p)) < 0.6, `${p.name} ${p.ca} vs ${League.caOf(p)}`);
    }
  }
});
