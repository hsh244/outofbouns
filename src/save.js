/* =========================================================
   OUT OF BOUNDS 2.00 — 저장 키
   - 2.00은 1.x 세이브와 구조가 달라서 새 키를 쓴다. 1.x 세이브는 읽지도 지우지도 않는다.
   ========================================================= */
(function (root) {
  'use strict';
  const SAVE_KEY = 'oob.save.v5';
  const BOX_KEY = 'oob.boxes.v5';
  const WORLD_KEY = 'oob.world.v5';
  const CLOUD = { save: 'save5', boxes: 'boxes5', world: 'world5' }; // 계정 저장소 문서 이름

  function readSave(storage) {
    try {
      const m = storage.getItem(SAVE_KEY);
      if (!m) return null;
      const b = storage.getItem(BOX_KEY);
      const w = storage.getItem(WORLD_KEY);
      return { meta: JSON.parse(m), boxes: b ? JSON.parse(b) : null, world: w ? JSON.parse(w) : null };
    } catch (e) { return null; }
  }
  function writeSave(storage, data) {
    storage.setItem(SAVE_KEY, JSON.stringify(data.meta));
    storage.setItem(BOX_KEY, JSON.stringify(data.boxes));
    storage.setItem(WORLD_KEY, JSON.stringify(data.world));
  }
  function clearSave(storage) {
    for (const k of [SAVE_KEY, BOX_KEY, WORLD_KEY]) storage.removeItem(k);
  }

  const Save = { SAVE_KEY, BOX_KEY, WORLD_KEY, CLOUD, readSave, writeSave, clearSave };
  if (typeof module !== 'undefined' && module.exports) module.exports = Save;
  else root.Save = Save;
})(typeof globalThis !== 'undefined' ? globalThis : this);
