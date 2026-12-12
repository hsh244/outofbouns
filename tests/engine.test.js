const test = require('node:test');
const assert = require('node:assert');
const { load, newLeague } = require('./helpers.js');
const { Sim } = load();

const ZK = ['rim', 'pnt', 'mid', 'c3', 'a3'];
function checkBox(b) {
  const t = b.tot;
  assert.strictEqual(t.fgm, ZK.reduce((s, z) => s + t[z + 'M'], 0), 'fgm');
  assert.strictEqual(t.fga, ZK.reduce((s, z) => s + t[z + 'A'], 0), 'fga');
  assert.strictEqual(t.tpa, t.c3A + t.a3A, 'tpa');
  assert.strictEqual(t.tpm, t.c3M + t.a3M, 'tpm');
  assert.strictEqual(b.score, 2 * (t.fgm - t.tpm) + 3 * t.tpm + t.ftm, 'pts');
  for (const r of b.rows) assert.ok(r.astd <= r.fgm && r.dnk <= r.fgm);
}

test('구역별 기록이 박스스코어와 맞는다', () => {
  const lg = newLeague(3);
  for (let i = 0; i < 10; i++) {
    const r = Sim.simulateGame(lg.teams[i], lg.teams[i + 10], { seed: i, quiet: true });
    checkBox(r.box.home); checkBox(r.box.away);
  }
});

test('내구성 1 선수도 체력·출전 시간이 정상 (연장 포함)', () => {
  const lg = newLeague(4);
  // 같은 팀끼리 붙여 연장이 나기 쉽게 한다 (선수 id만 다르게 복제)
  const a = lg.teams[0];
  const b = structuredClone(a); b.id = 'CLONE'; b.players.forEach((p) => { p.id += '_c'; p.teamId = 'CLONE'; }); b.active = b.players;
  for (const t of [a, b]) for (const p of t.players) p.persona.dur = 1;
  let ots = 0;
  // 2.45: 연장 비율이 3% 안팎이라 120경기로는 운에 따라 0번일 수 있다 → 연장이 한 번 나올 때까지 최대 500경기
  for (let i = 0; i < 500 && !(i >= 120 && ots >= 1); i++) {
    const r = Sim.simulateGame(a, b, { seed: 100 + i, quiet: true });
    ots += r.ot > 0 ? 1 : 0;
    for (const b of [r.box.home, r.box.away]) for (const row of b.rows) {
      assert.ok(Number.isFinite(row.min) && row.min * 60 <= 2880 + 300 * r.ot + 1, `${row.min}`);
      for (const k of ['pts', 'fga', 'ast']) assert.ok(Number.isFinite(row[k]));
    }
  }
  assert.ok(ots >= 1, 'no OT games in 500');
});

test('3점을 안 쏘는 성향의 팀은 3점을 거의 안 쏜다', () => {
  const lg = newLeague(5);
  const [a, b] = [lg.teams[0], lg.teams[1]];
  for (const p of a.players) p.tend.three = 3;
  for (const p of b.players) p.tend.three = 90;
  let ra = 0, fa = 0, rb = 0, fb = 0;
  for (let i = 0; i < 20; i++) {
    const r = Sim.simulateGame(a, b, { seed: i, quiet: true });
    ra += r.box.home.tot.tpa; fa += r.box.home.tot.fga; rb += r.box.away.tot.tpa; fb += r.box.away.tot.fga;
  }
  assert.ok((rb / fb) >= 4 * (ra / fa), `${ra / fa} vs ${rb / fb}`);
});
