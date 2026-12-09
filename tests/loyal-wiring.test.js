const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

// 최종 검토: 충성심 할인이 화면에 보이는 요구액과 AI 재계약에도 반영돼야 한다 (안 그러면 성향이 장식이 됨)
test('화면의 FA 요구액은 내 팀 기준(충성심 할인 포함)으로 계산한다', () => {
  const calls = src('app.js').match(/Market\.faAsk\([^)]*\)/g) || [];
  assert.ok(calls.length >= 4);
  for (const c of calls) assert.ok(/faAsk\(p, season, [^)]+\)/.test(c), c);
});

test('AI 재계약은 원래 팀 기준 요구액을 쓴다', () => {
  assert.ok(/ask: Market\.faAsk\(p, season, tid\)/.test(src('offseason.js')));
});
