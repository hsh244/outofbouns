const test = require('node:test');
const assert = require('node:assert');
const Save = require('../src/save.js');

function fakeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

test('1.x 세이브만 있으면 2.00은 세이브 없음으로 시작하고 1.x는 그대로', () => {
  const old = JSON.stringify({ v: 3, team: 'BOS' });
  const st = fakeStorage({ 'westgm.save.v3': old, 'westgm.boxes.v3': '{}', 'westgm.world.v4': '{}' });
  assert.strictEqual(Save.readSave(st), null);
  Save.writeSave(st, { meta: { a: 1 }, boxes: {}, world: { w: 1 } });
  Save.clearSave(st);
  assert.strictEqual(st.getItem('westgm.save.v3'), old);
});

test('새 세이브는 새 키로 쓰고 읽는다', () => {
  const st = fakeStorage();
  Save.writeSave(st, { meta: { a: 1 }, boxes: { b: 2 }, world: { w: 3 } });
  assert.ok(st.getItem('oob.save.v5'));
  assert.deepStrictEqual(Save.readSave(st), { meta: { a: 1 }, boxes: { b: 2 }, world: { w: 3 } });
  assert.deepStrictEqual(Save.CLOUD, { save: 'save5', boxes: 'boxes5', world: 'world5' });
});
