// 테스트용: src 모듈을 build.js 순서대로 읽고, 모듈끼리 서로 찾을 수 있게 전역에 둔다
const path = require('path');
const ORDER = [['League', 'league.js'], ['Sim', 'sim.js'], ['Season', 'season.js'], ['Finance', 'finance.js'], ['Market', 'market.js'], ['Offseason', 'offseason.js'], ['GLeague', 'gleague.js'], ['Preseason', 'preseason.js']];
let cache = null;
function load() {
  if (cache) return cache;
  const M = {};
  for (const [name, file] of ORDER) {
    M[name] = require(path.join(__dirname, '..', 'src', file));
    globalThis[name] = M[name];
  }
  cache = M;
  return M;
}
function newLeague(seed) { return load().League.generateLeague(seed); }
module.exports = { load, newLeague };
