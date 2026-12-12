// 2.28: 실제 트레이드 반영 — 브루클린 ↔ 뉴올리언스 (2026-12-11), 보호 지명권·여러 팀 중 가장 늦은 순번 지명권
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { League, Season, Finance, Market } = load();

const fresh = (seed = 5) => Market.initWorld(League.generateRealLeague(seed));
const teamOfName = (league, name) => league.players.find((p) => p.name === name).teamId;

test('새 게임: 머피 3세·풀은 브루클린, 포터 주니어·맨은 뉴올리언스 (등번호 겹치지 않음)', () => {
  const league = fresh();
  assert.strictEqual(teamOfName(league, 'Trey Murphy III'), 'BKN');
  assert.strictEqual(teamOfName(league, 'Jordan Poole'), 'BKN');
  assert.strictEqual(teamOfName(league, 'Michael Porter Jr.'), 'NOH');
  assert.strictEqual(teamOfName(league, 'Terance Mann'), 'NOH');
  for (const id of ['BKN', 'NOH']) {
    const nums = league.players.filter((p) => p.teamId === id).map((p) => p.number);
    assert.ok(nums.every((n) => n != null), id + ' 등번호 빈칸');
    for (const name of ['Trey Murphy III', 'Jordan Poole', 'Michael Porter Jr.', 'Terance Mann']) {
      const p = league.players.find((x) => x.name === name);
      if (p.teamId === id) assert.strictEqual(nums.filter((n) => n === p.number).length, 1, name + ' 등번호 겹침');
    }
  }
});

test('새 게임: 뉴올리언스가 받은 지명권 4장', () => {
  const league = fresh();
  const k = (id) => league.picks.find((x) => x.id === id);
  assert.strictEqual(k('2027-1-NYB').owner, 'NOH');
  assert.strictEqual(k('2027-1-NYB').prot, 16);
  assert.strictEqual(k('2029-1-PHX+HOU+DAL').owner, 'NOH');
  assert.deepStrictEqual(k('2029-1-PHX+HOU+DAL').pool, ['PHX', 'HOU', 'DAL']);
  assert.strictEqual(k('2027-2-LAO').owner, 'NOH');
  assert.strictEqual(k('2028-2-BKN').owner, 'NOH');
  // 세 팀 원래 지명권은 그대로 각자 것
  for (const t of ['PHX', 'HOU', 'DAL']) assert.strictEqual(k(`2029-1-${t}`).owner, t);
  const lb = Market.pickLabel(k('2027-1-NYB'), league, null);
  assert.match(lb.sub, /16순위까지 보호/);
  assert.match(Market.pickLabel(k('2029-1-PHX+HOU+DAL'), league, null).sub, /중 가장 늦은 순번/);
});

test('진행 중인 세이브는 지명권을 바꾸지 않음', () => {
  const league = fresh();
  const world = JSON.parse(JSON.stringify(Market.worldOf(league)));
  world.picks = world.picks.filter((k) => !k.pool);
  world.picks.forEach((k) => { k.owner = k.orig; delete k.prot; });
  const back = Market.loadWorld(5, world);
  assert.strictEqual(back.picks.find((k) => k.id === '2027-1-NYB').owner, 'NYB');
  assert.ok(!back.picks.some((k) => k.pool));
});

test('드래프트: 16순위 안이면 원래 팀, 17순위부터 넘어감 / 세 팀 중 가장 늦은 순번만 넘어감', () => {
  const league = fresh();
  const ids = league.teams.map((t) => t.id);
  const orderWith = (id, pos) => { const o = ids.filter((x) => x !== id); o.splice(pos - 1, 0, id); return o; };
  let r = Market.resolveOwners(league, 2027, 1, orderWith('NYB', 16));
  assert.strictEqual(r[15].owner, 'NYB');
  r = Market.resolveOwners(league, 2027, 1, orderWith('NYB', 17));
  assert.strictEqual(r[16].owner, 'NOH');
  // 2029: 피닉스 3순위, 댈러스 12순위, 휴스턴 25순위 → 휴스턴 지명권만 뉴올리언스로
  const o = ids.filter((x) => !['PHX', 'HOU', 'DAL'].includes(x));
  o.splice(2, 0, 'PHX'); o.splice(11, 0, 'DAL'); o.splice(24, 0, 'HOU');
  r = Market.resolveOwners(league, 2029, 1, o);
  assert.strictEqual(r[24].orig, 'HOU'); assert.strictEqual(r[24].owner, 'NOH');
  assert.strictEqual(r[2].owner, 'PHX'); assert.strictEqual(r[11].owner, 'DAL');
});

test('가치: 보호 지명권은 보호 없는 같은 지명권보다 싸고, 세 팀 중 최하 지명권은 세 팀 중 가장 싼 것 이하', () => {
  const league = fresh();
  const season = Season.newSeason(league, 'BOS', 0); Finance.init(season, league);
  const k = (id) => league.picks.find((x) => x.id === id);
  const plain = Object.assign({}, k('2027-1-NYB')); delete plain.prot;
  assert.ok(Market.pickValue(k('2027-1-NYB'), 'middle', league, season) < Market.pickValue(plain, 'middle', league, season));
  const pool = Market.pickValue(k('2029-1-PHX+HOU+DAL'), 'middle', league, season);
  const min = Math.min(...['PHX', 'HOU', 'DAL'].map((t) => Market.pickValue(k(`2029-1-${t}`), 'middle', league, season)));
  assert.ok(pool <= min + 1e-9);
});
