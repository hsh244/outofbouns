const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('옛 능력치 키를 쓰는 코드가 없다', () => {
  const dir = path.join(__dirname, '..', 'src');
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      if (/attrs\.(finish|reb|jmp|sta)\b|hidden\.(work|inj|clutch)|\bp\.hidden\b|est\.hidden|'(finish|jmp|sta)'/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(bad, []);
});
