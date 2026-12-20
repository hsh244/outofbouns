// 2.54: 시즌 > 기록 — 선수·팀 리더보드 (공격·수비·넷 레이팅)
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Market } = load();

function played(days) {
  const league = Market.initWorld(League.generateRealLeague(7));
  const season = Season.newSeason(league, 'LAO', 0);
  for (let i = 0; i < days; i++) Season.advanceDay(season, league);
  return { league, season };
}
const { league, season } = played(20);

test('팀 기록: 30팀, 레이팅 = 100포제션당 득점·실점, 넷 = 공격 − 수비', () => {
  const rows = Season.teamStats(season, league);
  assert.strictEqual(rows.length, 30);
  const st = Season.standings(season, league);
  for (const r of rows) {
    const t = season.tstats[r.team.id];
    assert.ok(t && t.gp > 0, r.team.id);
    assert.ok(Math.abs(r.ortg - (t.pts / t.poss) * 100) < 1e-9);
    assert.ok(Math.abs(r.drtg - (t.opp / t.oppPoss) * 100) < 1e-9);
    assert.ok(Math.abs(r.net - (r.ortg - r.drtg)) < 1e-9);
    assert.ok(r.pace > 85 && r.pace < 125, `pace ${r.pace}`);
    const s = st.find((x) => x.id === r.team.id);
    assert.strictEqual(r.w, s.w); assert.strictEqual(r.l, s.l);
  }
  // 리그 전체 득점 = 실점 → 평균 넷 레이팅은 0 근처
  const avg = rows.reduce((a, r) => a + r.net, 0) / rows.length;
  assert.ok(Math.abs(avg) < 1.5, `avg net ${avg}`);
});

test('선수 기록: 코트 위 레이팅과 경기당 기록, 규정 출전 표시', () => {
  const rows = Season.playerStats(season, league);
  assert.ok(rows.length > 300);
  const q = rows.filter((r) => r.qualified);
  assert.ok(q.length > 100 && q.length < rows.length);
  for (const r of q.slice(0, 50)) {
    const a = season.stats[r.p.id], K = Season.STAT_KEYS;
    const v = (k) => a[K.indexOf(k)];
    assert.ok(Math.abs(r.s.ortg - (v('onPts') / v('oPoss')) * 100) < 1e-9);
    assert.ok(Math.abs(r.s.drtg - (v('onOpp') / v('dPoss')) * 100) < 1e-9);
    assert.ok(Math.abs(r.s.net - (r.s.ortg - r.s.drtg)) < 1e-9);
    assert.ok(r.s.ts > 0.1 && r.s.ts < 1, `ts ${r.s.ts}`);
  }
});

test('예전 세이브(레이팅 칸이 없는 기록 줄)도 이어서 쌓이고 깨지지 않는다', () => {
  const { league: lg, season: s } = played(3);
  for (const id of Object.keys(s.stats)) s.stats[id] = s.stats[id].slice(0, Season.STAT_KEYS.indexOf('onPts'));
  delete s.tstats;
  for (let i = 0; i < 3; i++) Season.advanceDay(s, lg);
  const rows = Season.playerStats(s, lg);
  for (const r of rows) for (const k of ['ortg', 'drtg', 'net', 'pts']) assert.ok(r.s[k] == null || Number.isFinite(r.s[k]), `${k} ${r.s[k]}`);
  const t = Season.teamStats(s, lg);
  assert.ok(t.some((r) => r.rgp < r.gp), '업데이트 전 경기는 레이팅 표본에서 빠짐');
  for (const r of t) assert.ok(r.ortg == null || Number.isFinite(r.ortg));
});

test('규정 출전은 경기당 15분 이상 (짧게 뛴 선수가 레이팅 1위가 되지 않게)', () => {
  for (const r of Season.playerStats(season, league).filter((x) => x.qualified)) assert.ok(r.s.min >= 15, `${r.p.name} ${r.s.min}`);
});
