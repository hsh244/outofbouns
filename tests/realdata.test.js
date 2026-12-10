// 2단계: 실제 선수 변환 스크립트 (data/build.js) 결과 검사
const test = require('node:test');
const assert = require('node:assert');
const { build } = require('../data/build.js');
const League = require('../src/league.js');

const out = build({ quiet: true });
// 능력치 모습은 보정까지 끝난 최종 자료(src/realdata.js)로 본다
const RealData = require('../src/realdata.js');
const finalPlayers = RealData.players.map((a, i) => League.unpackReal(a, `r${i + 1}`));
const byName = (n) => finalPlayers.find((p) => p.name === n);
const KEYS = League.ATTRS.map((a) => a.key);

test('30개 팀, 팀마다 정식 13~15명 · 투웨이 3명 이하', () => {
  const ids = new Set(League.TEAMS.map((t) => t.id));
  const teams = new Set(out.players.map((p) => p.teamId));
  assert.equal(teams.size, 30);
  for (const id of teams) assert.ok(ids.has(id), `모르는 팀 ${id}`);
  for (const id of ids) {
    const ps = out.players.filter((p) => p.teamId === id);
    const std = ps.filter((p) => p.contract.kind === 'std');
    const tw = ps.filter((p) => p.contract.kind === 'tw');
    assert.ok(std.length >= 13 && std.length <= 15, `${id} 정식 ${std.length}명`);
    assert.ok(tw.length <= 3, `${id} 투웨이 ${tw.length}명`);
  }
});

test('모든 선수: 능력치 25~99, 성향 1~20, 플레이 성향 0~100, 포지션·키·나이', () => {
  for (const p of out.players.concat(out.fa)) {
    for (const k of KEYS) assert.ok(Number.isInteger(p.attrs[k]) && p.attrs[k] >= 25 && p.attrs[k] <= 99, `${p.name} ${k}=${p.attrs[k]}`);
    for (const x of League.PERSONA) assert.ok(p.persona[x.key] >= 1 && p.persona[x.key] <= 20, `${p.name} ${x.key}`);
    for (const k of League.TEND_KEYS) assert.ok(p.tend[k] >= 0 && p.tend[k] <= 100, `${p.name} tend ${k}`);
    assert.ok(League.POSITIONS.includes(p.pos), `${p.name} pos ${p.pos}`);
    assert.ok(p.height >= 175 && p.height <= 232, `${p.name} 키 ${p.height}`);
    assert.ok(p.age >= 18 && p.age <= 42, `${p.name} 나이 ${p.age}`);
    assert.ok(p.pa >= p.ca, `${p.name} 잠재력`);
  }
});

test('계약: 정식 선수 연봉 > 0, 남은 해 1~6, 투웨이는 경력 4년 이하', () => {
  for (const p of out.players) {
    const c = p.contract;
    assert.ok(c.salary > 0 && c.years >= 1 && c.years <= 6, `${p.name} 계약 ${JSON.stringify(c)}`);
    if (c.kind === 'tw') assert.ok(p.yearsPro <= 4, `${p.name} 투웨이 경력 ${p.yearsPro}`);
  }
});

test('실제 선수 모습: 커리 3점, 고베어 골밑, 요키치 패스', () => {
  const curry = byName('Stephen Curry'), gobert = byName('Rudy Gobert'), jokic = byName('Nikola Jokić');
  assert.ok(curry && gobert && jokic, '세 선수가 있어야 함');
  // 한 시즌 기록 기준이라 그해 40%대 중반을 쏜 슈터가 위에 있을 수 있다 → 커리는 '상위 10% 능력 + 상위 5% 볼륨'
  const pctile = (key, sel, q) => { const v = finalPlayers.map(sel).sort((a, b) => b - a); return v[Math.floor(v.length * q)]; };
  const top10 = pctile('three', (p) => p.attrs.three, 0.1);
  assert.ok(curry.attrs.three >= Math.max(85, top10), `커리 3점 ${curry.attrs.three} (상위 10% 기준 ${top10})`);
  const vol5 = pctile('t3', (p) => p.tend.three, 0.05);
  assert.ok(curry.tend.three >= Math.min(70, vol5) || curry.real.tpa / curry.real.min * 36 >= 12, `커리 3점 성향 ${curry.tend.three}`);
  assert.ok(gobert.attrs.three <= 40, `고베어 3점 ${gobert.attrs.three}`);
  assert.ok(gobert.tend.three <= 10, `고베어 3점 성향 ${gobert.tend.three}`);
  assert.ok(gobert.attrs.blk >= 80 && gobert.attrs.intD >= 80, `고베어 블록 ${gobert.attrs.blk} 골밑수비 ${gobert.attrs.intD}`);
  assert.ok(jokic.attrs.pass >= 85, `요키치 패스 ${jokic.attrs.pass}`);
  assert.equal(gobert.pos, 'C');
  assert.equal(curry.pos, 'PG');
});

test('기록 없는 선수: 신인은 지명 순위대로, 결장 스타는 연봉값', () => {
  const top = byName('AJ Dybantsa'), late = byName('Jaron Pierre Jr.');
  assert.ok(top && late);
  assert.ok(top.ca > late.ca, `1순위 ${top.ca} > 58순위 ${late.ca}`);
  assert.ok(top.pa >= 75, `1순위 잠재력 ${top.pa}`);
  const hali = byName('Tyrese Haliburton');
  assert.ok(hali && hali.ca >= 72, `할리버튼 ${hali && hali.ca}`);
  assert.ok(hali.attrs.pass >= 85, `할리버튼 패스 ${hali.attrs.pass}`);
});

test('스타는 스타답게: 리그 OVR 상위권', () => {
  const sorted = finalPlayers.slice().sort((a, b) => b.ca - a.ca);
  const top20 = new Set(sorted.slice(0, 20).map((p) => p.name));
  for (const n of ['Shai Gilgeous-Alexander', 'Nikola Jokić', 'Giannis Antetokounmpo', 'Luka Dončić']) assert.ok(top20.has(n), `${n} 상위 20위 밖`);
});

test('FA 풀과 감독', () => {
  assert.ok(out.fa.length >= 30, `FA ${out.fa.length}명`);
  for (const p of out.fa) assert.equal(p.teamId, 'FA');
  assert.equal(Object.keys(out.coaches).length, 30);
  for (const c of Object.values(out.coaches)) {
    assert.ok(c.hc && c.hc.name && c.hc.lv >= 1 && c.hc.lv <= 5);
    assert.ok(c.dc && c.dc.name);
  }
});

test('최종 자료도 능력치 25~99 · 정식 계약 연봉', () => {
  for (const p of finalPlayers) {
    for (const k of KEYS) assert.ok(p.attrs[k] >= 25 && p.attrs[k] <= 99, `${p.name} ${k}`);
    assert.ok(p.contract && p.contract.salary > 0, p.name);
  }
});

test('2025-26 실제 기록이 붙어 있다', () => {
  const s = byName('Stephen Curry').real;
  assert.ok(s && s.gp > 20 && s.pts / s.gp > 20, JSON.stringify(s));
});
