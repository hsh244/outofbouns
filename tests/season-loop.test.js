const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Finance, Market, Offseason, GLeague, Preseason } = load();

test('3시즌을 오프시즌까지 자동으로 돌려도 멈추지 않고 AI 로스터가 정상', { timeout: 600000 }, () => {
  const league = Market.initWorld(League.generateLeague(21));
  const me = league.teams[0].id;
  let season = Season.newSeason(league, me, 0);
  Finance.init(season, league);
  Preseason.init(season);
  for (let y = 0; y < 3; y++) {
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
    const top = league.teams.flatMap((t) => t.players).sort((a, b) => b.ca - a.ca).slice(0, 30);
    const minDeals = top.filter((p) => p.contract && p.contract.salary <= League.CAP.minSalary(p.yearsPro) + 0.05);
    assert.deepStrictEqual(minDeals.map((p) => p.name), [], `시즌 ${y + 1}`);
  }
});
