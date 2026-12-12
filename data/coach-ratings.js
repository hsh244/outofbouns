/* =========================================================
   감독 능력치를 실제 기록으로 계산 (2.30)
   - 자료: data/raw/coach/nba_team_stats.txt (NBA.com 팀 공격·수비 효율, 페이스, 접전 기록, 2022-23~2026-27)
           data/raw/coach/bbref_coaches.txt (Basketball-Reference 시즌별 감독·경기 수, 통산 기록)
   - node data/coach-ratings.js → data/manual/coach_ratings.json + src/realdata.js 의 coaches 에 rt·lv·style 기록
   능력치(25~99, 리그 평균 감독 ≈ 65)
     off  공격 전술  : 맡은 팀 공격 효율 − 리그 평균 (선수 전력 몫은 뺌)
     def  수비 전술  : 리그 평균 − 실점 효율 (선수 전력 몫은 뺌)
     game 경기 운영  : 득실 대비 실제 승리(피타고리안 차이) + 접전(마지막 5분 5점 차 이내) 승률·득실
     lead 리더십     : 통산 경력·승률·플레이오프 승리
     dev  육성       : 맡은 뒤 팀 득실 마진이 좋아진 정도(같은 팀 첫 시즌 → 최근) + 설계자 '육성 전문' 판단
   선수 전력 몫: 2025-26·2026-27은 실제 출전 시간으로 가중한 팀 선수 능력치(공격·수비)로 기대 효율을 구해 빼고,
                그 전 시즌은 선수 자료가 없어 차이의 절반만 감독 몫으로 본다.
   표본이 적은 감독(신임·대행)은 리그 평균 쪽으로 당긴다.
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const League = require('../src/league.js');

const RAW = path.join(__dirname, 'raw', 'coach');
const NICK = { Hawk: 'ATL', Celt: 'BOS', Nets: 'BKN', Horn: 'CHA', Bull: 'CHI', Cava: 'CLE', Mave: 'DAL', Nugg: 'DEN', Pist: 'DET', Warr: 'GSS', Rock: 'HOU', Pace: 'IND', Clip: 'LAG', Lake: 'LAO', Griz: 'MEM', Heat: 'MIA', Buck: 'MIL', Timb: 'MIN', Peli: 'NOH', Knic: 'NYB', Thun: 'OKC', Magi: 'ORL', '76er': 'PHI', Suns: 'PHX', Blaz: 'POR', King: 'SAC', Spur: 'SAL', Rapt: 'TOR', Jazz: 'UTA', Wiza: 'WAS' };
const BB = { BRK: 'BKN', CHO: 'CHA', GSW: 'GSS', LAC: 'LAG', LAL: 'LAO', NOP: 'NOH', NYK: 'NYB', PHO: 'PHX', SAS: 'SAL' };
const REAL = { BKN: 'BKN', CHA: 'CHA', GSW: 'GSS', LAC: 'LAG', LAL: 'LAO', NOP: 'NOH', NYK: 'NYB', PHX: 'PHX', SAS: 'SAL' };
const RECENCY = { '2022-23': 0.5, '2023-24': 0.65, '2024-25': 0.8, '2025-26': 1.0, '2026-27': 1.0 };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r0 = (v) => Math.round(v);
const lines = (f) => fs.readFileSync(path.join(RAW, f), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));

// ---------- 팀 시즌 기록 ----------
const team = {}; // season → id → {...}
for (const l of lines('nba_team_stats.txt')) {
  const [s, body] = l.split('|');
  team[s] = team[s] || {};
  for (const row of body.split(';')) {
    const [nk, gp, w, o, d, pace, cw, cl, cnet] = row.split(',');
    team[s][NICK[nk]] = { gp: +gp, w: +w, o: +o, d: +d, pace: +pace, cw: +cw, cl: +cl, cnet: +cnet };
  }
}
for (const s of Object.keys(team)) {
  const ts = Object.values(team[s]);
  const avg = (k) => ts.reduce((a, t) => a + t[k], 0) / ts.length;
  const lo = avg('o'), ld = avg('d'), lp = avg('pace');
  for (const t of ts) {
    t.relO = t.o - lo; t.relD = ld - t.d; t.relP = t.pace - lp;
    const exp = Math.pow(t.o, 14) / (Math.pow(t.o, 14) + Math.pow(t.d, 14));
    t.pyth = (t.w / t.gp - exp) * 82; // 득실보다 몇 승 더 했나 (82경기 기준)
    t.clutch = t.cw + t.cl ? (t.cw - t.cl) / (t.cw + t.cl) : 0;
  }
}

// ---------- 선수 전력 (2025-26 실제 출전 시간 가중, 공격·수비 능력치) ----------
const RD = require('../src/realdata.js');
const F = RD.fields.split(',');
const iA = F.indexOf('attrs'), iR = RD.fields.split(/,(?![^[]*\])/).indexOf('real[gp,min,pts,oreb,dreb,ast,stl,blk,tov,fgm,fga,tpm,tpa,ftm,fta,team]');
const keys = League.ATTRS.map((a) => a.key), grp = League.ATTRS.map((a) => a.group);
const offIdx = keys.map((k, i) => (['fin', 'sht', 'pm'].includes(grp[i]) ? i : -1)).filter((i) => i >= 0);
const defIdx = keys.map((k, i) => (grp[i] === 'def' ? i : -1)).filter((i) => i >= 0);
const talent = {};
for (const p of RD.players) {
  const real = p[iR];
  if (!real) continue;
  const tm = REAL[real[15]] || real[15], min = real[1];
  if (!tm || !min) continue;
  const at = p[iA];
  const o = offIdx.reduce((a, i) => a + at[i], 0) / offIdx.length;
  const d = defIdx.reduce((a, i) => a + at[i], 0) / defIdx.length;
  const t = (talent[tm] = talent[tm] || { m: 0, o: 0, d: 0 });
  t.m += min; t.o += o * min; t.d += d * min;
}
for (const t of Object.values(talent)) { t.o /= t.m; t.d /= t.m; }
// 선형 맞춤: 2025-26 팀 효율(리그 대비) ~ 팀 선수 능력치
function fit(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
  const b = sxy / sxx; return { a: my - b * mx, b };
}
const ids = Object.keys(team['2025-26']).filter((id) => talent[id]);
const fO = fit(ids.map((id) => talent[id].o), ids.map((id) => team['2025-26'][id].relO));
const fD = fit(ids.map((id) => talent[id].d), ids.map((id) => team['2025-26'][id].relD));
const expO = (id) => fO.a + fO.b * talent[id].o, expD = (id) => fD.a + fD.b * talent[id].d;

// ---------- 감독별 시즌 모으기 ----------
const stints = {}; // name → [{s, id, g}]
const career = {};
for (const l of lines('bbref_coaches.txt')) {
  const [s, body] = l.split('|');
  for (const row of body.split(';')) {
    const a = row.split(',');
    if (s === 'CAREER') {
      const [name, fs_, seas, g, w, lo, pg, pw, pl] = a;
      career[name] = { franchise: +fs_, seasons: +seas, g: +g, w: +w, l: +lo, pg: +pg, pw: +pw, pl: +pl };
    } else {
      const [name, tm, g] = a;
      (stints[name] = stints[name] || []).push({ s, id: BB[tm] || tm, g: +g });
    }
  }
}

function rate(name, meta) {
  const st = stints[name] || [];
  let W = 0, sO = 0, sD = 0, sG = 0, sP = 0;
  for (const x of st) {
    const t = team[x.s] && team[x.s][x.id];
    if (!t) continue;
    const share = x.g / t.gp; // 그 시즌 팀 경기 중 이 감독 몫
    const w = RECENCY[x.s] * Math.min(1, x.g / 82) * (x.s === '2026-27' ? 82 / 30 : 1) * 0.999 + 1e-9;
    const talented = (x.s === '2025-26' || x.s === '2026-27') && talent[x.id];
    const o = talented ? t.relO - expO(x.id) : t.relO * 0.5;
    const d = talented ? t.relD - expD(x.id) : t.relD * 0.5;
    const g = t.pyth * share * 82 / Math.max(1, x.g) * 0.5 + t.clutch * 10 + clamp(t.cnet, -30, 30) * 0.08;
    W += w; sO += w * o; sD += w * d; sG += w * g; sP += w * t.relP;
  }
  const K = 0.9; // 표본이 적을수록 평균 쪽으로
  const effO = sO / (W + K), effD = sD / (W + K), effG = sG / (W + K), pace = W ? sP / W : 0;
  const c = career[name] || { seasons: 0, g: 0, w: 0, l: 0, pw: 0 };
  const wpct = c.g ? c.w / c.g : 0.5;
  const sure = Math.min(1, c.g / 400);
  // 육성: 같은 팀에서 첫 시즌 → 최근 시즌 득실 마진 변화(창 안에서)
  const mine = st.filter((x) => team[x.s] && team[x.s][x.id] && x.g >= 20).sort((a, b) => a.s.localeCompare(b.s));
  const cur = mine.length ? mine[mine.length - 1].id : null;
  const same = mine.filter((x) => x.id === cur);
  const net = (x) => { const t = team[x.s][x.id]; return t.relO + t.relD; };
  const improve = same.length >= 2 ? net(same[same.length - 1]) - net(same[0]) : 0;
  const rt = {
    off: r0(clamp(65 + effO * 3.4, 38, 95)),
    def: r0(clamp(65 + effD * 3.4, 38, 95)),
    game: r0(clamp(63 + effG * 1.6 + (wpct - 0.5) * 20 * sure, 38, 95)),
    lead: r0(clamp(52 + Math.min(18, c.seasons * 1.3) + (wpct - 0.5) * 70 * sure + Math.min(14, c.pw / 6), 35, 95)),
    dev: r0(clamp(62 + clamp(improve * 0.9, -10, 14) + (meta && meta.style === 'develop' ? 6 : 0) + (c.seasons <= 3 ? 2 : 0), 38, 92)),
  };
  return { rt, pace, sample: W, improve, career: c };
}

const OVR_W = { off: 0.27, def: 0.27, game: 0.18, lead: 0.16, dev: 0.12 };
const ovrOf = (rt) => r0(Object.entries(OVR_W).reduce((a, [k, w]) => a + rt[k] * w, 0));
const lvOf = (ovr) => Math.round(clamp(3 + (ovr - 65) / 6, 1, 5) * 10) / 10; // League.lvFromOvr 와 같게
function styleOf(rt, pace) {
  if (rt.off - rt.def >= 6) return 'offense';
  if (rt.def - rt.off >= 6) return 'defense';
  if (pace >= 1.5) return 'tempo';
  if (rt.dev >= 74 && rt.dev >= Math.max(rt.off, rt.def)) return 'develop';
  return 'balance';
}

const meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'manual', 'coaches.json'), 'utf8'));
const GAME2REAL = { GSS: 'GSW', LAG: 'LAC', LAO: 'LAL', NOH: 'NOP', SAL: 'SAS', NYB: 'NYK' };
const out = { _note: '2.30 실제 기록으로 계산한 감독 능력치 (data/coach-ratings.js). off 공격 전술, def 수비 전술, game 경기 운영, lead 리더십, dev 육성 / ovr, lv(1~5, 연봉·AI용), style', coaches: {} };
const raw = Object.entries(RD.coaches).map(([id, c]) => ({ id, c, r: rate(c.hc.name, meta[GAME2REAL[id] || id]) }));
// 30명 안에서 능력치마다 평균 65, 표준편차 8로 다시 맞춤 (순서는 그대로, 차이만 게임에 맞게 넓힘)
const spread = (vals, mean, sd) => { const n = vals.length, m = vals.reduce((a, b) => a + b) / n, s = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / n) || 1; return vals.map((v) => mean + ((v - m) / s) * sd); };
for (const k of Object.keys(OVR_W)) {
  const v = spread(raw.map((x) => x.r.rt[k]), 65, 8);
  raw.forEach((x, i) => { x.r.rt[k] = r0(clamp(v[i], 40, 95)); });
}
raw.forEach((x) => {
  const { id, c, r } = x;
  const ovr = ovrOf(r.rt); // 게임 안(League.staffOvrOf)과 같은 가중 평균
  const style = styleOf(r.rt, r.pace);
  out.coaches[id] = { name: c.hc.name, rt: r.rt, ovr, lv: lvOf(ovr), style, pace: Math.round(r.pace * 10) / 10, sample: Math.round(r.sample * 100) / 100, career: r.career };
  c.hc.rt = r.rt; c.hc.ovr = ovr; c.hc.lv = lvOf(ovr); c.hc.style = style;
});
fs.writeFileSync(path.join(__dirname, 'manual', 'coach_ratings.json'), JSON.stringify(out, null, 1));

// realdata.js 에 써 넣기 (선수 자료는 그대로)
const FILE = path.join(__dirname, '..', 'src', 'realdata.js');
const src = fs.readFileSync(FILE, 'utf8');
const m = /const RealData = (\{[\s\S]*?\});\n/.exec(src);
const data = JSON.parse(m[1]);
for (const [id, c] of Object.entries(RD.coaches)) { const cr = out.coaches[id].career;
  Object.assign(data.coaches[id].hc, { rt: c.hc.rt, ovr: c.hc.ovr, lv: c.hc.lv, style: c.hc.style, rc: { seasons: cr.seasons, g: cr.g, w: cr.w, l: cr.l, pw: cr.pw || 0, pl: cr.pl || 0 } }); }
fs.writeFileSync(FILE, src.replace(m[1], JSON.stringify(data)));

const rows = Object.entries(out.coaches).sort((a, b) => b[1].ovr - a[1].ovr);
console.log(`선수 전력 맞춤 2025-26: 공격 b=${fO.b.toFixed(2)}, 수비 b=${fD.b.toFixed(2)}`);
for (const [id, c] of rows) console.log(`${id.padEnd(4)}${c.name.padEnd(18)} OVR ${c.ovr}  공${String(c.rt.off).padStart(3)} 수${String(c.rt.def).padStart(3)} 운${String(c.rt.game).padStart(3)} 리${String(c.rt.lead).padStart(3)} 육${String(c.rt.dev).padStart(3)}  ${c.style.padEnd(8)} lv${c.lv} 표본${c.sample}`);
