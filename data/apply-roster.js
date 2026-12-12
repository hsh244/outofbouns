/* =========================================================
   실제 트레이드·이적을 로스터 파일만 보고 반영 (2.28)
   - data/raw/roster/*_player.csv 를 고친 뒤: node data/apply-roster.js
   - 능력치·성향은 그대로 두고 소속 팀과 등번호만 src/realdata.js 에 고친다
     (보정 루프를 다시 돌리면 다른 선수 능력치까지 조금씩 바뀌기 때문).
   - 로스터 파일에 새로 생긴 선수(기록이 없는 선수)는 못 넣으니 목록만 알려 준다.
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadRosters } = require('./build.js');

const FILE = path.join(__dirname, '..', 'src', 'realdata.js');
const src = fs.readFileSync(FILE, 'utf8');
const m = /const RealData = (\{[\s\S]*?\});\n/.exec(src);
if (!m) throw new Error('realdata.js 형식을 못 찾음');
const data = JSON.parse(m[1]);
const F = data.fields.split(',');
const iTeam = F.indexOf('teamId'), iNum = F.indexOf('number');

const NUMS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 55, 77, 88, 99];
const roster = loadRosters();
const byName = new Map(data.players.map((a) => [a[0], a]));
const moved = [], missing = [];
for (const r of roster) {
  const a = byName.get(r.name);
  if (!a) { missing.push(`${r.name} (${r.teamId})`); continue; }
  if (a[iTeam] === r.teamId && (r.number == null || a[iNum] === r.number)) continue;
  const from = a[iTeam];
  a[iTeam] = r.teamId;
  const used = new Set(data.players.filter((x) => x !== a && x[iTeam] === r.teamId).map((x) => x[iNum]));
  let no = r.number != null ? r.number : a[iNum];
  if (no == null || used.has(no)) no = NUMS.find((n) => !used.has(n));
  a[iNum] = no;
  moved.push(`${r.name}: ${from} → ${r.teamId} #${no}`);
}
fs.writeFileSync(FILE, src.replace(m[1], JSON.stringify(data)));
console.log(moved.length ? '옮긴 선수:\n  ' + moved.join('\n  ') : '바뀐 선수 없음');
if (missing.length) console.log('자료에 없는 선수(반영 안 됨):\n  ' + missing.join('\n  '));
