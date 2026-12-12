// src/index.html 안의 자리표시에 각 스크립트를 넣어 한 파일로 만든다.
const fs = require('fs');
const html = fs.readFileSync('src/index.html', 'utf8');
const parts = { REALDATA: ['realdata.js', 'realpicks.js', 'realgleague.js'], LEAGUE: 'league.js', SIM: 'sim.js', SEASON: 'season.js', FINANCE: 'finance.js', MARKET: 'market.js', OFFSEASON: 'offseason.js', GLEAGUE: 'gleague.js', PRESEASON: 'preseason.js', LOGOS: 'logos.js', AVATARS: 'avatars.js', ICONS: 'icons.js', SAVE: 'save.js', APP: 'app.js' };
fs.mkdirSync('dist', { recursive: true });
let out = html;
for (const [key, file] of Object.entries(parts)) {
  const code = [].concat(file).map((f) => fs.readFileSync('src/' + f, 'utf8')).join('\n');
  if (!out.includes(`/*__${key}_JS__*/`)) throw new Error('자리표시 없음: ' + key);
  out = out.replace(`/*__${key}_JS__*/`, () => code);
}
fs.writeFileSync('dist/index.html', out);
console.log('built dist/index.html', fs.statSync('dist/index.html').size, 'bytes');
// 휴대폰에서 파일로 직접 열 때 쓰는 단독 HTML: claude.ai가 붙여 주는 문서 머리(문자셋·화면 폭)를 직접 붙인다
const standalone = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}[hidden]{display:none!important}</style></head><body>' + out + '</body></html>';
fs.writeFileSync('dist/OUT_OF_BOUNDS.html', standalone);
console.log('built dist/OUT_OF_BOUNDS.html', fs.statSync('dist/OUT_OF_BOUNDS.html').size, 'bytes');
// 웹사이트(Vercel 등)용: public/index.html — 단독 HTML과 같고, 탭 제목·설명·아이콘을 붙인다
const icon = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#E3632B"/><circle cx="32" cy="32" r="17" fill="none" stroke="#fff" stroke-width="4"/><path d="M15 32h34M32 15v34" stroke="#fff" stroke-width="3"/></svg>');
const head = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<title>OUT OF BOUNDS</title><meta name="description" content="OUT OF BOUNDS — 30팀 농구 단장(GM) 시뮬레이션 웹게임"><meta name="theme-color" content="#E3632B">' +
  '<link rel="icon" href="' + icon + '"><style>body{margin:0}[hidden]{display:none!important}</style></head><body>';
fs.mkdirSync('public', { recursive: true });
fs.writeFileSync('public/index.html', head + out + '</body></html>');
console.log('built public/index.html', fs.statSync('public/index.html').size, 'bytes');
// 2.34: 업데이트 안내 — 열려 있는 게임이 public/version.json을 읽어 새 버전이면 안내 창을 띄운다
const appVer = (/const APP_VERSION = '([^']+)'/.exec(fs.readFileSync('src/app.js', 'utf8')) || [])[1];
const log = JSON.parse(fs.readFileSync('changelog.json', 'utf8'));
const entry = log.find((x) => x.version === appVer);
if (!entry) throw new Error(`changelog.json에 ${appVer} 항목이 없어요 — 바뀐 점을 적어 주세요`);
fs.writeFileSync('public/version.json', JSON.stringify({ version: appVer, date: entry.date, notes: entry.notes, recent: log.slice(0, 5) }));
console.log('built public/version.json', appVer);
