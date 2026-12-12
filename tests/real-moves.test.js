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

const pk = (league, id) => league.picks.find((x) => x.id === id);

test('새 게임 지명권 = 실제 현황: 브루클린 ↔ 뉴올리언스 트레이드 지명권', () => {
  const league = fresh();
  // 2027 닉스: 1-16은 브루클린, 17-30은 뉴올리언스 (RealGM)
  assert.strictEqual(pk(league, '2027-1-NYB@1-16').owner, 'BKN');
  assert.strictEqual(pk(league, '2027-1-NYB@17-30').owner, 'NOH');
  assert.ok(!pk(league, '2027-1-NYB'), '쪼개진 지명권의 원래 모양은 없어야 함');
  // 2029 댈러스·휴스턴·피닉스: 앞 두 순번은 휴스턴, 가장 늦은 순번은 뉴올리언스
  assert.strictEqual(pk(league, '2029-1-DAL+HOU+PHX#1').owner, 'HOU');
  assert.strictEqual(pk(league, '2029-1-DAL+HOU+PHX#2').owner, 'HOU');
  assert.strictEqual(pk(league, '2029-1-DAL+HOU+PHX#3').owner, 'NOH');
  for (const t of ['DAL', 'HOU', 'PHX']) assert.ok(!pk(league, `2029-1-${t}`));
  assert.strictEqual(pk(league, '2027-2-LAO').owner, 'NOH');
  assert.strictEqual(pk(league, '2028-2-BKN').owner, 'NOH');
  assert.match(Market.pickLabel(pk(league, '2027-1-NYB@17-30'), league, null).sub, /16순위까지 보호/);
  assert.match(Market.pickLabel(pk(league, '2027-1-NYB@1-16'), league, null).sub, /16순위 이내일 때만/);
  assert.match(Market.pickLabel(pk(league, '2029-1-DAL+HOU+PHX#3'), league, null).sub, /댈러스·휴스턴·피닉스 중 가장 늦은 순번/);
});

test('실제 현황: 팀별로 몇 개 사례가 RealGM과 같고, 해마다 라운드마다 팀당 순번이 정확히 하나씩', () => {
  const league = fresh();
  assert.strictEqual(pk(league, '2027-1-ATL').owner, 'SAL');
  assert.strictEqual(pk(league, '2027-1-LAO@5-30').owner, 'MEM');
  assert.strictEqual(pk(league, '2027-1-LAO@1-4').owner, 'LAO');
  assert.strictEqual(pk(league, '2031-1-NYB').owner, 'BKN');
  assert.strictEqual(pk(league, '2032-1-DEN').owner, 'BKN');
  assert.strictEqual(pk(league, '2033-1-PHX').owner, 'CHA');
  assert.strictEqual(pk(league, '2028-2-DEN@4-30').owner, 'WAS'); // 34~60
  // 몰수: 클리퍼스 2030·2031·2033 1라운드, 인디애나 2029 1라운드
  for (const id of ['2030-1-LAG', '2031-1-LAG', '2033-1-LAG', '2029-1-IND']) assert.strictEqual(pk(league, id).owner, null, id);
  // 동결: 거래 목록에 안 나옴
  assert.ok(pk(league, '2032-1-BOS').frozen);
  assert.ok(!Market.tradablePicks(league, 'BOS').some((k) => k.id === '2032-1-BOS'));
  assert.ok(!Market.tradablePicks(league, 'LAG').some((k) => k.owner === null));
  // 모든 순번(가능한 드래프트 순서 하나로)에 주인이 정확히 하나
  const ids = league.teams.map((t) => t.id);
  for (let y = 2027; y <= 2036; y++) for (const r of [1, 2]) {
    const res = Market.resolveOwners(league, y, r, ids);
    assert.strictEqual(res.length, 30);
    res.forEach((o) => assert.ok(o.owner === null || ids.includes(o.owner), `${y}-${r} ${o.orig} → ${o.owner}`));
  }
  // 그룹의 순위 수 = 그룹 팀 수
  const groups = new Map();
  league.picks.filter((k) => k.pool).forEach((k) => { const g = `${k.year}-${k.round}-${k.pool.join('+')}`; groups.set(g, (groups.get(g) || 0) + 1); });
  for (const [g, n] of groups) assert.strictEqual(n, g.split('-')[2].split('+').length, g);
});

test('진행 중인 세이브는 지명권을 바꾸지 않음', () => {
  const world = JSON.parse(JSON.stringify(Market.worldOf(League.generateLeague(5))));
  world.real = true; world.picks = [];
  // 예전 2년치 세이브 흉내: 지명권이 있으면 그대로 두고 빈 해만 채운다
  world.picks = [{ id: '2027-1-NYB', year: 2027, round: 1, orig: 'NYB', owner: 'NYB' }];
  const back = Market.loadWorld(5, world);
  assert.strictEqual(back.picks.find((k) => k.id === '2027-1-NYB').owner, 'NYB');
  assert.ok(!back.picks.some((k) => k.pool || k.range));
});

test('드래프트: 닉스 16순위면 브루클린, 17순위면 뉴올리언스 / 세 팀 중 가장 늦은 순번만 뉴올리언스 / 몰수 순번은 빠짐', () => {
  const league = fresh();
  const ids = league.teams.map((t) => t.id);
  const orderWith = (id, pos) => { const o = ids.filter((x) => x !== id); o.splice(pos - 1, 0, id); return o; };
  let r = Market.resolveOwners(league, 2027, 1, orderWith('NYB', 16));
  assert.strictEqual(r[15].owner, 'BKN');
  r = Market.resolveOwners(league, 2027, 1, orderWith('NYB', 17));
  assert.strictEqual(r[16].owner, 'NOH');
  const o = ids.filter((x) => !['PHX', 'HOU', 'DAL'].includes(x));
  o.splice(2, 0, 'PHX'); o.splice(11, 0, 'DAL'); o.splice(24, 0, 'HOU');
  r = Market.resolveOwners(league, 2029, 1, o);
  assert.strictEqual(r[24].orig, 'HOU'); assert.strictEqual(r[24].owner, 'NOH');
  assert.strictEqual(r[2].owner, 'HOU'); assert.strictEqual(r[11].owner, 'HOU');
  r = Market.resolveOwners(league, 2029, 1, ids);
  assert.strictEqual(r.find((x) => x.orig === 'IND').owner, null);
});

test('가치: 순번 구간 지명권은 구간 밖이면 싸고, 그룹 지명권은 앞 순번일수록 비쌈', () => {
  const league = fresh();
  const season = Season.newSeason(league, 'BOS', 0); Finance.init(season, league);
  const v = (id) => Market.pickValue(pk(league, id), 'middle', league, season);
  const a = v('2027-1-NYB@1-16'), b = v('2027-1-NYB@17-30');
  assert.ok(a > 0 && b > 0);
  assert.ok(Math.abs(a - b) > 1, '두 구간 값이 같으면 안 됨');
  assert.ok(v('2029-1-DAL+HOU+PHX#1') >= v('2029-1-DAL+HOU+PHX#2'));
  assert.ok(v('2029-1-DAL+HOU+PHX#2') >= v('2029-1-DAL+HOU+PHX#3'));
});
