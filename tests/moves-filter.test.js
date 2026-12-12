const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers.js');
const { Market } = load();

test('이적 기록 종류: kind가 있으면 그대로, 예전 기록은 문장 앞부분으로', () => {
  assert.strictEqual(Market.moveKind({ kind: 'trade', text: 'x' }), 'trade');
  assert.strictEqual(Market.moveKind({ kind: 'waive', text: 'x' }), 'waive');
  assert.strictEqual(Market.moveKind({ kind: 'sign', text: 'x' }), 'sign');
  assert.strictEqual(Market.moveKind({ text: '트레이드: A ↔ B' }), 'trade');
  assert.strictEqual(Market.moveKind({ text: '방출: 레이커스, X 방출' }), 'waive');
  assert.strictEqual(Market.moveKind({ text: '방출 후 G리그 합류: X' }), 'waive');
  assert.strictEqual(Market.moveKind({ text: '자유계약: X, …' }), 'sign');
  const ms = [{ kind: 'trade', text: 'a' }, { kind: 'sign', text: 'b' }, { kind: 'waive', text: 'c' }, { text: '재계약: d' }];
  assert.deepStrictEqual(Market.filterMoves(ms, 'all').length, 4);
  assert.deepStrictEqual(Market.filterMoves(ms, 'sign').map((m) => m.text), ['b', '재계약: d']);
  assert.deepStrictEqual(Market.filterMoves(ms, 'trade').map((m) => m.text), ['a']);
});
