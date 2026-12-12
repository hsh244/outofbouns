// 2.35: 생성 인물 이름도 영어로
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market, Season, Offseason } = load();
const HANGUL = /[가-힣]/;

test('새 게임: 선수·G리그 유망주·감독·코치·후보 모두 영어 이름, 실제 선수 이름과 겹치지 않음', () => {
  const league = Market.initWorld(League.generateRealLeague(21));
  const names = league.players.map((p) => p.name)
    .concat(Object.values(league.teamState).flatMap((ts) => [ts.hc && ts.hc.name, ts.dc && ts.dc.name]))
    .concat(league.coachPool.map((x) => x.name)).filter(Boolean);
  assert.ok(names.length > 500);
  assert.deepStrictEqual(names.filter((n) => HANGUL.test(n)), []);
  const fake = League.generateLeague(4).players.map((p) => p.name);
  assert.deepStrictEqual(fake.filter((n) => HANGUL.test(n)), []);
  const real = new Set(league.players.filter((p) => p.real).map((p) => p.name));
  assert.ok(!fake.some((n) => real.has(n)));
});

test('예전 세이브: 한글 생성 이름이 영어로 바뀌고 표가 돌아옴', () => {
  const league = Market.initWorld(League.generateRealLeague(22));
  const gl = league.players.filter((p) => !p.real).slice(0, 3);
  gl[0].name = '마커스 존슨'; gl[1].name = '김민준'; gl[2].name = '이상한이름';
  league.coachPool[0].name = '다나카 하루토';
  const map = League.englishNames(league);
  assert.strictEqual(gl[0].name, 'Marcus Johnson');
  assert.strictEqual(gl[1].name, 'Minjun Kim');
  assert.ok(!HANGUL.test(gl[2].name) && gl[2].name.includes(' '));
  assert.strictEqual(league.coachPool[0].name, 'Haruto Tanaka');
  assert.strictEqual(map.get('김민준'), 'Minjun Kim');
  assert.strictEqual(League.englishNames(league).size, 0);
});
