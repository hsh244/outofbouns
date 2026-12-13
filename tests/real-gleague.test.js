const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Market } = load();
const RG = require('../src/realgleague.js');

test('새 실제 리그: 실제 G리그 선수가 산하팀 선수로 들어오고 가상 유망주 풀은 만들지 않는다', () => {
  const league = Market.initWorld(League.generateRealLeague(5));
  const gl = league.players.filter((p) => p.realG);
  assert.strictEqual(gl.length, RG.players.length);
  // 실제 산하팀에 소속 (멕시코시티는 자유계약), NBA 계약 없음
  for (const p of gl) {
    assert.strictEqual(p.teamId, 'FA');
    assert.ok(!p.contract);
    assert.ok(p.fa && p.fa.base > 0);
  }
  const mxc = RG.players.filter((r) => r[21] === 'FA').length;
  assert.strictEqual(gl.filter((p) => !p.glTeam).length, mxc);
  for (const t of league.teams) assert.ok(t.glAff.filter((p) => p.realG).length >= 8, `${t.id} 산하 ${t.glAff.length}`);
  // 가상 G리그 유망주(처음 풀)는 없다
  assert.strictEqual(league.players.filter((p) => /^ginit_/.test(p.id)).length, 0);
  // 실제 G리그 기록
  const withStats = gl.filter((p) => p.greal && (p.greal.reg || p.greal.tip));
  assert.ok(withStats.length >= gl.length * 0.9);
  const ex = withStats.find((p) => p.greal.tip);
  assert.ok(ex.greal.tip.gp > 0 && ex.greal.tip.min > 0 && typeof ex.greal.tip.team === 'string');
  // 이름이 NBA 선수와 겹치지 않는다
  const names = league.players.map((p) => p.name);
  assert.strictEqual(new Set(names).size, names.length);
  // 능력 수준: NBA 투웨이 선수보다 조금 아래 (중간값)
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const tw = league.players.filter((p) => p.contract && p.contract.kind === 'tw').map((p) => p.ca);
  assert.ok(med(gl.map((p) => p.ca)) < med(tw));
  assert.ok(med(gl.map((p) => p.ca)) > 33);
});

test('뉴올리언스 G리그 팀 이름은 레이크타운 스쿼드론', () => {
  assert.strictEqual(League.glTeam('NOH').full, '레이크타운 스쿼드론');
});

test('2.49 사용자 지정: 이현중은 OVR 65 · 잠재 75', () => {
  const { League } = load();
  const league = League.generateRealLeague(3);
  const p = league.players.find((x) => x.name === 'Hyunjung Lee');
  assert.ok(p, '이현중이 있어야 함');
  assert.strictEqual(League.ovrOf(p.ca), 65);
  assert.strictEqual(League.ovrOf(p.pa), 75);
  assert.strictEqual(p.glTeam, 'POR');
});
