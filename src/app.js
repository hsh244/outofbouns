/* =========================================================
   서부 리그 단장실 — 화면 (3단계)
   ========================================================= */
(function () {
  'use strict';
  const L = window.League;
  const Sim = window.Sim;
  const Season = window.Season;
  const Market = window.Market;
  const Finance = window.Finance;
  const Offseason = window.Offseason;
  const Preseason = window.Preseason;
  const GLeague = window.GLeague;
  const APP_VERSION = '2.61ver'; // 2.10: 실제 선수(2단계), 2.11~2.12: 능력치 화면, 2.13: 실제 팀 이름·로고, 2.14: 화면 모드 (패치할 때마다 올린다, index.html #appVer도 같이)
  const Save = window.Save;

  const PREF_KEY = 'westgm.prefs';
  // 2.00: 새 저장 키 (1.x 세이브 westgm.*는 건드리지 않는다)
  const SAVE_KEY = Save.SAVE_KEY;
  const BOX_KEY = Save.BOX_KEY;
  const WORLD_KEY = Save.WORLD_KEY;
  // 로스터 보기 방식 (정렬은 표 머리의 버튼으로: 포지션·이름·나이·현재·잠재·연봉, 누를 때마다 오름/내림)
  const SORTS = [
    { id: 'list', label: '전체 목록' },
    { id: 'pos', label: '포지션별 묶기' },
    { id: 'rot', label: '로테이션' },
    { id: 'season', label: '시즌 기록' },
  ];
  const PSORT = {
    pos: { label: '포지션', asc: true }, name: { label: '이름', asc: true }, age: { label: '나이', asc: true },
    ca: { label: '현재', asc: false }, pa: { label: '잠재', asc: false }, sal: { label: '연봉', asc: false },
  };
  const ZONE_SW = { under: 'var(--z0)', over: 'var(--z1)', tax: 'var(--z2)', apron1: 'var(--z3)', apron2: 'var(--z4)' };
  const STRIP_MIN = 140, STRIP_MAX = 240;
  const DIFFICULTY = { '우승 도전': ['쉬움', 'd-easy'], '플레이오프 경쟁': ['보통', 'd-mid'], '리빌딩': ['어려움', 'd-hard'] };

  let prefs = { tab: 'home', sort: 'ca', rosterTeam: null, home: null, away: null, schedMode: 'mine', stMode: 'league', viewDay: null, draftSeed: null, pick: null, mkMode: 'trade' };
  let trade = { other: null, give: { players: [], picks: [] }, get: { players: [], picks: [] }, proposed: false, note: '' };
  let waiveConfirm = null; // 방출 확인 중인 선수 id
  let faState = { id: null, resp: null };
  let offerAlert = false;   // 제안이 와서 진행을 멈췄을 때 안내
  let offerFlash = '';      // 제안 수락·거절 결과 문구
  let league = null;        // 현재 리그 (시즌이 있으면 시즌의 리그)
  let season = null;        // 진행 중인 시즌. 없으면 구단 선택 화면
  // 2.02: 선수 프로필 탭 (다른 선수를 열어도 보던 탭을 유지)
  const PF_TABS = [['sum', '개요'], ['attr', '능력치·성향'], ['pos', '포지션'], ['rec', '기록']]; // 2.03: 성향을 능력치 탭에 합침
  let pfTab = 'sum';
  let numEdit = null; // 2.58: 등번호 바꾸기 {id, val, clash, msg}
  let realMoveNotes = []; // 2.31: 불러올 때 반영한 실제 트레이드 안내 (단장실 맨 위, 닫으면 사라짐)
  let lastMine = null;      // 방금 치른 내 경기 { id, res } — 문자중계 포함, 저장하지 않음
  let busy = false;
  let confirmReset = false;
  let cloudChecked = false;
  const saveState = { where: 'none', at: null, pending: false };

  /* =========================================================
     저장
     - 클라우드: 이 아티팩트의 데이터 저장소, 본인만 보이는 경로 (data/users/<내 id>/...)
     - 클라우드를 쓸 수 없으면 이 브라우저에만 저장
     ========================================================= */
  function loadPrefs() {
    try { const raw = localStorage.getItem(PREF_KEY); if (raw) Object.assign(prefs, JSON.parse(raw)); } catch (e) { /* 사용 불가 */ }
  }
  // 2.14: 화면 모드 — 'auto'(기기 설정을 따름) / 'light' / 'dark'
  const THEMES = [['auto', '기기 설정'], ['light', '라이트'], ['dark', '다크']];
  function applyTheme() {
    const t = prefs.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }
  function themeHTML() {
    const cur = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'auto';
    const note = cur === 'auto' ? '휴대폰·컴퓨터의 다크 모드 설정을 그대로 따라가요.' : cur === 'dark' ? '기기 설정과 상관없이 늘 어두운 화면으로 보여요.' : '기기 설정과 상관없이 늘 밝은 화면으로 보여요.';
    return `<div class="card"><h3>화면 모드 <span>${THEMES.find((x) => x[0] === cur)[1]}</span></h3>
      <div class="seg theme-seg" role="group" aria-label="화면 모드">${THEMES.map(([k, label]) => `<button type="button" data-theme-pick="${k}" aria-pressed="${cur === k}">${label}</button>`).join('')}</div>
      <p class="note" style="margin-top:8px">${note}</p></div>`;
  }
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* 무시 */ }
  }

  const WORLD_CHUNK = 120000; // 한글 이름(3바이트)까지 감안해 문서 한도 안쪽으로
  function splitText(str, n) {
    const out = [];
    for (let i = 0; i < str.length; i += n) out.push(str.slice(i, i + n));
    return out.length ? out : [''];
  }
  const Cloud = {
    db: null,
    uid: null,
    async init() {
      try {
        if (!window.claude || typeof window.claude.use !== 'function') return false;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) return false;
        const uid = await user.id();
        if (!uid) return false;
        this.db = db;
        this.uid = uid;
        return true;
      } catch (e) { return false; }
    },
    ref(name) { return this.db.doc(`data/users/${this.uid}/${name}`); },
    // 30팀 리그는 world가 문서 한도(256KB)를 넘을 수 있어 여러 문서로 나눠 저장한다: world(첫 조각) + world_1, world_2 ...
    async read() {
      const timer = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 15000));
      const [a, b, c] = await Promise.race([Promise.all([this.ref(Save.CLOUD.save).get(), this.ref(Save.CLOUD.boxes).get(), this.ref(Save.CLOUD.world).get()]), timer]);
      if (!a.exists) return null;
      let world = c.exists ? c.data() : null;
      if (world && world.parts > 1) {
        const rest = await Promise.all(Array.from({ length: world.parts - 1 }, (_, i) => this.ref(`${Save.CLOUD.world}_${i + 1}`).get()));
        if (rest.some((d) => !d.exists || d.data().updatedAt !== world.updatedAt)) world = null; // 조각이 어긋나면 리그 번호로 다시 만든다
        else world = Object.assign({}, world, { json: world.json + rest.map((d) => d.data().json).join('') });
      }
      return { meta: a.data(), boxes: b.exists ? b.data() : null, world };
    },
    async write(meta, boxes, world) {
      const parts = splitText(world.json, WORLD_CHUNK);
      for (let i = 1; i < parts.length; i++) await this.ref(`${Save.CLOUD.world}_${i}`).set({ v: world.v, updatedAt: world.updatedAt, json: parts[i] });
      await this.ref(Save.CLOUD.world).set(Object.assign({}, world, { json: parts[0], parts: parts.length }));
      await this.ref(Save.CLOUD.boxes).set(boxes);
      await this.ref(Save.CLOUD.save).set(meta);
    },
    async remove() {
      await this.ref(Save.CLOUD.save).delete();
      await this.ref(Save.CLOUD.boxes).delete();
      await this.ref(Save.CLOUD.world).delete();
      for (let i = 1; i <= 3; i++) { try { await this.ref(`${Save.CLOUD.world}_${i}`).delete(); } catch (e) { /* 없음 */ } }
    },
  };

  function loadPhotos() {
    try {
      const raw = localStorage.getItem(PHOTO_KEY);
      if (raw) { const x = JSON.parse(raw); teamPhotos = filterPhotos(x.photos); photosAt = x.updatedAt || null; }
    } catch (e) { /* 사용 불가 */ }
  }
  function filterPhotos(o) { const out = {}; Object.entries(o || {}).forEach(([k, v]) => { if (okPhoto(v)) out[k] = v; }); return out; }
  function storePhotosLocal() {
    try { localStorage.setItem(PHOTO_KEY, JSON.stringify({ updatedAt: photosAt, photos: teamPhotos })); } catch (e) { /* 용량 부족 등 */ }
  }
  async function savePhotos() {
    photosAt = new Date().toISOString();
    storePhotosLocal();
    if (Cloud.db) { try { await Cloud.ref('logos').set({ v: 1, updatedAt: photosAt, json: JSON.stringify(teamPhotos) }); } catch (e) { /* 다음에 다시 */ } }
  }
  // 계정에 저장된 로고 사진과 이 브라우저의 것을 맞춘다 (더 최근 것 우선)
  async function syncPhotos() {
    try {
      const d = await Cloud.ref('logos').get();
      if (d.exists) {
        const x = d.data();
        if (!photosAt || (x.updatedAt && x.updatedAt > photosAt)) {
          teamPhotos = filterPhotos(JSON.parse(x.json || '{}')); photosAt = x.updatedAt; storePhotosLocal(); renderAll();
        } else if (photosAt > x.updatedAt) savePhotos();
      } else if (Object.keys(teamPhotos).length) savePhotos();
    } catch (e) { /* 다음에 다시 */ }
  }

  // 고른 사진을 정사각형(가운데)으로 잘라 128px로 줄인다
  // 휴대폰 사진(수 MB)도 열리도록: 주소(blob) → 파일 읽기(data URL) → createImageBitmap 순서로 시도
  function loadImg(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      const timer = setTimeout(() => rej(new Error('timeout')), 20000);
      img.onload = () => { clearTimeout(timer); res(img); };
      img.onerror = () => { clearTimeout(timer); rej(new Error('decode')); };
      img.src = src;
    });
  }
  async function decodeImage(file) {
    let url = null;
    try { url = URL.createObjectURL(file); return await loadImg(url); } catch (e) { /* 다음 방법 */ } finally { if (url) setTimeout(() => URL.revokeObjectURL(url), 2000); }
    try {
      const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('read')); fr.readAsDataURL(file); });
      return await loadImg(data);
    } catch (e) { /* 다음 방법 */ }
    if (window.createImageBitmap) return createImageBitmap(file);
    throw new Error('decode');
  }
  function fileToLogo(file, color) {
    return new Promise((resolve, reject) => {
      if (!file || (file.type && !/^image\//.test(file.type))) { reject(new Error('type')); return; }
      decodeImage(file).then((img) => {
        {
          const S = 128;
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, m = Math.min(w, h);
          if (!m) { reject(new Error('decode')); return; }
          // 큰 사진은 한 번 512px로 줄인 뒤 128px로 (화질·메모리)
          let srcEl = img, sx = (w - m) / 2, sy = (h - m) / 2, sm = m;
          if (m > 1024) {
            const mid = document.createElement('canvas'); mid.width = mid.height = 512;
            const gm = mid.getContext('2d'); gm.imageSmoothingQuality = 'high';
            gm.drawImage(img, sx, sy, m, m, 0, 0, 512, 512);
            srcEl = mid; sx = 0; sy = 0; sm = 512;
          }
          const c = document.createElement('canvas');
          c.width = c.height = S;
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(srcEl, sx, sy, sm, sm, 0, 0, S, S);
          if (img.close) img.close();
          let url = c.toDataURL('image/webp', 0.85);
          if (!url.startsWith('data:image/webp') || url.length > 30000) {
            const c2 = document.createElement('canvas'); c2.width = c2.height = S;
            const g2 = c2.getContext('2d'); g2.fillStyle = color; g2.fillRect(0, 0, S, S); g2.drawImage(c, 0, 0);
            url = c2.toDataURL('image/jpeg', 0.82);
          }
          resolve(url);
        }
      }).catch(reject);
    });
  }

  function packSave() {
    const at = new Date().toISOString();
    const rest = Object.assign({}, season);
    delete rest.boxes;
    return {
      meta: { v: 4, updatedAt: at, seed: season.seed, myTeam: season.myTeam, json: JSON.stringify(rest) },
      boxes: { v: 4, updatedAt: at, json: JSON.stringify(season.boxes) },
      world: { v: 4, updatedAt: at, json: JSON.stringify(Market.worldOf(league)) },
    };
  }

  function unpackSave(meta, boxes) {
    const s = JSON.parse(meta.json);
    s.boxes = boxes && boxes.json ? JSON.parse(boxes.json) : {};
    return s;
  }

  // 선수 이동(트레이드·계약)이 담긴 리그. 3단계 저장에는 없으므로 리그 번호로 새로 만든다
  function leagueFrom(seed, world, confs, real) {
    if (world && world.json) {
      try { return Market.loadWorld(seed, JSON.parse(world.json)); } catch (e) { /* 아래로 */ }
    }
    // 2.10: 실제 선수 리그였으면 실제 자료로 다시 만든다 (가상 리그로 바뀌지 않게)
    if (real && L.hasRealData()) return Market.initWorld(L.generateRealLeague(seed));
    return Market.initWorld(L.generateLeague(seed, confs || ['W']));
  }
  // 실제 리그 세이브인지: 시즌에 표시가 있거나, 기록에 실제 선수 번호(r…)가 있으면
  const isRealSave = (s) => !!(s.real || Object.keys(s.stats || {}).some((id) => /^r\d/.test(id)));

  function readLocal() {
    try { return Save.readSave(localStorage); } catch (e) { return null; }
  }

  let saving = false, saveAgain = false;
  async function saveGame() {
    if (!season) return;
    const { meta, boxes, world } = packSave();
    let localOk = false;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(meta));
      localStorage.setItem(BOX_KEY, JSON.stringify(boxes));
      localStorage.setItem(WORLD_KEY, JSON.stringify(world));
      localOk = true;
    } catch (e) { /* 저장소 사용 불가 */ }
    if (!Cloud.db) {
      Object.assign(saveState, { where: localOk ? 'local' : 'none', at: meta.updatedAt, pending: false });
      renderHeader();
      return;
    }
    if (saving) { saveAgain = true; return; }
    saving = true;
    saveState.pending = true;
    renderHeader();
    try {
      await Cloud.write(meta, boxes, world);
      Object.assign(saveState, { where: 'cloud', at: meta.updatedAt });
    } catch (e) {
      if (e && e.code === 'unavailable') {
        await new Promise((r) => setTimeout(r, 800 + Math.random() * 800));
        try { await Cloud.write(meta, boxes, world); Object.assign(saveState, { where: 'cloud', at: meta.updatedAt }); }
        catch (e2) { Object.assign(saveState, { where: localOk ? 'local' : 'none', at: meta.updatedAt }); }
      } else {
        Object.assign(saveState, { where: localOk ? 'local' : 'none', at: meta.updatedAt });
      }
    }
    saving = false;
    saveState.pending = false;
    renderHeader();
    if (saveAgain) { saveAgain = false; saveGame(); }
  }

  async function deleteSave() {
    try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(BOX_KEY); localStorage.removeItem(WORLD_KEY); } catch (e) { /* 무시 */ }
    if (Cloud.db) { try { await Cloud.remove(); } catch (e) { /* 다음 저장 때 덮어씀 */ } }
  }

  // 연봉이 최소 연봉보다 낮은(마이너스 포함) 계약을 바로잡는다. 1라운드 신인은 신인 연봉표로 다시 계산.
  function fixNegativeSalaries() {
    let n = 0;
    const firstCount = league.teams.length;
    for (const p of league.players) {
      const c = p.contract;
      if (!c || !(c.salary < L.CAP.minSalary(p.yearsPro || 0))) continue;
      c.salary = p.draft && p.draft.round === 1 && p.draft.no ? Offseason.rookieSalary(p.draft.no, 1, firstCount) : L.CAP.minSalary(p.yearsPro || 0);
      n++;
    }
    for (const ts of Object.values(league.teamState || {})) {
      (ts.dead || []).forEach((d) => { if (d.salary < 0) { d.salary = 0; n++; } });
    }
    if (n) L.refreshLeague(league);
    return n;
  }

  // 1.39 수정: 예전 버전에서 AI 팀이 실력 있는 선수를 최소 연봉으로 데려간 계약을 시세의 절반으로 바로잡는다 (한 번만, 내 팀은 그대로)
  function fixBargainContracts() {
    if (league.bargainFixV) return 0;
    league.bargainFixV = 1;
    let n = 0;
    for (const p of league.players) {
      const c = p.contract;
      if (!c || p.teamId === 'FA' || p.teamId === season.myTeam || c.type === '신인 계약') continue;
      const min = L.CAP.minSalary(p.yearsPro || 0), mv = L.marketValue(p.ca);
      if (mv <= min * 1.8 || c.salary > mv * 0.35) continue;
      if (c.salary > min + 0.6 && c.type !== '최소 연봉') continue; // 최소 연봉 계약만 (성장해서 싸진 일반 계약은 그대로)
      c.salary = Math.round(Math.min(L.CAP.maxSalary(p.yearsPro || 0), mv * 0.5) * 10) / 10;
      c.type = 'FA 계약';
      n++;
    }
    if (n) L.refreshLeague(league);
    return n;
  }

  function adoptSave(data, where) {
    try {
      const s = Season.migrate(unpackSave(data.meta, data.boxes));
      season = s;
      league = leagueFrom(s.seed, data.world, s.confs, isRealSave(s));
      Finance.ensure(season, league);
      relabelOriginal(); // 이름을 바꾸기 전에 쌓인 소식도 지금 팀 이름으로
      relabel213(); // 2.13: 가상 팀 이름 시절 소식도 실제 팀 이름으로
      // 버전 37: 뉴욕 '브리치스' → '브리지스' (로고 글자에 맞춤)
      const ny = league.teamNames && league.teamNames.NYB;
      if (ny && ny.name === '브리치스') { ny.name = '브리지스'; L.refreshLeague(league); }
      if (!(ny && ny.name && ny.name !== '브리지스')) relabelTexts([['뉴욕 브리치스', '뉴욕 브리지스'], ['브리치스', '브리지스']]);
      fixNegativeSalaries(); // 예전 버전의 30팀 드래프트에서 생긴 마이너스 신인 연봉 바로잡기
      fixBargainContracts(); // 예전 버전의 '최소 연봉 스타' 계약 바로잡기
      // 2.31: 그 뒤에 나온 실제 트레이드를 진행 중인 세이브에도 (2.53부터 내 팀이 껴도 적용)
      realMoveNotes = Market.applyRealMoves(league, season, season.myTeam);
      realMoveNotes = realMoveNotes.concat(Market.applyPickFixes(league, season, season.myTeam)); // 2.51 실제 지명권 징계
      // 2.35: 생성 인물 이름은 영어로 — 예전 세이브의 한글 이름을 바꾸고 소식·기록 문장도 같이
      const renamed = L.englishNames(league);
      if (renamed.size) {
        const olds = [...renamed.keys()].sort((a, b) => b.length - a.length);
        const re = new RegExp(olds.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
        const fix = (t) => (typeof t === 'string' ? t.replace(re, (m) => renamed.get(m)) : t);
        const deep = (o) => { if (Array.isArray(o)) return o.map(deep); if (o && typeof o === 'object') { for (const k of Object.keys(o)) o[k] = deep(o[k]); return o; } return fix(o); };
        for (const k of ['news', 'moves', 'off', 'playoffs']) if (season[k]) season[k] = deep(season[k]);
        if (league.history) league.history = deep(league.history);
      }
      resetTrade();
      lastMine = null;
      Object.assign(saveState, { where, at: data.meta.updatedAt });
      if (!prefs.rosterTeam || !teamById(prefs.rosterTeam)) prefs.rosterTeam = s.myTeam;
      return true;
    } catch (e) { return false; }
  }

  async function syncCloud() {
    const ok = await Cloud.init();
    if (!ok) { cloudChecked = true; renderHeader(); renderHome(); return; }
    syncPhotos();
    let remote = null;
    try { remote = await Cloud.read(); } catch (e) { remote = null; }
    cloudChecked = true;
    const local = readLocal();
    if (remote && (!local || !season || remote.meta.updatedAt > local.meta.updatedAt)) {
      if (adoptSave(remote, 'cloud')) { renderAll(); return; }
    }
    if (season) saveGame(); // 이 브라우저에만 있던 진행 상황을 클라우드로 올린다
    else { renderHeader(); renderHome(); }
  }

  /* =========================================================
     표시 도우미
     ========================================================= */
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (m) => `$${m.toFixed(1)}M`;
  const FA_TEAM = { id: 'FA', city: '', name: '자유계약', color: '#7A8494', players: [] };
  const DRAFT_TEAM = { id: 'DRAFT', abbr: 'DR', city: '', name: '드래프트 대상', color: '#8A7A5C', players: [] };
  const teamById = (id) => (id === 'FA' ? FA_TEAM : id === 'DRAFT' ? DRAFT_TEAM : league.teams.find((t) => t.id === id));
  const curYear = () => (season ? season.year : L.CAP.startYear);
  const seasonTag = (y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  const playerById = (id) => league.players.find((p) => p.id === id);
  const pct = (v) => ((Math.min(Math.max(v, STRIP_MIN), STRIP_MAX) - STRIP_MIN) / (STRIP_MAX - STRIP_MIN)) * 100;
  const tier = (d) => (d <= 5 ? 't1' : d <= 10 ? 't2' : d <= 15 ? 't3' : 't4');
  const statusClass = (s) => (s === '우승 도전' ? 's-win' : s === '리빌딩' ? 's-reb' : '');
  /* ---------- 팀 로고: 팀 이름에 맞춘 그림을 코드로 그린다 (팀 id 기준이라 이름을 바꿔도 그림은 유지) ---------- */
  const W = 'fill="#fff"', WS = (w) => `fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
  const LOGO_SHAPE = {
    circle: '<circle cx="50" cy="50" r="46"/>',
    shield: '<path d="M50 4 L90 15 V47 C90 73 73 89 50 97 C27 89 10 73 10 47 V15 Z"/>',
    hex: '<polygon points="50,4 90,27 90,73 50,96 10,73 10,27"/>',
    square: '<rect x="6" y="6" width="88" height="88" rx="22"/>',
  };
  const gearPath = (() => {
    let d = '';
    for (let i = 0; i < 8; i++) {
      const a = (i * 45) * Math.PI / 180, w = 0.2;
      const pt = (r, da) => `${(50 + r * Math.cos(a + da)).toFixed(1)} ${(50 + r * Math.sin(a + da)).toFixed(1)}`;
      d += `M${pt(20, -w)} L${pt(29, -w * 0.62)} L${pt(29, w * 0.62)} L${pt(20, w)} Z `;
    }
    return d;
  })();
  const LOGO = {
    DEN: ['shield', `<path d="M33 27 C43 41 45 57 38 75 M47 25 C57 41 59 57 52 75 M61 27 C71 41 73 57 66 73" ${WS(7)}/>`], // 클로드: 발톱 자국
    MIN: ['hex', `<path d="M29 27 L41 42 H59 L71 27 L73 52 L61 69 L50 76 L39 69 L27 52 Z" ${W}/><circle cx="42" cy="53" r="3.6" fill="C"/><circle cx="58" cy="53" r="3.6" fill="C"/><path d="M46 64 L50 68 L54 64 Z" fill="C"/>`], // 다이어울브즈: 늑대 얼굴
    OKC: ['circle', `<polygon points="57,17 31,54 47,54 41,83 70,43 53,43 62,17" ${W}/>`], // 럼블즈: 번개
    POR: ['circle', `<circle cx="50" cy="50" r="25" ${WS(4)}/><polygon points="50,15 56,44 85,50 56,56 50,85 44,56 15,50 44,44" ${W}/>`], // 패스파인더스: 나침반
    UTA: ['square', `<circle cx="40" cy="68" r="10" ${W}/><rect x="45" y="24" width="6" height="45" ${W}/><path d="M51 24 C64 28 70 35 66 48 C63 41 58 38 51 38 Z" ${W}/>`], // 블루스: 음표
    GSS: ['shield', `<path d="M30 74 L70 28 M70 74 L30 28" ${WS(6)}/><path d="M31 59 L44 72 M56 72 L69 59" ${WS(5)}/>`], // 세이버스: 교차한 검
    LAG: ['hex', `<rect x="48" y="19" width="4" height="50" ${W}/><path d="M55 22 C72 32 74 50 55 62 Z M45 29 C32 37 31 50 45 58 Z" ${W}/><path d="M25 66 H75 L66 80 H34 Z" ${W}/>`], // 갤리온스: 범선
    LAO: ['circle', `<path d="M20 42 C30 32 40 32 50 42 C60 52 70 52 80 42 M20 60 C30 50 40 50 50 60 C60 70 70 70 80 60" ${WS(7)}/>`], // 오션스: 파도
    PHX: ['circle', `<circle cx="50" cy="50" r="13" ${W}/>${Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<line x1="${(50 + 19 * Math.cos(a)).toFixed(1)}" y1="${(50 + 19 * Math.sin(a)).toFixed(1)}" x2="${(50 + 29 * Math.cos(a)).toFixed(1)}" y2="${(50 + 29 * Math.sin(a)).toFixed(1)}" ${WS(5)}/>`; }).join('')}`], // 솔즈: 태양
    SAC: ['shield', `<path d="M24 66 L27 32 L40 49 L50 26 L60 49 L73 32 L76 66 Z" ${W}/><rect x="24" y="69" width="52" height="7" rx="2" ${W}/>`], // 모나크스: 왕관
    DAL: ['shield', `<path d="M33 27 V51 C33 76 67 76 67 51 V27" ${WS(10)}/><circle cx="33" cy="40" r="2.2" fill="C"/><circle cx="67" cy="40" r="2.2" fill="C"/><circle cx="37" cy="60" r="2.2" fill="C"/><circle cx="63" cy="60" r="2.2" fill="C"/>`], // 머스탱스: 말굽
    HOU: ['hex', `<path d="${gearPath}" ${W}/><circle cx="50" cy="50" r="21" ${W}/><circle cx="50" cy="50" r="8" fill="C"/>`], // 엔진스: 톱니바퀴
    MEM: ['square', `<ellipse cx="50" cy="62" rx="15" ry="12.5" ${W}/><circle cx="31" cy="45" r="6.5" ${W}/><circle cx="43" cy="34" r="6.5" ${W}/><circle cx="57" cy="34" r="6.5" ${W}/><circle cx="69" cy="45" r="6.5" ${W}/>`], // 브루인스: 곰 발바닥
    NOH: ['circle', `<path d="M44 82 C42 62 60 60 56 45 C53 35 43 36 44 27" ${WS(6)}/><path d="M47 24 L76 21 L48 30 Z" ${W}/><circle cx="45" cy="27" r="6" ${W}/>`], // 헤론스: 왜가리
    SAL: ['square', `<ellipse cx="52" cy="40" rx="22" ry="13" ${WS(5)}/><path d="M33 47 C27 60 42 67 35 82" ${WS(5)}/>`], // 라소스: 올가미
    // 동부
    BOS: ['circle', `<path d="M50 22 A24 24 0 0 0 30 62 A24 24 0 0 0 50 22 Z M30 62 A24 24 0 0 0 70 62 A24 24 0 0 0 30 62 Z M70 62 A24 24 0 0 0 50 22 A24 24 0 0 0 70 62 Z" ${WS(4.5)}/><circle cx="50" cy="50" r="13" ${WS(4)}/>`], // 켈틱스: 켈트 매듭
    BKN: ['hex', `<ellipse cx="50" cy="35" rx="24" ry="7" ${WS(6)}/><path d="M28 38 L36 72 M40 41 L44 72 M60 41 L56 72 M72 38 L64 72 M36 72 H64 M28 38 L56 72 M72 38 L44 72" ${WS(3)}/>`], // 림스: 림과 그물
    NYB: ['shield', `<path d="M16 64 H84" ${WS(5)}/><rect x="30" y="24" width="6" height="52" ${W}/><rect x="64" y="24" width="6" height="52" ${W}/><path d="M16 52 Q28 36 33 26 Q50 56 67 26 Q72 36 84 52" ${WS(3)}/><path d="M42 40 V64 M50 46 V64 M58 40 V64" ${WS(2)}/>`], // 브리치스: 다리
    PHI: ['shield', `<path d="M50 20 C38 20 34 30 34 44 C34 56 28 62 24 68 H76 C72 62 66 56 66 44 C66 30 62 20 50 20 Z" ${W}/><rect x="46" y="14" width="8" height="8" rx="2" ${W}/><circle cx="50" cy="76" r="5" ${W}/><path d="M53 30 L48 40 L54 48 L49 60" fill="none" stroke="C" stroke-width="2.5" stroke-linejoin="round"/>`], // 리버티스: 자유의 종
    TOR: ['circle', `<path d="M47 64 L45 30 Q50 20 55 30 L53 64 Z M45 64 L27 42 Q28 32 36 37 L50 62 Z M55 64 L73 42 Q72 32 64 37 L50 62 Z" ${W}/><ellipse cx="50" cy="68" rx="11" ry="9" ${W}/>`], // 티렉스: 공룡 발자국
    CHI: ['square', `<path d="M47 56 C36 56 26 50 23 40 C21 33 23 26 29 22 C28 32 33 42 44 46 Z M53 56 C64 56 74 50 77 40 C79 33 77 26 71 22 C72 32 67 42 56 46 Z" ${W}/><circle cx="50" cy="66" r="9" ${WS(4.5)}/>`], // 옥스: 소뿔과 코뚜레
    CLE: ['shield', `<path d="M31 76 V44 C31 30 40 22 50 22 C60 22 69 30 69 44 V76 Z" ${W}/><rect x="36" y="44" width="28" height="5" rx="1" fill="C"/><rect x="48" y="49" width="4" height="18" rx="1" fill="C"/><path d="M50 22 C52 14 60 12 66 16" ${WS(4)}/>`], // 팔라딘스: 기사 투구
    DET: ['hex', `<rect x="33" y="22" width="34" height="22" rx="3" ${W}/><rect x="33" y="28" width="34" height="2.5" fill="C"/><rect x="33" y="34" width="34" height="2.5" fill="C"/><rect x="46" y="44" width="8" height="20" ${W}/><circle cx="50" cy="70" r="9" ${WS(5)}/>`], // 실린더스: 피스톤
    IND: ['square', `<path d="M30 20 V82" ${WS(5)}/><rect x="32" y="22" width="42" height="28" fill="none" stroke="#fff" stroke-width="2.5"/>${[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => ((c + r) % 2 ? '' : `<rect x="${32 + c * 10.5}" y="${22 + r * 9.33}" width="10.5" height="9.33" ${W}/>`)).join('')).join('')}`], // 레이서스: 체크무늬 깃발
    MIL: ['circle', `<path d="M45 76 C42 62 36 50 30 28 M36 50 L22 44 M33 39 L21 30 M40 62 L27 60 M55 76 C58 62 64 50 70 28 M64 50 L78 44 M67 39 L79 30 M60 62 L73 60" ${WS(5)}/>`], // 스태그스: 사슴뿔
    ATL: ['shield', `<path d="M14 30 L50 54 L86 30 L78 45 L69 43 L61 53 L50 59 L39 53 L31 43 L22 45 Z" ${W}/><path d="M50 59 L43 69 L50 82 L57 69 Z" ${W}/>`], // 오스프리스: 물수리
    CHA: ['hex', `<ellipse cx="50" cy="60" rx="10" ry="18" ${W}/><rect x="38" y="54" width="24" height="4" fill="C"/><rect x="38" y="63" width="24" height="4" fill="C"/><circle cx="50" cy="35" r="7" ${W}/><ellipse cx="35" cy="44" rx="13" ry="6" transform="rotate(-28 35 44)" ${WS(3)}/><ellipse cx="65" cy="44" rx="13" ry="6" transform="rotate(28 65 44)" ${WS(3)}/><path d="M50 78 V86" ${WS(3)}/>`], // 와스프: 말벌
    MIA: ['circle', `<path d="M50 16 C58 32 72 40 70 60 C69 74 60 82 50 82 C40 82 31 74 30 62 C29 50 38 44 40 34 C44 42 46 46 50 48 C52 38 50 28 50 16 Z" ${W}/><path d="M50 54 C55 60 60 64 58 72 C57 77 53 80 50 80 C46 80 42 76 42 71 C42 64 48 62 50 54 Z" fill="C"/>`], // 블레이즈: 불꽃
    ORL: ['square', `<path d="M56 20 A30 30 0 1 0 78 66 A23 23 0 1 1 56 20 Z" ${W}/><polygon points="70,24 72,30 78,32 72,34 70,40 68,34 62,32 68,30" ${W}/><polygon points="62,46 63.5,50 67,51 63.5,52 62,56 60.5,52 57,51 60.5,50" ${W}/>`], // 미스틱: 초승달과 별
    WAS: ['hex', `<path d="M56 14 C48 28 40 50 32 66 H70 C64 48 60 30 56 14 Z" ${W}/><ellipse cx="50" cy="68" rx="28" ry="6" ${W}/><polygon points="50,40 52,45 57,46 52,48 50,53 48,48 43,46 48,45" fill="C"/><polygon points="58,26 59.5,29 63,30 59.5,31 58,34 56.5,31 53,30 56.5,29" fill="C"/>`], // 메이지스: 마법사 모자
  };
  const LOGO_NAME = { DEN: '발톱', MIN: '늑대', OKC: '번개', POR: '나침반', UTA: '음표', GSS: '검', LAG: '범선', LAO: '파도', PHX: '태양', SAC: '왕관', DAL: '말굽', HOU: '톱니바퀴', MEM: '곰 발바닥', NOH: '왜가리', SAL: '올가미', BOS: '켈트 매듭', BKN: '림', NYB: '다리', PHI: '종', TOR: '공룡 발자국', CHI: '소뿔', CLE: '투구', DET: '피스톤', IND: '체크 깃발', MIL: '사슴뿔', ATL: '물수리', CHA: '말벌', MIA: '불꽃', ORL: '초승달', WAS: '마법사 모자' };
  /* 사용자가 올린 로고 사진: 팀 id → 작게 줄인 이미지(data URL). 게임과 상관없이 사용자 것이라 따로 저장한다. */
  const PHOTO_KEY = 'westgm.logos.v1';
  let teamPhotos = {}, photosAt = null;
  let pendingPhotos = {}; // 팀 이름 바꾸기 창에서 올렸지만 아직 저장 안 한 사진
  const okPhoto = (u) => typeof u === 'string' && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(u);
  const photoOf = (id) => (pendingPhotos[id] !== undefined ? pendingPhotos[id] : teamPhotos[id]);
  const ART = window.TeamArt || {}; // 팀 로고 그림 (logos.js, 2.13: 사용자가 올린 NBA·G리그 로고)
  const logoKey = (t) => (ART[t.id] ? 'art' : t.logo === 'photo' && okPhoto(teamPhotos[t.id]) ? 'photo' : t.logo && LOGO[t.logo] ? t.logo : t.id);
  const logoHTML = (t, key, src) => (key === 'art' ? `<img class="logo-img" src="${ART[t.id]}" alt="">` : key === 'photo' ? `<img class="logo-img" src="${src || teamPhotos[t.id]}" alt="">` : logoSVG(t, key));
  function logoSVG(t, key) {
    const lg = LOGO[key || logoKey(t)];
    if (!lg) return '';
    const [shape, glyph] = lg;
    const sh = LOGO_SHAPE[shape];
    return `<svg viewBox="0 0 100 100" aria-hidden="true">
      <g fill="${t.color}" stroke="rgba(0,0,0,0.28)" stroke-width="3">${sh}</g>
      <g fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="2.5" transform="translate(50 50) scale(0.84) translate(-50 -50)">${sh}</g>
      ${glyph.replace(/(fill|stroke)="C"/g, `$1="${t.color}"`)}
    </svg>`;
  }
  const patch = (t, sm) => (logoKey(t) === 'art' || logoKey(t) === 'photo'
    ? `<span class="patch logo photo${logoKey(t) === 'art' ? ' art' : ''}${sm ? ' sm' : ''}" role="img" aria-label="${esc(t.abbr || t.id)} 로고" title="${esc(t.abbr || t.id)}"><img src="${logoKey(t) === 'art' ? ART[t.id] : teamPhotos[t.id]}" alt=""></span>`
    : LOGO[logoKey(t)]
    ? `<span class="patch logo${sm ? ' sm' : ''}" role="img" aria-label="${esc(t.abbr || t.id)} 로고" title="${esc(t.abbr || t.id)}">${logoSVG(t)}</span>`
    : `<span class="patch${sm ? ' sm' : ''}" style="background:${t.color}">${esc(t.abbr || t.id)}</span>`);
  const teamName = (id) => { const t = teamById(id); return t ? t.name : id; };
  const fx = (v, d) => (Number.isFinite(v) ? v.toFixed(d == null ? 1 : d) : '-');
  const pct1 = (v) => `${(v * 100).toFixed(1)}%`;
  const dayLabel = (d, wd) => Season.dateLabel(season, d, wd);
  const shortDate = (d) => { const s = Season.dateLabel(season, d, false).replace('월 ', '/').replace('일', ''); return s; };

  // 스카우트 추정: 다른 팀 선수와 유망주는 범위로 보인다
  const estOf = (p) => (season ? Offseason.estimate(p, league, season.myTeam) : { exact: true });
  // 2.01: 별점 대신 99가 최고인 오버롤(OVR) 숫자. 색은 능력치와 같은 4단계
  const tierOf = (v) => (v <= 45 ? 'lo' : v <= 60 ? 'mid' : v <= 75 ? 'good' : 'top');
  // 2.24: OVR은 좁힌 눈금(L.ovrOf)이라 색 구간도 같은 눈금으로 옮김 (예전 45·60·75 → 63·69·78)
  const ovrTier = (v) => (v <= 63 ? 'lo' : v <= 69 ? 'mid' : v <= 78 ? 'good' : 'top');
  function starsRange(lo, hi, label, isPa) {
    const a = L.ovrOf(lo), b = L.ovrOf(hi);
    const t = ovrTier((a + b) / 2);
    const txt = a === b ? `${a}` : `${a}~${b}`;
    return `<span class="ovr t-${t}${isPa ? ' pa' : ''} est" role="img" aria-label="${label} 오버롤 ${txt} (추정)">${isPa ? '<small>잠재</small>' : ''}<b>${txt}</b></span>`;
  }
  function paStars(p) {
    const e = estOf(p);
    return e.exact ? stars(p.pa, true) : starsRange(e.pa[0], e.pa[1], '잠재 능력', true);
  }
  function caStars(p) {
    if (p.teamId !== 'DRAFT') return stars(p.ca);
    const e = estOf(p);
    return e.exact ? stars(p.ca) : starsRange(e.ca[0], e.ca[1], '현재 능력', false);
  }

  function stars(value, isPa) {
    const v = L.ovrOf(value);
    return `<span class="ovr t-${ovrTier(v)}${isPa ? ' pa' : ''}" role="img" aria-label="${isPa ? '잠재' : '현재'} 오버롤 ${v}">${isPa ? '<small>잠재</small>' : ''}<b>${v}</b></span>`;
  }

  function strip(payroll) {
    const C = L.CAP;
    const edges = [STRIP_MIN, C.cap, C.tax, C.apron1, C.apron2, STRIP_MAX];
    const keys = ['under', 'over', 'tax', 'apron1', 'apron2'];
    const segs = keys.map((k, i) => `<span style="width:${pct(edges[i + 1]) - pct(edges[i])}%;background:${ZONE_SW[k]}"></span>`).join('');
    const marks = [C.cap, C.tax, C.apron1, C.apron2].map((v) => `<span class="mk" style="left:${pct(v)}%"></span>`).join('');
    const dot = payroll == null ? '' : `<span class="strip-dot" style="left:${pct(payroll)}%"></span>`;
    return `<div class="strip-wrap"><div class="strip">${segs}${marks}</div>${dot}</div>`;
  }

  function zonePill(payroll) {
    const z = L.payrollZone(payroll);
    return `<span class="pill z-${z.key}">${z.label}</span>`;
  }

  function phaseName() {
    if (!season) return '구단 선택';
    if (season.off) return `오프시즌 · ${Offseason.STEP_NAME[season.off.step]}`;
    if (Preseason.active(season)) return `프리시즌 · ${Preseason.dateLabel(season, season.pre.day, false)}`;
    return { regular: '정규시즌', playin: '플레이인 토너먼트', playoffs: `플레이오프 ${Season.roundName(season, season.playoffs ? season.playoffs.round : 1)}`, done: '시즌 종료' }[season.phase];
  }

  // 컨퍼런스 (예전 저장은 서부만)
  const multiConf = () => !!(league && league.confs && league.confs.length > 1);
  const confName = (c) => (L.CONFERENCES.find((x) => x.id === c) || { name: '' }).name;
  const DIVS = () => L.DIVISIONS.filter((d) => league.teams.some((t) => t.div === d.id));
  const divLabel = (d) => (multiConf() ? `${confName(d.conf)} · ${d.name}` : d.name);
  const rankWord = (t) => (multiConf() ? `${confName(t.conf)} ` : '리그 ');
  // 화면에 보여 줄 순위: 30팀이면 컨퍼런스 순위(pos)·승차
  function confStandings(conf) {
    const st = Season.standings(season, league, multiConf() ? conf : undefined);
    return st;
  }

  function teamOptions() {
    return DIVS().map((d) => `<optgroup label="${divLabel(d)}">${league.teams.filter((t) => t.div === d.id)
      .map((t) => `<option value="${t.id}">${t.city} ${t.name}</option>`).join('')}</optgroup>`).join('');
  }

  function recordMap() {
    if (!season) return null;
    return Object.fromEntries(Season.standings(season, league).map((r) => [r.id, multiConf() ? Object.assign(r, { pos: r.cpos, gb: r.cgb }) : r]));
  }

  /* =========================================================
     머리글
     ========================================================= */
  function renderHeader() {
    $('brandTitle').textContent = 'OUT OF BOUNDS';
    $('seasonLabel').textContent = season && season.off ? seasonTag(season.year + 1) : seasonTag(curYear());
    $('phaseLabel').textContent = phaseName();
    const el = $('hdrRight');
    if (!season) { el.innerHTML = ''; return; }
    const me = teamById(season.myTeam);
    const r = recordMap()[me.id];
    let st;
    if (saveState.pending) st = '<span class="savestat">저장 중</span>';
    else if (saveState.where === 'cloud') st = '<span class="savestat ok">계정에 저장됨</span>';
    else if (saveState.where === 'local') st = `<span class="savestat warn">이 브라우저에 저장됨</span>`;
    else st = '<span class="savestat warn">저장되지 않음</span>';
    el.innerHTML = `<span class="mychip">${patch(me, true)}${esc(me.name)} <span class="num">${r.w}-${r.l}</span></span>${st}`;
    $('saveNote').textContent = saveState.where === 'cloud'
      ? '게임은 내 계정에 자동 저장돼요. 다른 기기에서 이 페이지를 열어도 이어서 할 수 있어요.'
      : '게임은 자동으로 저장돼요. 지금은 이 브라우저에만 저장되고 있어요.';
  }

  /* =========================================================
     단장실
     ========================================================= */
  function renderHome() {
    renderHome0();
    if (!season || !realMoveNotes.length) return;
    const dash = $('view-home').querySelector('.dash');
    if (dash) dash.insertAdjacentHTML('afterbegin', `<div class="card realnote"><div class="sf-top"><h3>실제 트레이드 반영</h3><button class="btn ghost small" type="button" data-realnote-close>닫기</button></div>${realMoveNotes.map((t) => `<p class="note">${esc(t)}</p>`).join('')}</div>`);
  }
  function renderHome0() {
    const el = $('view-home');
    if (!season) { el.innerHTML = pickerHTML(); return; }
    if (season.off) { el.innerHTML = `<div class="dash">${offHTML()}</div>`; return; }
    if (Preseason.active(season)) { el.innerHTML = `<div class="dash">${preHTML()}</div>`; return; }
    const me = teamById(season.myTeam);
    const st = confStandings(me.conf);
    const rec = Object.fromEntries(st.map((r) => [r.id, r]));
    const r = rec[me.id];
    const divRank = st.filter((x) => x.team.div === me.div).findIndex((x) => x.id === me.id) + 1;
    const divName = L.DIVISIONS.find((d) => d.id === me.div).name;
    const streak = r.streak.n ? `${r.streak.n}연${r.streak.type}` : '기록 없음';

    // 진행 상황
    const played = r.gp;
    const progressPct = season.phase === 'regular' ? (season.day / (season.lastRegDay + 1)) * 100 : 100;
    const today = season.phase === 'done' ? '시즌 종료' : dayLabel(season.day);
    const phaseBar = `<div class="phasebar">
      <div class="phasebar-top"><span><b>${phaseName()}</b> · ${today}</span><span>정규시즌 ${played}/82경기</span></div>
      <div class="progress"><i style="width:${Math.min(100, progressPct)}%"></i></div>
    </div>`;

    const myCard = `<div class="card myteam">
      <div class="myteam-top">
        ${patch(me)}
        <div style="min-width:0"><h2>${esc(me.city)} ${esc(me.name)}</h2><p>${divName} 디비전 · 단장 ${season.year}-${String((season.year + 1) % 100).padStart(2, '0')}</p></div>
        <div class="record near">${r.w}-${r.l}<small>승-패</small></div>
      </div>
      <div class="chips">
        <span class="pill ${r.pos <= 6 ? 's-win' : ''}">${rankWord(me)}${r.pos}위</span>
        <span class="pill">디비전 ${divRank}위</span>
        <span class="pill">${streak}</span>
        <span class="pill">최근 10경기 ${r.l10}-${r.l10n - r.l10}</span>
        <span class="pill">득실 ${r.diff >= 0 ? '+' : ''}${fx(r.diff)}</span>
      </div>
    </div>`;

    const parts = [phaseBar];
    parts.push(offersHomeHTML());
    if (me.players.length < Market.ROSTER_MIN) {
      parts.push(`<div class="warnbox">로스터가 ${me.players.length}명이에요. 경기를 치르려면 ${Market.ROSTER_MIN}명 이상이 필요해요. <button class="link" type="button" data-goto-fa>자유계약 선수 보러 가기</button></div>`);
    }
    if (season.phase === 'done') parts.push(champHTML(st));
    parts.push(myCard);
    if (season.phase !== 'done') parts.push(nextHTML(rec));
    const pr = Season.postRecent(season);
    if (season.phase === 'regular' || !pr) {
      const lg = lastGameHTML();
      if (lg) parts.push(lg);
    } else {
      // 2.37: 정규시즌이 끝나면 '최근 경기'는 가장 최근 포스트시즌 날의 경기들 + 대진표
      const myToday = pr.items.some((it) => it.g.h === season.myTeam || it.g.a === season.myTeam);
      if (myToday) parts.push(lastGameHTML());
      parts.push(postGamesHTML(pr, myToday));
      parts.push(bracketHTML(true));
    }
    parts.push(`<div class="dash-grid">${newsHTML()}${miniStandingsHTML(st)}</div>`);
    el.innerHTML = `<div class="dash">${parts.join('')}</div>`;
  }

  /* ---------- 프리시즌 (버전 39) ---------- */
  function preHTML() {
    const P = Preseason, pre = season.pre;
    const me = teamById(season.myTeam);
    const st = P.stageOf(season);
    const today = P.dateLabel(season, pre.day);
    const steps = P.STAGES.map((x, i) => `<li class="${i < pre.stage ? 'done' : i === pre.stage ? 'now' : ''}"><b>${x.name}</b><small>${P.dateLabel(season, x.from, false)}${x.to !== x.from ? ` ~ ${P.dateLabel(season, x.to, false)}` : ''}</small></li>`).join('');
    const head = `<div class="card pre-head"><h3>프리시즌 <span>오늘 ${today} · 개막 10월 20일</span></h3>
      <ol class="pre-steps">${steps}</ol>
      <p class="note">개막 전까지 자유계약·트레이드·코칭스태프 영입을 마치고${coachMode() ? ' 로테이션을 정해 두세요' : ' 로스터를 다듬어 두세요'}. 프리시즌 경기는 기록에 남지 않아요.</p>
      <div class="actions"><button class="btn" type="button" data-tab="market">이적시장</button><button class="btn" type="button" data-tab="staff">코칭스태프</button>${coachMode() ? '<button class="btn" type="button" data-tab="coach">로테이션 조정</button>' : ''}</div></div>`;
    let now = '';
    if (st.id === 'summer') {
      const ids = new Set(Preseason.summerSquad(season, me).map((p) => p.id));
      const rows = me.players.concat(me.twoWay, me.e10).sort((a, b) => a.age - b.age).map((p) => `<label class="sl-row"><input type="checkbox" data-sl="${p.id}" ${ids.has(p.id) ? 'checked' : ''}><span class="nm"><b>${esc(p.name)}${contractTag(p)}</b><small>${p.pos} · ${p.age}세 · ${p.yearsPro}년 차</small></span>${caStars(p)}</label>`).join('');
      now = `<div class="card"><h3>서머리그 명단 <span>${ids.size}명 출전 · 8명 이상</span></h3>
        <p class="note">${P.SUMMER_GAMES}경기를 치러요. 24세 이하 선수가 경기당 12분 이상 뛰면 조금 성장해요 (많이 뛸수록, 성실할수록 더). 주전급 스타는 보통 쉬어요.</p>
        <div class="sl-list">${rows}</div>
        <div class="actions" style="margin-top:12px"><button class="btn primary" type="button" data-pre="next">서머리그 시작 (${P.dateLabel(season, st.from, false)} ~ ${P.dateLabel(season, st.to, false)})</button><button class="btn" type="button" data-pre="all">개막까지 자동 진행</button></div></div>`;
    } else if (st.id === 'camp') {
      now = `<div class="card"><h3>트레이닝 캠프 <span>${P.dateLabel(season, st.from, false)} ~ ${P.dateLabel(season, st.to, false)}</span></h3>
        <p class="note">훈련 방향을 고르면 그 능력치가 오르고, 나머지는 그대로예요. 27세 이하 선수가 더 많이 늘어요.</p>
        <div class="scoutsel">${Object.entries(P.FOCUS).map(([k, f]) => `<button type="button" data-pre-focus="${k}"><b>${f.name}</b>${f.text}</button>`).join('')}<button type="button" data-pre-focus="balance"><b>균형</b>모든 능력치 조금씩</button></div></div>`;
    } else if (st.id === 'exhib') {
      now = `<div class="card"><h3>프리시즌 경기 <span>${P.EXHIB_GAMES}경기 · ${P.dateLabel(season, st.from, false)} ~ ${P.dateLabel(season, st.to, false)}</span></h3>
        <p class="note">실제 로스터${coachMode() ? '와 내가 정한 로테이션·전술' : ''}로 치르는 연습 경기예요. 결과는 기록에 남지 않아요.</p>
        <div class="actions"><button class="btn primary" type="button" data-pre="next">프리시즌 경기 진행</button><button class="btn" type="button" data-pre="all">개막까지 자동 진행</button></div></div>`;
    } else {
      now = `<div class="card"><h3>개막 준비 완료 <span>10월 20일 개막</span></h3>
        <p class="note">${me.players.length < Market.ROSTER_MIN ? `로스터가 ${me.players.length}명이에요. ${Market.ROSTER_MIN}명 이상 채워야 개막할 수 있어요.` : '준비가 끝났으면 정규시즌을 시작하세요.'}</p>
        ${me.e10.length ? `<div class="warnbox" style="margin-top:8px">Exhibit 10 선수 ${me.e10.length}명을 아직 정하지 않았어요. 그대로 개막하면 방출 후 G리그 합류로 처리돼요. <button class="link" type="button" data-tab="gleague">G리그 탭에서 정하기</button></div>` : ''}
        <div class="actions"><button class="btn primary" type="button" data-pre="next" ${me.players.length < Market.ROSTER_MIN ? 'disabled' : ''}>정규시즌 개막</button></div></div>`;
    }
    const res = [];
    const nm = (id) => { const p = playerById(id); return p ? esc(p.name) : ''; };
    const gamesList = (games) => `<ul class="pre-games">${games.map((g) => { const o = teamById(g.opp); return `<li class="${g.my > g.op ? 'w' : 'l'}"><span>${g.home ? 'vs' : '@'} ${patch(o, true)} ${esc(o.name)}</span><b>${g.my > g.op ? '승' : '패'} ${g.my}-${g.op}</b>${g.top ? `<small>${esc(g.top.name)} ${g.top.pts}점</small>` : ''}</li>`; }).join('')}</ul>`;
    const gainList = (gs) => (gs.length ? `<p class="note">성장: ${gs.sort((a, b) => b.d - a.d).map((g) => `${nm(g.id)} +${g.d.toFixed(1)}`).join(' · ')}</p>` : '<p class="note">눈에 띄게 성장한 선수는 없었어요.</p>');
    if (pre.exhib) {
      const ex = pre.exhib, w = ex.games.filter((g) => g.my > g.op).length;
      const mins = ex.mins.filter((m) => m.min > 0.5).map((m) => `<tr><td>${nm(m.id)}</td><td>${m.min.toFixed(1)}</td><td>${m.pts.toFixed(1)}</td></tr>`).join('');
      res.push(`<div class="card"><h3>프리시즌 경기 결과 <span>${w}승 ${ex.games.length - w}패</span></h3>${gamesList(ex.games)}
        <h4 class="pre-sub">경기당 출전 시간</h4><table class="sf-table"><thead><tr><th>선수</th><th>분</th><th>득점</th></tr></thead><tbody>${mins}</tbody></table></div>`);
    }
    if (pre.camp) {
      const f = Preseason.FOCUS[pre.camp.focus];
      res.push(`<div class="card"><h3>트레이닝 캠프 결과 <span>${f ? f.name : '균형'} 훈련</span></h3>${gainList(pre.camp.gains)}</div>`);
    }
    if (pre.summer) {
      const S = pre.summer, myRec = S.table.find((r) => r.id === me.id);
      const ct = teamById(S.champion);
      const rows = S.myStats.map((x) => `<tr><td>${nm(x.id)}</td><td>${x.gp}</td><td>${x.min.toFixed(1)}</td><td>${x.pts.toFixed(1)}</td><td>${x.reb.toFixed(1)}</td><td>${x.ast.toFixed(1)}</td></tr>`).join('');
      res.push(`<div class="card"><h3>서머리그 결과 <span>${myRec.w}승 ${myRec.l}패 · 우승 ${esc(ct.name)}${S.mvp ? ` · MVP ${esc(S.mvp.name)}` : ''}</span></h3>${gamesList(S.games)}
        <div class="tablewrap"><table class="sf-table"><thead><tr><th>선수</th><th>경기</th><th>분</th><th>득점</th><th>리바</th><th>어시</th></tr></thead><tbody>${rows}</tbody></table></div>${gainList(S.gains)}</div>`);
    }
    return head + now + res.join('') + `<div class="dash-grid">${newsHTML()}</div>`;
  }

  function pickerHTML() {
    const teams = league.teams.slice().sort((a, b) => a.rank - b.rank);
    const sel = prefs.pick && teamById(prefs.pick);
    const card = (t) => {
      const [dl, dc] = DIFFICULTY[t.status];
      const ace = t.players.slice().sort((a, b) => b.ca - a.ca)[0];
      return `<button class="pickcard" type="button" data-pick="${t.id}" aria-pressed="${prefs.pick === t.id}">
        ${patch(t)}
        <span class="nm"><b>${esc(t.city)} ${esc(t.name)}</b><small>${divLabel(L.DIVISIONS.find((d) => d.id === t.div))} · ${L.MARKET_LABEL[t.market]}</small></span>
        <span class="rt">${t.rating.toFixed(1)}<small>전력 ${t.rank}위</small></span>
        <span class="meta"><span class="pill ${dc}">난이도 ${dl}</span>${zonePill(t.payroll)}<span>에이스 ${esc(ace.name)}</span></span>
      </button>`;
    };
    // 30팀: 서부 / 동부 컨퍼런스 탭으로 나눠 보여 준다
    let cards;
    if (multiConf()) {
      if (!league.confs.includes(prefs.pickConf)) prefs.pickConf = (sel && sel.conf) || league.confs[0];
      const tabs = `<div class="seg pick-tabs" role="tablist" aria-label="컨퍼런스">${league.confs.map((c) => `<button type="button" role="tab" data-pickconf="${c}" aria-selected="${c === prefs.pickConf}" aria-pressed="${c === prefs.pickConf}">${confName(c)} 컨퍼런스</button>`).join('')}</div>`;
      cards = `${tabs}<div class="pickgrid">${teams.filter((t) => t.conf === prefs.pickConf).map(card).join('')}</div>`;
    } else cards = `<div class="pickgrid">${teams.map(card).join('')}</div>`;
    const waiting = !cloudChecked ? '<p class="note">저장된 게임이 있는지 확인하고 있어요.</p>' : '';
    return `<div class="pick-intro">
        <h2>맡을 구단을 고르세요</h2>
        ${waiting}
      </div>
      ${modePickHTML(!!prefs.coachMode, 'pick')}
      ${L.hasRealData() ? `<div class="seg pills lkind" role="group" aria-label="리그 종류"><button type="button" data-lkind="real" aria-pressed="true">NBA</button></div>` : ''}
      ${realLeague() ? ''
        : `<div class="seedrow"><span>리그 번호 <b>${league.seed}</b></span><span class="seedbtns"><button class="btn" type="button" data-act="reroll">다른 리그 생성</button></span></div>`}
      ${cards}
      <div class="pickbar"><div class="wrap">
        <span class="sel">${sel ? `<b>${esc(sel.city)} ${esc(sel.name)}</b>난이도 ${DIFFICULTY[sel.status][0]}` : '<b>구단을 선택하세요</b>목록에서 한 팀을 눌러요'}</span>
        <button class="btn primary" type="button" data-act="start" ${sel && cloudChecked ? '' : 'disabled'}>이 구단으로 시작</button>
      </div></div>`;
  }

  function nextHTML(rec) {
    const me = season.myTeam;
    const alive = Season.myAlive(season);
    const ng = alive ? Season.nextMyGame(season) : null;
    let body;
    if (ng) {
      const home = teamById(ng.h), away = teamById(ng.a);
      const atHome = ng.h === me;
      const opp = atHome ? away : home;
      let seriesNote = '';
      if (ng.series) {
        const s = ng.series;
        const myW = s.hi === me ? s.w[0] : s.w[1], opW = s.hi === me ? s.w[1] : s.w[0];
        seriesNote = ` · ${Season.roundName(season, s.round)} ${s.games.length + 1}차전 (시리즈 ${myW}-${opW})`;
      } else if (ng.label) {
        seriesNote = ` · 플레이인 ${ng.label}`;
      }
      const recOf = (t) => (rec[t.id] ? `${rec[t.id].w}승 ${rec[t.id].l}패` : '');
      body = `<div class="next-head"><span><b>다음 경기</b> · ${dayLabel(ng.d)}${seriesNote}</span><span>${atHome ? '홈 경기' : '원정 경기'}</span></div>
        <div class="vs">
          <div class="side">${patch(away)}<span><b>${esc(away.name)}</b><small>${recOf(away)}</small></span></div>
          <div class="mid">@</div>
          <div class="side right">${patch(home)}<span><b>${esc(home.name)}</b><small>${recOf(home)}</small></span></div>
        </div>
        <p class="note">상대 ${esc(opp.city)} ${esc(opp.name)} · 전력 지수 ${L.ovrScale(opp.rating).toFixed(1)} (${opp.rank}위)</p>`;
    } else if (season.phase === 'regular') {
      body = '<div class="next-head"><span><b>정규시즌 내 경기 종료</b></span></div><p class="note">다른 팀들의 남은 경기가 끝나면 포스트시즌이 시작돼요.</p>';
    } else if (alive) {
      body = `<div class="next-head"><span><b>${season.phase === 'playin' ? '플레이오프 직행 · 대기 중' : '다음 라운드 대기 중'}</b></span></div>
        <p class="note">${season.phase === 'playin' ? '플레이인이 끝나면 1라운드 상대가 정해져요.' : '다른 시리즈가 끝나면 다음 라운드 상대가 정해져요.'}</p>`;
    } else {
      body = `<div class="next-head"><span><b>${season.phase === 'playin' ? '플레이인 진행 중' : '플레이오프 진행 중'}</b></span></div>
        <p class="note">${esc(teamById(me).name)}의 시즌은 끝났어요. 남은 경기를 지켜볼 수 있어요.</p>`;
    }
    let buttons;
    if (season.phase === 'regular') {
      buttons = `<button class="btn primary" type="button" data-sim="next">다음 경기</button>
        <button class="btn" type="button" data-sim="week">1주 진행</button>
        <button class="btn" type="button" data-sim="regular">정규시즌 끝까지</button>${coachMode() ? '<button class="btn" type="button" data-tab="coach">로테이션</button>' : ''}`;
    } else if (alive) {
      buttons = `<button class="btn primary" type="button" data-sim="next">다음 경기</button>
        <button class="btn" type="button" data-sim="round">이번 라운드 끝까지</button>
        <button class="btn" type="button" data-sim="season">시즌 끝까지</button>`;
    } else {
      buttons = `<button class="btn primary" type="button" data-sim="day">하루 진행</button>
        <button class="btn" type="button" data-sim="round">이번 라운드 끝까지</button>
        <button class="btn" type="button" data-sim="season">시즌 끝까지</button>`;
    }
    return `<div class="card next">${body}<div class="actions">${buttons}</div></div>`;
  }

  function champHTML(st) {
    const ct = teamById(season.champion);
    const me = teamById(season.myTeam);
    const r = st.find((x) => x.id === me.id);
    let mine;
    if (season.champion === me.id) mine = `축하해요! ${esc(Season.jo(me.name, '이', '가'))} 우승했어요. 정규시즌 ${r.w}승 ${r.l}패, ${rankWord(me)}${r.pos}위.`;
    else {
      const po = season.playoffs;
      const lostIn = po.series.filter((s) => (s.hi === me.id || s.lo === me.id) && s.winner && s.winner !== me.id)[0];
      const how = lostIn ? `플레이오프 ${Season.roundName(season, lostIn.round)} 탈락` : (Season.seedIn(season, league, me.id) <= 10 ? '플레이인 탈락' : '포스트시즌 진출 실패');
      mine = `${esc(me.name)}: 정규시즌 ${r.w}승 ${r.l}패 (${rankWord(me)}${r.pos}위) · ${how}`;
    }
    return `<div class="card champ">
      <span class="eyebrow">${season.year}-${String((season.year + 1) % 100).padStart(2, '0')} 시즌 우승</span>
      ${patch(ct)}
      <h2>${esc(ct.city)} ${esc(ct.name)}</h2>
      <p>${mine}</p>
      ${ownerFinalHTML()}
      <div class="actions" style="justify-content:center">
        <button class="btn primary" type="button" data-off="start">오프시즌 시작</button>
        <button class="btn" type="button" data-act="replay">같은 리그로 시즌 다시 하기</button>
      </div>
      <p class="note">오프시즌에는 시상, 성장과 노화, 은퇴, 드래프트, 재계약, FA를 거쳐 다음 시즌으로 이어져요. "시즌 다시 하기"는 성장 없이 같은 시즌을 처음부터 다시 치러요.</p>
    </div>`;
  }

  function lastGameHTML() {
    const mine = Season.myGames(season).filter((g) => g.hs != null);
    if (!mine.length) return '';
    const g = mine[mine.length - 1];
    const home = teamById(g.h), away = teamById(g.a);
    const meHome = g.h === season.myTeam;
    const won = meHome ? g.hs > g.as : g.as > g.hs;
    const full = lastMine && lastMine.id === g.id ? lastMine.res : null;
    let hl = '';
    if (full) {
      const evs = full.events.filter((e) => e.hl && e.kind !== 'period' && e.kind !== 'final').slice(-4);
      if (evs.length) hl = `<ol class="plays lastgame-hl">${evs.map((e) => evRow(e, full)).join('')}</ol>`;
    }
    const mvp = full ? full.mvp : (season.boxes[g.id] ? Season.expandBox(season, league, g.id).mvp : null);
    const mvpLine = mvp ? `<p class="note">경기 MVP ${esc(mvp.p.name)} · ${mvp.row.pts}득점 ${mvp.row.reb}리바운드 ${mvp.row.ast}어시스트</p>` : '';
    return `<div class="card">
      <h3>최근 경기 <span>${dayLabel(g.d)}${g.ot ? ` · 연장 ${g.ot}차` : ''}</span></h3>
      <div class="vs">
        <div class="side">${patch(away)}<span><b>${esc(away.name)}</b><small>원정</small></span></div>
        <div class="mid"><span class="sc">${g.as} : ${g.hs}</span>${won ? '승리' : '패배'}</div>
        <div class="side right">${patch(home)}<span><b>${esc(home.name)}</b><small>홈</small></span></div>
      </div>
      ${mvpLine}
      ${hl}
      <div class="actions" style="margin-top:10px"><button class="btn" type="button" data-game="${g.id}">경기 기록 보기${full ? ' · 문자중계' : ''}</button></div>
    </div>`;
  }

  // 2.37: 포스트시즌 최근 경기 (리그 전체, 누르면 경기 기록)
  function seriesLine(s) {
    const lead = s.w[0] === s.w[1] ? null : s.w[0] > s.w[1] ? s.hi : s.lo;
    const hi = Math.max(...s.w), lo = Math.min(...s.w);
    if (s.winner) return `${esc(teamById(s.winner).name)} ${hi}-${lo} 시리즈 승리`;
    if (!lead) return `시리즈 ${hi}-${lo} 동률`;
    return `${esc(teamById(lead).name)} ${hi}-${lo} 리드`;
  }

  function postGamesHTML(pr, skipMine) {
    const me = season.myTeam;
    const items = pr.items.filter((it) => !(skipMine && (it.g.h === me || it.g.a === me)));
    const phase = season.phase === 'playin' || !items.some((it) => it.series) ? '플레이인' : Season.roundName(season, (items.find((it) => it.series) || {}).series.round);
    const row = ({ g, series }) => {
      const home = teamById(g.h), away = teamById(g.a);
      const hw = g.hs > g.as;
      const tag = series ? `${Season.roundName(season, series.round)} ${series.games.indexOf(g) + 1}차전` : esc(g.label);
      const sub = series ? seriesLine(series) : `${esc(teamById(Season.winnerOf(g)).name)} 승리`;
      const tm = (t, sc, win) => `<span class="pg-tm ${win ? 'win' : 'lose'}${t.id === me ? ' me' : ''}">${patch(t, true)}<span class="nm">${esc(t.name)}</span><b class="num">${sc}</b></span>`;
      const has = season.boxes[g.id] || (lastMine && lastMine.id === g.id); // 2.36 이전에 치른 다른 팀 경기는 기록이 없음
      const inner = `<span class="pg-top">${tag}${g.ot ? ` · 연장` : ''}</span>${tm(away, g.as, !hw)}${tm(home, g.hs, hw)}<span class="pg-ser">${sub}</span>`;
      const cls = `pgame${g.h === me || g.a === me ? ' mine' : ''}`;
      return has ? `<button class="${cls}" type="button" data-game="${g.id}">${inner}</button>` : `<div class="${cls} nobox">${inner}</div>`;
    };
    const title = skipMine ? '이날 다른 경기' : '최근 경기';
    const body = items.length ? `<div class="pgames">${items.map(row).join('')}</div>` : '<p class="note">이날 다른 경기는 없었어요.</p>';
    return `<div class="card"><h3>${title} <span>${phase} · ${dayLabel(pr.d)}</span></h3>${body}<p class="note" style="margin-top:8px">경기를 누르면 박스스코어를 볼 수 있어요. 위가 원정, 아래가 홈이에요.</p></div>`;
  }

  function newsHTML() {
    const items = season.news.slice(0, 12).map((n) =>
      `<li class="k-${n.kind}"><span class="dt">${n.pre ? Preseason.dateLabel(season, n.preDay || 0, false).replace('월 ', '/').replace('일', '') : shortDate(n.day)}</span><span>${esc(n.text)}</span></li>`).join('');
    return `<div class="card"><h3>리그 소식</h3>${items ? `<ul class="newslist">${items}</ul>` : '<p class="note">경기가 열리면 소식이 쌓여요.</p>'}</div>`;
  }

  function miniStandingsHTML(st) {
    const rows = st.map((r) => `<tr class="${r.id === season.myTeam ? 'me' : ''}${r.pos === 7 || r.pos === 11 ? ' cut' : ''}">
      <td>${r.pos}</td><td class="tn">${patch(r.team, true)}${esc(r.team.name)}</td><td>${r.w}</td><td>${r.l}</td><td>${r.gb ? fx(r.gb) : '-'}</td></tr>`).join('');
    const myT = teamById(season.myTeam);
    return `<div class="card"><h3>${multiConf() ? `${confName(myT.conf)} 컨퍼런스 순위` : '순위'} <button class="link" type="button" data-tab="standings">전체 보기</button></h3>
      <table class="mini-st"><thead><tr><th>#</th><th class="tn">팀</th><th>승</th><th>패</th><th>승차</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="note" style="margin-top:6px">1~6위 플레이오프 직행 · 7~10위 플레이인</p></div>`;
  }

  /* ---------- 팀 이름 바꾸기: 디비전별로 15팀을 한 번에 펼쳐 놓고 고친다 ---------- */
  const ORIGINAL = Object.fromEntries(L.TEAMS.map((t) => [t.id, t]));
  let renameNote = '';
  const cleanAbbr = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);

  // 리그 번호: 번호마다 팀 전력·선수가 다르게 만들어진다. 직전 번호와는 겹치지 않게.
  function randomSeed(avoid) {
    let s;
    do { s = Math.floor(1000 + Math.random() * 98999); } while (s === avoid);
    return s;
  }

  // 새로 만드는 리그에도 사용자가 정한 팀 이름을 입힌다
  // 2.10: 기본은 실제 선수 리그(2026-27 로스터). 2.17: 새 게임에서 가상 리그 선택은 없앰 (예전 가상 리그 세이브는 그대로 이어서 함)
  const realLeague = () => L.hasRealData();
  function freshLeague(seed) {
    const lg = realLeague() ? L.generateRealLeague(seed) : L.generateLeague(seed);
    if (prefs.teamNames && Object.keys(prefs.teamNames).length) {
      lg.teamNames = JSON.parse(JSON.stringify(prefs.teamNames));
      L.refreshLeague(lg);
    }
    return lg;
  }

  /* 소식·이적 기록 문장에는 팀 이름이 글자로 저장돼 있다.
     이름을 바꾸면 그 문장 속 예전 이름도 새 이름으로 고친다 (조사 이/가·을/를·은/는·과/와도 받침에 맞춤). */
  const PARTICLE = { 이: ['이', '가'], 가: ['이', '가'], 을: ['을', '를'], 를: ['을', '를'], 은: ['은', '는'], 는: ['은', '는'], 과: ['과', '와'], 와: ['과', '와'] };
  const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fullName = (x) => `${x.city} ${x.name}`;
  const nameMap = (teams) => Object.fromEntries(teams.map((t) => [t.id, { city: t.city, name: t.name }]));

  // from → to 로 바꿀 문자열 쌍. 다른 팀이 같은 글자를 쓰고 있으면(누구 얘기인지 모호) 건너뛴다.
  function namePairs(fromById, toById, guardById) {
    const pairs = [];
    const nick = {};
    Object.values(fromById).forEach((x) => { nick[x.name] = (nick[x.name] || 0) + 1; });
    for (const id of Object.keys(toById)) {
      const a = fromById[id], b = toById[id];
      if (!a) continue;
      const others = Object.keys(guardById).filter((k) => k !== id).map((k) => guardById[k]);
      if (fullName(a) !== fullName(b) && !others.some((x) => fullName(x) === fullName(a))) pairs.push([fullName(a), fullName(b)]);
      if (a.name !== b.name && nick[a.name] === 1 && !others.some((x) => x.name === a.name)) pairs.push([a.name, b.name]);
    }
    return pairs;
  }

  function relabelTexts(pairs) {
    const map = new Map(pairs.filter(([a, b]) => a && a !== b));
    if (!map.size || !season) return 0;
    const keys = [...map.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|');
    // 앞뒤가 다른 글자와 붙어 있지 않을 때만 (조사·'전'·'에'·'의'는 허용)
    const re = new RegExp(`(^|[^가-힣A-Za-z0-9])(${keys})(?:([이가을를은는과와])|([전에의]))?(?![가-힣A-Za-z0-9])`, 'g');
    let n = 0;
    const fix = (text) => text.replace(re, (m, pre, old, pt, keep) => {
      n++;
      const neu = map.get(old);
      const tail = pt ? Season.jo(neu, PARTICLE[pt][0], PARTICLE[pt][1]).slice(neu.length) : (keep || '');
      return pre + neu + tail;
    });
    (season.news || []).forEach((x) => { x.text = fix(x.text); });
    (season.moves || []).forEach((x) => { x.text = fix(x.text); });
    return n;
  }

  // 2.13: 예전 가상 팀 이름 → 실제 NBA 팀 이름. 2.12 이전 세이브의 소식·이적 기록 문장을 바꾼다
  const OLD_NAMES_213 = { DEN: ['덴버', '클로드'], MIN: ['미네소타', '다이어울브즈'], OKC: ['오클라호마시티', '럼블즈'], POR: ['포틀랜드', '패스파인더스'], UTA: ['유타', '블루스'], GSS: ['골든스테이트', '세이버스'], LAG: ['LA', '갤리온스'], LAO: ['로스엔젤레스', '오션스'], PHX: ['피닉스', '솔즈'], SAC: ['새크라멘토', '모나크스'], DAL: ['댈러스', '머스탱스'], HOU: ['휴스턴', '엔진스'], MEM: ['멤피스', '브루인스'], NOH: ['뉴올리언스', '헤론스'], SAL: ['샌안토니오', '라소스'], BOS: ['보스턴', '켈틱스'], BKN: ['브루클린', '림스'], NYB: ['뉴욕', '브리지스'], PHI: ['필라델피아', '리버티스'], TOR: ['토론토', '티렉스'], CHI: ['시카고', '옥스'], CLE: ['클리블랜드', '팔라딘스'], DET: ['디트로이트', '실린더스'], IND: ['인디애나', '레이서스'], MIL: ['밀워키', '스태그스'], ATL: ['애틀랜타', '오스프리스'], CHA: ['샬럿', '와스프'], MIA: ['마이애미', '블레이즈'], ORL: ['올랜도', '미스틱'], WAS: ['워싱턴', '메이지스'] };
  function relabel213() {
    if (!season || season.names213) return 0;
    const from = Object.fromEntries(Object.entries(OLD_NAMES_213).map(([id, [city, name]]) => [id, { city, name }]));
    const now = nameMap(league.teams);
    const n = relabelTexts(namePairs(from, now, now));
    season.names213 = true;
    return n;
  }

  // 불러온 게임: 원래 이름으로 남아 있는 문장을 지금 이름으로 맞춘다
  function relabelOriginal() {
    if (!season || !league.teamNames || !Object.keys(league.teamNames).length) return 0;
    const now = nameMap(league.teams);
    return relabelTexts(namePairs(nameMap(L.TEAMS), now, now));
  }

  // 로고 고르기 칸: 사진 올리기 + (올린 사진) + 그림 15개
  function picksHTML(t) {
    const src = photoOf(t.id);
    return `<label class="up"><input type="file" accept="image/*" class="file-vh" data-photo-input="${t.id}" aria-label="사진 올리기"><span>＋</span><small>사진 올리기</small></label>
      <button type="button" class="def" data-pick-logo="${t.id}" aria-label="원래 로고로"><span>${logoSVG(t, t.id)}</span><small>원래 로고</small></button>
      ${okPhoto(src) ? `<button type="button" data-pick-logo="photo" aria-label="올린 사진 로고"><span>${logoHTML(t, 'photo', src)}</span><small>내 사진</small></button>` : ''}
      ${Object.keys(LOGO).map((k) => `<button type="button" data-pick-logo="${k}" title="${LOGO_NAME[k]}" aria-label="${LOGO_NAME[k]} 로고"><span>${logoSVG(t, k)}</span><small>${LOGO_NAME[k]}</small></button>`).join('')}`;
  }

  let photoTarget = null;
  async function onPhotoFile(input) {
    const file = input.files && input.files[0];
    const id = input.dataset.photoInput || photoTarget;
    const row = id && document.querySelector(`#renameDialog [data-rn="${id}"]`);
    if (!file || !row) return;
    const msg = $('rnMsg');
    msg.classList.remove('err');
    msg.textContent = '사진을 불러오는 중이에요…';
    try {
      const url = await fileToLogo(file, teamById(id).color);
      pendingPhotos[id] = url;
      row.dataset.logo = 'photo';
      const box = row.querySelector('.rn-picks');
      box.innerHTML = picksHTML(teamById(id));
      box.hidden = true;
      row.querySelector('[data-rn-logo]').setAttribute('aria-expanded', 'false');
      renameMarks();
    } catch (e) {
      msg.classList.add('err');
      msg.textContent = /\.hei[cf]$/i.test(file.name || '') || /hei[cf]/i.test(file.type || '')
        ? '이 사진 형식(HEIC)은 이 브라우저에서 열 수 없어요. 사진을 JPG로 저장하거나 스크린샷을 찍어서 올려 주세요.'
        : '이 파일은 사진으로 읽을 수 없어요. JPG·PNG 같은 이미지 파일을 골라 주세요.';
    }
  }

  let renameConf = null;
  function openRename() {
    pendingPhotos = {};
    const dlg = $('renameDialog');
    const mine = season ? season.myTeam : prefs.pick;
    const myConf = (teamById(mine) || league.teams[0]).conf;
    if (!renameConf || !league.confs.includes(renameConf)) renameConf = myConf;
    const divs = DIVS().map((d) => {
      const rows = league.teams.filter((t) => t.div === d.id).map((t) => {
        const o = ORIGINAL[t.id];
        const who = `${esc(o.city)} ${esc(o.name)}`;
        return `<div class="rn-row${t.id === mine ? ' mine' : ''}" data-rn="${t.id}" data-logo="${logoKey(t)}">
          <button class="rn-logo" type="button" data-rn-logo="${t.id}" aria-label="${who} 로고 바꾸기" aria-expanded="false">${logoHTML(t, logoKey(t))}</button>
          <input data-f="city" maxlength="12" value="${esc(t.city)}" placeholder="${esc(o.city)}" aria-label="${who} 도시" autocomplete="off">
          <input data-f="name" maxlength="12" value="${esc(t.name)}" placeholder="${esc(o.name)}" aria-label="${who} 팀 이름" autocomplete="off">
          <input data-f="abbr" maxlength="3" value="${esc(t.abbr || t.id)}" placeholder="${o.id}" aria-label="${who} 약칭" autocomplete="off" autocapitalize="characters" spellcheck="false">
          <div class="rn-picks" hidden>${picksHTML(t)}</div>
        </div>`;
      }).join('');
      return `<section class="rn-div" data-conf="${d.conf}" ${multiConf() && d.conf !== renameConf ? 'hidden' : ''}><h3>${d.name}</h3>
        <div class="rn-cols" aria-hidden="true"><span></span><span>도시</span><span>팀 이름</span><span>약칭</span></div>${rows}</section>`;
    }).join('');
    dlg.innerHTML = `<div class="sheet rn-sheet">
      <div class="rn-head">
        <div><h2 id="rnTitle">팀 이름·로고 바꾸기</h2><p class="note">${league.teams.length}개 팀을 한 번에 고치고 저장해요.${multiConf() ? " 위의 탭으로 서부·동부를 바꿔 볼 수 있어요." : ""} 로고를 누르면 다른 그림을 고르거나 내 사진을 올리고, '원래 로고'로 되돌릴 수 있어요. 칸을 비우면 원래 이름으로 돌아가요.${season ? '' : ' 여기서 정한 이름으로 새 리그가 시작돼요.'}</p></div>
        <button class="close" type="button" data-close aria-label="닫기">×</button>
      </div>
      <input type="file" id="rnFile" accept="image/*" hidden>
      ${multiConf() ? `<div class="seg rn-tabs" role="tablist" aria-label="컨퍼런스">${league.confs.map((c) => `<button type="button" role="tab" data-rn-conf="${c}" aria-pressed="${c === renameConf}" aria-selected="${c === renameConf}">${confName(c)} 컨퍼런스</button>`).join('')}</div>` : ''}
      <div class="rn-grid">${divs}</div>
      <div class="rn-foot">
        <p class="rn-msg" id="rnMsg" role="status"></p>
        <div class="actions"><button class="btn" type="button" data-act="rename-orig">이름 원래대로</button><button class="btn" type="button" data-act="logo-orig">로고 원래대로</button><span class="sp"></span>
          <button class="btn" type="button" data-close>취소</button><button class="btn primary" type="button" data-act="rename-save">저장</button></div>
      </div>
    </div>`;
    renameMarks();
    openDialog(dlg);
  }

  // 입력값 읽기: 빈 칸은 원래 이름, 약칭은 영문 대문자·숫자 3자
  function readRename() {
    const names = {}, errors = [];
    const all = [];
    document.querySelectorAll('#renameDialog [data-rn]').forEach((row) => {
      const id = row.dataset.rn, o = ORIGINAL[id];
      const val = (f) => row.querySelector(`[data-f="${f}"]`).value.trim();
      const city = val('city') || o.city, name = val('name') || o.name, abbr = cleanAbbr(val('abbr')) || o.id;
      const logo = row.dataset.logo === 'photo' && okPhoto(photoOf(id)) ? 'photo' : LOGO[row.dataset.logo] ? row.dataset.logo : id;
      all.push({ id, city, name, abbr, logo });
      if (city !== o.city || name !== o.name || abbr !== o.id || logo !== id) names[id] = logo !== id ? { city, name, abbr, logo } : { city, name, abbr };
    });
    const dup = (key, label) => {
      const seen = {};
      all.forEach((x) => { const k = key(x); (seen[k] = seen[k] || []).push(x); });
      Object.entries(seen).filter(([, v]) => v.length > 1).forEach(([k, v]) => errors.push(`${v.map((x) => ORIGINAL[x.id].city).join('·')}: 같은 ${label}(${k})을 쓰고 있어요.`));
    };
    dup((x) => x.abbr, '약칭');
    dup((x) => `${x.city} ${x.name}`, '팀 이름');
    return { names, errors, all };
  }

  // 바뀐 칸 표시 + 약칭 미리보기 + 안내 문구
  function renameMarks() {
    const { names, errors, all } = readRename();
    all.forEach((x) => {
      const row = document.querySelector(`#renameDialog [data-rn="${x.id}"]`);
      const o = ORIGINAL[x.id];
      const lb = row.querySelector('.rn-logo');
      const k = x.logo === 'photo' ? `photo:${(photoOf(x.id) || '').length}` : x.logo;
      if (lb.dataset.k !== k) { lb.innerHTML = logoHTML(teamById(x.id), x.logo, photoOf(x.id)); lb.dataset.k = k; }
      lb.classList.toggle('changed', x.logo !== x.id);
      row.querySelectorAll('[data-pick-logo]').forEach((bt) => bt.setAttribute('aria-pressed', String(bt.dataset.pickLogo === x.logo)));
      row.querySelector('[data-f="city"]').classList.toggle('changed', x.city !== o.city);
      row.querySelector('[data-f="name"]').classList.toggle('changed', x.name !== o.name);
      row.querySelector('[data-f="abbr"]').classList.toggle('changed', x.abbr !== o.id);
    });
    const now = league.teamNames || {};
    const newPhoto = (id) => names[id] && names[id].logo === 'photo' && pendingPhotos[id] !== undefined && pendingPhotos[id] !== teamPhotos[id];
    const pending = league.teams.filter((t) => JSON.stringify(names[t.id] || null) !== JSON.stringify(now[t.id] || null) || newPhoto(t.id)).length;
    const msg = $('rnMsg');
    msg.classList.toggle('err', errors.length > 0);
    msg.textContent = errors.length ? errors.join(' ')
      : pending ? `고친 팀 ${pending}개 · 저장을 눌러야 적용돼요.`
      : `원래 이름과 다른 팀 ${Object.keys(names).length}개`;
  }

  function saveRename() {
    const { names, errors } = readRename();
    if (errors.length) { renameMarks(); return; }
    // 고른 사진만 보관 (용량: 계정 저장 한도 안에서)
    const used = Object.keys(names).filter((id) => names[id].logo === 'photo');
    const nextPhotos = Object.assign({}, teamPhotos);
    used.forEach((id) => { if (pendingPhotos[id] !== undefined) nextPhotos[id] = pendingPhotos[id]; });
    const photosChanged = JSON.stringify(nextPhotos) !== JSON.stringify(teamPhotos);
    if (JSON.stringify(nextPhotos).length > 230000) {
      const msg = $('rnMsg'); msg.classList.add('err');
      msg.textContent = '사진 로고가 너무 많아 저장할 수 없어요. 몇 팀은 그림 로고로 바꿔 주세요.';
      return;
    }
    if (photosChanged) { teamPhotos = nextPhotos; savePhotos(); }
    pendingPhotos = {};
    const before = JSON.stringify(league.teamNames || {});
    const oldNames = nameMap(league.teams);
    league.teamNames = names;
    prefs.teamNames = JSON.parse(JSON.stringify(names));
    savePrefs();
    L.refreshLeague(league);
    relabelTexts(namePairs(oldNames, nameMap(league.teams), oldNames));
    closeDialog($('renameDialog'));
    renameNote = before === JSON.stringify(names) && !photosChanged ? '' : '팀 이름·로고를 저장했어요. 리그 소식과 이적 기록도 새 이름으로 바뀌었어요.';
    renderAll();
    if (season) saveGame();
  }

  /* =========================================================
     설정 (우측 상단 톱니바퀴)
     ========================================================= */
  /* =========================================================
     감독 모드: 선발·출전 시간·전술을 직접 정한다 (단장만 모드면 AI 감독)
     ========================================================= */
  const myCoach = () => (season && league.teamState[season.myTeam] ? league.teamState[season.myTeam].coach : null);
  const coachMode = () => !!(myCoach() && myCoach().enabled);
  function ensureCoach() {
    const ts = league.teamState[season.myTeam];
    if (!ts.coach) { ts.coach = { enabled: false, starters: [], minutes: {}, tactics: {} }; L.refreshLeague(league); }
    return ts.coach;
  }
  function modePickHTML(on, where) {
    return `<div class="mode-pick"><span class="eyebrow" style="${where === 'set' ? 'display:none' : ''}">플레이 방식</span>
      <div class="seg" role="group" aria-label="플레이 방식">
        <button type="button" data-coachmode="${where}:off" aria-pressed="${!on}">단장만</button>
        <button type="button" data-coachmode="${where}:on" aria-pressed="${on}">단장 + 감독</button></div>
      ${where === 'pick' ? '' : `<p>${on ? '선발 5명, 선수별 출전 시간, 경기 전술(템포·공격·수비)을 내가 정해요. 메뉴에 \'감독\'이 생겨요.' : '선수 영입·트레이드·재정만 맡고, 경기 운영은 AI 감독이 해요.'}</p>`}</div>`; // 2.16: 구단 선택 화면에서는 설명 없음
  }
  const TAC = {
    pace: { label: '템포', opts: [['slow', '느리게'], ['normal', '보통'], ['fast', '빠르게']], help: { slow: '공격 횟수가 줄어요. 전력이 약할 때 이변을 노리기 좋아요.', normal: '리그 평균 속도예요.', fast: '공격 횟수가 늘고 점수가 많이 나요. 체력이 조금 더 빠져요.' } },
    focus: { label: '공격 중심', opts: [['inside', '골밑'], ['balanced', '균형'], ['outside', '3점']], help: { inside: '돌파·골밑 마무리를 더 많이 노려요.', balanced: '선수 능력에 맞게 고르게 던져요.', outside: '3점슛을 훨씬 많이 던져요. 슈터가 많을 때 좋아요.' } },
    defense: { label: '수비', opts: [['soft', '체력 아끼기'], ['normal', '보통'], ['press', '압박']], help: { soft: '파울과 체력 소모가 줄지만 상대가 편하게 공격해요.', normal: '기본 수비예요.', press: '턴오버를 더 끌어내지만 파울이 늘고 체력이 많이 빠져요.' } },
  };
  /* ---------- 코칭스태프 (버전 38): 감독·육성 코치 영입과 경질 ---------- */
  const J = (w, a, b) => Season.jo(w, a, b);
  let staffAsk = null; // 확인 중인 행동 { kind: 'fire'|'hire'|'release', role, id }
  let staffNote = '';
  const staffRole = (role) => (role === 'hc' ? (coachMode() ? '수석 코치' : '감독') : '육성 코치');
  const staffStyle = (x) => (x.role === 'hc' ? L.COACH_STYLES : L.DEV_STYLES)[x.style] || { name: '균형', text: '' };
  // 2.30: 감독·코치는 별점 대신 능력치 OVR (리그 평균 65)
  const staffTier = (v) => (v <= 57 ? 'lo' : v <= 64 ? 'mid' : v <= 72 ? 'good' : 'top');
  const staffOvr = (x) => `<span class="ovr t-${staffTier(x.ovr || 65)}" role="img" aria-label="능력 오버롤 ${x.ovr}"><b>${x.ovr}</b></span>`;
  const staffKeys = (x) => (x.role === 'hc' ? L.HC_KEYS : L.DC_KEYS);
  const staffAttrs = (x) => `<div class="sf-attrs">${staffKeys(x).map(([k, nm]) => { const v = (x.rt || {})[k] || 0; return `<div><span>${nm}</span><i class="bar"><i class="t-${staffTier(v)}" style="width:${Math.max(4, Math.min(100, (v - 25) / 74 * 100))}%"></i></i><b class="t-${staffTier(v)}">${v}</b></div>`; }).join('')}</div>`;
  const staffShort = (x) => staffKeys(x).map(([k, nm]) => `${nm.slice(0, 2)} ${(x.rt || {})[k]}`).join(' · ');
  const realCareerText = (x) => (x.realCareer && x.realCareer.g ? `실제 NBA 통산 ${x.realCareer.seasons}시즌 ${x.realCareer.w}승 ${x.realCareer.l}패${x.realCareer.pw ? ` · 플레이오프 ${x.realCareer.pw}승 ${x.realCareer.pl}패` : ''}` : '');
  const wl = (r) => `${r.w}승 ${r.l}패`;
  function staffPersonHTML(x) {
    const me = season.myTeam;
    const st = staffStyle(x);
    const rec = Offseason.staffRecord(season, x, me);
    const cost = Finance.buyoutOf(season, x);
    const asking = staffAsk && staffAsk.role === x.role && (staffAsk.kind === 'fire' || staffAsk.kind === 'release');
    const tempoOff = x.role === 'hc' && x.style === 'tempo' && coachMode() ? ' (지금은 내가 감독이라 효과 없음)' : '';
    const badge = x.interim ? '<span class="tag warn">임시</span>' : x.expiring ? '<span class="tag warn">계약 만료</span>' : '';
    let actions;
    if (asking && staffAsk.kind === 'fire') {
      actions = `<div class="confirm"><span>${esc(x.name)} ${J(staffRole(x.role), '을', '를')} 경질할까요? ${cost > 0 ? `위약금 <b>${money(cost)}</b>(남은 계약의 70%)를 ${season.off || season.phase === 'done' ? '다음 시즌 장부에' : '이번 시즌 장부에'} 한 번에 내요.` : '남은 계약이 없어 위약금은 없어요.'} 빈자리는 새 사람을 뽑을 때까지 임시 ${J(staffRole(x.role), '이', '가')} 맡아요.</span>
        <div class="actions"><button class="btn danger" type="button" data-staff-do="fire:${x.role}">경질</button><button class="btn" type="button" data-staff-cancel>취소</button></div></div>`;
    } else if (x.expiring) {
      actions = `<p class="note">계약이 끝났어요. 다음 시즌 시작 전까지 재계약하지 않으면 떠나요. 요구 조건: <b>${x.ask.years}년 · 연 ${money(x.ask.salary)}</b></p>
        <div class="actions"><button class="btn primary" type="button" data-staff-do="resign:${x.role}">재계약</button><button class="btn" type="button" data-staff-do="release:${x.role}">떠나보내기</button></div>`;
    } else {
      actions = `<div class="actions"><button class="btn" type="button" data-staff-ask="fire:${x.role}">${x.interim ? '다른 사람 뽑기는 아래 후보에서' : '경질'}</button></div>`;
      if (x.interim) actions = '<p class="note">임시로 맡고 있어요. 아래 후보 명단에서 정식으로 영입하세요. 임시는 바꿀 때 위약금이 없어요.</p>';
    }
    return `<div class="card staffer">
      <h3>${staffRole(x.role)} ${badge}</h3>
      <div class="sf-top"><div><b class="sf-name">${esc(x.name)}</b><span class="sf-age">${x.age}세 · 지도자 경력 ${x.exp}년</span></div>${staffOvr(x)}</div>
      ${staffAttrs(x)}
      <p class="sf-style"><span class="tag">${st.name}</span> ${st.text}${tempoOff}</p>
      ${realCareerText(x) ? `<p class="note">${realCareerText(x)}</p>` : ''}
      <dl class="kpis sf-kpi">
        <div><dt>연봉</dt><dd>${money(x.salary)}</dd></div>
        <div><dt>남은 계약</dt><dd>${x.expiring ? '만료' : `${x.years}년`}<small>${x.expiring ? '' : '이번 시즌 포함'}</small></dd></div>
        <div><dt>이번 시즌</dt><dd>${wl(rec)}</dd></div>
        <div><dt>우리 팀에서</dt><dd>${x.tenure.seasons}시즌<small>${wl(x.tenure)}</small></dd></div>
      </dl>
      <p class="note">통산 (이 리그) ${x.career.seasons}시즌 ${wl(x.career)}${x.career.titles ? ` · 우승 ${x.career.titles}회` : ''}</p>
      ${actions}
    </div>`;
  }
  function staffPoolHTML() {
    const role = prefs.staffRole === 'dc' ? 'dc' : 'hc';
    const ts = league.teamState[season.myTeam];
    const cur = ts[role];
    const list = (league.coachPool || []).filter((x) => x.role === role).sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
    const rows = list.map((x) => {
      const st = staffStyle(x);
      const asking = staffAsk && staffAsk.kind === 'hire' && staffAsk.id === x.id;
      const cost = cur && !cur.interim ? Finance.buyoutOf(season, cur) : 0;
      const confirm = asking ? `<div class="confirm"><span><b>${esc(J(x.name, '을', '를'))}</b> ${x.ask.years}년 · 연 ${money(x.ask.salary)}에 영입할까요?${cur && !cur.interim ? ` 지금 ${staffRole(role)} ${esc(J(cur.name, '은', '는'))} 경질되고${cost > 0 ? ` 위약금 ${money(cost)}를 내요` : ''}.` : ''}</span>
          <div class="actions"><button class="btn primary" type="button" data-staff-do="hire:${x.id}">영입 확정</button><button class="btn" type="button" data-staff-cancel>취소</button></div></div>` : '';
      return `<li class="sf-cand${asking ? ' on' : ''}">
        <div class="sf-c-main"><div><b>${esc(x.name)}</b> <span class="sf-age">${x.age}세 · 경력 ${x.exp}년</span></div>${staffOvr(x)}
          <p class="sf-nums">${staffShort(x)}</p>
          <p class="sf-style"><span class="tag">${st.name}</span> ${st.text}</p></div>
        <div class="sf-c-side"><span class="sf-ask">${x.ask.years}년 · 연 ${money(x.ask.salary)}</span>${asking ? '' : `<button class="btn" type="button" data-staff-ask="hire:${x.id}">영입</button>`}</div>
        ${confirm}</li>`;
    }).join('');
    return `<div class="card"><h3>영입 후보 <span>${list.length}명 · 오프시즌마다 명단이 바뀌어요</span></h3>
      <div class="seg pills" role="group" aria-label="후보 종류"><button type="button" data-staff-role="hc" aria-pressed="${role === 'hc'}">${staffRole('hc')} 후보</button><button type="button" data-staff-role="dc" aria-pressed="${role === 'dc'}">육성 코치 후보</button></div>
      <ul class="sf-list">${rows || '<li class="note">지금은 후보가 없어요.</li>'}</ul></div>`;
  }
  function staffLeagueHTML() {
    const ovrOfT = (id) => ((league.teamState[id] || {}).hc || {}).ovr || 0;
    const rows = league.teams.slice().sort((a, b) => ovrOfT(b.id) - ovrOfT(a.id)).map((t) => {
      const x = league.teamState[t.id].hc;
      if (!x) return '';
      const rec = Offseason.staffRecord(season, x, t.id);
      return `<tr class="${t.id === season.myTeam ? 'me' : ''}"><td>${patch(t, true)} ${esc(t.name)}</td><td>${esc(x.name)}${x.interim ? ' <small>(임시)</small>' : ''}</td><td>${staffOvr(x)}</td><td class="sf-nums">${(x.rt || {}).off} / ${(x.rt || {}).def} / ${(x.rt || {}).game}</td><td>${staffStyle(x).name}</td><td>${x.years}년</td><td>${rec.w}-${rec.l}</td></tr>`;
    }).join('');
    return `<div class="card"><h3>리그 감독 <span>능력 순</span></h3><div class="tablewrap"><table class="sf-table"><thead><tr><th>팀</th><th>감독</th><th>OVR</th><th>공격/수비/운영</th><th>스타일</th><th>계약</th><th>이번 시즌</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
  /* ---------- 코칭스태프 알림 (1.42): 계약 만료 · 임시 ---------- */
  function staffAlerts() {
    if (!season || !league) return [];
    const ts = league.teamState[season.myTeam] || {};
    return ['hc', 'dc'].map((role) => ({ role, x: ts[role] })).filter((a) => a.x && (a.x.expiring || a.x.interim))
      .map((a) => Object.assign(a, { kind: a.x.expiring ? 'expiring' : 'interim' }));
  }
  let staffDlgMode = null; // null | 'notice' | 'before-season'
  function openStaffAlert(mode) {
    if (!staffAlerts().length) return false;
    staffDlgMode = mode || 'notice';
    renderStaffAlert();
    openDialog($('staffDialog'));
    return true;
  }
  function renderStaffAlert() {
    const dlg = $('staffDialog');
    const list = staffAlerts();
    if (!list.length && staffDlgMode !== 'before-season') { closeDialog(dlg); return; }
    const exp = list.filter((a) => a.kind === 'expiring');
    const rows = list.map(({ role, x, kind }) => {
      const st = staffStyle(x);
      const body = kind === 'expiring'
        ? `<p class="note">계약이 끝났어요. <b>다음 시즌 시작 전까지 재계약하지 않으면 떠나요.</b> 요구 조건: <b>${x.ask.years}년 · 연 ${money(x.ask.salary)}</b></p>
           <div class="actions"><button class="btn primary" type="button" data-staff-do="resign:${role}">재계약</button><button class="btn" type="button" data-staff-do="release:${role}">떠나보내기</button></div>`
        : `<p class="note">지금은 임시 ${J(staffRole(role), '이', '가')} 맡고 있어요. 영입 후보에서 정식으로 뽑을 수 있어요 (임시는 바꿀 때 위약금 없음).</p>
           <div class="actions"><button class="btn primary" type="button" data-staff-pool="${role}">${staffRole(role)} 후보 보기</button></div>`;
      return `<div class="sa-item"><div class="sa-top"><span class="tag warn">${kind === 'expiring' ? '계약 만료' : '임시'}</span><b>${staffRole(role)} ${esc(x.name)}</b>${staffOvr(x)}</div>
        <p class="sf-style"><span class="tag">${st.name}</span> ${x.age}세 · 우리 팀에서 ${x.tenure.seasons}시즌 ${x.tenure.w}승 ${x.tenure.l}패</p>${body}</div>`;
    }).join('');
    const title = exp.length ? '코칭스태프 계약 만료' : '코칭스태프 알림';
    const lead = staffDlgMode === 'before-season'
      ? (exp.length ? '재계약하지 않은 사람이 있어요. 이대로 새 시즌을 시작하면 떠나고 임시가 맡아요.' : '임시 감독·코치로 새 시즌을 시작해요.')
      : (exp.length ? '계약이 끝난 감독·코치가 있어요. 재계약하거나 떠나보낼 수 있어요.' : '정식 감독·코치가 없는 자리가 있어요.');
    const foot = staffDlgMode === 'before-season'
      ? `<button class="btn" type="button" data-staff-go>그대로 새 시즌 시작</button><button class="btn" type="button" data-close>돌아가기</button>`
      : `<button class="btn" type="button" data-close>나중에</button><button class="btn" type="button" data-staff-pool="">코칭스태프 탭으로</button>`;
    dlg.innerHTML = `<div class="sheet">
      <div class="sheet-head"><div style="min-width:0"><h2 id="saTitle">${title}</h2><p>${lead}</p></div><button class="close" type="button" data-close aria-label="닫기">×</button></div>
      ${rows || '<p class="note">모든 자리가 정식 감독·코치로 채워졌어요.</p>'}
      <div class="pactions">${foot}</div></div>`;
  }
  function staffAlertCard() {
    const list = staffAlerts();
    if (!list.length) return '';
    const exp = list.filter((a) => a.kind === 'expiring');
    const names = list.map((a) => `${staffRole(a.role)} ${esc(a.x.name)}${a.kind === 'expiring' ? ' (계약 만료)' : ' (임시)'}`).join(', ');
    return `<div class="card sa-card"><h3>코칭스태프 알림 <span>${list.length}건</span></h3>
      <p class="note">${names}. ${exp.length ? '다음 시즌 시작 전까지 재계약하지 않으면 떠나요.' : '영입 후보에서 정식으로 뽑을 수 있어요.'}</p>
      <div class="actions"><button class="btn primary" type="button" data-staff-alert>${exp.length ? '재계약하기' : '살펴보기'}</button><button class="btn" type="button" data-tab="staff">코칭스태프</button></div></div>`;
  }

  function renderStaff() {
    const el = $('view-staff');
    if (!season) { el.innerHTML = '<div class="empty">구단을 고르고 시작하면 코칭스태프를 꾸릴 수 있어요.</div>'; return; }
    const ts = league.teamState[season.myTeam];
    const total = (ts.hc ? ts.hc.salary : 0) + (ts.dc ? ts.dc.salary : 0);
    const f = season.fin && season.fin.teams[season.myTeam];
    const buy = (f && f.exp.buyout) || 0;
    const note = staffNote ? `<p class="note" role="status">${staffNote}</p>` : '';
    staffNote = '';
    el.innerHTML = `<div class="staffv">
      <div class="card"><h3>코칭스태프 <span>연봉 합계 ${money(total)} / 시즌${buy ? ` · 이번 시즌 위약금 ${money(buy)}` : ''}</span></h3>
        <p class="note">${coachMode() ? '경기 운영은 내가 직접 하고, 수석 코치는 작전을 코트에서 얼마나 잘 해내는지를 정해요.' : '감독 능력치는 실제 NBA 기록으로 계산했어요(리그 평균 65). 공격·수비 전술은 슛 성공률, 경기 운영은 접전, 리더십은 이적생 적응, 육성은 젊은 선수 성장에 영향을 줘요.'} 육성 코치는 유망주 성장·베테랑 노화·경기 중 체력에 영향을 줘요. 연봉은 정규시즌 동안 나눠서 나가요.</p>${note}</div>
      <div class="fin-grid">${ts.hc ? staffPersonHTML(ts.hc) : ''}${ts.dc ? staffPersonHTML(ts.dc) : ''}</div>
      ${staffPoolHTML()}
      ${staffLeagueHTML()}
    </div>`;
  }

  // 로테이션 순서: 저장된 순서(지금 로스터만) + 새로 온 선수. 없으면 지금 계획(선발 → 출전 시간 순)
  let rotSel = null;
  const ROT_AUTO = [34, 34, 32, 32, 30, 24, 20, 16, 10, 8];
  function rotOrder(c, me) {
    me = Object.assign({}, me, { players: me.active || me.players }); // G리그로 보낸 선수 빼고, 콜업한 투웨이 포함
    const has = new Set(me.players.map((p) => p.id));
    let ids = (c.order || []).filter((id) => has.has(id));
    if (!ids.length) ids = Sim.planRotation(me).plan.map((x) => x.p.id);
    for (const p of me.players) if (!ids.includes(p.id)) ids.push(p.id);
    return ids;
  }
  function rotMin(c, ai, id) {
    if (c.minutes && c.minutes[id] != null) return +c.minutes[id];
    const x = ai.byId.get(id);
    return x ? Math.round(x.min / 2) * 2 : 0;
  }
  // 순서와 시간을 함께 저장 (지금 보이는 시간을 모두 고정)
  function rotSave(c, me, ids, mins) {
    c.order = ids.slice();
    c.starters = ids.slice(0, 5);
    c.minutes = Object.fromEntries(ids.map((id, i) => [id, mins[i]]));
  }
  function rotEdit(fn) {
    const c = ensureCoach(), me = teamById(season.myTeam), ai = Sim.aiRotation(me);
    const ids = rotOrder(c, me);
    const mins = ids.map((id) => rotMin(c, ai, id));
    fn(ids, mins);
    rotSave(c, me, ids, mins);
    L.refreshLeague(league);
    coachChanged();
  }

  function renderCoach() {
    const el = $('view-coach');
    $('tab-coach').hidden = !coachMode();
    renderSubnav();
    if (!season) { el.innerHTML = ''; return; }
    if (!coachMode()) { el.innerHTML = `<div class="card"><h3>감독</h3><p class="note">지금은 '단장만' 모드라 AI 감독이 경기를 운영해요.</p>${modePickHTML(false, 'set')}</div>`; return; }
    const c = myCoach();
    const t = c.tactics || {};
    const me = teamById(season.myTeam);
    const tacHTML = Object.entries(TAC).map(([k, d]) => {
      const cur = t[k] || (k === 'focus' ? 'balanced' : 'normal');
      return `<div class="tac-row"><span class="k">${d.label}</span><div class="seg" role="group" aria-label="${d.label}">${d.opts.map(([v, lb]) => `<button type="button" data-tac="${k}:${v}" aria-pressed="${cur === v}">${lb}</button>`).join('')}</div><p>${d.help[cur]}</p></div>`;
    }).join('');
    const rot = Sim.planRotation(me);
    const ai = Sim.aiRotation(me);
    const order = rotOrder(c, me);
    const minOf = (id) => rotMin(c, ai, id);
    const total = order.reduce((sum, id) => sum + minOf(id), 0);
    const sel = rotSel && order.includes(rotSel) ? rotSel : null;
    const group = (title, sub, from, to) => {
      const ids = order.slice(from, to);
      if (!ids.length) return '';
      return `<div class="rot-group"><div class="rot-gh"><b>${title}</b><small>${sub}</small></div>${ids.map((id, k) => {
        const i = from + k, p = playerById(id), x = rot.byId.get(id);
        const m = minOf(id);
        return `<div class="rot-row${sel === id ? ' sel' : ''}${m === 0 ? ' dnp' : ''}">
          <button type="button" class="rot-pick" data-rot-sel="${id}" aria-pressed="${sel === id}" aria-label="${esc(p.name)} ${sel && sel !== id ? '와 자리 바꾸기' : '선택'}">
            <span class="rot-no">${i + 1}</span><span class="nm"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · 실제 약 ${x ? Math.round(x.min) : 0}분</small></span>${caStars(p)}</button>
          <div class="rot-ctl">
            <button type="button" class="step" data-rot-min="${id}:-2" aria-label="${esc(p.name)} 2분 줄이기" ${m <= 0 ? 'disabled' : ''}>−</button><span class="rot-m">${m}분</span><button type="button" class="step" data-rot-min="${id}:2" aria-label="${esc(p.name)} 2분 늘리기" ${m >= 44 ? 'disabled' : ''}>+</button>
            <button type="button" class="step" data-rot-move="${id}:-1" aria-label="${esc(p.name)} 위로" ${i === 0 ? 'disabled' : ''}>▲</button><button type="button" class="step" data-rot-move="${id}:1" aria-label="${esc(p.name)} 아래로" ${i === order.length - 1 ? 'disabled' : ''}>▼</button>
          </div></div>`;
      }).join('')}</div>`;
    };
    const ok = total === 240;
    el.innerHTML = `<div class="coach">
      <div class="card"><h3>경기 전술</h3>${tacHTML}</div>
      <div class="card"><h3>로테이션 <span class="${ok ? '' : 'warn-t'}">출전 시간 합 ${total}분 / 240분</span></h3>
        <p class="note" style="margin-bottom:8px">위에서 5명이 선발, 6~10번째가 벤치에서 순서대로 들어가요. 선수 이름을 누르고 다른 선수를 누르면 두 자리가 바뀌어요(출전 시간도 자리와 함께). ▲▼로 한 칸씩 옮길 수도 있어요. 0분이면 출전하지 않아요.</p>
        ${sel ? `<p class="note" role="status" style="color:var(--accent);margin-bottom:8px">${esc(playerById(sel).name)} 선택됨 · 자리를 바꿀 선수를 누르세요 (같은 선수를 다시 누르면 취소)</p>` : ''}
        ${coachNote ? `<p class="note" role="status" style="color:var(--accent);margin-bottom:8px">${esc(coachNote)}</p>` : ''}
        ${group('선발', '5명', 0, 5)}${group('벤치 로테이션', '6~10번째', 5, 10)}${group('대기', '시간을 주지 않으면 출전하지 않아요', 10, order.length)}
        ${ok ? '' : `<p class="note" style="margin-top:8px">합이 240분이 아니면 경기에서는 비율대로 줄이거나 늘려서 적용해요.</p>`}
        <div class="actions" style="margin-top:12px"><button class="btn primary" type="button" data-rot-auto>순서대로 시간 자동 배분</button>${ok ? '' : '<button class="btn" type="button" data-rot-fit>240분에 맞추기</button>'}<button class="btn" type="button" data-coach-reset>AI 추천대로 되돌리기</button></div></div>
    </div>`;
    coachNote = '';
  }
  let coachNote = '';
  function coachChanged() { renderCoach(); renderRosterView(); renderHome(); saveGame(); }

  function renderSettings() {
    const el = $('view-settings');
    const teams = league ? league.teams.length : 0;
    const note = renameNote ? `<p class="note" role="status" style="margin-top:8px">${renameNote}</p>` : '';
    renameNote = '';
    const saveText = !season ? '구단을 고르고 시작하면 게임이 자동으로 저장돼요.'
      : saveState.where === 'cloud' ? '게임은 내 계정에 자동 저장돼요. 다른 기기에서 이 페이지를 열어도 이어서 할 수 있어요.'
        : '게임은 자동으로 저장돼요. 지금은 이 브라우저에만 저장되고 있어요.';
    el.innerHTML = `<div class="settings">
      <h2 class="set-title">설정</h2>
      ${season ? manageHTML() : '<div class="card"><h3>게임</h3><p class="note">단장실에서 구단을 고르면 여기서 새 게임을 시작할 수 있어요.</p></div>'}
      ${themeHTML()}
      ${season ? `<div class="card"><h3>플레이 방식 <span>${coachMode() ? '단장 + 감독' : '단장만'}</span></h3>${modePickHTML(coachMode(), 'set')}</div>` : ''}
      <div class="card"><h3>저장 위치 <span>${prefs.mode === 'account' ? 'Claude 계정' : '이 브라우저'}</span></h3>
        <p class="note">${prefs.mode === 'account' ? 'claude.ai에서 로그인한 상태로 열어서 게임이 내 Claude 계정에 자동 저장돼요.' : '이 브라우저에만 자동 저장돼요 (내려받은 HTML 파일로 열었거나 Claude 계정에 연결되지 않은 경우). 브라우저 기록을 지우면 사라지니, 저장 파일을 내려받아 두세요.'} ${saveText}</p>
        <div class="actions" style="margin-top:10px"><button class="btn" type="button" data-act="gate">시작 화면으로</button></div></div>
      <div class="card"><h3>게임 정보 <span>${APP_VERSION}</span></h3>
        <p class="note">샐러리캡·사치세·에이프런 금액은 NBA가 발표한 2026-27 시즌 수치예요. 선수 연봉 시세와 최소 연봉은 게임용 근사치예요.</p>
        <p class="note" style="margin-top:6px">${league && league.real ? '팀과 선수는 2026-27 실제 NBA 로스터예요. 능력치는 2025-26 기록으로 계산한 게임용 추정치예요.' : '가상 리그예요. 선수와 팀 전력은 새 게임마다 새로 정해져요.'} 경기 엔진은 실제 2025-26 리그 기록에 맞춰 보정했고, 홈 이점은 현실보다 약 2점 강하게 설정했어요.</p></div>
      <div class="card"><h3>저장 파일</h3>
        <p class="note">진행 중인 게임을 파일로 내려받아 두었다가 다른 기기나 브라우저에서 불러와 이어서 할 수 있어요. 불러오면 지금 게임은 그 파일로 바뀌어요.</p>
        <div class="savefile">${season ? '<button class="btn" type="button" data-act="export">저장 파일 내려받기</button>' : ''}
          <label class="btn"><input type="file" accept=".json,application/json" class="file-vh" id="importFile" aria-label="저장 파일 불러오기">저장 파일 불러오기</label></div>
        ${fileNote ? `<p class="note" role="status" style="margin-top:8px">${esc(fileNote)}</p>` : ''}</div>
    </div>`;
    fileNote = '';
  }

  function manageHTML() {
    const box = confirmReset
      ? `<div class="confirm"><span>지금까지의 시즌 기록이 모두 지워지고, 팀 전력과 선수가 새로 정해진 리그에서 다시 시작해요. 정말 새로 시작할까요?</span>
          <div class="actions"><button class="btn danger" type="button" data-act="reset-yes">기록 지우고 새로 시작</button><button class="btn" type="button" data-act="reset-no">취소</button></div></div>`
      : `<p class="note">${multiConf() ? '30팀 리그' : '서부 15팀 리그 (예전 저장)'} · ${seasonTag(season.year)} 시즌. 새 게임은 구단 선택 화면에서 2026-27 NBA로 시작해요.</p>
        <div class="actions" style="margin-top:10px"><button class="btn" type="button" data-act="reset">새 게임 시작</button></div>`;
    return `<div class="card"><h3>게임 관리 <span>리그 번호 ${season.seed}</span></h3>${box}</div>`;
  }

  /* =========================================================
     일정
     ========================================================= */
  function renderSchedule() {
    const el = $('view-schedule');
    if (!season) { el.innerHTML = '<div class="empty">구단을 선택하면 82경기 일정이 만들어져요.</div>'; return; }
    const seg = `<div class="seg pills" role="group" aria-label="보기">
      <button type="button" data-sched="mine" aria-pressed="${prefs.schedMode === 'mine'}">내 경기</button>
      <button type="button" data-sched="day" aria-pressed="${prefs.schedMode === 'day'}">날짜별</button></div>`;
    if (prefs.schedMode === 'day') { el.innerHTML = `<div class="toolbar">${seg}${dayNavHTML()}</div>${dayGamesHTML()}`; return; }

    const me = season.myTeam;
    const games = Season.myGames(season);
    const next = games.find((g) => g.hs == null);
    let curMonth = null;
    const rows = [];
    let wins = 0, losses = 0;
    for (const g of games) {
      const label = g.id.startsWith('R') ? `${Season.monthOf(season, g.d)}월` : g.id.startsWith('PI') ? '플레이인' : `플레이오프 ${Season.roundName(season, +g.id[1])}`;
      if (label !== curMonth) { rows.push(`<div class="month">${label}</div>`); curMonth = label; }
      const atHome = g.h === me;
      const opp = teamById(atHome ? g.a : g.h);
      const oppHTML = `<span class="opp"><span class="at">${atHome ? 'vs' : '@'}</span>${patch(opp, true)}<span class="nm">${esc(opp.name)}</span></span>`;
      if (g.hs != null) {
        const myS = atHome ? g.hs : g.as, opS = atHome ? g.as : g.hs;
        const won = myS > opS;
        if (g.id.startsWith('R')) { if (won) wins++; else losses++; }
        const recTxt = g.id.startsWith('R') ? `<small>${wins}-${losses}</small>` : '';
        rows.push(`<button class="grow" type="button" data-game="${g.id}"><span class="dt">${dayLabel(g.d)}</span>${oppHTML}
          <span class="res"><span class="wl ${won ? 'w' : 'l'}">${won ? '승' : '패'}</span>${myS}-${opS}${g.ot ? ' OT' : ''} ${recTxt}</span></button>`);
      } else {
        rows.push(`<div class="grow${g === next ? ' next-up' : ''}"><span class="dt">${dayLabel(g.d)}</span>${oppHTML}<span class="res up">${g === next ? '다음 경기' : '예정'}</span></div>`);
      }
    }
    el.innerHTML = `<div class="toolbar">${seg}<span class="note">경기를 누르면 박스스코어가 열려요</span></div><div class="glist">${rows.join('')}</div>`;
  }

  function maxDay() {
    const all = Season.allGames(season);
    return Math.max(...all.map((g) => g.d));
  }

  function dayNavHTML() {
    if (prefs.viewDay == null || prefs.viewDay > maxDay()) prefs.viewDay = Math.max(0, Math.min(season.day - 1, maxDay()));
    return `<div class="daynav">
      <button class="iconbtn" type="button" data-day="-1" aria-label="이전 날">‹</button>
      <b>${dayLabel(prefs.viewDay)}</b>
      <button class="iconbtn" type="button" data-day="1" aria-label="다음 날">›</button></div>`;
  }

  function dayGamesHTML() {
    const games = Season.allGames(season).filter((g) => g.d === prefs.viewDay);
    if (!games.length) return '<div class="empty">이날은 경기가 없어요.</div>';
    const rows = games.map((g) => {
      const home = teamById(g.h), away = teamById(g.a);
      const mine = g.h === season.myTeam || g.a === season.myTeam;
      const done = g.hs != null;
      const aw = done && g.as > g.hs, hw = done && g.hs > g.as;
      const tag = g.id.startsWith('R') ? '' : g.id.startsWith('PI') ? '플레이인' : Season.roundName(season, +g.id[1]);
      const inner = `<span class="t ${done && !aw ? 'lose' : ''}">${patch(away, true)}<span>${esc(away.name)}</span></span>
        <span class="sc">${done ? `${g.as} : ${g.hs}` : '예정'}<small>${tag}${g.ot ? ` 연장${g.ot}` : ''}</small></span>
        <span class="t right ${done && !hw ? 'lose' : ''}">${patch(home, true)}<span>${esc(home.name)}</span></span>`;
      return mine && done && season.boxes[g.id]
        ? `<button class="drow mine" type="button" data-game="${g.id}">${inner}</button>`
        : `<div class="drow${mine ? ' mine' : ''}">${inner}</div>`;
    }).join('');
    return `<div class="glist">${rows}</div><p class="note" style="margin-top:8px">왼쪽 원정 · 오른쪽 홈. 내 팀 경기만 박스스코어가 저장돼요.</p>`;
  }

  /* =========================================================
     순위
     ========================================================= */
  function renderStandings() {
    const el = $('view-standings');
    if (!season) { el.innerHTML = '<div class="empty">구단을 선택하면 순위표가 생겨요.</div>'; return; }
    const st = Season.standings(season, league);
    const multi = multiConf();
    const mode = multi ? (['conf', 'div', 'all'].includes(prefs.stMode) ? prefs.stMode : 'conf') : (prefs.stMode === 'div' ? 'div' : 'conf');
    const btn = (k, label) => `<button type="button" data-st="${k}" aria-pressed="${mode === k}">${label}</button>`;
    const seg = `<div class="seg pills" role="group" aria-label="보기">${multi ? btn('conf', '컨퍼런스') + btn('div', '디비전별') + btn('all', '리그 전체') : btn('conf', '리그 전체') + btn('div', '디비전별')}</div>`;
    const legend = '<div class="st-legend"><span>굵은 선 위: 1~6위 플레이오프 직행</span><span>7~10위: 플레이인 토너먼트</span></div>';
    const confRows = (c) => st.filter((r) => r.team.conf === c).map((r) => Object.assign({}, r, { pos: r.cpos, gb: r.cgb }));
    let tables;
    if (mode === 'div') {
      const posOf = Object.fromEntries(st.map((r) => [r.id, multi ? r.cpos : r.pos]));
      tables = DIVS().map((d) => `<div class="st-div"><h3>${divLabel(d)}</h3>${stTable(st.filter((r) => r.team.div === d.id).map((r) => Object.assign({}, r, { pos: posOf[r.id] })), false)}</div>`).join('');
    } else if (mode === 'all') {
      tables = stTable(st, false) + '<div class="st-legend"><span>30팀 전체 승률 순 (드래프트 순서의 기준)</span></div>';
    } else if (multi) {
      tables = league.confs.map((c) => `<div class="st-div"><h3>${confName(c)} 컨퍼런스</h3>${stTable(confRows(c), true)}</div>`).join('') + legend;
    } else {
      tables = stTable(st, true) + legend;
    }
    el.innerHTML = `${bracketHTML()}<div class="toolbar">${seg}<span class="note">동률은 상대 전적, 득실차 순</span></div>${tables}`;
  }

  function stTable(rows, cuts) {
    const body = rows.map((r) => {
      const cls = [r.id === season.myTeam ? 'me' : '', cuts && (r.pos === 6 || r.pos === 10) ? 'cutline' : ''].join(' ');
      const sk = r.streak.n ? `${r.streak.n}연${r.streak.type}` : '-';
      return `<tr class="${cls}"><td class="rk">${r.pos}</td><th scope="row">${patch(r.team, true)}${esc(r.team.name)}</th>
        <td>${r.w}</td><td>${r.l}</td><td>${r.gp ? r.pct.toFixed(3).replace(/^0/, '') : '-'}</td><td>${r.gb ? fx(r.gb) : '-'}</td>
        <td>${r.hw}-${r.hl}</td><td>${r.aw}-${r.al}</td><td>${r.l10}-${r.l10n - r.l10}</td><td>${sk}</td><td>${r.gp ? (r.diff >= 0 ? '+' : '') + fx(r.diff) : '-'}</td></tr>`;
    }).join('');
    return `<div class="stwrap"><table class="st"><thead><tr><th class="rk">#</th><th scope="col">팀</th><th>승</th><th>패</th><th>승률</th><th>승차</th><th>홈</th><th>원정</th><th>최근10</th><th>연속</th><th>득실</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }


  /* 2.54: 시즌 > 기록 — 선수·팀 리더보드 (표 머리를 누르면 정렬, 레이팅은 100포제션당) */
  const pctS = (v) => (v == null ? '-' : (v * 100).toFixed(1));
  const f1 = (v) => fx(v, 1);
  const sgn = (v) => (v == null ? '-' : (v > 0 ? '+' : '') + v.toFixed(1));
  const STAT_COLS = {
    p: [
      ['gp', 'G', (r) => r.s.gp, (v) => v], ['min', '분', (r) => r.s.min, f1], ['pts', '득점', (r) => r.s.pts, f1],
      ['reb', '리바', (r) => r.s.reb, f1], ['ast', '어시', (r) => r.s.ast, f1], ['stl', '스틸', (r) => r.s.stl, f1],
      ['blk', '블록', (r) => r.s.blk, f1], ['tov', '턴오버', (r) => r.s.tov, f1, true], ['fg', 'FG%', (r) => r.s.fg, pctS],
      ['tp', '3P%', (r) => r.s.tp, pctS], ['ft', 'FT%', (r) => r.s.ft, pctS], ['ts', 'TS%', (r) => r.s.ts, pctS],
      ['pm', '+/-', (r) => r.s.pm, sgn], ['ortg', '공격 레이팅', (r) => r.s.ortg, f1], ['drtg', '수비 레이팅', (r) => r.s.drtg, f1, true],
      ['net', '넷 레이팅', (r) => r.s.net, sgn],
    ],
    t: [
      ['wl', '승-패', (r) => (r.gp ? r.w / r.gp : null), (v, r) => `${r.w}-${r.l}`], ['pts', '득점', (r) => r.pts, f1], ['opp', '실점', (r) => r.opp, f1, true],
      ['ortg', '공격 레이팅', (r) => r.ortg, f1], ['drtg', '수비 레이팅', (r) => r.drtg, f1, true], ['net', '넷 레이팅', (r) => r.net, sgn],
      ['pace', '페이스', (r) => r.pace, f1], ['efg', 'eFG%', (r) => r.efg, pctS], ['ts', 'TS%', (r) => r.ts, pctS], ['tp', '3P%', (r) => r.tp, pctS],
      ['reb', '리바', (r) => r.reb, f1], ['ast', '어시', (r) => r.ast, f1], ['tov', '턴오버', (r) => r.tov, f1, true],
      ['stl', '스틸', (r) => r.stl, f1], ['blk', '블록', (r) => r.blk, f1],
    ],
  };
  const statSort = { p: { k: 'pts', dir: -1 }, t: { k: 'net', dir: -1 } };
  let statLimit = 50;
  function renderStats() {
    const el = $('view-stats');
    if (!el) return;
    if (!season) { el.innerHTML = '<div class="empty">구단을 선택하면 기록이 쌓여요.</div>'; return; }
    const view = prefs.statsView === 't' ? 't' : 'p';
    const hasPO = Object.keys(season.pstats || {}).length > 0;
    const po = hasPO && prefs.statsPO === true;
    const pos = prefs.statsPos || 'all', qual = prefs.statsQual !== false;
    const btn = (attr, k, label, on) => `<button type="button" ${attr}="${k}" aria-pressed="${on}">${label}</button>`;
    const segs = `<div class="seg pills" role="group" aria-label="기록 종류">${btn('data-sv', 'p', '선수', view === 'p')}${btn('data-sv', 't', '팀', view === 't')}</div>
      ${hasPO ? `<div class="seg pills" role="group" aria-label="시즌 구분">${btn('data-spo', '0', '정규시즌', !po)}${btn('data-spo', '1', '플레이오프', po)}</div>` : ''}`;
    const cols = STAT_COLS[view], so = statSort[view];
    const col = cols.find((c) => c[0] === so.k) || cols[0];
    const head = cols.map((c) => `<th><button type="button" class="sorth${c[0] === col[0] ? ' on' : ''}" data-ssort="${c[0]}">${c[1]}${c[0] === col[0] ? (so.dir < 0 ? ' ▼' : ' ▲') : ''}</button></th>`).join('');
    let rows, body, tools = '', note;
    if (view === 'p') {
      rows = Season.playerStats(season, league, po).filter((r) => (!qual || r.qualified) && (pos === 'all' || r.p.pos === pos));
      rows.sort((a, b) => sortVal(col[2](a), col[2](b), so.dir));
      const shown = rows.slice(0, statLimit);
      body = shown.map((r, i) => {
        const t = teamById(r.p.teamId);
        return `<tr class="${r.p.teamId === season.myTeam ? 'me' : ''}"><td class="rk">${i + 1}</td><th scope="row"><button type="button" class="stp" data-player="${r.p.id}">${t && t.id !== 'FA' ? patch(t, true) : ''}<span><b>${esc(r.p.name)}</b><small>${r.p.pos} · ${t && t.id !== 'FA' ? esc(t.abbr || t.id) : 'FA'}</small></span></button></th>${cols.map((c) => `<td${c[0] === col[0] ? ' class="on"' : ''}>${c[3](c[2](r), r)}</td>`).join('')}</tr>`;
      }).join('');
      const posBtn = (k, l) => btn('data-spos', k, l, pos === k);
      tools = `<div class="toolbar stat-tools"><div class="seg pills" role="group" aria-label="포지션">${posBtn('all', '전체')}${['PG', 'SG', 'SF', 'PF', 'C'].map((x) => posBtn(x, x)).join('')}</div>
        <label class="chk"><input type="checkbox" data-squal ${qual ? 'checked' : ''}> 규정 출전만</label></div>`;
      if (rows.length > statLimit) body += `<tr class="more"><td colspan="${cols.length + 2}"><button type="button" class="btn ghost" data-smore>${Math.min(50, rows.length - statLimit)}명 더 보기 (${statLimit}/${rows.length})</button></td></tr>`;
      if (!rows.length) body = `<tr><td colspan="${cols.length + 2}" class="none">아직 기록이 없어요</td></tr>`;
      note = '경기당 평균 · 레이팅은 선수가 코트에 있는 동안 100포제션당 팀 득점(공격)·실점(수비), 넷 = 공격 − 수비 · 규정 출전: 팀 경기의 절반 이상 + 경기당 15분 이상';
    } else {
      rows = Season.teamStats(season, league, po).filter((r) => r.gp > 0 || !po);
      rows.sort((a, b) => sortVal(col[2](a), col[2](b), so.dir));
      body = rows.map((r, i) => `<tr class="${r.team.id === season.myTeam ? 'me' : ''}"><td class="rk">${i + 1}</td><th scope="row">${patch(r.team, true)}${esc(r.team.name)}</th>${cols.map((c) => `<td${c[0] === col[0] ? ' class="on"' : ''}>${c[3](c[2](r), r)}</td>`).join('')}</tr>`).join('');
      const short = rows.filter((r) => r.rgp < r.gp);
      note = '경기당 평균 · 레이팅은 100포제션당 득점(공격)·실점(수비), 넷 = 공격 − 수비 · 페이스: 경기당 포제션'
        + (short.length ? ` · 2.54 업데이트 전에 치른 경기는 레이팅·페이스·슈팅에서 빠져요` : '');
    }
    el.innerHTML = `<div class="toolbar">${segs}</div>${tools}<div class="stwrap"><table class="st stats"><thead><tr><th class="rk">#</th><th scope="col">${view === 'p' ? '선수' : '팀'}</th>${head}</tr></thead><tbody>${body}</tbody></table></div><p class="note" style="margin-top:8px">${note}</p>`;
  }
  // 정렬: dir −1 = 큰 값 먼저, 빈 값(-)은 항상 뒤로
  function sortVal(x, y, dir) {
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return dir < 0 ? y - x : x - y;
  }

  function bracketHTML(home) {
    if (!season.playin || season.phase === 'regular') return '';
    const champ = season.champion ? ` <span>우승 ${esc(teamById(season.champion).name)}</span>` : '';
    if (!multiConf()) return `<div class="card bracket-card"><h3>포스트시즌${champ}</h3><div class="bracket">${confBracket('W', false)}</div></div>`;
    const me = season.myTeam;
    const po = season.playoffs;
    const fin = po ? po.series.find((x) => x.round === 4) : null;
    const tl = (id, val, state) => `<div class="tm ${state}${id === me ? ' me' : ''}"><span class="sd">${esc(teamById(id).conf === 'W' ? '서' : '동')}</span><span class="nm">${esc(teamById(id).name)}</span><span class="wv">${val}</span></div>`;
    const finCard = fin
      ? `<div class="ser">${tl(fin.hi, fin.w[0], !fin.winner ? '' : fin.winner === fin.hi ? 'win' : 'lose')}${tl(fin.lo, fin.w[1], !fin.winner ? '' : fin.winner === fin.lo ? 'win' : 'lose')}</div>`
      : '<div class="ser tbd">미정</div>';
    const myConf = teamById(me).conf;
    const order = [myConf].concat(league.confs.filter((c) => c !== myConf));
    const more = home ? ` <button class="link" type="button" data-tab="standings">순위 탭에서 보기</button>` : '';
    return `<div class="card bracket-card${home ? ' home-br' : ''}"><h3>${home ? '플레이오프 대진' : '포스트시즌'}${champ}${more}</h3>
      ${order.map((c, i) => home && i > 0
        ? `<details class="br-more"><summary>${confName(c)} 컨퍼런스 대진 보기</summary><div class="bracket">${confBracket(c, true)}</div></details>`
        : `<h4 class="br-conf">${confName(c)} 컨퍼런스</h4><div class="bracket">${confBracket(c, true)}</div>`).join('')}
      <h4 class="br-conf">파이널</h4><div class="bracket"><div class="round">${finCard}</div></div></div>`;
  }

  function confBracket(conf, multi) {
    const me = season.myTeam;
    const seedOf = (id) => (season.seeds[conf] || []).indexOf(id) + 1;
    const teamLine = (id, seed, val, state) => {
      const t = teamById(id);
      return `<div class="tm ${state}${id === me ? ' me' : ''}"><span class="sd">${seed}</span><span class="nm">${esc(t.name)}</span><span class="wv">${val}</span></div>`;
    };
    const piGames = season.playin.games.filter((g) => g.conf === conf).map((g) => {
      const done = g.hs != null;
      const st = (id) => (!done ? '' : Season.winnerOf(g) === id ? 'win' : 'lose');
      const sc = (id) => (!done ? '' : id === g.h ? g.hs : g.as);
      return `<div class="ser"><span class="lbl">${g.label} · ${dayLabel(g.d, false)}</span>${teamLine(g.h, seedOf(g.h), sc(g.h), st(g.h))}${teamLine(g.a, seedOf(g.a), sc(g.a), st(g.a))}</div>`;
    }).join('');
    const rounds = [`<div class="round"><h4>플레이인</h4>${piGames}</div>`];
    const po = season.playoffs;
    for (let round = 1; round <= 3; round++) {
      const list = po ? po.series.filter((s) => s.round === round && (!multi || s.conf === conf)) : [];
      const need = { 1: 4, 2: 2, 3: 1 }[round];
      const cards = list.map((s) => {
        const st = (id) => (!s.winner ? '' : s.winner === id ? 'win' : 'lose');
        return `<div class="ser">${teamLine(s.hi, s.hiSeed, s.w[0], st(s.hi))}${teamLine(s.lo, s.loSeed, s.w[1], st(s.lo))}</div>`;
      });
      while (cards.length < need) cards.push('<div class="ser tbd">미정</div>');
      rounds.push(`<div class="round"><h4>${Season.roundName(season, round)}</h4>${cards.join('')}</div>`);
    }
    return rounds.join('');
  }

  /* =========================================================
     로스터
     ========================================================= */
  function renderTeamSelect() {
    $('teamSelect').innerHTML = teamOptions();
    $('teamSelect').value = prefs.rosterTeam;
  }

  function renderTeamHead() {
    const t = teamById(prefs.rosterTeam);
    renderRosterLevel();
    if (prefs.rosterLevel === 'gl') { $('teamhead').innerHTML = glTeamHeadHTML(t); return; }
    const div = divLabel(L.DIVISIONS.find((d) => d.id === t.div));
    const C = L.CAP;
    const toCap = C.cap - t.payroll;
    const toTax = C.tax - t.payroll;
    const room = toCap > 0 ? `캡 여유 ${money(toCap)}` : toTax > 0 ? `사치세까지 ${money(toTax)}` : `사치세 기준 ${money(-toTax)} 초과`;
    const rec = recordMap();
    const r = rec && rec[t.id];
    const mine = season && season.myTeam === t.id ? '<span class="pill s-win">내 구단</span>' : '';
    const deadSum = (t.dead || []).reduce((x, d) => x + d.salary, 0);
    const deadNote = deadSum > 0 ? `<p class="note">방출 선수 잔여 연봉 ${money(deadSum)} 포함 (${t.dead.map((d) => esc(d.name)).join(', ')})</p>` : '';
    $('teamhead').innerHTML = `
      <div class="teamhead-id">
        ${patch(t)}
        <div style="min-width:0">
          <h2>${esc(t.city)} ${esc(t.name)}</h2>
          <p>${div} 디비전 · ${L.MARKET_LABEL[t.market]} · <span class="pill ${statusClass(t.status)}">${t.status}</span> ${mine}</p>
        </div>
      </div>
      <dl class="teamstats">
        ${r ? `<div><dt>시즌 성적</dt><dd>${r.w}-${r.l}<small>${r.pos}위</small></dd></div>` : ''}
        <div><dt>전력 지수</dt><dd>${L.ovrScale(t.rating).toFixed(1)}<small>${t.rank}위 / ${league.teams.length}</small></dd></div>
        <div><dt>총연봉</dt><dd>${money(t.payroll)}</dd></div>
        <div><dt>평균 나이</dt><dd>${t.avgAge.toFixed(1)}<small>세</small></dd></div>
      </dl>
      <div class="payline">
        <div class="payline-top"><span>${zonePill(t.payroll)} ${room}</span><span>선 위치: 캡 · 사치세 · 1차 · 2차 에이프런</span></div>
        ${strip(t.payroll)}
        <div class="strip-scale"><span>$${STRIP_MIN}M</span><span>$${STRIP_MAX}M</span></div>
        ${deadNote}
      </div>`;
  }

  function renderSortBar() {
    // 예전 정렬 값(능력·잠재력·나이·연봉)은 '전체 목록' + 머리 정렬로 옮긴다
    if (!SORTS.some((x) => x.id === prefs.sort)) {
      const map = { ca: ['ca', 'desc'], pa: ['pa', 'desc'], age: ['age', 'asc'], sal: ['sal', 'desc'] }[prefs.sort];
      if (map) prefs.psort = Object.assign({}, prefs.psort, { roster: { k: map[0], d: map[1] } });
      prefs.sort = 'list';
    }
    $('sortbar').hidden = prefs.rosterLevel === 'gl'; // G리그 로스터는 표 머리 정렬만
    $('sortbar').innerHTML = '<span class="lbl">보기</span>' + SORTS.map((s) =>
      `<button class="chip" type="button" data-sort="${s.id}" aria-pressed="${s.id === prefs.sort}">${s.label}</button>`).join('');
  }

  // 계약 종류·G리그 표시 (1.43)
  // 2.27: 내 선수의 트레이드 설정 표시 (블록 · 불가)
  function tradeTag(p) {
    if (!season || !league || p.teamId !== season.myTeam) return '';
    const ts = league.teamState[season.myTeam] || {};
    if ((ts.untouch || []).includes(p.id)) return '<span class="ctag untouch">트레이드 불가</span>';
    if ((ts.block || []).includes(p.id)) return '<span class="ctag block">트레이드 블록</span>';
    return '';
  }

  function contractTag(p) {
    return contractTag0(p) + tradeTag(p) + moodTag(p);
  }
  // 2.61: 목록에서는 표시를 이름 아래 줄에 (이름이 길면 옆에서 잘려 안 보였음)
  function tagLine(p) {
    const h = contractTag(p);
    return h ? `<span class="tags">${h}</span>` : '';
  }
  // 2.50: 출전 약속 불만 · 트레이드 거부권
  function moodTag(p) {
    let h = '';
    if (p.unhappy && p.teamId === p.unhappy.team) h += `<span class="ctag mad">${p.unhappy.kind === 'trade' ? '트레이드 요구' : '약속 어김'}</span>`;
    if (p.contract && p.contract.ntc && p.teamId !== 'FA') h += '<span class="ctag ntc">거부권</span>';
    return h;
  }
  function contractTag0(p) {
    const k = L.kindOf(p);
    if (k === 'tw') return `<span class="ctag tw">투웨이${p.gl ? ' · G리그' : ' · 콜업'}</span>`;
    if (k === 'e10') return '<span class="ctag e10">Exhibit 10</span>';
    if (p.gl) return '<span class="ctag gl">G리그</span>';
    if (p.teamId === 'FA' && p.glTeam) return `<span class="ctag gl">${esc(L.glTeam(p.glTeam).full)}</span>`;
    return '';
  }
  function playerRow(p, note) {
    const c = p.contract;
    const endYear = curYear() + c.years - 1 + (season && season.off ? 1 : 0);
    return `<button class="prow" type="button" data-player="${p.id}">
      <span class="no">${p.number}</span>
      <span class="who"><b>${esc(p.name)}</b>${tagLine(p)}<small>${note || `${p.pos} · ${p.archetype} · ${p.age}세`}</small></span>
      <span class="ab">${caStars(p)}${paStars(p)}</span>
      <span class="sal"><b>${money(c.salary)}</b><small>${c.years}년 · ~${String(endYear + 1).slice(2)}</small></span>
    </button>`;
  }

  function seasonLine(p) {
    const arr = season && season.stats[p.id];
    if (!arr) return null;
    const s = Season.perGame(arr);
    return { s, text: `${fx(s.pts)}득점 ${fx(s.reb)}리바 ${fx(s.ast)}어시 · ${s.gp}경기 ${fx(s.min, 0)}분` };
  }

  // 선수 목록 정렬 (scope마다 따로 기억: roster, fa, trade)
  function psortGet(scope) {
    const x = prefs.psort && prefs.psort[scope];
    return x && PSORT[x.k] ? x : { k: 'ca', d: 'desc' };
  }
  function sortPlayers(list, scope, salOf) {
    const { k, d } = psortGet(scope);
    const m = d === 'asc' ? 1 : -1;
    const val = { pos: (p) => L.POSITIONS.indexOf(p.pos), name: (p) => p.name, age: (p) => p.age, ca: (p) => p.ca, pa: (p) => p.pa,
      sal: salOf || ((p) => (p.contract ? p.contract.salary : 0)) }[k];
    return list.slice().sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === 'string' ? x.localeCompare(y, 'ko') : x - y;
      return c * m || b.ca - a.ca;
    });
  }
  function sortBtn(scope, k, label) {
    const cur = psortGet(scope), on = cur.k === k;
    const dirName = cur.d === 'asc' ? '오름차순' : '내림차순';
    return `<button type="button" class="sorth${on ? ' on' : ''}" data-psort="${scope}:${k}" aria-pressed="${on}" title="${label} 순으로 정렬${on ? ` (지금 ${dirName}, 누르면 반대로)` : ''}">${label}${on ? `<i aria-hidden="true">${cur.d === 'asc' ? '▲' : '▼'}</i>` : ''}</button>`;
  }
  // 표 머리 (번호/포지션 · 선수 · 현재/잠재 · 연봉)
  function sortHead(scope, firstLabel, salLabel) {
    return `<div class="rhead sorthead"><span>${firstLabel === '포지션' ? sortBtn(scope, 'pos', '포지션') : firstLabel}</span>
      <span>${sortBtn(scope, 'name', '이름')}${firstLabel === '포지션' ? '' : sortBtn(scope, 'pos', '포지션')}${sortBtn(scope, 'age', '나이')}</span>
      <span>${sortBtn(scope, 'ca', '현재')}${sortBtn(scope, 'pa', '잠재')}</span><span>${sortBtn(scope, 'sal', salLabel || '연봉')}</span></div>`;
  }
  function sortBarMini(scope) {
    return `<div class="sortmini"><span class="lbl">정렬</span>${['pos', 'age', 'ca', 'pa', 'sal'].map((k) => sortBtn(scope, k, PSORT[k].label)).join('')}</div>`;
  }

  /* ---------- G리그 로스터 (1.44): 로스터 탭에서 NBA / G리그 전환 ---------- */
  function renderRosterLevel() {
    const lv = prefs.rosterLevel === 'gl' ? 'gl' : 'nba';
    const t = teamById(prefs.rosterTeam);
    $('rosterLevel').innerHTML = `<div class="seg pills" role="group" aria-label="로스터 종류"><button type="button" data-rlevel="nba" aria-pressed="${lv === 'nba'}">NBA 로스터</button><button type="button" data-rlevel="gl" aria-pressed="${lv === 'gl'}">G리그 · ${esc(L.glTeam(t.id).full)}</button></div>`;
  }
  function glTeamHeadHTML(t) {
    const ps = GLeague.glRoster(league, t.id);
    const tw = t.twoWay.length, sent = t.players.filter((p) => p.gl).length, aff = t.glAff.length;
    const mine = season && season.myTeam === t.id ? '<span class="pill s-win">내 구단</span>' : '';
    return `<div class="teamhead-id">${glPatch(t.id)}<div style="min-width:0"><h2>${esc(L.glTeam(t.id).full)}</h2>
        <p>${patch(t, true)} ${esc(t.city)} ${esc(t.name)} 산하 G리그 팀 ${mine}</p></div></div>
      <dl class="teamstats">
        <div><dt>G리그 선수</dt><dd>${ps.length + t.twoWay.filter((p) => !p.gl).length}<small>명</small></dd></div>
        <div><dt>투웨이</dt><dd>${tw}<small>/ ${L.TWO_WAY.slots}</small></dd></div>
        <div><dt>보낸 정식 선수</dt><dd>${sent}<small>명</small></dd></div>
        <div><dt>산하 선수</dt><dd>${aff}<small>명</small></dd></div>
      </dl>`;
  }
  function glRosterHTML(t) {
    // 투웨이(콜업 중 포함) + G리그로 보낸 정식 선수 + 산하 선수
    const list = t.players.filter((p) => p.gl).concat(t.twoWay, t.glAff);
    if (!list.length) return '<div class="posgroup">G리그에서 뛰는 선수가 없어요</div>';
    const salOf = (p) => (p.contract ? p.contract.salary : 0);
    return sortHead('gl', '포지션', '계약') + sortPlayers(list, 'gl', salOf).map((p) => {
      const g = GLeague.glStats(season, p.id);
      const line = g ? `G리그 ${g.gp}경기 ${fx(g.pts)}점 ${fx(g.reb)}리바 ${fx(g.ast)}어시 · ${fx(g.min, 0)}분` : gRealShort(p);
      const k = L.kindOf(p);
      const sal = !p.contract ? '<b>G리그 계약</b><small>NBA 계약 없음</small>'
        : k === 'tw' ? `<b>${money(p.contract.salary)}</b><small>NBA ${GLeague.twUsed(p, season)}/${L.TWO_WAY.games}</small>`
        : `<b>${money(p.contract.salary)}</b><small>정식 ${p.contract.years}년</small>`;
      return `<button class="prow glr" type="button" data-player="${p.id}"><span class="no">${p.pos}</span>
        <span class="who"><b>${esc(p.name)}</b>${tagLine(p)}<small>${p.age}세 · 경력 ${p.yearsPro}년<br>${line}</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span><span class="sal">${sal}</span></button>`;
    }).join('');
  }

  function renderRoster() {
    const t = teamById(prefs.rosterTeam);
    if (prefs.rosterLevel === 'gl') { $('roster').innerHTML = glRosterHTML(t); return; }
    const ps = t.players.slice();
    const head = sortHead('roster', '번호');
    let out;
    if (prefs.sort === 'pos') {
      out = L.POSITIONS.map((pos) => {
        const group = sortPlayers(ps.filter((p) => p.pos === pos), 'roster');
        return group.length ? `<div class="posgroup">${pos} · ${L.POS_NAME[pos]}</div>` + group.map((p) => playerRow(p)).join('') : '';
      }).join('');
    } else if (prefs.sort === 'rot') {
      const plan = Sim.planRotation(t).plan;
      const titles = { '선발': '선발 5인 · AI 감독 선택', '벤치': '벤치 로테이션', '출전 제외': '출전 제외 · 큰 점수 차일 때만 투입' };
      out = Object.keys(titles).map((role) => `<div class="posgroup">${titles[role]}</div>` + plan.filter((x) => x.role === role).map((x) =>
        playerRow(x.p, `${x.min > 0 ? `예상 ${Math.round(x.min)}분` : '출전 제외'} · ${x.p.pos} · ${x.p.archetype}`)).join('')).join('');
    } else if (prefs.sort === 'season') {
      const withLine = ps.map((p) => ({ p, l: seasonLine(p) }));
      withLine.sort((a, b) => (b.l ? b.l.s.pts : -1) - (a.l ? a.l.s.pts : -1) || b.p.ca - a.p.ca);
      out = withLine.map(({ p, l }) => playerRow(p, `${p.pos} · ${l ? l.text : '출전 기록 없음'}`)).join('');
      if (!season) out = '<div class="posgroup">시즌이 시작되면 기록이 쌓여요</div>' + out;
    } else {
      out = sortPlayers(ps, 'roster').map((p) => playerRow(p)).join('');
    }
    // 투웨이 · Exhibit 10 (정식 로스터 15명과 따로)
    const extra = (t.twoWay || []).concat(t.e10 || []);
    if (extra.length) {
      out += `<div class="posgroup">투웨이 · Exhibit 10 <small>${t.twoWay.length}/${L.TWO_WAY.slots} · ${t.e10.length}/${L.E10.max}</small></div>` +
        extra.map((p) => playerRow(p, L.kindOf(p) === 'tw' ? `${p.pos} · ${p.age}세 · NBA ${GLeague.twUsed(p, season)}/${L.TWO_WAY.games}경기` : `${p.pos} · ${p.age}세 · 개막 전에 결정`)).join('');
    }
    // 로테이션·시즌 기록 보기는 자기 순서라 머리 버튼은 누르면 전체 목록으로 바뀐다
    $('roster').innerHTML = head + out;
  }

  /* ---------- 2.41 선수 검색 (리그 전체) ---------- */
  function searchWhere(p) {
    const t = p.teamId === 'FA' || p.teamId === 'DRAFT' ? null : teamById(p.teamId);
    if (t) {
      const k = L.kindOf(p);
      return { tag: patch(t, true), txt: `${t.name}${k === 'tw' ? ' · 투웨이' : k === 'e10' ? ' · Exhibit 10' : p.gl ? ' · G리그 파견' : ''}` };
    }
    if (p.teamId === 'DRAFT') return { tag: '<span class="tg">DR</span>', txt: '드래프트 대상' };
    if (p.glTeam && teamById(p.glTeam)) return { tag: '<span class="tg">FA</span>', txt: `FA · G리그 ${L.glTeam(p.glTeam).full}` };
    return { tag: '<span class="tg">FA</span>', txt: '자유계약(FA)' };
  }
  function renderSearch() {
    const box = $('pSearchRes'); if (!box) return;
    const q = $('pSearch').value;
    if (!q.trim()) { box.innerHTML = ''; return; }
    const LIMIT = 20;
    const res = L.searchPlayers(league, q, LIMIT + 1);
    if (!res.length) { box.innerHTML = '<div class="psr-note">찾는 선수가 없어요. 영어 이름으로 검색해 보세요.</div>'; return; }
    box.innerHTML = res.slice(0, LIMIT).map((p) => {
      const w = searchWhere(p);
      return `<button class="prow" type="button" data-player="${p.id}">${w.tag}<span class="who"><b>${esc(p.name)}</b><small>${esc(w.txt)} · ${p.pos} · ${p.age}세</small></span><span class="ab">${caStars(p)}</span></button>`;
    }).join('') + (res.length > LIMIT ? '<div class="psr-note">더 많은 선수가 있어요. 이름을 더 입력해 주세요.</div>' : '');
  }

  function renderRosterView() {
    if (!prefs.rosterTeam || !teamById(prefs.rosterTeam)) prefs.rosterTeam = season ? season.myTeam : league.teams[0].id;
    $('teamSelect').value = prefs.rosterTeam;
    renderTeamHead();
    renderSortBar();
    renderRoster();
  }

  function stepTeam(dir) {
    const order = DIVS().flatMap((d) => league.teams.filter((t) => t.div === d.id)).map((t) => t.id);
    const i = order.indexOf(prefs.rosterTeam);
    prefs.rosterTeam = order[(i + dir + order.length) % order.length];
    renderRosterView();
    savePrefs();
  }

  /* =========================================================
     리그
     ========================================================= */
  function renderLeaders() {
    const el = $('leaders');
    if (!season || !Object.keys(season.stats).length) {
      el.innerHTML = '<div class="empty">시즌 경기가 열리면 기록 순위가 쌓여요.</div>';
      return;
    }
    const cats = [
      ['pts', '득점', 1], ['reb', '리바운드', 1], ['ast', '어시스트', 1],
      ['stl', '스틸', 1], ['blk', '블록', 1], ['tpm', '3점슛 성공', 1],
    ];
    el.innerHTML = `<div class="leaders">${cats.map(([key, name, d]) => {
      const list = Season.leaders(season, league, key, 5);
      const rows = list.map((x, i) => {
        const t = teamById(x.p.teamId);
        return `<button class="lrow${x.p.teamId === season.myTeam ? ' me' : ''}" type="button" data-player="${x.p.id}">
          <span class="rk">${i + 1}</span><span class="who">${esc(x.p.name)}<small>${esc(t.abbr || t.id)}</small></span><b>${fx(x.s[key], d)}</b></button>`;
      }).join('');
      return `<div class="card"><h3>${name} <span>경기당</span></h3>${rows || '<p class="note">기록 없음</p>'}</div>`;
    }).join('')}</div>`;
  }

  function renderHistory() {
    const el = $('history');
    const h = league.history || [];
    if (!h.length) { el.innerHTML = '<div class="empty">시즌이 끝나고 오프시즌을 시작하면 우승팀과 수상자가 기록돼요.</div>'; return; }
    const rows = h.map((x) => `<tr><td>${seasonTag(x.year)}</td><td>${esc(teamName(x.champion))}</td><td>${x.mvp ? esc(x.mvp.name) : '-'}</td><td>${x.roy ? esc(x.roy.name) : '-'}</td>
      <td>${esc(teamName(x.my.team))} ${x.my.w}-${x.my.l}${x.my.grade ? ` · ${x.my.grade}` : ''}</td></tr>`).join('');
    el.innerHTML = `<div class="card" style="overflow-x:auto"><table class="hist" style="min-width:480px"><thead><tr><th>시즌</th><th>우승</th><th>MVP</th><th>신인왕</th><th>내 팀 · 평가</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderCapSheet() {
    const C = L.CAP;
    const rows = [['최소 팀연봉', C.floor], ['샐러리캡', C.cap], ['사치세 기준', C.tax], ['1차 에이프런', C.apron1], ['2차 에이프런', C.apron2]];
    $('caplines').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v.toFixed(3)}</dd></div>`).join('');
    $('zlegend').innerHTML = L.PAYROLL_ZONES.map((z) => `<span class="pill z-${z.key}">${z.label}</span>`).join('');
  }

  function renderDivisions() {
    const rec = recordMap();
    $('divisions').innerHTML = DIVS().map((d) => {
      const teams = league.teams.filter((t) => t.div === d.id).sort((a, b) => (rec ? rec[a.id].pos - rec[b.id].pos : a.rank - b.rank));
      return `<div class="division"><h3>${divLabel(d)}</h3><div class="teamlist">${teams.map((t) => teamRow(t, rec && rec[t.id])).join('')}</div></div>`;
    }).join('');
  }

  function teamRow(t, r) {
    const recPill = r ? `<span class="pill">${r.w}-${r.l} · ${r.pos}위</span>` : `<span class="pill">전력 ${t.rank}위</span>`;
    const mine = season && season.myTeam === t.id ? '<span class="pill s-win">내 구단</span>' : '';
    return `<button class="teamrow" type="button" data-team="${t.id}">
      ${patch(t)}
      <span style="min-width:0">
        <span class="tname">${esc(t.city)} ${esc(t.name)}</span>
        <span class="tmeta"><span class="pill ${statusClass(t.status)}">${t.status}</span>${recPill}${mine}</span>
      </span>
      <span class="rating"><b>${L.ovrScale(t.rating).toFixed(1)}</b><small>전력 지수</small></span>
      <span class="pay">${strip(t.payroll)}<span class="amt">${money(t.payroll)}</span></span>
    </button>`;
  }

  function renderTopList() {
    const top = league.players.filter((p) => p.teamId !== 'FA').sort((a, b) => b.ca - a.ca).slice(0, 10);
    $('toplist').innerHTML = top.map((p, i) => {
      const t = teamById(p.teamId);
      return `<button class="toprow" type="button" data-player="${p.id}">
        <span class="rk">${i + 1}</span>
        <span class="who"><b>${esc(p.name)}</b><small>${t.city} ${t.name} · ${p.pos} · ${p.age}세</small></span>
        ${stars(p.ca)}
      </button>`;
    }).join('');
  }

  /* =========================================================
     선수 상세
     ========================================================= */
  function contractTotal(c) {
    let total = 0;
    if (Array.isArray(c.sched) && c.sched.length) return c.sched.reduce((a, b) => a + b, 0); // 2.56 연도별 연봉
    for (let i = 0; i < c.years; i++) total += c.salary * Math.pow(1.05, i);
    return total;
  }

  function statBlock(title, arr) {
    if (!arr) return '';
    const s = Season.perGame(arr);
    const cells = [
      ['경기', `${s.gp}`], ['출전', `${fx(s.min, 1)}분`], ['득점', fx(s.pts)], ['리바운드', fx(s.reb)], ['어시스트', fx(s.ast)],
      ['스틸', fx(s.stl)], ['블록', fx(s.blk)], ['야투율', pct1(s.fg)], ['3점', pct1(s.tp)], ['자유투', pct1(s.ft)],
    ];
    return `<div class="box"><h3>${title} <span class="note" style="font-weight:500">선발 ${s.gs}경기</span></h3>
      <dl class="sstats">${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`;
  }

  // G리그 관련 버튼 (선수 창 · G리그 탭 공용)
  const inSeasonForGL = () => !!season && !season.off && season.phase !== 'done';
  function glButtons(p) {
    const k = L.kindOf(p), out = [];
    if (!season || p.teamId !== season.myTeam) return out; // 산하 선수(NBA 계약 없음)·다른 팀 선수는 버튼 없음
    if (k === 'e10') {
      out.push(`<button class="btn" type="button" data-gl="e10tw:${p.id}">투웨이 전환</button>`, `<button class="btn" type="button" data-gl="e10std:${p.id}">정식 계약</button>`, `<button class="btn" type="button" data-gl="e10gl:${p.id}">방출 후 G리그 합류</button>`);
      return out;
    }
    if (!inSeasonForGL()) { if (k === 'tw') out.push(`<button class="btn" type="button" data-gl="convert:${p.id}">정식 계약 전환</button>`); return out; }
    if (k === 'tw') {
      out.push(p.gl ? `<button class="btn primary" type="button" data-gl="up:${p.id}">콜업</button>` : `<button class="btn" type="button" data-gl="down:${p.id}">G리그로 보내기</button>`);
      out.push(`<button class="btn" type="button" data-gl="convert:${p.id}">정식 계약 전환</button>`);
    } else if (k === 'std') {
      if (p.gl) out.push(`<button class="btn primary" type="button" data-gl="up:${p.id}">콜업</button>`);
      else if (p.yearsPro <= GLeague.ASSIGN_MAX_YEARS) out.push(`<button class="btn" type="button" data-gl="down:${p.id}">G리그로 보내기</button>`);
    }
    return out;
  }
  // G리그 산하팀 로고 (logos.js 'G_팀ID')
  function glPatch(teamId, sm) {
    const src = ART['G_' + teamId];
    const g = L.glTeam(teamId);
    return src ? `<span class="patch logo photo art${sm ? ' sm' : ''}" role="img" aria-label="${esc(g.full)} 로고" title="${esc(g.full)}"><img src="${src}" alt=""></span>` : '';
  }
  let glNote = '';
  const kmoney = (m) => `$${Math.round(m * 1000)}K`; // Exhibit 10 보너스처럼 작은 금액
  function glAction(act, id) {
    const p = playerById(id);
    if (!p) return;
    let r = { ok: true };
    if (act === 'up') r = GLeague.callUp(league, season, p);
    else if (act === 'down') r = GLeague.assign(league, season, p);
    else if (act === 'convert') r = GLeague.convertToStandard(league, season, p);
    else if (act === 'e10tw') r = GLeague.resolveE10(league, season, p, 'tw');
    else if (act === 'e10std') r = GLeague.resolveE10(league, season, p, 'std');
    else if (act === 'e10gl') r = GLeague.resolveE10(league, season, p, 'gl');
    const done = { up: 'NBA로 콜업했어요.', down: 'G리그로 보냈어요.', convert: '정식 계약으로 바꿨어요.', e10tw: '투웨이로 전환했어요 (보너스 지급).', e10std: '정식 계약(1년 최소 연봉)으로 바꿨어요.', e10gl: '방출하고 G리그 산하팀에 합류시켰어요. 60일을 뛰면 보너스를 줘요.' }[act];
    glNote = r.ok ? `${esc(p.name)}: ${done}` : esc(r.reason || '할 수 없어요.');
    renderAll(); saveGame();
    if ($('playerDialog').open) openPlayer(id, true);
  }
  /* 2.59: 선수단 > 등번호 — 내 팀 전원(투웨이·E10 포함), 드롭다운으로 고르면 겹치는 번호는 맞바꿈 */
  let numFlash = '';
  const lastName = (n) => String(n).split(' ').filter((w) => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).pop() || n;
  function renderNumbers() {
    const el = $('view-numbers');
    if (!el) return;
    if (!season) { el.innerHTML = ''; return; }
    const mine = league.players.filter((p) => p.teamId === season.myTeam)
      .sort((a, b) => (a.number == null ? 999 : a.number) - (b.number == null ? 999 : b.number));
    const byNum = new Map(mine.filter((p) => Number.isInteger(p.number)).map((p) => [p.number, p]));
    const open = Market.numberWindow(season);
    const rows = mine.map((p) => {
      const opts = Array.from({ length: 100 }, (_, n) => {
        const who = byNum.get(n);
        const label = who && who !== p ? `${n} · ${lastName(who.name)}` : String(n);
        return `<option value="${n}"${n === p.number ? ' selected' : ''}>${esc(label)}</option>`;
      }).join('');
      return `<li><select data-numsel="${p.id}" aria-label="${esc(p.name)} 등번호"${open ? '' : ' disabled'}>${p.number == null ? '<option value="" selected>-</option>' : ''}${opts}</select>
        <button type="button" class="nb-name" data-player="${p.id}"><b>${esc(p.name)}</b><small>${p.pos} · ${L.POS_NAME[p.pos]} ${contractTag0(p)}</small></button></li>`;
    }).join('');
    el.innerHTML = `<div class="card"><h3>등번호 <small class="muted">${mine.length}명</small></h3>
      <p class="note">${open ? '번호를 고르면 바로 바뀌어요. 다른 선수가 쓰는 번호(이름이 함께 보이는 번호)를 고르면 두 선수 번호를 서로 바꿔요.' : '등번호는 오프시즌에만 바꿀 수 있어요 (정규시즌이 끝난 뒤부터 다음 개막 전까지).'}</p>
      ${numFlash ? `<p class="nb-flash">${esc(numFlash)}</p>` : ''}
      <ul class="nb-list">${rows}</ul></div>`;
  }

  function renderGLeague() {
    const el = $('view-gleague');
    if (!season) { el.innerHTML = '<div class="empty">구단을 고르고 시작하면 G리그 산하팀을 운영할 수 있어요.</div>'; return; }
    const me = teamById(season.myTeam);
    const note = glNote ? `<p class="note" role="status" style="color:var(--accent)">${glNote}</p>` : '';
    glNote = '';
    const gs = (p) => { const g = GLeague.glStats(season, p.id); return g ? `G리그 ${g.gp}경기 ${fx(g.pts)}점 ${fx(g.reb)}리바 ${fx(g.ast)}어시 · ${fx(g.min, 0)}분` : gRealShort(p); };
    const row = (p, sub) => `<div class="gl-row"><button class="gl-who" type="button" data-player="${p.id}"><b>${esc(p.name)}${contractTag(p)}</b><small>${p.pos} · ${p.age}세 · 경력 ${p.yearsPro}년 · ${sub}</small></button>${caStars(p)}<div class="actions">${glButtons(p).join('')}</div></div>`;
    const twRows = me.twoWay.map((p) => row(p, `NBA ${GLeague.twUsed(p, season)}/${L.TWO_WAY.games}경기 · ${gs(p)}`)).join('');
    const sent = me.players.filter((p) => p.gl);
    const sentRows = sent.map((p) => row(p, gs(p))).join('');
    const canSend = me.players.filter((p) => !p.gl && p.yearsPro <= GLeague.ASSIGN_MAX_YEARS).sort((a, b) => a.ca - b.ca);
    const canRows = canSend.map((p) => row(p, (() => { const l = seasonLine(p); return l ? `NBA ${l.text}` : 'NBA 출전 기록 없음'; })())).join('');
    const affRows = me.glAff.map((p) => row(p, `${gs(p)}${p.e10bonus ? ` · 보너스까지 ${L.E10.days - p.e10bonus.days}일` : ''}`) .replace('<div class="actions"></div>', `<div class="actions"><button class="btn" type="button" data-fa="${p.id}">계약하기</button></div>`)).join('');
    const e10Rows = me.e10.map((p) => row(p, '개막 전에 결정해야 해요')).join('');
    const camp = !!(season.off || (season.pre && !season.pre.done));
    const c = GLeague.counts(me);
    el.innerHTML = `<div class="glv">
      <div class="card gl-head"><div class="gl-title">${glPatch(me.id)}<div style="min-width:0;flex:1"><h2>${esc(L.glTeam(me.id).full)}</h2><p>${esc(me.city)} ${esc(me.name)} 산하 G리그 팀</p></div><button class="btn" type="button" data-gl-roster="${me.id}">로스터 보기</button></div><h3>G리그 운영 <span>투웨이 ${c.tw}/${L.TWO_WAY.slots}${camp ? ` · Exhibit 10 ${c.e10}/${L.E10.max} · 캠프 ${c.total}/${L.E10.camp}명` : ''}</span></h3>
        <p class="note">G리그는 육성 공간이에요. 정규시즌 동안 약 50경기를 치르고, 여기서 뛴 시간은 오프시즌 성장에 반영돼요 (G리그 1분 = NBA 0.8분). 투웨이 선수는 G리그에서 뛰다가 콜업하면 NBA 경기에 나서요.</p>${note}</div>
      ${me.e10.length ? `<div class="card sa-card"><h3>Exhibit 10 결정 <span>${me.e10.length}명 · 개막 전까지</span></h3><p class="note">개막 때까지 고르지 않으면 방출 후 G리그 합류로 처리돼요. 투웨이로 전환하면 보너스(${kmoney(L.E10.bonus())})를 바로 줘요.</p>${e10Rows}</div>` : ''}
      <div class="card"><h3>투웨이 <span>${c.tw}/${L.TWO_WAY.slots} · 연 ${money(L.TWO_WAY.salary())} · 캡 밖</span></h3>${twRows || '<p class="note">투웨이 선수가 없어요. 이적시장 자유계약에서 "투웨이 가능"이라고 적힌 선수와 계약할 수 있어요.</p>'}
        <p class="note" style="margin-top:8px">NBA 경력 ${L.TWO_WAY.maxYearsPro}년 이하만 가능. 콜업한 채로 팀이 경기를 치르면 1경기씩 세고 ${L.TWO_WAY.games}경기가 되면 G리그로 돌아가요. 플레이오프에는 못 나서요.</p></div>
      <div class="card"><h3>G리그로 보낸 정식 선수 <span>${sent.length}명 · 로스터 15명에는 그대로 포함</span></h3>${sentRows || '<p class="note">없어요.</p>'}
        ${inSeasonForGL() ? `<h4 class="pre-sub">보낼 수 있는 선수 (경력 ${GLeague.ASSIGN_MAX_YEARS}년 이하)</h4>${canRows || '<p class="note">없어요.</p>'}` : '<p class="note">프리시즌·정규시즌에 보낼 수 있어요. 오프시즌이 되면 모두 돌아와요.</p>'}</div>
      <div class="card"><h3>G리그 산하 선수 <span>${me.glAff.length}명 · NBA 계약 없음</span></h3>${affRows || '<p class="note">Exhibit 10 선수를 "방출 후 G리그 합류"로 내보내면 여기서 뛰어요. 다른 NBA 팀이 데려갈 수도 있어요.</p>'}</div>
    </div>`;
  }

  function playerActions(p) {
    if (!season || (season.phase === 'done' && !season.off) || p.teamId === 'DRAFT') return '';
    const mine = p.teamId === season.myTeam;
    const btns = [];
    if (p.teamId === 'FA') {
      btns.push(`<button class="btn primary" type="button" data-fa="${p.id}">계약 협상</button>`);
    } else if (mine) {
      const k = L.kindOf(p);
      if (k === 'std' && Market.tradeOpen(season).open) btns.push(`<button class="btn" type="button" data-trade-add="give:${p.id}">트레이드 매물로 올리기</button>`);
      btns.push(...glButtons(p));
      btns.push(`<button class="btn" type="button" data-waive="${p.id}">방출</button>`);
    } else if (Market.tradeOpen(season).open) {
      btns.push(`<button class="btn primary" type="button" data-trade-add="get:${p.id}">트레이드 대상에 추가</button>`);
    }
    let confirm = '';
    if (mine && waiveConfirm === p.id) {
      const can = Market.canWaive(league, p);
      const k = L.kindOf(p);
      const after = k === 'tw' ? '투웨이 계약이라 연봉 총액에는 남지 않아요.' : k === 'e10' ? '비보장 계약이라 남는 돈이 없어요. (G리그 산하팀에 남기려면 G리그 탭의 "방출 후 G리그 합류"를 쓰세요)' : `남은 연봉 ${money(p.contract.salary)}은 이번 시즌 연봉 총액에 그대로 남아요.`;
      confirm = can.ok
        ? `<div class="confirm"><span>${esc(Season.jo(p.name, '을', '를'))} 방출할까요? ${after}</span>
            <div class="actions"><button class="btn danger" type="button" data-waive-yes="${p.id}">방출하기</button><button class="btn" type="button" data-waive-no>취소</button></div></div>`
        : `<div class="warnbox">${can.reason}</div>`;
    }
    return btns.length || confirm ? `<div class="pactions">${btns.join('')}</div>${confirm}` : '';
  }

  /* =========================================================
     선수 프로필 (FM 스타일)
     ========================================================= */
  // 2.00: 능력치는 2K식 25~99
  const PF_AXES = [
    { name: '슈팅', keys: ['three', 'mid', 'ft'] },
    { name: '마무리', keys: ['close', 'layup', 'ddunk', 'sdunk', 'post'] },
    { name: '플레이메이킹', keys: ['pass', 'handle'] },
    { name: '수비', keys: ['perD', 'intD', 'stl', 'blk'] },
    { name: '리바운드·피지컬', keys: ['dreb', 'oreb', 'spd', 'agi', 'str', 'vert'] },
  ];
  const disp = (v) => L.toDisplay(v);
  const pfTier = (d) => `v-${tierOf(d)}`;
  const toUnit = (v) => Math.max(0.05, Math.min(1, (v - 25) / 74)); // 25~99 → 0~1 (그래프용)

  function axisValue(p, keys) {
    return keys.reduce((s, k) => s + p.attrs[k], 0) / keys.length; // 25~99
  }
  const groupAvg = (p, g) => { const ks = L.ATTRS.filter((a) => a.group === g); return Math.round(ks.reduce((s, a) => s + p.attrs[a.key], 0) / ks.length); };

  // 오각형 레이더: 바깥(초록)에서 안쪽(빨강)으로 단계별 고리, 선수 능력은 흰 선
  function radarSVG(p) {
    const cx = 210, cy = 146, R = 90;
    const pt = (i, r) => {
      const a = (-90 + i * 72) * Math.PI / 180;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
    const poly = (r) => PF_AXES.map((_, i) => pt(i, r).map((v) => v.toFixed(1)).join(',')).join(' ');
    const rings = [[20, 'var(--pf-r5)'], [16, 'var(--pf-r4)'], [12, 'var(--pf-r3)'], [8, 'var(--pf-r2)'], [4, 'var(--pf-r1)']]
      .map(([lv, c]) => `<polygon points="${poly((lv / 20) * R)}" fill="${c}" stroke="var(--pf-bg)" stroke-width="1"/>`).join('');
    const vals = PF_AXES.map((ax) => axisValue(p, ax.keys));
    const shape = vals.map((v, i) => pt(i, toUnit(v) * R).map((x) => x.toFixed(1)).join(',')).join(' ');
    const labels = PF_AXES.map((ax, i) => {
      const [x, y] = pt(i, R + 22);
      const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
      const dy = i === 0 ? -6 : 0;
      return `<text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" class="rl">${ax.name}</text>
        <text x="${x.toFixed(1)}" y="${(y + dy + 18).toFixed(1)}" text-anchor="${anchor}" class="rv2">${Math.round(vals[i])}</text>`;
    }).join('');
    const spokes = PF_AXES.map((_, i) => { const [x, y] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(0,0,0,0.25)" stroke-width="1"/>`; }).join('');
    return `<svg viewBox="0 0 420 280" role="img" aria-label="능력 오각형: ${PF_AXES.map((a, i) => `${a.name} ${Math.round(vals[i])}`).join(', ')}">
      ${rings}${spokes}
      <polygon points="${shape}" fill="rgba(255,255,255,0.22)" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>
      ${vals.map((v, i) => { const [x, y] = pt(i, toUnit(v) * R); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="#fff"/>`; }).join('')}
      ${labels}
    </svg>`;
  }

  // 2.10 실제 2025-26 기록 → 2.39: '지난 시즌' — 첫 시즌(2026-27)은 실제 2025-26, 그 뒤는 게임 속 바로 전 시즌 (Offseason.snapshotLast)
  function realLineHTML(p) {
    const y = curYear();
    const prev = L.prevSeasonStats(p, y);
    if (!prev) return y > L.CAP.startYear ? `<h3 style="margin-top:14px">지난 시즌 기록 <span>${seasonTag(y - 1)} 정규시즌</span></h3><p class="pf-note" style="margin-top:0">${seasonTag(y - 1)} 시즌 출전 기록이 없어요.</p>` : '';
    const r = prev.s;
    const g = r.gp, per = (k) => r[k] / g, pc = (m, a) => (a ? pct1(m / a) : '-');
    const tm = L.TEAMS.find((x) => x.id === r.team);
    const cells = [['경기', `${g}`, ''], ['출전', fx(r.min / g, 1), '분'], ['득점', fx(per('pts')), ''], ['리바운드', fx((r.oreb + r.dreb) / g), ''], ['어시스트', fx(per('ast')), ''],
      ['스틸', fx(per('stl')), ''], ['블록', fx(per('blk')), ''], ['야투', pc(r.fgm, r.fga), ''], ['3점', pc(r.tpm, r.tpa), `${fx(per('tpa'))}개`], ['자유투', pc(r.ftm, r.fta), '']];
    const title = prev.src === 'real' ? `${seasonTag(prev.year)} 실제 기록` : `지난 시즌 기록`;
    return `<h3 style="margin-top:14px">${title} <span>${tm ? esc(`${tm.city} ${tm.name} · `) : ''}${prev.src === 'real' ? '' : `${seasonTag(prev.year)} `}정규시즌</span></h3>
      <dl class="pf-stats real">${cells.map(([k, v, sub]) => `<div><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>
      ${prev.src === 'real' ? '<p class="pf-note">이 선수의 능력치는 이 기록으로 계산했어요.</p>' : ''}`;
  }

  // 2.38: 실제 G리그 선수의 G리그 기록 (2025-26 레귤러 시즌 · 2026-27 팁오프)
  const GL_ABBR = {
    WIS: 'MIL', WES: 'NYB', WCB: 'CHI', VAL: 'PHX', TEX: 'DAL', SXF: 'MIA', STO: 'SAC', SLC: 'UTA', SDC: 'LAG', SCW: 'GSS', RGV: 'HOU', RCR: 'POR', RAP: 'TOR', OSC: 'ORL', OKL: 'OKC',
    NOB: 'IND', MNE: 'BOS', MHU: 'MEM', MCC: 'DET', LTN: 'NOH', LIN: 'BKN', IWA: 'MIN', GRG: 'DEN', GBO: 'CHA', DEL: 'PHI', CVL: 'LAO', CPS: 'ATL', CLC: 'CLE', CCG: 'WAS', AUS: 'SAL',
  };
  const GL_OTHER = { MXC: '멕시코시티 캐피타네스', SBL: '사우스베이 레이커스', BHM: '버밍엄 스쿼드론' };
  const glAbbrName = (a) => GL_OTHER[a] || (GL_ABBR[a] ? L.glTeam(GL_ABBR[a]).full : a || '');
  // 게임 속 G리그 기록이 아직 없으면 실제 G리그 기록 한 줄 (이번 팁오프 → 없으면 지난 레귤러 시즌)
  function gRealShort(p) {
    const r = p.greal && ((p.greal.tip && p.greal.tip.gp) ? p.greal.tip : p.greal.reg);
    if (!r || !r.gp) return 'G리그 기록 없음';
    const g = r.gp;
    return `실제 ${r === p.greal.tip ? '26-27 팁오프' : '25-26'} ${g}경기 ${fx(r.pts / g)}점 ${fx((r.oreb + r.dreb) / g)}리바 ${fx(r.ast / g)}어시`;
  }
  function gRealHTML(p) {
    if (!p.greal || curYear() > L.CAP.startYear) return ''; // 실제 G리그 기록은 첫 시즌에만
    const block = (r, title) => {
      if (!r || !r.gp) return '';
      const g = r.gp, per = (k) => r[k] / g, pc = (m, a) => (a ? pct1(m / a) : '-');
      const cells = [['경기', `${g}`, ''], ['출전', fx(r.min / g, 1), '분'], ['득점', fx(per('pts')), ''], ['리바운드', fx((r.oreb + r.dreb) / g), ''], ['어시스트', fx(per('ast')), ''],
        ['스틸', fx(per('stl')), ''], ['블록', fx(per('blk')), ''], ['야투', pc(r.fgm, r.fga), ''], ['3점', pc(r.tpm, r.tpa), `${fx(per('tpa'))}개`], ['자유투', pc(r.ftm, r.fta), '']];
      return `<h3 style="margin-top:14px">${title} <span>${esc(glAbbrName(r.team))}</span></h3>
        <dl class="pf-stats real">${cells.map(([k, v, sub]) => `<div><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>`;
    };
    const body = block(p.greal.reg, '2025-26 G리그 실제 기록 · 레귤러 시즌') + block(p.greal.tip, '2026-27 G리그 실제 기록 · 팁오프');
    return body ? `${body}<p class="pf-note">실제 G리그 선수예요. 능력치는 이 기록을 NBA 기준으로 바꿔 계산했어요.</p>` : '<p class="pf-note">실제 G리그 선수예요. 아직 G리그 기록이 없어 비슷한 선수 수준으로 정했어요.</p>';
  }

  // 포지션 적합도: 각 포지션 기준으로 계산한 능력이 본래 포지션과 얼마나 가까운가
  // 키가 그 포지션의 보통 범위를 벗어나면 감점
  function positionFit(p) {
    const nat = L.computeCA(p.attrs, p.pos);
    return L.POSITIONS.map((pos) => {
      const [lo, hi] = L.HEIGHT[pos];
      const hp = p.height < lo ? (lo - p.height) * 0.9 : p.height > hi ? (p.height - hi) * 0.7 : 0;
      const d = L.computeCA(p.attrs, pos) - nat - hp;
      const lv = pos === p.pos ? 'nat' : d >= -2.5 ? 'good' : d >= -6 ? 'ok' : d >= -10 ? 'weak' : 'no';
      return { pos, lv };
    });
  }
  const FIT_LABEL = { nat: '본래 포지션', good: '능숙', ok: '가능', weak: '어색', no: '부적합' };

  function courtSVG(p) {
    const spots = { PG: [100, 40], SG: [170, 80], SF: [30, 80], PF: [140, 122], C: [66, 134] };
    const fit = positionFit(p);
    const dots = fit.map(({ pos, lv }) => {
      const [x, y] = spots[pos];
      return `<g class="spot f-${lv}"><circle cx="${x}" cy="${y}" r="13"/><text x="${x}" y="${y + 4}" text-anchor="middle">${pos}</text></g>`;
    }).join('');
    return `<svg viewBox="0 0 200 176" role="img" aria-label="포지션 적합도: ${fit.map((f) => `${f.pos} ${FIT_LABEL[f.lv]}`).join(', ')}">
      <rect x="1" y="1" width="198" height="174" rx="4" class="court"/>
      <path d="M15 175 L15 128 A88 88 0 0 1 185 128 L185 175" class="line"/>
      <rect x="70" y="100" width="60" height="75" class="line"/>
      <circle cx="100" cy="100" r="22" class="line"/>
      <circle cx="100" cy="158" r="5" class="line"/>
      <line x1="88" y1="166" x2="112" y2="166" class="line"/>
      ${dots}
    </svg>`;
  }

  // 같은 포지션의 역할(유형)별 적합도
  function roleFits(p) {
    const avgAll = L.ATTRS.reduce((s, a) => s + p.attrs[a.key], 0) / L.ATTRS.length;
    const base = L.computeCA(p.attrs, p.pos);
    return L.ARCHETYPES[p.pos].map((a) => {
      const keys = Object.entries(a.mod).filter(([, v]) => v > 0);
      const bonus = keys.reduce((s, [k, v]) => s + (p.attrs[k] - avgAll) * (v / 10), 0) / Math.max(1, keys.length);
      return { name: a.name, score: base + Math.max(-12, Math.min(8, bonus * 0.6)), current: a.name === p.archetype };
    }).sort((x, y) => y.score - x.score);
  }

  // 2.00 성향 7개: 숫자 대신 5단계 말과 한 줄 설명
  const PERSONA_TEXT = {
    pro: ['몸 관리와 경기 준비가 철저해요. 나이 들어서도 오래 버텨요.', '프로답게 자기 관리를 하는 편이에요.', '평범한 수준이에요.', '자기 관리가 들쭉날쭉해요.', '관리가 소홀해서 기량이 빨리 떨어질 수 있어요.'],
    train: ['훈련을 거르는 법이 없고 늘 더 나아지려 해요.', '맡은 훈련을 꾸준히 해내요.', '시키는 만큼은 해요.', '훈련에 집중 못 하는 날이 종종 있어요.', '훈련을 싫어해서 성장이 더뎌요.'],
    loyal: ['팀에 남고 싶어 해요. 재계약 때 많이 양보할 수 있어요.', '팀에 애정이 있어요. 재계약 때 조금 양보해요.', '조건이 맞으면 남아요.', '좋은 조건이면 언제든 떠날 수 있어요.', '팀보다 자기 조건이 먼저예요.'],
    money: ['연봉을 가장 중요하게 봐요. 요구액보다 적으면 계약하지 않아요.', '연봉을 꽤 따져요.', '연봉과 팀 사이에서 균형을 봐요.', '돈보다 우승과 역할을 더 봐요.', '우승할 수 있는 팀이면 연봉을 많이 양보해요.'],
    lead: ['라커룸의 리더예요. 어린 선수들이 보고 배워요.', '동료들을 잘 이끄는 편이에요.', '보통이에요.', '자기 플레이에만 집중하는 편이에요.', '리더 역할과는 거리가 멀어요.'],
    adapt: ['새 팀에 바로 녹아들어요.', '적응이 빠른 편이에요.', '새 팀에 적응하는 데 몇 주 걸려요.', '적응에 시간이 꽤 걸려요.', '새 환경에서 한동안 헤매요.'],
    dur: ['지치지 않고 부상 걱정도 거의 없는 몸이에요.', '튼튼하고 체력도 좋은 편이에요.', '평범한 체력이에요.', '쉽게 지치고 잔부상이 잦아요.', '체력이 약하고 부상 위험이 커요.'],
  };
  const LEVEL = (v) => (v >= 17 ? 0 : v >= 13 ? 1 : v >= 8 ? 2 : v >= 4 ? 3 : 4);
  const LEVEL_WORD = ['매우 높음', '높음', '보통', '낮음', '매우 낮음'];
  function personality(p, est) {
    const pick = (key) => (est.exact || !est.persona ? (p.persona || {})[key] || 10 : (est.persona[key][0] + est.persona[key][1]) / 2);
    return L.PERSONA.map((x) => {
      const lv = LEVEL(pick(x.key));
      // 금전선호도는 높다고 좋은 게 아니라서 색을 중립으로
      const tone = x.key === 'money' ? 'mid' : lv <= 1 ? 'good' : lv === 2 ? 'mid' : 'bad';
      return { key: x.key, name: x.name, word: LEVEL_WORD[lv], text: PERSONA_TEXT[x.key][lv], tone };
    });
  }

  // 최근 5경기 평점 (내 팀 선수만 박스스코어가 남아 있다)
  function recentForm(p) {
    if (!season || p.teamId !== season.myTeam) return null;
    const out = [];
    const ids = Season.myGames(season).filter((g) => g.hs != null && season.boxes[g.id]).map((g) => g.id).reverse();
    for (const id of ids) {
      const b = season.boxes[id];
      const row = b.home.rows.concat(b.away.rows).find((r) => r[0] === p.id);
      if (!row) continue;
      const [, , , pts, fgm, fga, , , ftm, fta, oreb, dreb, ast, stl, blk, tov] = row;
      const gs = pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * oreb + 0.3 * dreb + stl + 0.7 * ast + 0.7 * blk - tov;
      out.push(Math.max(3, Math.min(10, 6 + gs * 0.1)));
      if (out.length >= 5) break;
    }
    return out.reverse();
  }

  // 2.22: 팀 소속 선수는 그 팀 유니폼 실루엣 사진(src/avatars.js). 2.23: 자유계약 선수는 'FA' 실루엣. 드래프트 대상은 예전 그림
  function avatarHTML(p, t, noTeam) {
    const A = window.TeamAvatar || {};
    const src = p.teamId === 'FA' ? A.FA : p.teamId === 'DRAFT' ? A.DRAFT : !noTeam && t && A[t.id]; // 2.47 드래프트 유망주 그림
    return src ? `<img class="pf-avatar" src="${src}" alt="" width="96" height="96">` : avatarSVG(p, (t && t.color) || '#5F6B7A', noTeam ? (p.pos || '') : esc((t && (t.abbr || t.id)) || ''));
  }

  function avatarSVG(p, color, label) {
    return `<svg viewBox="0 0 120 120" class="pf-avatar" aria-hidden="true">
      <defs><linearGradient id="av${p.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--pf-av1)"/><stop offset="1" stop-color="var(--pf-av2)"/></linearGradient></defs>
      <rect width="120" height="120" rx="14" fill="url(#av${p.id})"/>
      <circle cx="60" cy="46" r="21" fill="var(--pf-av-head)"/>
      <path d="M18 120 C20 88 38 74 60 74 C82 74 100 88 102 120 Z" fill="${color}"/>
      <path d="M44 76 L60 92 L76 76" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="3"/>
      <text x="60" y="113" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="20" fill="#fff">${label}</text>
    </svg>`;
  }

  // 2.44: 새로 열 때는 늘 '개요' 탭. 같은 창을 다시 그릴 때(keepTab)만 보던 탭 유지
  function openPlayer(id, keepTab) {
    if (!keepTab) numEdit = null;
    if (!keepTab) pfTab = 'sum';
    const p = playerById(id);
    if (!p) return;
    const t = teamById(p.teamId);
    const isFA = p.teamId === 'FA';
    const isDraft = p.teamId === 'DRAFT';
    const nextY = curYear() + (season && season.off ? 1 : 0); // 오프시즌이면 다가오는 시즌 기준
    const c = isFA ? { salary: Market.faAsk(p, season, season && season.myTeam).salary, years: p.fa.years, type: p.bird === (season && season.myTeam) ? '재계약 요구 조건' : '자유계약 요구 조건', option: null }
      : isDraft ? { salary: 0, years: 0, type: '드래프트 대상', option: null } : p.contract;
    const lastSeason = L.seasonLabel(nextY + c.years - 1);
    const est = estOf(p);
    const per = personality(p, est);
    const W = L.WEIGHT[p.pos];
    const keyAttrs = new Set(Object.entries(W).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k));

    // 능력치 열
    // 6그룹 이름 아래 세부 능력치를 펼친 채로 보인다 (2.12: 그룹 점수는 숨김)
    const attrGroup = (g) => {
      const rows = L.ATTRS.filter((a) => a.group === g).map((a) => {
        const d = disp(p.attrs[a.key]);
        return `<div class="pf-attr ${keyAttrs.has(a.key) ? 'key' : ''}"><span class="bar ${pfTier(d)}" style="width:${toUnit(d) * 100}%"></span><span class="n">${a.name}</span><b class="${pfTier(d)}">${d}</b></div>`;
      }).join('');
      return `<div class="pf-grp"><div class="ghead"><span class="g">${L.GROUPS[g]}</span></div><div class="grows">${rows}</div></div>`; // 2.11: 펼친 채로, 2.12: 그룹 점수 없이 이름만
    };
    const traits = L.traitsOf(p);
    // 포지션 · 역할
    const fit = positionFit(p);
    const fitList = fit.filter((f) => f.lv !== 'no').map((f) => `<span class="fit f-${f.lv}">${f.pos} ${FIT_LABEL[f.lv]}</span>`).join('');
    const roles = roleFits(p).map((r) => `<div class="pf-role ${r.current ? 'cur' : ''}"><span class="dot"></span>${stars(r.score)}<span>${r.name}</span></div>`).join('');

    // 시즌 기록
    const arr = season && !isDraft ? season.stats[p.id] : null;
    const st = arr ? Season.perGame(arr) : null;
    const statCells = st ? [['경기', `${st.gp}`, `선발 ${st.gs}`], ['출전', fx(st.min, 1), '분'], ['득점', fx(st.pts), ''], ['리바운드', fx(st.reb), ''], ['어시스트', fx(st.ast), ''],
      ['스틸', fx(st.stl), ''], ['블록', fx(st.blk), ''], ['야투', pct1(st.fg), ''], ['3점', pct1(st.tp), ''], ['자유투', pct1(st.ft), '']] : null;
    const pstArr = season && !isDraft ? season.pstats[p.id] : null;
    const pst = pstArr ? Season.perGame(pstArr) : null;
    const form = recentForm(p);

    // 머리글 정보
    const born = curYear() - p.age;
    const clubLine = isFA ? '자유계약 선수' : isDraft ? `${p.draft.year} 드래프트 대상` : `${t.city} ${t.name}`;
    const roleNow = !isFA && !isDraft && t.players ? (() => {
      const x = Sim.planRotation(t).byId.get(p.id);
      return x ? (x.role === '선발' ? `주전 · 예상 ${Math.round(x.min)}분` : x.role === '벤치' ? `벤치 · 예상 ${Math.round(x.min)}분` : '로테이션 밖') : '';
    })() : '';
    const mv = L.marketValue(p.ca);
    const badge = isFA || isDraft ? p.pos : `#${p.number == null ? '-' : p.number}`;
    // 2.58: 내 팀 선수는 등번호를 누르면 바꾸기 (오프시즌에만)
    const mine = !isFA && !isDraft && p.teamId === season.myTeam;
    const ne = mine && numEdit && numEdit.id === p.id ? numEdit : null;
    const numBadge = mine ? `<button type="button" class="pf-num pf-num-btn" data-num-edit="${p.id}" title="등번호 바꾸기" aria-label="등번호 ${p.number} 바꾸기">${badge}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>` : `<span class="pf-num">${badge}</span>`;
    const numBox = !ne ? '' : !Market.numberWindow(season)
      ? `<div class="num-edit"><p class="note">등번호는 오프시즌에만 바꿀 수 있어요 (정규시즌이 끝난 뒤부터 다음 개막 전까지).</p><button type="button" class="btn sm" data-num-cancel>닫기</button></div>`
      : `<div class="num-edit"><label>새 등번호 <input id="numInput" type="number" inputmode="numeric" min="0" max="99" step="1" value="${esc(String(ne.val != null ? ne.val : p.number))}"></label>
          <button type="button" class="btn primary sm" data-num-apply>바꾸기</button><button type="button" class="btn sm" data-num-cancel>취소</button>
          ${ne.clash ? `<p class="note">${ne.val}번은 <b>${esc(ne.clash.name)}</b> 선수가 쓰고 있어요. 서로 바꿀까요? <button type="button" class="btn primary sm" data-num-swap>서로 바꾸기</button></p>` : ''}
          ${ne.msg ? `<p class="note warn-txt">${esc(ne.msg)}</p>` : ''}</div>`;

    const contractBox = isDraft
      ? '<div class="pf-kv"><span>계약</span><b>지명되면 신인 계약</b></div>'
      : `<div class="pf-kv"><span>${isFA ? '요구 연봉' : `${seasonTag(nextY)} 연봉`}</span><b class="big">${money(c.salary)}</b></div>
         <div class="pf-kv"><span>${isFA ? '요구 기간' : '계약 종료'}</span><b>${isFA ? `${c.years}년` : `${lastSeason} (${c.years}년)`}</b></div>
         ${!isFA && Array.isArray(c.sched) && c.sched.length > 1 ? `<div class="pf-kv"><span>연도별 연봉</span><b>${c.sched.map((x, i) => `${seasonTag(nextY + i)} ${money(x)}`).join(' · ')} <small>(총 ${money(contractTotal(c))})</small></b></div>` : ''}
         ${isFA ? '' : `<div class="pf-kv"><span>계약 형태</span><b>${c.type}${c.option ? ` · 마지막 해 ${c.option}` : ''}${c.ntc ? ' · 트레이드 거부권' : ''}</b></div>`}
         ${!isFA && c.promise ? `<div class="pf-kv"><span>출전 약속</span><b>${Market.PROMISE[c.promise.role].label} (${c.promise.min}분 이상)</b></div>` : ''}
         ${p.unhappy ? `<div class="pf-kv"><span>불만</span><b class="warn-txt">${p.unhappy.kind === 'trade' ? `트레이드 요구 (약속 ${c.promise ? c.promise.min : ''}분, 실제 ${p.unhappy.mpg}분)` : `약속 어김 — ${esc((teamById(p.unhappy.team) || {}).name || '')}와 재계약 거절`}</b></div>` : ''}`;

    const dlg = $('playerDialog');
    dlg.classList.add('pf-dialog');
    dlg.innerHTML = `<div class="pf">
      <div class="pf-top">
        <div class="pf-topline"><span class="pf-crumb">${esc(p.name)} · ${L.POS_NAME[p.pos]}</span>${caStars(p)}<button class="pf-close" type="button" data-close aria-label="닫기">×</button></div>
        <nav class="pf-tabs" role="tablist" aria-label="선수 정보">${PF_TABS.map(([k, n]) => `<button type="button" role="tab" data-pftab="${k}" aria-selected="${pfTab === k}">${n}</button>`).join('')}</nav>
      </div>
      <header class="pf-head" data-pane="sum">
        ${avatarHTML(p, t, isFA || isDraft)}
        <div class="pf-id">
          <h2 id="pdName">${esc(p.name)} ${numBadge}</h2>${numBox}
          <p class="pf-pos">${L.POS_NAME[p.pos]} · ${p.archetype}</p>
          <p class="pf-meta"><span class="pf-flag">${esc(p.nation)}</span>${p.age}세 (${born}년생)</p>
        </div>
        <div class="pf-club">
          ${patch(t)}
          <div><b>${esc(clubLine)}</b><span>서부 리그${roleNow ? ` · ${roleNow}` : ''}</span></div>
        </div>
        <div class="pf-contract">${contractBox}
          <div class="pf-kv"><span>시장 몸값</span><b>${money(mv * 0.9)}~${money(mv * 1.1)} / 년</b></div>
        </div>
        <div class="pf-stars">
          <div><span class="lbl">오버롤 (OVR)</span>${caStars(p)}</div>
          <div><span class="lbl">잠재 오버롤</span>${paStars(p)}</div>
        </div>
      </header>
      ${playerActions(p) ? `<div class="pf-actions" data-pane="sum">${playerActions(p)}</div>` : ''}
      <div class="pf-body">
        <section class="pf-panel pf-info" data-pane="sum">
          <h3>정보</h3>
          <dl>
            <div><dt>신장</dt><dd>${p.height}cm</dd></div>
            <div><dt>체중</dt><dd>${p.weight}kg</dd></div>
            <div><dt>경력</dt><dd>${p.yearsPro === 0 ? '신인' : `${p.yearsPro}년차`}</dd></div>
            <div><dt>나이</dt><dd>${p.age}세</dd></div>
          </dl>
        </section>
        <section class="pf-panel pf-attrs" data-pane="attr">
          ${traits.length ? `<div class="pf-tags">${traits.map((x) => `<span class="pf-tag">${x.name}</span>`).join('')}</div>` : ''}
          <div class="pf-grps">${Object.keys(L.GROUPS).map(attrGroup).join('')}</div>
          <p class="pf-note"><span class="keydot"></span>${L.POS_NAME[p.pos]}에게 중요한 능력치</p>
        </section>
        <section class="pf-panel pf-persona" data-pane="attr">
          <h3>성향</h3>
          ${per.map((x) => `<div class="pf-trait"><span class="k">${x.name}</span><b class="t-${x.tone}">${x.word}</b><p>${x.text}</p></div>`).join('')}
          <p class="pf-note">${est.exact ? '코칭스태프가 매일 지켜본 평가예요.' : `스카우트 보고서(${Offseason.SCOUT_TEXT[est.level] || ''} 수준) 기준이라 실제와 다를 수 있어요.`}</p>
        </section>
        <section class="pf-panel pf-posbox" data-pane="pos">
          <h3>포지션 <span>${p.pos}</span></h3>
          ${courtSVG(p)}
          <div class="pf-fits">${fitList}</div>
          <h3 style="margin-top:12px">역할 적합도</h3>
          ${roles}
        </section>
        <section class="pf-panel pf-radar" data-pane="sum">
          <h3>능력 오각형</h3>
          ${radarSVG(p)}
        </section>
        <section class="pf-panel pf-season" data-pane="rec">
          <h3>최근 경기력</h3>
          ${form && form.length ? `<div class="pf-form">${form.map((r) => `<span class="${r >= 7.5 ? 'f-hi' : r >= 6.5 ? 'f-mid' : 'f-lo'}">${r.toFixed(1)}</span>`).join('')}</div><p class="pf-note">최근 ${form.length}경기 평점 (10점 만점)</p>`
            : `<p class="pf-note" style="margin-top:0">${season && p.teamId === season.myTeam ? '경기를 치르면 최근 평점이 보여요.' : '다른 구단 선수의 경기별 평점은 볼 수 없어요.'}</p>`}
          <h3 style="margin-top:14px">시즌 통계 <span>${seasonTag(curYear())} 정규시즌</span></h3>
          ${statCells ? `<dl class="pf-stats">${statCells.map(([k, v, sub]) => `<div><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>`
            : '<p class="pf-note" style="margin-top:0">이번 시즌 출전 기록이 없어요.</p>'}
          ${pst ? `<p class="pf-note">포스트시즌 ${pst.gp}경기 · ${fx(pst.pts)}득점 ${fx(pst.reb)}리바운드 ${fx(pst.ast)}어시스트</p>` : ''}
          ${realLineHTML(p)}${gRealHTML(p)}
        </section>
      </div>
    </div>`;
    openDialog(dlg);
    showPfTab(pfTab);
  }

  // 탭을 바꾸면 그 탭의 정보만 보이고, 맨 위로 올라간다
  function showPfTab(k) {
    const dlg = $('playerDialog');
    if (k === 'per') k = 'attr';
    if (!PF_TABS.some(([x]) => x === k)) k = 'sum';
    pfTab = k;
    dlg.querySelectorAll('[data-pane]').forEach((el) => { el.hidden = el.dataset.pane !== k; });
    dlg.querySelectorAll('[data-pftab]').forEach((b) => {
      const on = b.dataset.pftab === k;
      b.setAttribute('aria-selected', String(on));
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    dlg.scrollTop = 0;
  }

  function openDialog(dlg) {
    if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');
    dlg.scrollTop = 0;
  }
  function closeDialog(dlg) {
    if (typeof dlg.close === 'function') { if (dlg.open) dlg.close(); } else dlg.removeAttribute('open');
  }

  /* =========================================================
     경기 기록 (시즌 경기)
     ========================================================= */
  const fmtClock = (sec) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const qLabel = (q) => (q <= 4 ? `${q}Q` : `OT${q - 4}`);
  const qName = (q) => (q <= 4 ? `${q}쿼터` : `연장 ${q - 4}차`);
  const pctText = (m, a) => (a ? `${((m / a) * 100).toFixed(1)}%` : '-');

  function evRow(e, g) {
    const t = e.side === 0 ? g.home : e.side === 1 ? g.away : null;
    return `<li class="ev${e.kind ? ' k-' + e.kind : ''}">
      <span class="clk">${qLabel(e.q)} ${fmtClock(e.clock)}</span>
      <span class="dot" style="background:${t ? t.color : 'var(--line)'}"></span>
      <span class="tx">${esc(e.text)}</span>
      <span class="sc">${e.away}-${e.home}</span>
    </li>`;
  }

  // 2.26: 박스스코어 칸 너비를 표 안에서 고정(colgroup + table-layout: fixed)하고, 머리글(분·득점…)을 표 본문 첫 줄로 넣어 선수 줄과 같은 칸에 맞춤
  const BOX_COLS = `<colgroup><col class="c-name">${'<col class="c-n">'.repeat(7)}<col class="c-s"><col class="c-s"><col class="c-s"><col class="c-n"></colgroup>`;
  const BOX_HEAD = `<tr class="hdr">${['선수', '분', '득점', '리바', '어시', '스틸', '블록', '턴오버', '야투', '3점', '자유투', '+/-'].map((x) => `<th scope="col">${x}</th>`).join('')}</tr>`;

  function boxTable(b) {
    const name = (r) => `<span class="bn">${esc(r.p.name)}</span><span class="bp">${r.p.pos}</span>`;
    const pm = (v) => (v > 0 ? `+${v}` : `${v}`);
    const row = (r) => r.dnp
      ? `<tr data-player="${r.p.id}"><th scope="row">${name(r)}</th><td class="dnp" colspan="11">출전하지 않음</td></tr>`
      : `<tr data-player="${r.p.id}"><th scope="row">${name(r)}</th><td>${Math.round(r.min)}</td><td class="pts">${r.pts}</td><td>${r.reb}</td><td>${r.ast}</td><td>${r.stl}</td><td>${r.blk}</td><td>${r.tov}</td><td>${r.fgm}-${r.fga}</td><td>${r.tpm}-${r.tpa}</td><td>${r.ftm}-${r.fta}</td><td>${pm(r.pm)}</td></tr>`;
    const starters = b.rows.filter((r) => r.starter);
    const bench = b.rows.filter((r) => !r.starter);
    const t = b.tot;
    const minutes = b.rows.reduce((s, r) => s + r.min, 0);
    return `<div class="boxwrap">
      <div class="boxtitle">${patch(b.team, true)}${b.team.city} ${b.team.name}</div>
      <table class="box">
        ${BOX_COLS}
        <tbody>
          ${BOX_HEAD}
          <tr class="grp"><th>선발</th><td colspan="11"></td></tr>
          ${starters.map(row).join('')}
          <tr class="grp"><th>벤치</th><td colspan="11"></td></tr>
          ${bench.map(row).join('')}
        </tbody>
        <tfoot><tr><th scope="row">합계</th><td>${Math.round(minutes)}</td><td>${t.pts}</td><td>${t.oreb + t.dreb}</td><td>${t.ast}</td><td>${t.stl}</td><td>${t.blk}</td><td>${t.tov}</td><td>${t.fgm}-${t.fga}</td><td>${t.tpm}-${t.tpa}</td><td>${t.ftm}-${t.fta}</td><td></td></tr></tfoot>
      </table>
    </div>`;
  }

  function compareRows(A, H) {
    const a = A.tot, h = H.tot;
    const rows = [
      ['야투율', a.fgm / a.fga, h.fgm / h.fga, pctText(a.fgm, a.fga), pctText(h.fgm, h.fga), true],
      ['3점슛', a.tpa ? a.tpm / a.tpa : 0, h.tpa ? h.tpm / h.tpa : 0, `${a.tpm}/${a.tpa}<small>${pctText(a.tpm, a.tpa)}</small>`, `<small>${pctText(h.tpm, h.tpa)}</small>${h.tpm}/${h.tpa}`, true],
      ['자유투', a.fta ? a.ftm / a.fta : 0, h.fta ? h.ftm / h.fta : 0, `${a.ftm}/${a.fta}<small>${pctText(a.ftm, a.fta)}</small>`, `<small>${pctText(h.ftm, h.fta)}</small>${h.ftm}/${h.fta}`, true],
      ['리바운드', a.oreb + a.dreb, h.oreb + h.dreb, `${a.oreb + a.dreb}<small>공격 ${a.oreb}</small>`, `<small>공격 ${h.oreb}</small>${h.oreb + h.dreb}`, true],
      ['어시스트', a.ast, h.ast, a.ast, h.ast, true],
      ['스틸', a.stl, h.stl, a.stl, h.stl, true],
      ['블록', a.blk, h.blk, a.blk, h.blk, true],
      ['턴오버', a.tov, h.tov, a.tov, h.tov, false],
    ];
    return rows.map(([k, av, hv, at, ht, highGood]) => {
      const aBetter = highGood ? av > hv : av < hv;
      const hBetter = highGood ? hv > av : hv < av;
      return `<div class="cmp-row"><span class="v${aBetter ? ' better' : ''}">${at}</span><span class="k">${k}</span><span class="v${hBetter ? ' better' : ''}">${ht}</span></div>`;
    }).join('');
  }

  function gameHTML(g) {
    const H = g.box.home, A = g.box.away;
    const aWon = g.winner === 'away';
    const heads = H.quarters.map((_, i) => `<th scope="col">${i < 4 ? i + 1 : 'OT' + (i - 3)}</th>`).join('');
    const line = (b, won) => `<tr class="${won ? 'won' : ''}"><th scope="row">${patch(b.team, true)}${b.team.name}</th>${b.quarters.map((x) => `<td>${x}</td>`).join('')}<td class="fin">${b.score}</td></tr>`;
    const m = g.mvp.row;
    const mt = teamById(m.p.teamId);
    const finalLabel = g.ot > 0 ? `경기 종료 · 연장 ${g.ot}차` : '경기 종료';
    const hasPlays = g.events && g.events.length > 0;
    let playsPanel = '', logPanel = '';
    if (hasPlays) {
      const highlights = g.events.filter((e) => e.hl);
      playsPanel = `<div class="panel"><h3>주요 장면 <span>점수는 원정-홈</span></h3><ol class="plays">${highlights.map((e) => evRow(e, g)).join('')}</ol></div>`;
      const periods = [...new Set(g.events.map((e) => e.q))];
      const logs = periods.map((q) => {
        const evs = g.events.filter((e) => e.q === q);
        const last = evs[evs.length - 1];
        return `<details class="qlog"><summary><span>${qName(q)}</span><em>${last.away}-${last.home}</em></summary><ol class="plays">${evs.map((e) => evRow(e, g)).join('')}</ol></details>`;
      }).join('');
      logPanel = `<div class="panel" style="margin-top:16px"><h3>전체 문자중계 <span>쿼터를 눌러 펼치기</span></h3>${logs}</div>`;
    } else {
      playsPanel = '<div class="panel"><h3>주요 장면</h3><p class="note">문자중계는 경기 직후에만 볼 수 있어요. 지난 경기는 박스스코어만 저장돼요.</p></div>';
    }
    return `
      <div class="scoreboard">
        <div class="sb-top">
          <div class="sb-team away">${patch(A.team)}<span class="nm"><b>${A.team.city} ${A.team.name}</b><small>원정</small></span></div>
          <div class="sb-mid">
            <div class="sb-score"><span class="${aWon ? '' : 'lose'}">${A.score}</span><span class="sep">:</span><span class="${aWon ? 'lose' : ''}">${H.score}</span></div>
            <div class="sb-state">${finalLabel}</div>
          </div>
          <div class="sb-team home">${patch(H.team)}<span class="nm"><b>${H.team.city} ${H.team.name}</b><small>홈</small></span></div>
        </div>
        <div class="linescore-wrap">
          <table class="linescore">
            <thead><tr><th scope="col">팀</th>${heads}<th scope="col">합계</th></tr></thead>
            <tbody>${line(A, aWon)}${line(H, !aWon)}</tbody>
          </table>
        </div>
        <div class="mvp">
          <span class="tag">경기 MVP</span>
          <button type="button" data-player="${m.p.id}"><b>${esc(m.p.name)}</b><small>${mt.name} · ${m.pts}득점 ${m.reb}리바운드 ${m.ast}어시스트</small></button>
        </div>
      </div>
      <div class="gamegrid">
        <div class="panel">
          <h3>팀 기록 비교</h3>
          <div class="cmp-head"><span>${A.team.name}</span><span></span><span>${H.team.name}</span></div>
          ${compareRows(A, H)}
        </div>
        ${playsPanel}
      </div>
      <div class="boxes">${boxTable(A)}${boxTable(H)}</div>
      ${logPanel}`;
  }

  function findGame(id) {
    return Season.allGames(season).find((g) => g.id === id);
  }

  const gameTag = (id) => (id.startsWith('R') ? '정규시즌' : id.startsWith('PI') ? '플레이인' : `플레이오프 ${Season.roundName(season, +id[1])}`);

  /* ---------- 2.20: 경기 중계 창 — 방금 치른 내 경기를 문자중계·박스스코어로 다시 보여 준다 ---------- */
  const LIVE_SPEEDS = [1, 2, 4, 8];
  const LIVE_BASE = 12; // 1배속 = 경기 시계 12초가 1초 (한 경기 약 4분)
  let live = null;

  function openLive(id, res) {
    const g = findGame(id);
    if (!g || !res || !res.events || !res.events.length) return;
    const sideOf = (b) => b.rows.map((r) => ({ p: r.p, starter: r.starter }));
    live = {
      id, res, g, i: 0, timer: null, paused: false, done: false,
      rows: [sideOf(res.box.home), sideOf(res.box.away)],
      st: [new Map(), new Map()],
      court: [new Set(res.box.home.rows.filter((r) => r.starter).map((r) => r.p.id)), new Set(res.box.away.rows.filter((r) => r.starter).map((r) => r.p.id))],
      view: res.box.away.team.id === season.myTeam ? 1 : 0,
      cur: null,
    };
    if (!LIVE_SPEEDS.includes(prefs.liveSpeed)) prefs.liveSpeed = 2;
    document.body.classList.add('live-on'); // 2.46: 중계 중에는 뒤 화면(이미 결과가 반영된 단장실)을 가린다
    const A = res.box.away.team, H = res.box.home.team;
    const dlg = $('liveDialog');
    dlg.innerHTML = `<div class="gsheet live">
      <div class="gsheet-head"><h2>${dayLabel(g.d)} · ${gameTag(id)}</h2><button class="close" type="button" data-live-close aria-label="닫기">×</button></div>
      <div class="scoreboard">
        <div class="sb-top">
          <div class="sb-team away">${patch(A)}<span class="nm"><b>${A.city} ${A.name}</b><small>원정</small></span></div>
          <div class="sb-mid">
            <div class="sb-score" aria-live="polite"><span id="lvAway">0</span><span class="sep">:</span><span id="lvHome">0</span></div>
            <div class="sb-state live" id="lvState">경기 시작 전</div>
          </div>
          <div class="sb-team home">${patch(H)}<span class="nm"><b>${H.city} ${H.name}</b><small>홈</small></span></div>
        </div>
      </div>
      <div class="live-ctrl" id="lvCtrl"></div>
      <ol class="plays live-feed" id="lvFeed"></ol>
      <div class="seg pills live-side" role="group" aria-label="박스스코어 팀">
        <button type="button" data-live-side="1">${A.name}</button><button type="button" data-live-side="0">${H.name}</button>
      </div>
      <div class="boxwrap live-box" id="lvBox"></div>
    </div>`;
    openDialog(dlg);
    liveCtrl();
    liveBox();
    live.timer = setTimeout(liveStep, 600);
  }

  function liveApply(ev) {
    for (const [si, id, ch] of ev.d || []) {
      const cur = live.st[si].get(id) || {};
      Object.assign(cur, ch);
      live.st[si].set(id, cur);
    }
    if (ev.c) ev.c.forEach((ids, si) => { if (ids) live.court[si] = new Set(ids); });
    live.cur = ev;
  }

  function liveCtrl() {
    const box = $('lvCtrl');
    if (!box || !live) return;
    if (live.done) {
      box.innerHTML = `<button class="btn primary" type="button" data-live-full>경기 기록 · 전체 문자중계</button><button class="btn" type="button" data-live-close>닫기</button>`;
      return;
    }
    box.innerHTML = `<div class="seg live-speed" role="group" aria-label="경기 속도">${LIVE_SPEEDS.map((x) => `<button type="button" data-live-speed="${x}" aria-pressed="${prefs.liveSpeed === x}">${x}배속</button>`).join('')}</div>
      <div class="live-btns"><button class="btn" type="button" data-live-pause>${live.paused ? '계속' : '일시정지'}</button><button class="btn primary" type="button" data-live-skip>결과 보기</button></div>`;
  }

  function liveBox() {
    if (!live) return;
    const ev = live.cur;
    const sc = ev ? [ev.home, ev.away] : [0, 0];
    $('lvAway').textContent = sc[1];
    $('lvHome').textContent = sc[0];
    const st = $('lvState');
    st.textContent = live.done ? (live.res.ot > 0 ? `경기 종료 · 연장 ${live.res.ot}차` : '경기 종료') : ev ? `${qLabel(ev.q)} ${fmtClock(ev.clock)}` : '경기 시작 전';
    st.classList.toggle('live', !live.done);
    const seen = live.res.events.slice(Math.max(0, live.i - 3), live.i).reverse();
    $('lvFeed').innerHTML = seen.length ? seen.map((e) => evRow(e, live.res)).join('') : '<li class="ev"><span class="clk"></span><span></span><span class="tx">곧 경기가 시작돼요</span><span></span></li>';
    document.querySelectorAll('#liveDialog [data-live-side]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.liveSide === live.view)));
    const si = live.view;
    const stats = live.st[si], court = live.court[si];
    const keys = ['pts', 'reb', 'ast', 'stl', 'blk', 'tov'];
    const tot = { sec: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 };
    const row = (r) => {
      const s = stats.get(r.p.id) || {};
      const v = { sec: s.sec || 0, pts: s.pts || 0, reb: (s.oreb || 0) + (s.dreb || 0), ast: s.ast || 0, stl: s.stl || 0, blk: s.blk || 0, tov: s.tov || 0,
        fgm: s.fgm || 0, fga: s.fga || 0, tpm: s.tpm || 0, tpa: s.tpa || 0, ftm: s.ftm || 0, fta: s.fta || 0, pm: s.pm || 0 };
      for (const k in tot) tot[k] += v[k];
      const on = !live.done && court.has(r.p.id);
      const name = `<span class="bn">${on ? '<i class="oncourt" aria-label="코트 위"></i>' : ''}${esc(r.p.name)}</span><span class="bp">${r.p.pos}</span>`;
      if (!v.sec && !on) return `<tr class="${live.done ? '' : 'wait'}"><th scope="row">${name}</th><td class="dnp" colspan="11">${live.done ? '출전하지 않음' : '-'}</td></tr>`;
      const pm = v.pm > 0 ? `+${v.pm}` : `${v.pm}`;
      return `<tr class="${on ? 'on' : ''}"><th scope="row">${name}</th><td>${Math.floor(v.sec / 60)}</td><td class="pts">${v.pts}</td>${keys.slice(1).map((k) => `<td>${v[k]}</td>`).join('')}<td>${v.fgm}-${v.fga}</td><td>${v.tpm}-${v.tpa}</td><td>${v.ftm}-${v.fta}</td><td>${pm}</td></tr>`;
    };
    const rows = live.rows[si];
    const body = `<tr class="grp"><th>선발</th><td colspan="11"></td></tr>${rows.filter((r) => r.starter).map(row).join('')}<tr class="grp"><th>벤치</th><td colspan="11"></td></tr>${rows.filter((r) => !r.starter).map(row).join('')}`;
    $('lvBox').innerHTML = `<table class="box">
      ${BOX_COLS}
      <tbody>${BOX_HEAD}${body}</tbody>
      <tfoot><tr><th scope="row">합계</th><td>${Math.round(tot.sec / 60)}</td><td>${tot.pts}</td><td>${tot.reb}</td><td>${tot.ast}</td><td>${tot.stl}</td><td>${tot.blk}</td><td>${tot.tov}</td><td>${tot.fgm}-${tot.fga}</td><td>${tot.tpm}-${tot.tpa}</td><td>${tot.ftm}-${tot.fta}</td><td></td></tr></tfoot>
    </table>`;
  }

  function liveStep() {
    if (!live || live.paused || live.done) return;
    const evs = live.res.events;
    const ev = evs[live.i];
    liveApply(ev);
    live.i++;
    if (live.i >= evs.length) { liveFinish(); return; }
    const next = evs[live.i];
    const sp = prefs.liveSpeed || 2;
    let ms = next.q !== ev.q ? 1800 / sp : ((ev.clock - next.clock) * 1000) / (LIVE_BASE * sp);
    ms = Math.min(Math.max(ms, 160 / sp), 5000 / sp);
    liveBox();
    live.timer = setTimeout(liveStep, ms);
  }

  function liveFinish() {
    if (!live) return;
    clearTimeout(live.timer);
    const evs = live.res.events;
    while (live.i < evs.length) liveApply(evs[live.i++]);
    live.done = true;
    document.body.classList.remove('live-on');
    liveCtrl();
    liveBox();
  }

  function stopLive() {
    document.body.classList.remove('live-on');
    if (live) clearTimeout(live.timer);
    live = null;
  }

  function openGame(id) {
    if (!season) return;
    const g = findGame(id);
    const data = lastMine && lastMine.id === id ? lastMine.res : Season.expandBox(season, league, id);
    if (!g || !data) return;
    const tag = gameTag(id);
    const dlg = $('gameDialog');
    dlg.innerHTML = `<div class="gsheet">
      <div class="gsheet-head"><h2>${dayLabel(g.d)} · ${tag}</h2><button class="close" type="button" data-close aria-label="닫기">×</button></div>
      ${gameHTML(data)}
    </div>`;
    openDialog(dlg);
  }

  /* =========================================================
     이적시장 — 트레이드 · 자유계약 · 이적 기록
     ========================================================= */
  function resetTrade(other) {
    trade = { other: other || null, give: { players: [], picks: [] }, get: { players: [], picks: [] }, proposed: false, note: '' };
  }

  function renderMarket() {
    const el = $('view-market');
    if (!season) { el.innerHTML = '<div class="empty">구단을 선택하면 트레이드와 자유계약을 할 수 있어요.</div>'; return; }
    const seg = `<div class="seg pills" role="group" aria-label="이적시장">
      <button type="button" data-mk="trade" aria-pressed="${prefs.mkMode === 'trade'}">트레이드</button>
      <button type="button" data-mk="block" aria-pressed="${prefs.mkMode === 'block'}">트레이드 블록</button>
      <button type="button" data-mk="fa" aria-pressed="${prefs.mkMode === 'fa'}">자유계약</button>
      <button type="button" data-mk="picks" aria-pressed="${prefs.mkMode === 'picks'}">보유 지명권</button>
      <button type="button" data-mk="offers" aria-pressed="${prefs.mkMode === 'offers'}">받은 제안${openOffers().length ? ` ${openOffers().length}` : ''}</button>
      <button type="button" data-mk="log" aria-pressed="${prefs.mkMode === 'log'}">이적 기록</button></div>`;
    const o = Market.tradeOpen(season);
    const status = o.open ? (o.offseason ? '<span class="mk-status"><b>오프시즌 트레이드 가능</b></span>' : `<span class="mk-status">트레이드 마감 2월 5일 · <b>D-${o.daysLeft}</b></span>`) : '<span class="mk-status">트레이드 닫힘</span>';
    const body = prefs.mkMode === 'fa' ? faListHTML() : prefs.mkMode === 'log' ? movesHTML() : prefs.mkMode === 'offers' ? offersTabHTML() : prefs.mkMode === 'block' ? blockHTML() : prefs.mkMode === 'picks' ? picksHTML() : tradeHTML();
    el.innerHTML = `<div class="toolbar">${seg}${status}</div>${body}`;
  }

  /* ---------- 2.27: 트레이드 블록 · 역제안 ---------- */
  const SHOP_LABEL = { any: '가장 좋은 조건', now: '즉시 전력', young: '유망주', picks: '지명권', dump: '연봉 정리' };
  const SHOP_HINT = {
    any: '종류와 상관없이 우리에게 가장 이득인 조건', now: '지금 바로 뛸 수 있는 선수 위주', young: '24세 이하 유망주가 들어간 조건',
    picks: '미래 지명권이 들어간 조건', dump: '받는 연봉이 보내는 연봉보다 적은 조건',
  };
  let shop = { ids: null, kind: 'any', results: null, key: '', flash: '' };
  const shopKey = () => `${season.year}:${season.day}:${season.off ? season.off.faDay : '-'}:${shop.kind}:${(shop.ids || []).slice().sort().join(',')}`;

  function blockHTML() {
    const me = teamById(season.myTeam);
    const st = Market.tradeStatusOf(league, me.id);
    if (!shop.ids) shop.ids = st.block.slice();
    // 2.32: 체크(역제안에 넣기)와 블록·불가 설정은 동시에 켜지지 않음 → 블록·불가 선수는 체크 목록에서 뺀다
    shop.ids = shop.ids.filter((id) => { const p = playerById(id); return p && p.teamId === me.id && !st.untouch.includes(id) && !st.block.includes(id); });
    if (shop.results && shop.key !== shopKey()) shop.results = null; // 선수·패키지·날짜가 바뀌면 다시 받기
    const open = Market.tradeOpen(season);
    const ps = sortPlayers(me.players, 'trade');
    const statusOf = (id) => (st.untouch.includes(id) ? 'untouch' : st.block.includes(id) ? 'block' : 'none');
    const row = (p) => {
      const s0 = statusOf(p.id), on = shop.ids.includes(p.id);
      const seg = [['none', '보통'], ['block', '블록'], ['untouch', '불가']]
        .map(([k, lb]) => `<button type="button" data-tstat="${p.id}:${k}" aria-pressed="${s0 === k}" ${on ? 'disabled' : ''}>${lb}</button>`).join('');
      return `<div class="tbrow${on ? ' on' : ''}${s0 === 'untouch' ? ' locked' : ''}">
        <label class="bpick"><input type="checkbox" data-shop-pick="${p.id}" ${on ? 'checked' : ''} ${s0 !== 'none' ? 'disabled' : ''} aria-label="${esc(p.name)} 역제안에 넣기"></label>
        <button class="nm" type="button" data-player="${p.id}"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${money(p.contract.salary)} ${p.contract.years}년</small></button>
        <span class="ab">${caStars(p)}</span>
        <span class="seg tstat" role="group" aria-label="${esc(p.name)} 트레이드 설정">${seg}</span></div>`;
    };
    const kinds = Market.SHOP_KINDS.map((k) => `<button type="button" data-shop-kind="${k}" aria-pressed="${shop.kind === k}">${SHOP_LABEL[k]}</button>`).join('');
    const names = shop.ids.map((id) => esc(playerById(id).name));
    let res = '';
    if (shop.results) {
      res = shop.results.length
        ? `<div class="shop-res" id="shopResults"><h3 class="shop-h">역제안 ${shop.results.length}개 · ${SHOP_LABEL[shop.kind]}</h3>${shop.results.map(shopCardHTML).join('')}</div>`
        : '<div class="empty" id="shopResults" style="margin-bottom:14px">이 조건으로는 받아 줄 팀이 없어요. 패키지 종류를 바꾸거나 다른 선수를 함께 넣어 보세요.</div>';
    }
    const flash = shop.flash ? `<div class="warnbox" style="margin-bottom:12px">${esc(shop.flash)}</div>` : '';
    const ask = open.open
      ? `<div class="card shop-ask">
          <h3>역제안 받기</h3>
          <p class="note">아래 목록에서 내놓을 선수를 체크하고, 받고 싶은 패키지를 고르면 다른 구단들이 조건을 보내와요. 같은 날에는 같은 답이 와요.</p>
          <div class="seg pills shop-kind" role="group" aria-label="원하는 패키지">${kinds}</div>
          <p class="note shop-hint">${SHOP_HINT[shop.kind]}</p>
          <div class="shop-go"><span>${names.length ? `내놓을 선수: <b>${names.join(', ')}</b>` : '내놓을 선수를 체크하세요'}</span>
            <button class="btn primary" type="button" data-shop-go ${names.length ? '' : 'disabled'}>역제안 받기</button></div>
        </div>`
      : `<div class="empty" style="margin-bottom:14px">${open.reason}<br>트레이드 블록·불가 설정은 지금 해 두면 트레이드가 열릴 때 적용돼요.</div>`;
    return `${flash}${ask}${res}
      <div class="alist block-list"><h3>내 선수 트레이드 설정 <span>블록 ${st.block.length}명 · 불가 ${st.untouch.length}명</span></h3>
        <p class="note block-note"><b>블록</b>: 다른 구단에 매물로 알려 제안이 더 자주 와요. <b>불가</b>: 다른 구단이 요구하지 않아요(직접 트레이드할 때는 보낼 수 있어요). 체크와 블록·불가는 함께 켤 수 없어요 — 체크를 풀거나 '보통'으로 바꾸면 다른 쪽을 고를 수 있어요.</p>
        ${sortBarMini('trade')}${ps.map(row).join('')}</div>`;
  }

  function shopCardHTML(o, i) {
    const t = teamById(o.from);
    const me = teamById(season.myTeam);
    const ev = Market.evaluate(league, season, me.id, o.from, o.get, o.give);
    const checks = [
      `<li class="${ev.sMe.ok && ev.limMe.ok ? 'ok' : 'bad'}">연봉 총액 ${money(me.payroll)} → ${money(ev.sMe.after)} (${L.payrollZone(ev.sMe.after).label})</li>`,
      `<li class="${ev.rosterMe <= Market.ROSTER_MAX && ev.rosterMe >= Market.ROSTER_MIN ? 'ok' : 'bad'}">로스터 ${me.players.length}명 → ${ev.rosterMe}명</li>`,
    ].join('');
    return `<div class="card offer">
      <h3><span style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--ink);font-weight:700">${patch(t, true)}${esc(t.city)} ${esc(t.name)}</span><span>${Market.MODE_LABEL[Market.modeOf(t)]}</span></h3>
      <div class="tcols"><div class="alist"><h3>받을 것</h3>${assetStatic(o.give)}</div><div class="alist"><h3>줄 것</h3>${assetStatic(o.get)}</div></div>
      <ul class="checks" style="margin-top:10px">${checks}</ul>
      <div class="actions" style="margin-top:10px"><button class="btn primary" type="button" data-shop-yes="${i}">수락</button>
        <button class="btn" type="button" data-shop-edit="${i}">조정해서 보내기</button></div>
    </div>`;
  }

  function shopAction(kind, arg) {
    const me = season.myTeam;
    shop.flash = '';
    if (kind === 'stat') {
      const [id, st] = arg.split(':');
      Market.setTradeStatus(league, me, id, st === 'none' ? null : st);
      if (st !== 'none' && shop.ids) shop.ids = shop.ids.filter((x) => x !== id); // 체크와 동시에 켜지지 않게
      renderRosterView(); renderGLeague(); // 2.61: 선수단 화면의 트레이드 블록·불가 표시도 바로 갱신
      saveGame();
    } else if (kind === 'kind') {
      shop.kind = arg;
    } else if (kind === 'go') {
      shop.results = Market.shopOffers(league, season, me, shop.ids, shop.kind);
      shop.key = shopKey();
      renderMarket();
      const r = $('shopResults');
      if (r) r.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    } else if (kind === 'yes' || kind === 'edit') {
      const o = shop.results && shop.results[+arg];
      if (!o) return;
      if (kind === 'edit') {
        resetTrade(o.from);
        trade.give = { players: o.get.players.slice(), picks: o.get.picks.slice() };
        trade.get = { players: o.give.players.slice(), picks: o.give.picks.slice() };
        trade.note = '역제안을 불러왔어요. 바꿔서 제안해 보세요.';
        prefs.mkMode = 'trade'; prefs.tradeKind = 'one'; savePrefs();
        renderMarket(); window.scrollTo({ top: 0 });
        return;
      }
      const ev = Market.evaluate(league, season, me, o.from, o.get, o.give);
      if (ev.legal && ev.verdict === 'accept') {
        const text = Market.executeTrade(league, season, me, o.from, o.get, o.give);
        shop = { ids: null, kind: shop.kind, results: null, key: '', flash: `트레이드 성사! ${text.replace(/^트레이드: /, '')}` };
        renderAll(); saveGame(); setTab('market'); window.scrollTo({ top: 0 });
        return;
      }
      shop.flash = ev.legal ? '상대가 마음을 바꿨어요.' : ev.issues[0];
      shop.results = null;
    }
    renderMarket();
  }

  // 삼각 트레이드 상태 (1:1 트레이드와 따로 보관)
  let trade3 = { a: null, b: null, moves: [], proposed: false, note: '' };
  function tradeKindSeg() {
    const k = prefs.tradeKind === 'three' ? 'three' : 'one';
    return `<div class="seg pills trade-kind" role="group" aria-label="트레이드 방식">
      <button type="button" data-tkind="one" aria-pressed="${k === 'one'}">1:1 트레이드</button>
      <button type="button" data-tkind="three" aria-pressed="${k === 'three'}">삼각 트레이드</button></div>`;
  }

  function tradeHTML() {
    const open = Market.tradeOpen(season);
    if (!open.open) return `<div class="empty">${open.reason}<br>자유계약 선수 영입과 방출은 계속할 수 있어요.</div>`;
    if (prefs.tradeKind === 'three') return tradeKindSeg() + trade3HTML();
    return tradeKindSeg() + trade1HTML();
  }

  function teamSelectHTML(id, value, exclude, label) {
    return `<select id="${id}" aria-label="${label}"><option value="">${label}</option>${DIVS().map((d) => `<optgroup label="${divLabel(d)}">${league.teams.filter((t) => t.div === d.id && !exclude.includes(t.id))
      .map((t) => `<option value="${t.id}" ${t.id === value ? 'selected' : ''}>${esc(t.city)} ${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}</select>`;
  }

  function trade3HTML() {
    const me = teamById(season.myTeam);
    const T = trade3;
    if (T.a === me.id) T.a = null;
    if (T.b === me.id || T.b === T.a) T.b = null;
    // 그사이 다른 팀으로 간 선수·지명권, 빠진 팀과 관련된 이동은 지운다
    const ids = [me.id, T.a, T.b].filter(Boolean);
    T.moves = T.moves.filter((m) => ids.includes(m.from) && ids.includes(m.to) && (m.kind === 'p' ? playerById(m.id) && playerById(m.id).teamId === m.from : (league.picks.find((k) => k.id === m.id) || {}).owner === m.from));
    const head = `<div class="t3-pick">${teamSelectHTML('t3A', T.a, [me.id, T.b], '상대 구단 A')}${teamSelectHTML('t3B', T.b, [me.id, T.a], '상대 구단 B')}</div>`;
    if (!T.a || !T.b) return `${head}<div class="empty">삼각 트레이드는 내 팀과 두 구단이 함께 선수·지명권을 주고받아요. 상대 구단 두 곳을 고르세요.</div>`;
    const teams = [me, teamById(T.a), teamById(T.b)];
    const lists = teams.map((t) => assetList3(t, teams)).join('');
    const ev = T.moves.length ? Market.evaluate3(league, season, me.id, [T.a, T.b], T.moves) : null;
    return `${head}<p class="note t3-help">각 선수·지명권 오른쪽에서 보낼 구단을 고르세요. 세 팀 모두 하나 이상 보내고 하나 이상 받아야 해요.</p>
      <div class="tcols t3cols">${lists}</div>${trade3SummaryHTML(ev, teams)}`;
  }

  function assetList3(team, teams) {
    const others = teams.filter((t) => t.id !== team.id);
    const dest = (kind, id) => { const m = trade3.moves.find((x) => x.kind === kind && x.id === id); return m ? m.to : ''; };
    const sel = (kind, id) => {
      const d = dest(kind, id);
      return `<select class="t3-dest" data-mv="${kind}:${id}:${team.id}" aria-label="보낼 구단"><option value="">보내지 않음</option>${others.map((o) => `<option value="${o.id}" ${o.id === d ? 'selected' : ''}>→ ${esc(o.name)}</option>`).join('')}</select>`;
    };
    const ps = sortPlayers(team.players, 'trade');
    const picks = Market.tradablePicks(league, team.id).sort((a, b) => a.year - b.year || a.round - b.round);
    const row = (p) => `<div class="asset t3row${dest('p', p.id) ? ' on' : ''}">
        <span class="nm"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${money(p.contract.salary)} ${p.contract.years}년</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span>${sel('p', p.id)}</div>`;
    const pickRow = (k) => { const lb = Market.pickLabel(k, league, season); return `<div class="asset t3row${dest('k', k.id) ? ' on' : ''}"><span class="nm"><b>${lb.title}</b><small>${esc(lb.sub)}</small></span><span></span>${sel('k', k.id)}</div>`; };
    const mode = team.id === season.myTeam ? '내 팀' : Market.MODE_LABEL[Market.modeOf(team)];
    return `<div class="alist"><h3>${patch(team, true)}${esc(team.name)} <span>${mode} · ${team.players.length}명 · ${money(team.payroll)}</span></h3>
      <div class="agroup">선수</div>${sortBarMini('trade')}${ps.map(row).join('')}
      <div class="agroup">지명권</div>${picks.length ? pickListHTML(picks, pickRow, typeof sel === 'object' ? sel : null) : '<p class="note" style="padding:8px 14px">보유한 지명권이 없어요</p>'}</div>`;
  }

  function trade3SummaryHTML(ev, teams) {
    const T = trade3;
    const note = T.note ? `<p class="note">${esc(T.note)}</p>` : '';
    const buttons = `<div class="actions"><button class="btn primary" type="button" data-t3="propose">제안하기</button><button class="btn" type="button" data-t3="clear">비우기</button></div>`;
    if (!ev) return `<div class="card tsum" id="tradeSummary"><h3>삼각 트레이드 요약</h3><p class="note">아직 고른 선수나 지명권이 없어요.</p>${note}${buttons}</div>`;
    const nm = (m) => (m.kind === 'p' ? esc(playerById(m.id).name) : (() => { const k = league.picks.find((x) => x.id === m.id); return esc(Market.pickShort(league, k)); })());
    const cols = ev.per.map((x, i) => `<div class="t3sum"><span class="eyebrow">${patch(x.team, true)}${esc(x.team.name)}${i === 0 ? ' (나)' : ''}</span>
        <span class="t3lab">받음</span>${x.inM.length ? `<ul>${x.inM.map((m) => `<li>${nm(m)} <small>← ${esc(teamById(m.from).name)}</small></li>`).join('')}</ul>` : '<span class="note">없음</span>'}
        <span class="t3lab">보냄</span>${x.outM.length ? `<ul>${x.outM.map((m) => `<li>${nm(m)} <small>→ ${esc(teamById(m.to).name)}</small></li>`).join('')}</ul>` : '<span class="note">없음</span>'}
        <ul class="checks"><li class="${x.sc.ok ? 'ok' : 'bad'}">연봉 ${money(x.team.payroll)} → ${money(x.sc.after)}${x.sc.ok ? '' : ` · 최대 ${money(x.sc.max)}까지 받을 수 있어요`}</li>
          <li class="${x.lim.ok ? 'ok' : 'bad'}">구단주 한도 ${money(Finance.payrollLimit(season, x.team.id))}${x.lim.ok ? ' 이내' : ' 초과'}</li>
          <li class="${(i === 0 ? x.roster <= Market.ROSTER_MAX && x.roster >= Market.ROSTER_MIN : x.roster >= Market.ROSTER_MIN - 1) ? 'ok' : 'bad'}">로스터 ${x.team.players.length}명 → ${x.roster}명</li></ul></div>`).join('');
    const other = ev.issues.filter((t) => /보내는 선수나|받는 선수나|트레이드|마감|닫/.test(t)).map((t) => `<li class="bad">${esc(t)}</li>`).join('');
    let verdict = '';
    if (T.proposed) {
      verdict = ev.ai.map((a) => {
        const say = a.verdict === 'accept' && !ev.legal ? '우리 몫은 괜찮아요. 규정에 맞게만 고쳐 주세요.' : a.text;
        return `<div class="verdict ${a.verdict}"><span class="who">${esc(a.team.city)} ${esc(a.team.name)} 단장의 답</span><q>${esc(say)}</q>
          <div class="meter" role="img" aria-label="제안 매력도 ${Math.round(a.pct)}%"><i style="width:${Math.min(100, a.pct / 1.5)}%"></i><span class="goal"></span></div>
          ${a.aiWaive.length ? `<span class="note">트레이드 후 ${esc(Season.jo(a.aiWaive.map((p) => p.name).join(', '), '을', '를'))} 방출해요</span>` : ''}</div>`;
      }).join('') + (ev.allAccept && ev.legal ? '<div class="actions"><button class="btn primary" type="button" data-t3="confirm">삼각 트레이드 확정</button></div>'
        : '<p class="note">두 구단이 모두 받아들이고 규정에 맞아야 성사돼요.</p>');
    }
    return `<div class="card tsum" id="tradeSummary"><h3>삼각 트레이드 요약</h3><div class="t3grid">${cols}</div>
      ${other ? `<ul class="checks">${other}</ul>` : ''}${note}${verdict}${buttons}</div>`;
  }

  function trade3Action(act) {
    const me = season.myTeam;
    if (act === 'clear') { trade3.moves = []; trade3.proposed = false; trade3.note = ''; }
    else if (act === 'propose') { trade3.proposed = true; trade3.note = ''; }
    else if (act === 'confirm') {
      const ev = Market.evaluate3(league, season, me, [trade3.a, trade3.b], trade3.moves);
      if (ev.allAccept && ev.legal) {
        const text = Market.executeTrade3(league, season, me, [trade3.a, trade3.b], trade3.moves);
        trade3.moves = []; trade3.proposed = false;
        trade3.note = `트레이드 성사! ${text.replace(/^삼각 트레이드: /, '')}`;
        renderAll(); saveGame(); setTab('market'); window.scrollTo({ top: 0 });
        return;
      }
      trade3.proposed = true;
    }
    renderMarket();
    const sum = $('tradeSummary');
    if (sum && act !== 'clear') sum.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function trade1HTML() {
    const me = teamById(season.myTeam);
    // 그사이 다른 팀으로 간 선수·지명권은 선택에서 뺀다
    if (trade.other === me.id) resetTrade();
    trade.give.players = trade.give.players.filter((id) => playerById(id).teamId === me.id);
    trade.give.picks = trade.give.picks.filter((id) => league.picks.find((k) => k.id === id).owner === me.id);
    if (trade.other) {
      trade.get.players = trade.get.players.filter((id) => playerById(id).teamId === trade.other);
      trade.get.picks = trade.get.picks.filter((id) => league.picks.find((k) => k.id === id).owner === trade.other);
    }
    const opts = '<option value="">트레이드 상대 선택</option>' + DIVS().map((d) => `<optgroup label="${divLabel(d)}">${league.teams.filter((t) => t.div === d.id && t.id !== me.id)
      .map((t) => `<option value="${t.id}" ${t.id === trade.other ? 'selected' : ''}>${t.city} ${t.name}</option>`).join('')}</optgroup>`).join('');
    let partner = '';
    if (trade.other) {
      const ot = teamById(trade.other);
      const r = recordMap()[ot.id];
      partner = `<div class="partner">${patch(ot)}<span><b>${esc(ot.city)} ${esc(ot.name)}</b><small>${r.w}승 ${r.l}패 · ${ot.status} · ${Market.MODE_LABEL[Market.modeOf(ot)]}</small></span></div>`;
    }
    const head = `<div class="partner-row"><select id="partnerSelect" aria-label="트레이드 상대">${opts}</select>${partner}</div>`;
    if (!trade.other) {
      const giveList = trade.give.players.length ? `<p class="note">매물로 올린 선수: ${trade.give.players.map((id) => esc(playerById(id).name)).join(', ')}</p>` : '';
      return `${head}${giveList}<div class="empty">트레이드할 상대 구단을 고르세요. 다른 팀 선수 상세에서 "트레이드 대상에 추가"를 눌러도 돼요.</div>`;
    }
    const ot = teamById(trade.other);
    const any = trade.give.players.length + trade.give.picks.length + trade.get.players.length + trade.get.picks.length;
    const ev = any ? Market.evaluate(league, season, me.id, ot.id, trade.give, trade.get) : null;
    const bar = any ? `<div class="tbar"><div class="wrap"><span class="info">보냄 <b>${money(ev.outMe)}</b> · 받음 <b>${money(ev.inMe)}</b></span>
      <button class="btn primary" type="button" data-tr="propose">제안하기</button></div></div><div class="tspace"></div>` : '';
    return `${head}<div class="tcols">${assetList('give', me)}${assetList('get', ot)}</div>${tradeSummaryHTML(ev)}${bar}`;
  }

  function assetList(side, team) {
    const sel = trade[side];
    const ps = sortPlayers(team.players, 'trade');
    const picks = Market.tradablePicks(league, team.id).sort((a, b) => a.year - b.year || a.round - b.round);
    const row = (p) => {
      const on = sel.players.includes(p.id);
      return `<label class="asset${on ? ' on' : ''}"><input type="checkbox" data-asset="${side}:p:${p.id}" ${on ? 'checked' : ''}>
        <span class="nm"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${p.archetype}</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span>
        <span class="sal">${money(p.contract.salary)}<small>${p.contract.years}년</small></span></label>`;
    };
    const pickRow = (k) => {
      const on = sel.picks.includes(k.id);
      const lb = Market.pickLabel(k, league, season);
      return `<label class="asset${on ? ' on' : ''}"><input type="checkbox" data-asset="${side}:k:${k.id}" ${on ? 'checked' : ''}>
        <span class="nm"><b>${lb.title}</b><small>${esc(lb.sub)}</small></span><span></span><span class="sal">-</span></label>`;
    };
    return `<div class="alist"><h3>${side === 'give' ? '보낼 것' : '받을 것'} · ${esc(team.name)} <span>${team.players.length}명 · ${money(team.payroll)}</span></h3>
      <div class="agroup">선수</div>${sortBarMini('trade')}${ps.map(row).join('')}
      <div class="agroup">지명권</div>${picks.length ? pickListHTML(picks, pickRow, typeof sel === 'object' ? sel : null) : '<p class="note" style="padding:8px 14px">보유한 지명권이 없어요</p>'}</div>`;
  }

  // 2.27: 지명권이 10년치라 가까운 3년만 바로 보이고 나머지는 펼쳐서 (고른 지명권이 있으면 펼친 채로)
  /* 2.33: 보유 지명권 (구단 > 지명권 탭, 이적시장 > 보유 지명권) */
  function picksHTML() {
    if (!season) return '';
    const me = season.myTeam;
    const all = league.picks.slice().sort((a, b) => a.year - b.year || a.round - b.round);
    const mine = all.filter((k) => k.owner === me);
    // 넘긴 것: 원래 우리 지명권(또는 우리가 낀 묶음)인데 주인이 다른 팀
    const gone = all.filter((k) => k.owner !== me && (k.orig === me && !k.pool || (k.pool && k.pool.includes(me))));
    const c1 = mine.filter((k) => k.round === 1).length, c2 = mine.filter((k) => k.round === 2).length;
    const own1 = mine.filter((k) => k.round === 1 && k.orig === me && !k.pool).length;
    const row = (k, out) => {
      const lb = Market.pickLabel(k, league, season);
      const tags = [];
      if (out) tags.push(k.owner ? `→ ${esc(teamById(k.owner).name)}` : '몰수');
      else if (k.frozen) tags.push('동결');
      else if (k.pool && k.pool.includes(me)) tags.push('스왑');
      else if (k.orig !== me || k.pool) tags.push('얻은 지명권');
      return `<div class="pk-row${out ? ' out' : ''}"><span class="rd${k.round === 2 ? ' r2' : ''}">${k.round}라운드</span>
        <span class="tx"><b>${esc(lb.title)}</b><small>${esc(lb.sub)}</small></span>${tags.map((t) => `<span class="tag">${t}</span>`).join('')}</div>`;
    };
    const byYear = (list, out) => {
      const ys = [...new Set(list.map((k) => k.year))];
      return ys.map((y) => `<div class="pk-year">${y} 드래프트</div>${list.filter((k) => k.year === y).map((k) => row(k, out)).join('')}`).join('');
    };
    return `<div class="card"><h3>보유 지명권</h3>
        <div class="pk-sum"><span><b>${c1}</b>1라운드</span><span><b>${c2}</b>2라운드</span><span><b>${own1}</b>우리 1라운드 지명권</span><span><b>${gone.length}</b>넘긴 지명권</span></div>
        <p class="note">앞으로 ${Market.PICK_YEARS}년치 드래프트 지명권이에요. 조건이 붙은 지명권은 그해 순번에 따라 주인이 정해져요. 트레이드는 이적시장 > 트레이드에서 해요.</p></div>
      <div class="alist"><h3>가진 지명권 <span>${mine.length}장</span></h3>${mine.length ? byYear(mine, false) : '<p class="empty">가진 지명권이 없어요.</p>'}</div>
      ${gone.length ? `<div class="alist"><h3>넘긴 지명권 <span>${gone.length}장</span></h3>${byYear(gone, true)}</div>` : ''}`;
  }
  function renderPicks() {
    const el = $('view-picks');
    if (!el) return;
    el.innerHTML = season ? `<div class="dash">${picksHTML()}</div>` : '';
  }

  function pickListHTML(picks, rowFn, sel) {
    const first = Math.min(...picks.map((k) => k.year));
    const near = picks.filter((k) => k.year < first + 3), far = picks.filter((k) => k.year >= first + 3);
    if (!far.length) return near.map(rowFn).join('');
    const openIt = sel && sel.picks && far.some((k) => sel.picks.includes(k.id));
    return near.map(rowFn).join('') + `<details class="farpicks"${openIt ? ' open' : ''}><summary>${first + 3}~${Math.max(...far.map((k) => k.year))} 지명권 ${far.length}개</summary>${far.map(rowFn).join('')}</details>`;
  }

  function tradeSummaryHTML(ev) {
    const me = teamById(season.myTeam), ot = teamById(trade.other);
    const note = trade.note ? `<p class="note">${esc(trade.note)}</p>` : '';
    const buttons = `<div class="actions"><button class="btn primary" type="button" data-tr="propose">제안하기</button>
      <button class="btn" type="button" data-tr="ask">상대가 원하는 조건 묻기</button><button class="btn" type="button" data-tr="clear">비우기</button></div>`;
    if (!ev) {
      return `<div class="card tsum" id="tradeSummary"><h3>트레이드 요약</h3>
        <p class="note">양쪽 목록에서 선수나 지명권을 고르세요. 받고 싶은 선수만 고른 뒤 "상대가 원하는 조건 묻기"를 누르면 상대 단장이 조합을 제안해요.</p>${note}${buttons}</div>`;
    }
    const names = (sel) => sel.players.map((id) => esc(playerById(id).name))
      .concat(sel.picks.map((id) => { const k = league.picks.find((x) => x.id === id); return esc(Market.pickShort(league, k)); }));
    const list = (arr) => (arr.length ? `<ul>${arr.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<span class="note">없음</span>');
    const checks = [];
    const chk = (ok, text) => checks.push(`<li class="${ok ? 'ok' : 'bad'}">${text}</li>`);
    chk(ev.sMe.ok, `${esc(me.name)} 연봉 ${money(me.payroll)} → ${money(ev.sMe.after)} (${L.payrollZone(ev.sMe.after).label})${ev.sMe.ok ? '' : ` · 최대 ${money(ev.sMe.max)}까지 받을 수 있어요`}`);
    chk(ev.sOt.ok, `${esc(ot.name)} 연봉 ${money(ot.payroll)} → ${money(ev.sOt.after)}${ev.sOt.ok ? '' : ` · 상대는 최대 ${money(ev.sOt.max)}까지 받을 수 있어요`}`);
    chk(ev.limMe.ok, `구단주 연봉 한도 ${money(Finance.payrollLimit(season, me.id))}${ev.limMe.ok ? ' 이내' : ' 초과'}`);
    chk(ev.rosterMe <= Market.ROSTER_MAX && ev.rosterMe >= Market.ROSTER_MIN, `${esc(me.name)} 로스터 ${me.players.length}명 → ${ev.rosterMe}명`);
    if (ev.aiWaive.length) checks.push(`<li class="info">${esc(Season.jo(ot.name, '은', '는'))} 트레이드 후 ${esc(Season.jo(ev.aiWaive.map((p) => p.name).join(', '), '을', '를'))} 방출해요</li>`);
    const extra = ev.issues.filter((x) => !x.includes('연봉이 너무') && !x.includes(`${me.name} 로스터`) && !x.startsWith(`${me.name}: 구단주`));
    let verdict = '';
    if (trade.proposed) {
      const say = ev.verdict === 'accept' && !ev.legal ? '가치는 괜찮아요. 규정에 맞게만 고쳐 주세요.' : ev.text;
      verdict = `<div class="verdict ${ev.verdict}">
        <span class="who">${esc(ot.city)} ${esc(ot.name)} 단장의 답</span>
        <q>${esc(say)}</q>
        <div class="meter" role="img" aria-label="제안 매력도 ${Math.round(ev.pct)}%"><i style="width:${Math.min(100, ev.pct / 1.5)}%"></i><span class="goal"></span></div>
        <div class="meter-legend"><span>부족</span><span>수락 기준</span><span>충분</span></div>
        ${ev.verdict === 'accept' && ev.legal ? '<div class="actions"><button class="btn primary" type="button" data-tr="confirm">트레이드 확정</button></div>' : ''}
      </div>`;
    }
    return `<div class="card tsum" id="tradeSummary"><h3>트레이드 요약</h3>
      <div class="tsum-grid"><div><span class="eyebrow">보냄</span>${list(names(trade.give))}<b class="num">${money(ev.outMe)}</b></div>
        <div><span class="eyebrow">받음</span>${list(names(trade.get))}<b class="num">${money(ev.inMe)}</b></div></div>
      <ul class="checks">${checks.join('')}${extra.map((x) => `<li class="bad">${esc(x)}</li>`).join('')}</ul>
      ${note}${verdict}${buttons}</div>`;
  }

  function tradeAction(act) {
    const me = season.myTeam;
    if (act === 'clear') { resetTrade(trade.other); renderMarket(); return; }
    if (act === 'propose') {
      trade.proposed = true; trade.note = '';
    } else if (act === 'ask') {
      if (!trade.get.players.length && !trade.get.picks.length) {
        trade.note = '먼저 받고 싶은 선수나 지명권을 고르세요.';
      } else {
        const r = Market.suggest(league, season, me, trade.other, trade.give, trade.get, { protect: Market.tradeStatusOf(league, me).untouch });
        if (r) {
          trade.give = r.give; trade.get = r.get; trade.proposed = true;
          trade.note = '상대 단장이 원하는 조합으로 채웠어요. 마음에 들지 않으면 직접 바꿔 보세요.';
        } else {
          trade.proposed = false;
          trade.note = '이 조건으로는 상대가 받아들일 조합을 찾지 못했어요. 받을 선수를 바꾸거나 직접 조합해 보세요.';
        }
      }
    } else if (act === 'confirm') {
      const ev = Market.evaluate(league, season, me, trade.other, trade.give, trade.get);
      if (ev.verdict === 'accept' && ev.legal) {
        const text = Market.executeTrade(league, season, me, trade.other, trade.give, trade.get);
        const other = trade.other;
        resetTrade(other);
        trade.note = `트레이드 성사! ${text.replace(/^트레이드: /, '')}`;
        renderAll();
        saveGame();
        setTab('market');
        window.scrollTo({ top: 0 });
        return;
      }
      trade.proposed = true;
    }
    renderMarket();
    const sum = $('tradeSummary');
    if (sum) sum.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function faListHTML() {
    const me = teamById(season.myTeam);
    const left = Market.exceptionsLeft(league, me.id);
    const room = Math.max(0, L.CAP.cap - me.payroll);
    const mleLabel = me.payroll < L.CAP.apron1 ? ['논택스', left.nt] : me.payroll < L.CAP.apron2 ? ['택스페이어', left.tp] : ['사용 불가', 0];
    const cap = `<dl class="capcard">
      <div><dt>로스터</dt><dd>${me.players.length}<small>/ 15명</small></dd></div>
      <div><dt>총연봉</dt><dd>${money(me.payroll)}<small>${L.payrollZone(me.payroll).label}</small></dd></div>
      <div><dt>캡 여유</dt><dd>${money(room)}</dd></div>
      <div><dt>MLE 남은 금액</dt><dd>${money(mleLabel[1])}<small>${mleLabel[0]}</small></dd></div>
      <div><dt>구단주 연봉 한도</dt><dd>${money(Finance.payrollLimit(season, me.id))}</dd></div>
    </dl>`;
    const full = me.players.length >= Market.ROSTER_MAX ? '<div class="warnbox" style="margin-bottom:12px">정식 로스터가 15명이라 정식 계약은 할 수 없어요. 투웨이·Exhibit 10 계약은 따로 자리가 있어요.</div>' : '';
    const total = Market.freeAgents(league).length;
    const tools = `<div class="tbl-tools"><span class="cnt">자유계약 선수 <b>${total}</b>명</span>
      <input type="search" data-fa-search class="tsearch" placeholder="선수 이름 검색" aria-label="자유계약 선수 이름 검색" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(faQuery)}"></div>`;
    return `${cap}${full}${tools}<div class="roster" data-fa-table>${faRowsHTML()}</div>
      <p class="note" style="margin-top:8px">시즌이 지날수록 요구액이 내려가요. 연봉 총액이 캡을 넘으면 MLE(중간급 예외)나 최소 연봉으로만 계약할 수 있어요.</p>`;
  }
  // 2.42: 자유계약 표 — 검색어(faQuery)로 이름 거르기
  let faQuery = '';
  function faRowsHTML() {
    const asks = new Map(Market.freeAgents(league).map((p) => [p.id, Market.faAsk(p, season, season && season.myTeam)]));
    const q = L.normName(faQuery);
    const pool = Market.freeAgents(league).filter((p) => !q || L.normName(p.name).includes(q));
    const fas = sortPlayers(pool, 'fa', (p) => asks.get(p.id).salary);
    const rows = fas.map((p) => {
      const ask = asks.get(p.id);
      return `<button class="prow" type="button" data-fa="${p.id}"><span class="no">${p.pos}</span>
        <span class="who"><b>${esc(p.name)}</b>${tagLine(p)}<small>${p.age}세 · ${p.archetype} · ${p.nation}${GLeague.acceptsSmallDeal(p, season) && p.yearsPro <= L.TWO_WAY.maxYearsPro ? ' · 투웨이 가능' : ''}</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span>
        <span class="sal"><b>${money(ask.salary)}</b><small>요구 ${ask.years}년</small></span></button>`;
    }).join('');
    const none = q ? `<div class="posgroup">'${esc(faQuery.trim())}' 이름의 자유계약 선수가 없어요</div>` : '<div class="posgroup">남은 자유계약 선수가 없어요</div>';
    return `${sortHead('fa', '포지션', '요구 연봉')}${rows || none}`;
  }

  // 2.42: 이적 기록 세그먼트 (전체 · 방출 · 트레이드 · 계약)
  const LOG_KINDS = [['all', '전체'], ['waive', '방출'], ['trade', '트레이드'], ['sign', '계약']];
  function movesHTML() {
    const moves = season.moves || [];
    if (!moves.length) return '<div class="empty">아직 이적 기록이 없어요. 리그 전체의 트레이드, 계약, 방출이 여기에 쌓여요.</div>';
    const k = LOG_KINDS.some(([x]) => x === prefs.logKind) ? prefs.logKind : 'all';
    const seg = `<div class="seg logseg" role="group" aria-label="이적 기록 종류">${LOG_KINDS.map(([x, lb]) => {
      const n = Market.filterMoves(moves, x).length;
      return `<button type="button" data-logk="${x}" aria-pressed="${k === x}">${lb} <small>${n}</small></button>`;
    }).join('')}</div>`;
    const list = Market.filterMoves(moves, k);
    const body = list.length ? `<ul class="movelist">${list.map((m) => `<li><span class="dt">${shortDate(m.day)}</span><span>${esc(m.text)}</span></li>`).join('')}</ul>`
      : `<div class="empty" style="margin:0">아직 ${LOG_KINDS.find(([x]) => x === k)[1]} 기록이 없어요.</div>`;
    return `${seg}<div class="card">${body}</div>`;
  }

  /* ---------- 자유계약 협상 창 ---------- */
  function openFA(id) {
    faState = { id, resp: null, salary: null, years: null, sched: null, done: null, promise: 'none', option: '', ntc: false };
    renderFA();
    openDialog($('faDialog'));
  }

  // 2.56: 연도별 연봉 — 첫 시즌(오프시즌이면 다음 시즌), 칸 수 맞추기, 총액·평균·인상 한도
  const faFirstYear = () => curYear() + (season && season.off ? 1 : 0);
  function faFitSched() {
    const y = faState.years || 1;
    if (!Array.isArray(faState.sched)) faState.sched = [];
    if (!faState.sched.length) faState.sched.push(faState.salary);
    while (faState.sched.length < y) faState.sched.push(faState.sched[faState.sched.length - 1]);
    faState.sched.length = y;
    faState.salary = faState.sched[0];
  }
  const r1v = (x) => Math.round(x * 10) / 10;
  function faTotalHTML(p) {
    const sc = faState.sched, bird = p.bird === season.myTeam;
    const total = sc.reduce((a, b) => a + (b || 0), 0);
    const chk = Market.schedCheck(sc.map((x) => x || 0), bird);
    const pct = Math.round((bird ? Market.RAISE.bird : Market.RAISE.other) * 100);
    const shapes = sc.length > 1 ? `<span class="fa-shapes"><button type="button" class="btn ghost sm" data-fa-shape="flat">모두 같게</button><button type="button" class="btn ghost sm" data-fa-shape="up">해마다 +${pct}%</button><button type="button" class="btn ghost sm" data-fa-shape="down">해마다 −${pct}%</button></span>` : '';
    return `<div class="fa-sum"><span>총액 <b>${money(total)}</b></span><span>연평균 <b>${money(total / sc.length)}</b></span></div>${shapes}
      ${chk.ok ? (sc.length > 1 ? `<p class="note">해마다 첫해 연봉의 ${pct}%(${money(sc[0] * pct / 100)})까지 올리거나 내릴 수 있어요${bird ? ' (재계약)' : ''}. 선수는 연평균으로 판단하고, 샐러리캡은 첫해 연봉으로 따져요.</p>` : '') : `<p class="note warn-txt">${esc(chk.reason)}</p>`}`;
  }
  function faShape(kind) {
    const p = playerById(faState.id);
    const r = p && p.bird === season.myTeam ? Market.RAISE.bird : Market.RAISE.other;
    const a = faState.sched[0];
    faState.sched = faState.sched.map((_, i) => (i === 0 ? a : Math.max(0, Math.floor((a + (kind === 'up' ? 1 : kind === 'down' ? -1 : 0) * a * r * i) * 10) / 10)));
    faState.resp = null;
    renderFA();
  }
  function faPathHTML(me, p) {
    const path = Market.signingPath(league, me, faState.salary || 0, p.yearsPro, season, p);
    return path.ok ? `계약 방식: <b>${path.label}</b>` : path.reason;
  }

  // FA 창: 투웨이 · Exhibit 10 계약 (1.43)
  function smallDealHTML(me, p) {
    const tw = GLeague.canTwoWay(league, season, me.id, p);
    const e10 = GLeague.canE10(league, season, me.id, p);
    const twLine = `<div class="sd-row"><div><b>투웨이 계약</b><small>2년 · 연 ${money(L.TWO_WAY.salary())} · 샐러리캡 밖 · G리그에서 뛰다가 콜업하면 NBA ${L.TWO_WAY.games}경기까지 · 플레이오프 출전 불가</small>${tw.ok ? '' : `<em>${esc(tw.reason)}</em>`}</div>
      <button class="btn" type="button" data-fa-tw ${tw.ok ? '' : 'disabled'}>투웨이 계약</button></div>`;
    const e10Line = `<div class="sd-row"><div><b>Exhibit 10 (캠프 계약)</b><small>1년 최소 연봉 비보장 · 개막 전에 투웨이 전환 / 정식 계약 / 방출 후 G리그 합류 중 결정 · 보너스 최대 ${kmoney(L.E10.bonus())}</small>${e10.ok ? '' : `<em>${esc(e10.reason)}</em>`}</div>
      <button class="btn" type="button" data-fa-e10 ${e10.ok ? '' : 'disabled'}>Exhibit 10</button></div>`;
    return `<div class="box sd"><h3>다른 계약 방식 <span>투웨이 ${me.twoWay.length}/${L.TWO_WAY.slots} · Exhibit 10 ${me.e10.length}/${L.E10.max}</span></h3>${twLine}${e10Line}</div>`;
  }
  function renderFA() {
    const dlg = $('faDialog');
    const p = playerById(faState.id);
    if (!p) { closeDialog(dlg); return; }
    const me = teamById(season.myTeam);
    const close = '<button class="close" type="button" data-close aria-label="닫기">×</button>';
    if (faState.done) {
      dlg.innerHTML = `<div class="sheet"><div class="sheet-head"><span class="patch" style="background:${me.color}">${p.number}</span>
        <div style="min-width:0"><h2 id="faName">${esc(p.name)}</h2><p>${esc(me.city)} ${esc(me.name)} 합류</p></div>${close}</div>
        <div class="verdict accept"><q>${esc(faState.done)}</q></div>
        <div class="pactions"><button class="btn primary" type="button" data-close>닫기</button><button class="btn" type="button" data-player="${p.id}">선수 상세</button></div></div>`;
      return;
    }
    const ask = Market.faAsk(p, season, season && season.myTeam);
    const max = Market.maxOffer(league, me, p.yearsPro, season, p);
    if (faState.salary == null) faState.salary = Math.max(ask.min, Math.min(ask.salary, max));
    if (faState.years == null) faState.years = ask.years;
    faFitSched(); // 2.56: 계약 기간만큼 해마다 연봉 칸
    const role = Market.expectedMinutes(me, p);
    const full = me.players.length >= Market.ROSTER_MAX;
    const roleText = role.min > 0 ? `예상 ${Math.round(role.min)}분 · ${role.role === '선발' ? '선발' : '벤치 로테이션'}` : '로테이션 밖 (출전 제외)';
    let resp = '';
    if (faState.resp) {
      const r = faState.resp;
      const tone = r.result === 'accept' ? 'accept' : r.result === 'counter' ? 'close' : 'no';
      resp = `<div class="verdict ${tone}"><span class="who">${esc(p.name)}의 답</span><q>${esc(r.text)}</q>
        ${r.result === 'counter' ? `<div class="actions"><button class="btn primary" type="button" data-fa-counter>${r.counterSched && r.counterSched.length > 1 ? `연평균 ${money(r.counter)}로 계약하기` : `${money(r.counter)}로 계약하기`}</button></div>` : ''}</div>`;
    }
    dlg.innerHTML = `<div class="sheet">
      <div class="sheet-head"><span class="patch" style="background:${FA_TEAM.color}">${p.pos}</span>
        <div style="min-width:0"><h2 id="faName">${esc(p.name)}</h2><p>${p.bird === me.id ? '재계약 대상 (버드 권리)' : p.glTeam ? `자유계약 · ${esc(L.glTeam(p.glTeam).full)} 소속 (${esc(teamById(p.glTeam).name)} 산하)` : '자유계약'} · ${p.age}세 · ${p.archetype} · ${p.nation}</p></div>${close}</div>
      <div class="two">
        <div class="box"><h3>능력 평가</h3>
          <div class="kv"><span>현재 능력</span>${caStars(p)}</div>
          <div class="kv"><span>잠재 능력</span>${paStars(p)}</div>
          <div class="kv"><span>우리 팀에서</span><b>${roleText}</b></div></div>
        <div class="box"><h3>요구 조건</h3>
          <div class="kv"><span>요구 연봉</span><b class="big">${money(ask.salary)}</b></div>
          <div class="kv"><span>계약 기간</span><b>${ask.years}년</b></div>
          <div class="kv"><span>최소 연봉</span><b>${money(ask.min)}</b></div></div>
      </div>
      ${full ? '<div class="warnbox">로스터가 15명이에요. 로스터에서 선수를 방출하면 계약할 수 있어요.</div>' : ''}
      <div class="box"><h3>제안</h3>
        <div class="faform">
          <label>계약 기간<select id="faYears">${[1, 2, 3, 4].map((y) => `<option value="${y}" ${y === faState.years ? 'selected' : ''}>${y}년</option>`).join('')}</select></label>
          <div class="fa-sched">${faState.sched.map((v, i) => `<label>${i + 1}년차 · ${L.seasonLabel(faFirstYear() + i)} ($M)<input data-fa-sal="${i}" type="number" inputmode="decimal" step="0.1" min="${ask.min}" ${i === 0 ? `max="${max}"` : ''} value="${v}"></label>`).join('')}</div>
          <div class="fa-total" id="faTotal">${faTotalHTML(p)}</div>
          <label>역할 약속<select id="faPromise">${Object.entries(Market.PROMISE).map(([k, v]) => `<option value="${k}" ${k === faState.promise ? 'selected' : ''}>${v.label}${v.min ? ` · ${v.min}분+` : ''}</option>`).join('')}</select></label>
          <label>마지막 해 옵션<select id="faOption" ${faState.years < 2 ? 'disabled' : ''}><option value="">없음</option>${Market.OPTIONS.map((o) => `<option value="${o}" ${o === faState.option ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
          <label class="chk"><input id="faNtc" type="checkbox" ${faState.ntc ? 'checked' : ''}> 트레이드 거부권</label>
        </div>
        <p class="note">원하는 역할: <b>${Market.PROMISE[Market.wantRole(p)].label}${Market.wantRole(p) !== 'none' ? ` (${Market.PROMISE[Market.wantRole(p)].min}분 이상)` : ''}</b>${Market.promiseTrust(league, season, me.id) < 1 ? ' · <span class="warn-txt">최근 약속을 어겨서 약속 효과가 절반이에요</span>' : ''}
          <br>약속을 어기면: 시즌 중간에 4분 넘게 모자라면 트레이드 요구, 시즌 끝에 모자라면 재계약 거절. 옵션은 2년 이상 계약에서만, 거부권 선수는 본인이 원할 때만 트레이드할 수 있어요.</p>
        <span class="pathtag" id="faPath">${faPathHTML(me, p)}</span>
        <p class="note">이 선수에게 제안할 수 있는 최대 연봉은 ${money(max)}이에요.</p>
        <div class="pactions"><button class="btn primary" type="button" data-fa-offer ${full ? 'disabled' : ''}>제안하기</button>
          <button class="btn" type="button" data-player="${p.id}">선수 상세</button></div>
      </div>
      ${smallDealHTML(me, p)}
      ${resp}
    </div>`;
  }

  function faOffer(salary) {
    const p = playerById(faState.id);
    const me = teamById(season.myTeam);
    if (salary != null && faState.resp && faState.resp.counterSched) faState.sched = faState.resp.counterSched.slice(); // 역제안: 모양은 그대로 금액만
    else if (salary != null) faState.sched = faState.sched.map(() => salary);
    const sched = faState.sched.map((x) => r1v(x || 0));
    const offer = { salary: sched[0], sched, years: faState.years,
      promise: faState.promise, option: faState.years >= 2 ? faState.option || null : null, ntc: !!faState.ntc };
    const r = Market.faRespond(league, season, p, me.id, offer);
    if (r.result === 'accept') {
      Market.signFA(league, season, p, me.id, offer, r.path);
      const ex = [offer.option, offer.ntc ? '트레이드 거부권' : '', offer.promise && offer.promise !== 'none' ? `${Market.PROMISE[offer.promise].label} 약속` : ''].filter(Boolean);
      const tot = sched.reduce((a, b) => a + b, 0);
      faState.done = `${r.text} ${offer.years}년 ${sched.every((x) => x === sched[0]) ? money(sched[0]) : `총 ${money(tot)} (${sched.map(money).join(' → ')})`} · ${r.path.label}${ex.length ? ' · ' + ex.join(' · ') : ''}`;
      renderAll();
      saveGame();
    } else {
      faState.resp = r;
    }
    renderFA();
  }

  /* =========================================================
     재정
     ========================================================= */
  const moodClass = (c) => (c >= 65 ? 'mood-good' : c >= 45 ? 'mood-mid' : 'mood-bad');
  const GS_LABEL = { done: '달성', live: '진행 중', warn: '주의', fail: '실패' };
  const signed = (m) => `${m >= 0 ? '+' : '-'}$${Math.abs(m).toFixed(1)}M`;

  function confGauge(c) {
    return `<div class="gauge-wrap"><div class="gauge">
        <span style="width:30%;background:var(--z4)"></span><span style="width:15%;background:var(--z2)"></span>
        <span style="width:20%;background:var(--z1)"></span><span style="width:35%;background:var(--z0)"></span>
      </div><span class="gauge-dot" style="left:${c}%"></span></div>`;
  }

  function goalsHTML() {
    const o = season.fin.owner;
    return `<ul class="goals">${o.goals.map((g) => {
      const st = Finance.goalStatus(season, league, g);
      return `<li><b>${esc(g.label)}</b><span class="gs ${st.state}">${GS_LABEL[st.state]}</span><small>${esc(st.text)}</small></li>`;
    }).join('')}</ul>`;
  }

  function ownerFinalHTML() {
    const f = season.fin && season.fin.owner.final;
    if (!f) return '';
    return `<div class="card" style="text-align:left;width:100%;max-width:480px">
      <h3>구단주 시즌 평가 <span>신뢰도 ${Math.round(f.confidence)}</span></h3>
      <div style="display:flex;gap:14px;align-items:center"><span class="grade ${moodClass(f.confidence)}">${f.grade}</span><q>${esc(f.text)}</q></div>
      <ul class="goals">${f.results.map((r) => `<li><b>${esc(r.label)}</b><span class="gs ${r.state}">${GS_LABEL[r.state]}</span><small>${esc(r.text)}</small></li>`).join('')}</ul>
      ${f.fired ? '<div class="warnbox" style="margin-top:10px">구단주가 단장을 해임했어요. 같은 리그로 다시 하거나 새 게임을 시작하세요.</div>' : ''}
    </div>`;
  }

  function renderFinance() {
    const el = $('view-finance');
    if (!season || !season.fin) { el.innerHTML = '<div class="empty">구단을 선택하면 재정 장부가 시작돼요.</div>'; return; }
    const me = teamById(season.myTeam);
    const f = season.fin.teams[me.id];
    const now = Finance.totals(f);
    const pj = Finance.projection(season, league, me.id);
    const o = season.fin.owner;
    const done = season.phase === 'done';

    const ownerCard = `<div class="card">
      <h3>구단주 <span>${me.city} ${me.name}</span></h3>
      <div class="owner-top"><span class="conf ${moodClass(o.confidence)}">${Math.round(o.confidence)}<small>${Finance.mood(o.confidence)}</small></span><span class="note">한 달마다 성적과 재정을 점검해요</span></div>
      ${confGauge(o.confidence)}
      ${goalsHTML()}
      ${o.log.length ? `<h4 class="eyebrow" style="margin:14px 0 4px">점검 기록</h4><ul class="owner-log">${o.log.slice(0, 6).map((l) =>
        `<li><span class="dt">${shortDate(l.day)}</span><span>${esc(l.label)} · ${esc(l.text)}</span><span class="dl ${l.delta >= 0 ? 'mood-good' : 'mood-bad'}">${l.delta >= 0 ? '+' : ''}${l.delta}</span></li>`).join('')}</ul>` : '<p class="note">첫 점검은 개막 30일 뒤예요.</p>'}
    </div>`;

    const plCard = `<div class="card">
      <h3>손익 <span>${done ? '시즌 최종' : '시즌 예상은 지금 연봉과 인기도가 유지된다고 가정'}</span></h3>
      <div class="pl-big">
        <div><span>${done ? '최종 손익' : '시즌 예상 손익'}</span><b class="${pj.profit >= 0 ? 'pos' : 'neg'}">${signed(pj.profit)}</b></div>
        <div><span>지금까지</span><b class="${now.profit >= 0 ? 'pos' : 'neg'}" style="font-size:22px">${signed(now.profit)}</b></div>
      </div>
      ${breakdownHTML(pj)}
    </div>`;

    const att = f.homeGames ? f.attSum / f.homeGames : Finance.attendance(season, league, me.id);
    const edge = Finance.homeEdge(season, league, me.id);
    const alt = Finance.ALTITUDE[me.id] ? ' · 고지대 보너스' : '';
    const fanCard = `<div class="card">
      <h3>팬과 관중 <span>인기도는 승패와 플레이오프로 변해요</span></h3>
      <dl class="kpis">
        <div><dt>팬 인기도</dt><dd>${Math.round(f.pop)}<small>/ 100</small></dd></div>
        <div><dt>평균 관중</dt><dd>${Math.round(att * 100)}%<small>${Math.round(att * Finance.ARENA_SEATS).toLocaleString()}명</small></dd></div>
        <div><dt>평균 티켓 가격</dt><dd>$${Finance.MARKET[me.market].price}</dd></div>
        <div><dt>홈 경기</dt><dd>${f.homeGames}<small>/ 41</small></dd></div>
      </dl>
      <p class="note" style="margin-top:8px">홈 이점 ${(edge * 100).toFixed(2)}%p (슛 성공률)${alt}. 관중이 많을수록 홈 이점이 조금 커져요.</p>
    </div>`;

    const lt = Finance.luxuryTax(me.payroll);
    const limit = Finance.payrollLimit(season, me.id);
    const taxRows = lt.tiers.map((t, i) => `<tr><td>${i * 5}~${i * 5 + t.chunk}M 초과분</td><td>${t.rate.toFixed(2)}배</td><td>${money(t.tax)}</td></tr>`).join('');
    const taxCard = `<div class="card">
      <h3>사치세 <span>${season.fin.taxDone ? '정규시즌 종료 때 정산 완료' : '정규시즌 마지막 날 연봉 기준으로 정산'}</span></h3>
      <dl class="kpis">
        <div><dt>연봉 총액</dt><dd>${money(me.payroll)}</dd></div>
        <div><dt>사치세 기준</dt><dd>${money(L.CAP.tax)}</dd></div>
        <div><dt>${season.fin.taxDone ? '낸 사치세' : '예상 사치세'}</dt><dd>${money(season.fin.taxDone ? f.exp.tax : lt.tax)}</dd></div>
        <div><dt>구단주 연봉 한도</dt><dd>${money(limit)}<small>${Finance.LIMIT_LABEL[me.market]}</small></dd></div>
      </dl>
      ${lt.tax > 0 ? `<table class="tiers"><thead><tr><th>구간</th><th>세율</th><th>세금</th></tr></thead><tbody>${taxRows}</tbody></table>` : `<p class="note" style="margin-top:8px">사치세 기준까지 ${money(L.CAP.tax - me.payroll)} 남았어요. 사치세를 내지 않는 팀은 다른 팀이 낸 사치세를 나눠 받아요.</p>`}
      <p class="note" style="margin-top:8px">구단주는 한도를 넘는 트레이드와 계약을 허락하지 않아요. 최소 연봉 계약은 언제나 가능해요.</p>
    </div>`;

    const lv = league.teamState[me.id].scout || 2;
    const scoutCard = `<div class="card"><h3>스카우트 투자 <span>비용은 정규시즌 동안 나눠서 나가요</span></h3>
      <div class="scoutsel">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-scout="${n}" aria-pressed="${n === lv}"><b>${n}단계</b>${Offseason.SCOUT_TEXT[n]} · $${Finance.SCOUT_COST[n]}M</button>`).join('')}</div>
      <p class="note" style="margin-top:8px">단계가 높을수록 다른 팀 선수의 잠재력·성격·건강 상태와 드래프트 유망주를 더 정확하게 볼 수 있어요. 내 팀 선수는 늘 정확히 보여요.</p></div>`;
    el.innerHTML = `<div class="fin">
      <div class="fin-grid">${ownerCard}${plCard}</div>
      <div class="fin-grid">${fanCard}${taxCard}</div>
      ${staffCardHTML(me)}
      ${scoutCard}
      ${leagueFinanceHTML()}
    </div>`;
  }

  // 재정 화면의 코칭스태프 요약 (자세한 건 코칭스태프 탭)
  function staffCardHTML(me) {
    const ts = league.teamState[me.id];
    const f = season.fin.teams[me.id];
    const row = (x) => x ? `<div class="kv"><span>${staffRole(x.role)}</span><b>${esc(x.name)} · 별 ${x.lv.toFixed(1)} · ${money(x.salary)}</b></div>` : '';
    return `<div class="card"><h3>코칭스태프 <span>연봉 ${money((ts.hc ? ts.hc.salary : 0) + (ts.dc ? ts.dc.salary : 0))} / 시즌</span></h3>
      ${row(ts.hc)}${row(ts.dc)}${f.exp.buyout ? `<div class="kv"><span>경질 위약금</span><b>${money(f.exp.buyout)}</b></div>` : ''}
      <div class="actions" style="margin-top:10px"><button class="btn" type="button" data-goto-staff>코칭스태프 보기</button></div></div>`;
  }

  function breakdownHTML(pj) {
    const revs = [['리그 중계권', pj.rev.media], ['지역 중계권', pj.rev.local], ['티켓', pj.rev.tickets], ['굿즈·스폰서', pj.rev.merch], ['플레이오프', pj.rev.playoffs], ['사치세 분배금', pj.rev.taxShare]];
    const exps = [['선수 연봉', pj.exp.salary], ['운영비', pj.exp.ops], ['코칭스태프', pj.exp.staff || 0], ['경질 위약금', pj.exp.buyout || 0], ['Exhibit 10 보너스', pj.exp.bonus || 0], ['스카우트', pj.exp.scout || 0], ['사치세', pj.exp.tax]];
    const max = Math.max(...revs.concat(exps).map((x) => x[1]), 1);
    const row = (cls) => ([k, v]) => `<div class="brow"><span>${k}</span><span class="bar"><i class="${cls}" style="width:${(v / max) * 100}%"></i></span><span class="v">${money(v)}</span></div>`;
    return `<div class="brk">
      <h4>수입 · 합계 ${money(pj.revTotal)}</h4>${revs.map(row('in')).join('')}
      <h4>지출 · 합계 ${money(pj.expTotal)}</h4>${exps.map(row('out')).join('')}
    </div>`;
  }

  function leagueFinanceHTML() {
    const rows = league.teams.map((t) => {
      const f = season.fin.teams[t.id];
      const pj = Finance.projection(season, league, t.id);
      const att = f.homeGames ? f.attSum / f.homeGames : Finance.attendance(season, league, t.id);
      return { t, f, pj, att };
    }).sort((a, b) => b.pj.profit - a.pj.profit);
    const body = rows.map(({ t, f, pj, att }) => `<tr class="${t.id === season.myTeam ? 'me' : ''}">
      <th scope="row">${patch(t, true)}${esc(t.name)}</th><td>${L.MARKET_LABEL[t.market].replace(' 시장', '')}</td>
      <td>${money(t.payroll)}</td><td>${Math.round(f.pop)}</td><td>${Math.round(att * 100)}%</td><td>${signed(pj.profit)}</td></tr>`).join('');
    return `<div><div class="section-head" style="margin-top:4px"><h2>리그 재정 비교</h2><span>${season.phase === 'done' ? '최종 손익' : '시즌 예상 손익'} 순</span></div>
      <div class="stwrap"><table class="st" style="min-width:520px"><thead><tr><th class="rk" style="display:none"></th><th scope="col">팀</th><th>시장</th><th>연봉 총액</th><th>인기도</th><th>관중</th><th>손익</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }

  /* =========================================================
     트레이드 제안 (AI → 나)
     ========================================================= */
  const openOffers = () => (season && season.offers ? season.offers.filter((o) => o.status === 'open') : []);

  function assetStatic(sel) {
    if (!sel.players.length && !sel.picks.length) return '<div class="asset static"><span class="nm"><b>없음</b><small>아무것도 주지 않아요</small></span><span></span><span class="sal">-</span></div>'; // 2.60 연봉 정리
    return sel.players.map((id) => playerById(id)).filter(Boolean).map((p) => `<div class="asset static" data-player="${p.id}">
        <span class="nm"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${p.archetype}</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span>
        <span class="sal">${money(p.contract.salary)}<small>${p.contract.years}년</small></span></div>`)
      .concat(sel.picks.map((id) => league.picks.find((k) => k.id === id)).filter(Boolean).map((k) => {
        const lb = Market.pickLabel(k, league, season);
        return `<div class="asset static"><span class="nm"><b>${lb.title}</b><small>${esc(lb.sub)}</small></span><span></span><span class="sal">-</span></div>`;
      })).join('');
  }

  function offerCardHTML(o) {
    const t = teamById(o.from);
    const me = teamById(season.myTeam);
    const target = playerById(o.target);
    const until = season.off ? `FA ${o.expFa + 1}일차까지` : `${shortDate(o.expires)}까지`;
    const ev = Market.evaluate(league, season, me.id, o.from, o.get, o.give);
    const checks = [
      `<li class="${ev.sMe.ok && ev.limMe.ok ? 'ok' : 'bad'}">연봉 총액 ${money(me.payroll)} → ${money(ev.sMe.after)} (${L.payrollZone(ev.sMe.after).label})</li>`,
      `<li class="${ev.rosterMe <= Market.ROSTER_MAX && ev.rosterMe >= Market.ROSTER_MIN ? 'ok' : 'bad'}">로스터 ${me.players.length}명 → ${ev.rosterMe}명</li>`,
    ].join('');
    return `<div class="card offer">
      <h3><span style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--ink);font-weight:700">${patch(t, true)}${esc(t.city)} ${esc(t.name)}의 제안</span><span>${until}</span></h3>
      <p class="owner-say" style="margin:0 0 10px"><q>${o.kind === 'dump'
        ? `연봉을 좀 정리해야 해요. ${esc(target ? target.name : '이 선수')}의 계약을 받아 주면 ${o.give.players.length + o.give.picks.length > 1 ? '함께 얹어 드릴게요' : '그대로 넘길게요'}. 우리는 아무것도 받지 않아도 돼요.`
        : `${esc(target ? target.name : '그 선수')}에게 관심이 있어요. 이 조건이면 어때요?`}</q> <span class="note">· ${o.kind === 'dump' ? `연봉 정리 · ${L.payrollZone(t.payroll).label}` : Market.MODE_LABEL[Market.modeOf(t)]}</span></p>
      <div class="tcols"><div class="alist"><h3>받을 것</h3>${assetStatic(o.give)}</div><div class="alist"><h3>줄 것</h3>${assetStatic(o.get)}</div></div>
      <ul class="checks" style="margin-top:10px">${checks}</ul>
      <div class="actions" style="margin-top:10px"><button class="btn primary" type="button" data-offer-yes="${o.id}">수락</button>
        <button class="btn" type="button" data-offer-edit="${o.id}">조정해서 보내기</button><button class="btn" type="button" data-offer-no="${o.id}">거절</button></div>
    </div>`;
  }

  function offersHomeHTML() {
    if (!season) return '';
    const open = openOffers();
    const flash = offerFlash ? `<div class="warnbox">${esc(offerFlash)}</div>` : '';
    const alert = offerAlert && open.length ? '<div class="warnbox"><b>새 트레이드 제안이 도착해서 진행을 멈췄어요.</b> 수락하거나 거절하고 계속 진행하세요. 그냥 진행해도 돼요.</div>' : '';
    return flash + alert + open.map(offerCardHTML).join('');
  }

  function offersTabHTML() {
    const open = openOffers();
    const past = (season.offers || []).filter((o) => o.status !== 'open');
    const label = { accepted: '수락', declined: '거절', expired: '만료' };
    const hist = past.map((o) => {
      const t = teamById(o.from);
      const tg = playerById(o.target);
      return `<li><span class="dt">${label[o.status]}</span><span>${esc(t.name)} · ${esc(tg ? tg.name : '선수')}${o.kind === 'dump' ? ' 연봉 정리 제안' : '에 대한 제안'}</span></li>`;
    }).join('');
    return `${offerFlash ? `<div class="warnbox" style="margin-bottom:12px">${esc(offerFlash)}</div>` : ''}
      ${open.length ? open.map(offerCardHTML).join('') : '<div class="empty">지금 받은 제안이 없어요. 시즌 중이나 오프시즌 FA 기간에 다른 구단 단장들이 제안을 보내요.</div>'}
      ${hist ? `<div class="card" style="margin-top:16px"><h3>지난 제안</h3><ul class="movelist">${hist}</ul></div>` : ''}`;
  }

  function offerAction(kind, id) {
    const o = (season.offers || []).find((x) => x.id === id);
    if (!o) return;
    offerAlert = false;
    if (kind === 'yes') {
      const r = Market.acceptOffer(league, season, id, season.myTeam);
      offerFlash = r.ok ? `트레이드 성사! ${r.text.replace(/^트레이드: /, '')}` : r.text;
    } else if (kind === 'no') {
      Market.declineOffer(season, id);
      offerFlash = `${teamById(o.from).name}의 제안을 거절했어요.`;
    } else if (kind === 'edit') {
      resetTrade(o.from);
      trade.give = { players: o.get.players.slice(), picks: o.get.picks.slice() };
      trade.get = { players: o.give.players.slice(), picks: o.give.picks.slice() };
      trade.note = '받은 제안을 불러왔어요. 바꿔서 다시 제안해 보세요.';
      prefs.mkMode = 'trade';
      renderAll();
      setTab('market');
      window.scrollTo({ top: 0 });
      return;
    }
    renderAll();
    saveGame();
  }

  /* =========================================================
     오프시즌
     ========================================================= */
  function stepperHTML() {
    const cur = Offseason.STEPS.indexOf(season.off.step);
    return `<div class="stepper">${Offseason.STEPS.map((k, i) => `<span class="${i < cur ? 'done' : i === cur ? 'now' : ''}">${i + 1}. ${Offseason.STEP_NAME[k]}</span>`).join('')}</div>`;
  }

  function offHTML() {
    const body = { review: offReviewHTML, draft: offDraftHTML, resign: offResignHTML, fa: offFaHTML, ready: offReadyHTML }[season.off.step]();
    return `<div class="off">${stepperHTML()}${staffAlertCard()}${body}</div>`;
  }

  function offHead(title, text) {
    return `<div class="off-head"><h2>${title}</h2><p>${text}</p></div>`;
  }

  function offReviewHTML() {
    const off = season.off;
    const me = teamById(season.myTeam);
    const fin = season.fin && season.fin.owner.final;
    const fired = fin && fin.fired;
    const aw = off.awards;
    const award = (tag, a) => (a ? `<div class="award"><span class="tag">${tag}</span><span><b>${esc(a.name)}</b><small>${esc(teamName(a.team))} · ${esc(a.line)}</small></span></div>` : '');
    const ct = teamById(season.champion);
    const devs = off.dev.slice().sort((a, b) => (b.after - b.before) - (a.after - a.before));
    const devRows = devs.map((d) => {
      const delta = d.after - d.before;
      const cls = delta >= 0.5 ? 'up' : delta <= -0.5 ? 'down' : '';
      return `<div class="devrow"><span class="nm"><button class="link" type="button" data-player="${d.id}" style="text-decoration:none;color:inherit;font-weight:600">${esc(d.name)}</button><small>${d.pos}</small></span>
        <span class="age">${d.age}세</span><span>${stars(d.after)}</span><span class="d ${cls}">${delta >= 0 ? '+' : ''}${delta.toFixed(1)}</span></div>`;
    }).join('');
    const ret = off.retired.slice().sort((a, b) => b.ca - a.ca).slice(0, 12)
      .map((r) => `<li class="${r.mine ? 'me' : ''}"><span>${esc(r.name)} <small>${r.age}세 · ${esc(teamName(r.team))}</small></span>${stars(r.ca)}</li>`).join('');
    const exp = Offseason.myExpiring(season, league).map((p) => esc(p.name));
    const opts = off.options.map((id) => playerById(id)).filter(Boolean).map((p) => esc(p.name));
    const firedBox = fired ? `<div class="card"><h3>단장 해임</h3>
        <p class="note">구단주가 ${esc(me.name)} 단장직에서 해임했어요. 같은 리그의 다른 구단을 맡아 오프시즌부터 이어갈 수 있어요.</p>
        <div class="pickgrid" style="padding-bottom:0">${league.teams.filter((t) => t.id !== me.id).sort((a, b) => a.rank - b.rank).map((t) =>
          `<button class="pickcard" type="button" data-takeover="${t.id}">${patch(t)}<span class="nm"><b>${esc(t.city)} ${esc(t.name)}</b><small>${t.status} · ${L.MARKET_LABEL[t.market]}</small></span><span class="rt">${t.rating.toFixed(1)}<small>전력</small></span></button>`).join('')}</div>
        <div class="actions" style="margin-top:10px"><button class="btn" type="button" data-act="reset">새 게임</button></div></div>` : '';
    return `${offHead(`${seasonTag(season.year)} 시즌 결산`, '한 시즌을 정리하고 선수들이 한 살씩 나이를 먹었어요. 성장과 노화, 은퇴가 반영됐어요.')}
      ${firedBox}
      <div class="fin-grid">
        <div class="card"><h3>시상 <span>우승 ${esc(ct.city)} ${esc(ct.name)}</span></h3>${award('MVP', aw.mvp)}${award('신인왕', aw.roy)}${!aw.mvp && !aw.roy ? '<p class="note">수상자 없음</p>' : ''}
          ${fin ? `<div class="award"><span class="tag">구단주</span><span><b>${fin.grade}등급 · 신뢰도 ${Math.round(fin.confidence)}</b><small>${esc(fin.text)}</small></span></div>` : ''}</div>
        <div class="card"><h3>은퇴 <span>리그 전체 ${off.retired.length}명</span></h3>${ret ? `<ul class="simple-list">${ret}</ul>` : '<p class="note">은퇴한 선수가 없어요.</p>'}</div>
      </div>
      <div class="card"><h3>내 팀 성장과 노화 <span>현재 능력 변화</span></h3>${devRows || '<p class="note">선수가 없어요.</p>'}
        <p class="note" style="margin-top:8px">어리고 잠재력과 성실성이 높을수록, 많이 뛸수록 성장해요. 30대부터는 신체 능력이 먼저 떨어져요.</p></div>
      <div class="card"><h3>계약 만료 <span>재계약 단계에서 결정해요</span></h3>
        <p class="note">${exp.length ? `재계약 대상: ${exp.join(', ')}` : '계약이 끝나는 선수가 없어요.'}${opts.length ? `<br>팀 옵션 결정: ${opts.join(', ')}` : ''}${off.optedOut.length ? `<br>리그 전체 선수 옵션 포기(시장으로): ${off.optedOut.map((x) => esc(x.name)).join(', ')}` : ''}</p></div>
      ${fired ? '' : '<div class="actions"><button class="btn primary" type="button" data-off="draft">드래프트로</button></div>'}`;
  }

  function offDraftHTML() {
    const off = season.off;
    const me = season.myTeam;
    const pk = Offseason.currentPick(season);
    const myTurn = pk && pk.owner === me;
    const lot = off.lottery.map((x) => `<tr class="${x.id === me ? 'me' : ''}"><td>${x.pre}</td><td>${esc(teamName(x.id))}</td><td>${x.odds}%</td><td class="${x.got < x.pre ? 'jump' : ''}">${x.got}순위</td></tr>`).join('');
    const order = off.order.map((x, i) => {
      const t = teamById(x.owner);
      const via = x.orig !== x.owner ? ` (${esc(teamName(x.orig))} 지명권)` : '';
      return `<div class="${i === off.pickIdx ? 'cur' : ''} ${x.owner === me ? 'me' : ''}"><b>${x.no}</b>${esc(t.name)}<span>${x.pid ? esc(playerById(x.pid).name) : x.round === 1 ? '1라운드' + via : '2라운드' + via}</span></div>`;
    }).join('');
    const board = Offseason.myBoard(league, me).map(({ p }) => `<div class="prospect">
        <span class="who"><b data-player="${p.id}">${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${p.height}cm · ${p.archetype} · ${p.nation}</small></span>
        <span class="ab">${caStars(p)}${paStars(p)}</span>
        ${myTurn ? `<button class="btn primary" type="button" data-draft="${p.id}">지명</button>` : '<span></span>'}</div>`).join('');
    const status = !pk ? '모든 지명이 끝났어요.' : myTurn ? `<b>내 차례예요: ${pk.no}순위.</b> 아래 목록에서 지명하세요.` : `${pk.no}순위 · ${esc(teamName(pk.owner))}의 차례`;
    const buttons = !pk ? '<button class="btn primary" type="button" data-off="resign">재계약으로</button>'
      : myTurn ? '<button class="btn" type="button" data-off="pick-auto">스카우트 1순위로 지명</button><button class="btn" type="button" data-off="draft-finish">나머지 자동 진행</button>'
        : '<button class="btn primary" type="button" data-off="pick-until">내 차례까지 진행</button><button class="btn" type="button" data-off="pick-next">한 명씩 진행</button><button class="btn" type="button" data-off="draft-finish">끝까지 자동 진행</button>';
    const lv = league.teamState[me].scout || 2;
    return `${offHead(`${season.year + 1} 드래프트`, '플레이오프에 못 간 7팀이 로터리로 1~4순위를 뽑고, 나머지는 성적 역순이에요. 1라운드는 순번별 신인 계약 4년, 2라운드는 최소 연봉 2년이에요.')}
      <div class="fin-grid">
        <div class="card"><h3>로터리 결과 <span>꼴찌부터 확률이 높아요</span></h3>
          <table class="lot"><thead><tr><th>성적</th><th>팀</th><th>확률</th><th>결과</th></tr></thead><tbody>${lot}</tbody></table></div>
        <div class="card"><h3>진행 상황</h3><p style="margin:0 0 10px">${status}</p><div class="actions">${buttons}</div></div>
      </div>
      <div class="card"><h3>지명 순서</h3><div class="porder">${order}</div></div>
      <div><div class="section-head" style="margin-top:0"><h2>유망주 목록</h2><span>스카우트 ${lv}단계 평가순 · 흐린 별은 추정 범위</span></div>
        <div class="glist">${board || '<div class="empty">남은 유망주가 없어요.</div>'}</div></div>`;
  }

  function offResignHTML() {
    const me = teamById(season.myTeam);
    const exp = Offseason.myExpiring(season, league);
    const opts = season.off.options.map((id) => playerById(id)).filter(Boolean);
    const row = (p) => {
      const ask = Market.faAsk(p, season, season && season.myTeam);
      return `<div class="rrow"><span class="who"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · ${p.archetype} · 요구 ${money(ask.salary)} · ${ask.years}년</small></span>
        <span class="pactions"><button class="btn primary" type="button" data-fa="${p.id}">협상</button><button class="btn" type="button" data-player="${p.id}">상세</button><button class="btn" type="button" data-letgo="${p.id}">보내기</button></span></div>`;
    };
    const optRow = (p) => `<div class="rrow"><span class="who"><b>${esc(p.name)}</b><small>${p.pos} · ${p.age}세 · 팀 옵션 ${money(p.contract.salary)} (1년)</small></span>
      <span class="pactions"><button class="btn primary" type="button" data-opt-yes="${p.id}">옵션 행사</button><button class="btn" type="button" data-opt-no="${p.id}">거절</button></span></div>`;
    return `${offHead('재계약', '계약이 끝난 우리 선수와 먼저 협상할 수 있어요. 버드 권리 덕분에 샐러리캡을 넘어도 재계약할 수 있고, 구단주 연봉 한도만 지키면 돼요.')}
      <dl class="capcard">
        <div><dt>계약 중인 선수</dt><dd>${me.players.length}<small>명</small></dd></div>
        <div><dt>다음 시즌 연봉 총액</dt><dd>${money(me.payroll)}<small>${L.payrollZone(me.payroll).label}</small></dd></div>
        <div><dt>구단주 연봉 한도</dt><dd>${money(Finance.payrollLimit(season, me.id))}</dd></div>
        <div><dt>샐러리캡</dt><dd>${money(L.CAP.cap)}</dd></div>
      </dl>
      <div class="card"><h3>재계약 대상 <span>${exp.length}명</span></h3>${exp.length ? exp.map(row).join('') : '<p class="note">계약이 끝난 선수가 없어요.</p>'}</div>
      ${opts.length ? `<div class="card"><h3>팀 옵션 <span>결정하지 않으면 행사해요</span></h3>${opts.map(optRow).join('')}</div>` : ''}
      <p class="note">FA 시장을 열면 재계약하지 않은 선수는 다른 팀과도 협상해요. 그 뒤에도 버드 권리는 남아 있어 계속 붙잡을 수 있어요. 다른 팀들도 이때 자기 선수와 재계약해요.</p>
      <div class="actions"><button class="btn primary" type="button" data-off="fa">FA 시장 열기</button></div>`;
  }

  function offFaHTML() {
    const day = season.off.faDay;
    const mine = Offseason.myExpiring(season, league);
    const moves = (season.moves || []).slice(0, 8).map((m) => `<li><span class="dt">${shortDate(m.day)}</span><span>${esc(m.text)}</span></li>`).join('');
    return `${offHead(`FA 시장 · ${day + 1}일차 / ${Offseason.FA_DAYS}일`, '하루가 지날 때마다 다른 팀들이 선수를 영입하고, 남은 선수들의 요구액은 조금씩 내려가요. 좋은 선수는 빨리 데려가야 해요.')}
      ${offersHomeHTML()}
      ${mine.length ? `<div class="warnbox">아직 재계약하지 않은 우리 선수: ${mine.map((p) => `<button class="link" type="button" data-fa="${p.id}">${esc(p.name)}</button>`).join(', ')} (버드 권리 유지)</div>` : ''}
      <div class="actions"><button class="btn primary" type="button" data-off="faday">하루 진행</button><button class="btn" type="button" data-off="fa-end">FA 기간 끝내기</button></div>
      ${faListHTML()}
      ${moves ? `<div class="card"><h3>최근 계약</h3><ul class="movelist">${moves}</ul></div>` : ''}`;
  }

  function offReadyHTML() {
    const me = teamById(season.myTeam);
    const issues = Offseason.rosterIssues(season, league);
    const rookies = me.players.filter((p) => p.draft && p.draft.year === season.year + 1);
    return `${offHead(`${seasonTag(season.year + 1)} 시즌 준비`, '로스터를 13~15명으로 맞추면 새 시즌을 시작할 수 있어요. 지금도 트레이드와 자유계약 영입, 방출을 할 수 있어요.')}
      <dl class="capcard">
        <div><dt>로스터</dt><dd>${me.players.length}<small>/ 15명</small></dd></div>
        <div><dt>연봉 총액</dt><dd>${money(me.payroll)}<small>${L.payrollZone(me.payroll).label}</small></dd></div>
        <div><dt>구단주 연봉 한도</dt><dd>${money(Finance.payrollLimit(season, me.id))}</dd></div>
        <div><dt>신인</dt><dd>${rookies.length}<small>명</small></dd></div>
      </dl>
      ${issues.length ? `<div class="warnbox">${issues.join('<br>')}</div>` : '<p class="note">로스터 준비 완료. 새 시즌에는 구단주가 새 목표를 줘요. 신뢰도는 일부 이어져요.</p>'}
      <div class="actions"><button class="btn primary" type="button" data-off="new-season" ${issues.length ? 'disabled' : ''}>${seasonTag(season.year + 1)} 시즌 시작</button>
        <button class="btn" type="button" data-tab="roster">로스터 보기</button><button class="btn" type="button" data-tab="market">이적시장</button></div>`;
  }

  function offAction(act) {
    offerFlash = ''; offerAlert = false;
    const stepChange = ['start', 'draft', 'resign', 'draft-finish', 'fa', 'fa-end', 'new-season'].includes(act);
    if (act === 'start') { Offseason.start(season, league); lastMine = null; resetTrade(); staffPopupPending = true; }
    else if (act === 'draft') Offseason.toDraft(season);
    else if (act === 'pick-next') Offseason.step(season, league, false);
    else if (act === 'pick-until') Offseason.runDraft(season, league, true);
    else if (act === 'pick-auto') Offseason.step(season, league, true);
    else if (act === 'draft-finish' || act === 'resign') Offseason.finishDraft(season, league);
    else if (act === 'fa') Offseason.openFA(season, league);
    else if (act === 'faday') Offseason.faAdvance(season, league);
    else if (act === 'fa-end') { let n = 0; while (season.off.step === 'fa' && n++ < 20) Offseason.faAdvance(season, league); }
    else if (act === 'new-season' || act === 'new-season-go') {
      if (Offseason.rosterIssues(season, league).length) return;
      // 재계약 안 한 감독·코치가 있으면 한 번 더 알려 준다 (1.42)
      if (act === 'new-season' && staffAlerts().some((a) => a.kind === 'expiring')) { openStaffAlert('before-season'); return; }
      closeDialog($('staffDialog'));
      season = Offseason.nextSeason(season, league);
      lastMine = null; prefs.viewDay = null; resetTrade();
    }
    renderAll();
    saveGame();
    if (stepChange) { setTab('home'); window.scrollTo({ top: 0 }); }
    if (staffPopupPending) { staffPopupPending = false; openStaffAlert('notice'); }
  }
  let staffPopupPending = false;

  /* =========================================================
     시즌 진행
     ========================================================= */
  function showBusy(text, ratio) {
    $('busy').hidden = false;
    $('busyText').textContent = text;
    $('busyBar').style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
  }
  function hideBusy() { $('busy').hidden = true; }

  const simHooks = { homeEdge: (id) => Finance.homeEdge(season, league, id) };

  async function runSim(mode) {
    if (busy || !season || season.phase === 'done' || Preseason.active(season)) return;
    if (teamById(season.myTeam).players.length < Market.ROSTER_MIN) { renderHome(); setTab('home'); return; }
    busy = true;
    offerAlert = false;
    offerFlash = '';
    document.querySelectorAll('[data-sim]').forEach((b) => { b.disabled = true; });
    const startDay = season.day;
    const startPhase = season.phase;
    const startRound = season.playoffs ? season.playoffs.round : 0;
    let mineNow = null; // 2.20: 이번 진행에서 치른 내 경기 (한 경기 진행일 때 중계 창)
    const label = { next: '다음 경기까지', day: '하루', week: '1주', regular: '정규시즌 끝까지', round: '이번 라운드 끝까지', season: '시즌 끝까지' }[mode];
    let sinceYield = 0;
    try {
      while (season.phase !== 'done') {
        const played = Season.advanceDay(season, league, simHooks);
        Market.aiDaily(league, season, season.myTeam);
        Finance.afterDay(season, league, played);
        GLeague.afterDay(season, league, played); // 투웨이 출전 수 · G리그 경기 · E10 보너스
        const deals = Market.aiTradeDay(league, season, season.myTeam);
        const mine = played.find((x) => x.mine);
        if (mine) { lastMine = { id: mine.g.id, res: mine.res }; mineNow = lastMine; }
        sinceYield += played.length;
        if (deals.offers.length) { offerAlert = true; break; } // 트레이드 제안이 오면 멈춘다
        if (mode === 'next' && mine) break;
        if (mode === 'day' && played.length) break;
        if (mode === 'week' && season.day - startDay >= 7) break;
        if (mode === 'regular' && season.phase !== 'regular') break;
        if (mode === 'round') {
          if (startPhase === 'regular' && season.phase !== 'regular') break;
          if (startPhase === 'playin' && season.phase !== 'playin') break;
          if (startPhase === 'playoffs' && (!season.playoffs || season.playoffs.round !== startRound)) break;
        }
        if (mode === 'next' && season.phase !== startPhase && !Season.myAlive(season)) break;
        if (season.day - startDay > 420) break;
        if (sinceYield >= 10) {
          sinceYield = 0;
          const ratio = season.phase === 'regular' ? season.day / (season.lastRegDay + 1) : 1;
          showBusy(`${label} 진행 중 · ${season.phase === 'done' ? '시즌 종료' : dayLabel(season.day)}`, ratio);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    } finally {
      hideBusy();
      busy = false;
      prefs.viewDay = null;
      renderAll();
      saveGame();
      if (mineNow && (mode === 'next' || mode === 'day')) openLive(mineNow.id, mineNow.res);
    }
  }

  /* =========================================================
     화면 전환 · 전체 그리기
     ========================================================= */
  const TABS = ['home', 'schedule', 'standings', 'stats', 'roster', 'numbers', 'market', 'finance', 'picks', 'staff', 'gleague', 'league', 'coach', 'settings'];
  let tabBeforeSettings = 'home'; // 설정을 열기 전에 보던 화면
  // 2.05: 아래(왼쪽) 메뉴는 성격이 비슷한 화면끼리 묶은 5개. 묶음 안에서는 하위 탭 줄로 고른다
  // 2.47: 메뉴 아이콘을 사용자 제작 그림으로 (그림이 없으면 index.html의 선 아이콘 그대로)
  function applyMenuIcons() {
    const M = window.MenuIcon || {}, D = window.MenuIconDark || {};
    const mk = (src, cls) => { const img = document.createElement('img'); img.className = cls; img.src = src; img.alt = ''; img.width = 30; img.height = 30; img.setAttribute('aria-hidden', 'true'); return img; };
    for (const k of Object.keys(M)) {
      const btn = $(`grp-${k}`); if (!btn) continue;
      const svg = btn.querySelector('svg'); if (!svg) continue;
      // 2.48: 어두운 모드용 그림이 있으면 둘 다 넣고 CSS로 하나만 보인다
      const imgs = [mk(M[k], D[k] ? 'ico lt' : 'ico')];
      if (D[k]) imgs.push(mk(D[k], 'ico dk'));
      svg.replaceWith(...imgs);
    }
  }
  const NAV_GROUPS = [
    { id: 'home', tabs: ['home'] },
    { id: 'season', tabs: ['schedule', 'standings', 'stats', 'league'] }, // 2.54: 기록
    { id: 'team', tabs: ['roster', 'numbers', 'gleague', 'staff', 'coach'] }, // 2.59: 등번호 // 2.33: 코칭스태프는 선수단으로
    { id: 'market', tabs: ['market'] },
    { id: 'club', tabs: ['finance', 'picks'] }, // 2.33: 보유 지명권 탭
  ];
  const groupOf = (tab) => NAV_GROUPS.find((g) => g.tabs.includes(tab));
  const navLast = {}; // 묶음마다 마지막으로 본 화면
  function setTab(tab) {
    if (!TABS.includes(tab)) tab = 'home';
    if (tab === 'settings' && prefs.tab !== 'settings') tabBeforeSettings = prefs.tab || 'home';
    prefs.tab = tab;
    TABS.forEach((t) => {
      $(`tab-${t}`).setAttribute('aria-selected', String(t === tab));
      $(`view-${t}`).hidden = t !== tab;
    });
    const grp = groupOf(tab);
    if (grp) navLast[grp.id] = tab;
    NAV_GROUPS.forEach((g) => $(`grp-${g.id}`).setAttribute('aria-selected', String(g === grp)));
    renderSubnav();
    savePrefs();
    moveRailInd(true);
  }

  // 하위 탭 줄: 지금 묶음의 화면들만 보인다 (한 화면뿐인 묶음·설정에서는 숨김)
  function renderSubnav() {
    const grp = groupOf(prefs.tab);
    const visible = grp ? grp.tabs.filter((t) => !$(`tab-${t}`).hidden) : [];
    TABS.filter((t) => t !== 'settings').forEach((t) => $(`tab-${t}`).classList.toggle('out', !visible.includes(t)));
    $('subnav').hidden = visible.length < 2;
  }

  // 아래 메뉴(휴대폰)의 미끄러지는 표시: 고른 메뉴 자리로 옮기고, 그 메뉴가 화면 안에 보이게 민다
  function moveRailInd(scroll) {
    const ind = $('railInd'), rail = $('rail');
    if (!ind || !rail) return;
    requestAnimationFrame(() => {
      const on = rail.querySelector('.grp[aria-selected="true"]');
      if (!on || getComputedStyle(ind).display === 'none') { ind.style.width = '0px'; return; }
      ind.style.width = `${on.offsetWidth}px`;
      ind.style.transform = `translateX(${on.offsetLeft}px)`;
      if (scroll) {
        const target = on.offsetLeft - (rail.clientWidth - on.offsetWidth) / 2;
        try { rail.scrollTo({ left: Math.max(0, target), behavior: 'smooth' }); } catch (e) { rail.scrollLeft = Math.max(0, target); }
      }
    });
  }

  function renderTabBadge() {
    const n = season ? openOffers().length : 0;
    const bd = $('tab-market').querySelector('.badge');
    bd.hidden = !n; bd.textContent = n ? String(n) : '';
    $('tab-market').setAttribute('aria-label', n ? `이적시장, 받은 제안 ${n}건` : '이적시장');
    const sa = staffAlerts().length;
    const sb = $('tab-staff').querySelector('.badge');
    sb.hidden = !sa; sb.textContent = sa ? '!' : '';
    $('tab-staff').setAttribute('aria-label', sa ? `코칭스태프, 알림 ${sa}건` : '코칭스태프');
    // 2.05: 묶음 메뉴에도 알림 표시 (이적시장 제안 수, 구단 묶음은 코칭스태프 알림)
    const gm = $('grp-market').querySelector('.badge');
    gm.hidden = !n; gm.textContent = n ? String(n) : '';
    const gc = $('grp-team').querySelector('.badge'); // 2.33: 코칭스태프가 선수단 묶음으로
    gc.hidden = !sa; gc.textContent = sa ? '!' : '';
  }


  /* 2.55: 전체화면 — 브라우저가 지원할 때만 버튼을 보여 준다 (아이폰 사파리·일부 미리보기 창은 지원 안 함) */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const fsOK = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  function syncFullscreen() {
    const b = $('fsBtn');
    if (!b) return;
    const on = !!fsEl();
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? '전체화면 끝내기' : '전체화면');
    b.title = on ? '전체화면 끝내기' : '전체화면';
  }
  function setupFullscreen() {
    const b = $('fsBtn');
    if (!b) return;
    const ok = fsOK();
    b.hidden = !ok;
    b.closest('.top').classList.toggle('has-fs', ok);
    if (!ok) return;
    const noFs = () => { if (fsEl()) return; b.hidden = true; b.closest('.top').classList.remove('has-fs'); }; // 막혀 있으면 버튼을 숨김
    b.addEventListener('click', () => {
      const d = document, el = d.documentElement;
      try {
        const p = fsEl() ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
        if (p && p.catch) p.catch(noFs);
      } catch (e) { noFs(); }
    });
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    syncFullscreen();
  }

  function renderAll() {
    renderTabBadge();
    renderHeader();
    renderHome();
    renderSettings();
    renderCoach();
    renderStaff();
    renderGLeague();
    renderNumbers();
    renderSchedule();
    renderStandings();
    renderStats();
    renderTeamSelect();
    renderRosterView();
    renderMarket();
    renderFinance();
    renderPicks();
    renderLeaders();
    renderHistory();
    renderCapSheet();
    renderDivisions();
    renderTopList();
    setTab(prefs.tab);
  }

  function startSeason() {
    const t = prefs.pick && teamById(prefs.pick);
    if (!t) return;
    league = Market.initWorld(league);
    league.teamState[t.id].coach = { enabled: !!prefs.coachMode, starters: [], minutes: {}, tactics: {} };
    L.refreshLeague(league);
    resetTrade();
    season = Season.newSeason(league, t.id, 0);
    if (league.real) season.real = true;
    season.names213 = true;
    Finance.init(season, league);
    Preseason.init(season); // 8월 1일 프리시즌부터
    season.news.unshift({ day: 0, preDay: 0, pre: true, text: `${seasonTag(season.year)} 시즌 프리시즌 시작 (8월 1일)`, kind: 'phase' });
    lastMine = null;
    prefs.rosterTeam = t.id;
    prefs.home = t.id;
    prefs.away = null;
    prefs.tab = 'home';
    renderAll();
    saveGame();
    window.scrollTo({ top: 0 });
  }

  /* =========================================================
     이벤트
     ========================================================= */
  function bind() {
    $('liveDialog').addEventListener('close', stopLive); // Esc로 닫아도 중계를 멈춘다
    TABS.forEach((t) => $(`tab-${t}`).addEventListener('click', () => {
      // 톱니바퀴를 한 번 더 누르면 설정을 닫고 보던 화면으로
      if (t === 'settings' && prefs.tab === 'settings') { setTab(tabBeforeSettings); return; }
      setTab(t);
    }));
    // 2.05 묶음 메뉴: 누르면 그 묶음에서 마지막으로 본 화면 (처음이면 첫 화면)
    NAV_GROUPS.forEach((g) => $(`grp-${g.id}`).addEventListener('click', () => {
      const last = navLast[g.id];
      setTab(last && !$(`tab-${last}`).hidden ? last : g.tabs[0]);
    }));
    // 2.04 휴대폰 아래 메뉴: 화면 크기가 바뀌면 표시 위치를 다시 맞춘다
    window.addEventListener('resize', () => moveRailInd(false));

    document.addEventListener('click', (e) => {
      const el = (sel) => e.target.closest(sel);
      let b;
      if ((b = el('[data-realnote-close]'))) { realMoveNotes = []; renderHome(); return; }
      if ((b = el('[data-live-close]'))) { stopLive(); closeDialog($('liveDialog')); return; }
      if ((b = el('[data-live-skip]'))) { liveFinish(); return; }
      if ((b = el('[data-live-pause]'))) {
        if (!live || live.done) return;
        live.paused = !live.paused;
        if (live.paused) clearTimeout(live.timer); else live.timer = setTimeout(liveStep, 300);
        liveCtrl(); return;
      }
      if ((b = el('[data-live-speed]'))) {
        prefs.liveSpeed = Number(b.dataset.liveSpeed); savePrefs(); liveCtrl();
        if (live && !live.paused && !live.done) { clearTimeout(live.timer); live.timer = setTimeout(liveStep, 120); }
        return;
      }
      if ((b = el('[data-live-side]'))) { if (live) { live.view = Number(b.dataset.liveSide); liveBox(); } return; }
      if ((b = el('[data-live-full]'))) { const id = live && live.id; stopLive(); closeDialog($('liveDialog')); if (id) openGame(id); return; }
      if ((b = el('[data-close]'))) { closeDialog(b.closest('dialog')); return; }
      if ((b = el('[data-rlevel]'))) { prefs.rosterLevel = b.dataset.rlevel; savePrefs(); renderSortBar(); renderTeamHead(); renderRoster(); return; }
      if ((b = el('[data-gl-roster]'))) { prefs.rosterLevel = 'gl'; prefs.rosterTeam = b.dataset.glRoster; savePrefs(); renderTeamSelect(); renderSortBar(); renderTeamHead(); renderRoster(); setTab('roster'); window.scrollTo(0, 0); return; }
      if ((b = el('[data-gl]'))) { const [a, id] = b.dataset.gl.split(':'); glAction(a, id); return; }
      if ((b = el('[data-fa-offer]'))) { faOffer(); return; }
      if ((b = el('[data-fa-shape]'))) { faShape(b.dataset.faShape); return; }
      if ((b = el('[data-fa-tw]')) || (b = el('[data-fa-e10]'))) {
        const p = playerById(faState.id), me = season.myTeam, isTw = b.matches('[data-fa-tw]');
        const ok = isTw ? GLeague.canTwoWay(league, season, me, p) : GLeague.canE10(league, season, me, p);
        if (!ok.ok) return;
        if (isTw) GLeague.signTwoWay(league, season, p, me, 2); else GLeague.signE10(league, season, p, me);
        faState.done = isTw ? '투웨이 계약했어요. G리그에서 뛰다가 필요할 때 G리그 탭에서 콜업하세요.' : 'Exhibit 10 캠프 계약을 했어요. 개막 전에 G리그 탭에서 투웨이 전환·정식 계약·방출 중에 골라 주세요.';
        renderFA(); renderAll(); saveGame(); return;
      }
      if ((b = el('[data-fa-counter]'))) { faState.salary = faState.resp.counter; faOffer(faState.resp.counter); return; }
      if ((b = el('[data-fa]'))) { closeDialog($('playerDialog')); openFA(b.dataset.fa); return; }
      if ((b = el('[data-trade-add]'))) {
        const [side, pid] = b.dataset.tradeAdd.split(':');
        const p = playerById(pid);
        if (side === 'get' && trade.other !== p.teamId) resetTrade(p.teamId);
        const list = trade[side].players;
        if (!list.includes(pid)) list.push(pid);
        trade.proposed = false; trade.note = '';
        prefs.mkMode = 'trade'; prefs.tradeKind = 'one';
        closeDialog($('playerDialog'));
        renderMarket();
        setTab('market');
        window.scrollTo({ top: 0 });
        return;
      }
      if ((b = el('[data-waive]'))) { waiveConfirm = b.dataset.waive; openPlayer(b.dataset.waive, true); return; }
      if ((b = el('[data-waive-no]'))) { const id = waiveConfirm; waiveConfirm = null; openPlayer(id, true); return; }
      if ((b = el('[data-waive-yes]'))) {
        const p = playerById(b.dataset.waiveYes);
        if (Market.canWaive(league, p).ok) {
          Market.waive(league, season, p);
          waiveConfirm = null;
          closeDialog($('playerDialog'));
          renderAll();
          saveGame();
        }
        return;
      }
      // 2.58: 등번호 바꾸기
      if ((b = el('[data-num-edit]'))) { numEdit = numEdit && numEdit.id === b.dataset.numEdit ? null : { id: b.dataset.numEdit }; openPlayer(b.dataset.numEdit, true); return; }
      if ((b = el('[data-num-cancel]'))) { const id = numEdit && numEdit.id; numEdit = null; if (id) openPlayer(id, true); return; }
      if ((b = el('[data-num-apply]')) || (b = el('[data-num-swap]'))) {
        const p = numEdit && playerById(numEdit.id);
        if (!p) return;
        const swap = b.hasAttribute('data-num-swap');
        const raw = swap ? String(numEdit.val) : ($('numInput') || {}).value;
        const n = raw === '' || raw == null ? NaN : Number(raw);
        const r = Market.setNumber(league, season, p, n, swap);
        if (r.ok) { numEdit = null; openPlayer(p.id, true); renderAll(); saveGame(); return; }
        numEdit = { id: p.id, val: raw, clash: r.clash || null, msg: r.reason || '' };
        openPlayer(p.id, true);
        return;
      }
      if ((b = el('[data-tr]'))) { tradeAction(b.dataset.tr); return; }
      if ((b = el('[data-t3]'))) { trade3Action(b.dataset.t3); return; }
      if ((b = el('[data-theme-pick]'))) { prefs.theme = b.dataset.themePick; savePrefs(); applyTheme(); renderSettings(); return; }
      if ((b = el('[data-coachmode]'))) {
        const [where, v] = b.dataset.coachmode.split(':');
        if (where === 'pick') { prefs.coachMode = v === 'on'; savePrefs(); renderHome(); return; }
        const c = ensureCoach(); c.enabled = v === 'on'; L.refreshLeague(league);
        renderAll(); saveGame(); return;
      }
      if ((b = el('[data-tac]'))) { const [k, v] = b.dataset.tac.split(':'); const c = ensureCoach(); c.tactics = Object.assign({}, c.tactics, { [k]: v }); coachChanged(); return; }
      if ((b = el('[data-rot-sel]'))) {
        const id = b.dataset.rotSel;
        if (!rotSel || rotSel === id) { rotSel = rotSel === id ? null : id; renderCoach(); return; }
        const a = rotSel; rotSel = null;
        rotEdit((ids, mins) => { const i = ids.indexOf(a), j = ids.indexOf(id); if (i < 0 || j < 0) return; [ids[i], ids[j]] = [ids[j], ids[i]]; });
        const pa = playerById(a), pb = playerById(id);
        coachNote = `${pa.name} ↔ ${pb.name} 자리를 바꿨어요.`;
        renderCoach(); return;
      }
      if ((b = el('[data-rot-move]'))) {
        const [id, d] = b.dataset.rotMove.split(':');
        rotSel = null;
        rotEdit((ids) => { const i = ids.indexOf(id), j = i + Number(d); if (i < 0 || j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; });
        return;
      }
      if ((b = el('[data-rot-min]'))) {
        const [id, d] = b.dataset.rotMin.split(':');
        rotEdit((ids, mins) => { const i = ids.indexOf(id); mins[i] = Math.max(0, Math.min(44, mins[i] + Number(d))); });
        return;
      }
      if ((b = el('[data-rot-auto]'))) { rotEdit((ids, mins) => { ids.forEach((_, i) => { mins[i] = ROT_AUTO[i] || 0; }); }); coachNote = '순서대로 출전 시간을 나눴어요 (선발 30~34분, 6번째 24분 …).'; renderCoach(); return; }
      if ((b = el('[data-rot-fit]'))) {
        rotEdit((ids, mins) => {
          const tot = mins.reduce((a2, x) => a2 + x, 0);
          if (tot <= 0) return;
          for (let i = 0; i < mins.length; i++) mins[i] = Math.min(44, Math.round((mins[i] * 240) / tot / 2) * 2);
          let diff = 240 - mins.reduce((a2, x) => a2 + x, 0);
          for (let i = 0; diff !== 0 && i < 40; i++) { const k = i % Math.min(5, mins.length); const step = diff > 0 ? 2 : -2; if (mins[k] + step >= 0 && mins[k] + step <= 44) { mins[k] += step; diff -= step; } }
        });
        coachNote = '출전 시간 합을 240분에 맞췄어요.'; renderCoach(); return;
      }
      if ((b = el('[data-coach-reset]'))) { const c = ensureCoach(); c.starters = []; c.minutes = {}; c.order = []; rotSel = null; coachNote = 'AI 감독 추천 선발과 출전 시간으로 되돌렸어요.'; coachChanged(); return; }
      if ((b = el('[data-tkind]'))) { prefs.tradeKind = b.dataset.tkind; savePrefs(); renderMarket(); return; }
      if ((b = el('[data-offer-yes]'))) { offerAction('yes', b.dataset.offerYes); return; }
      if ((b = el('[data-offer-no]'))) { offerAction('no', b.dataset.offerNo); return; }
      if ((b = el('[data-offer-edit]'))) { offerAction('edit', b.dataset.offerEdit); return; }
      if ((b = el('[data-off]'))) { offAction(b.dataset.off); return; }
      if ((b = el('[data-draft]'))) {
        const pk = Offseason.currentPick(season);
        if (pk && pk.owner === season.myTeam) { Offseason.makePick(season, league, b.dataset.draft); renderAll(); saveGame(); }
        return;
      }
      if ((b = el('[data-letgo]'))) { const p = playerById(b.dataset.letgo); if (p) p.bird = null; renderAll(); saveGame(); return; }
      if ((b = el('[data-opt-yes]'))) { Offseason.decideOption(season, league, b.dataset.optYes, true); renderAll(); saveGame(); return; }
      if ((b = el('[data-opt-no]'))) { Offseason.decideOption(season, league, b.dataset.optNo, false); renderAll(); saveGame(); return; }
      if ((b = el('[data-takeover]'))) {
        Offseason.takeOver(season, league, b.dataset.takeover);
        prefs.rosterTeam = season.myTeam; resetTrade(); renderAll(); saveGame(); window.scrollTo({ top: 0 });
        return;
      }
      if ((b = el('[data-psort]'))) {
        const [scope, k] = b.dataset.psort.split(':');
        const cur = psortGet(scope);
        const d = cur.k === k ? (cur.d === 'asc' ? 'desc' : 'asc') : (PSORT[k].asc ? 'asc' : 'desc');
        prefs.psort = Object.assign({}, prefs.psort, { [scope]: { k, d } });
        savePrefs();
        if (scope === 'roster' || scope === 'gl') {
          if (prefs.sort === 'rot' || prefs.sort === 'season') prefs.sort = 'list';
          renderSortBar(); renderRoster();
        } else {
          const y = window.scrollY;
          renderMarket();
          if (season && season.off) renderHome(); // 오프시즌 FA 목록은 단장실에도 그려진다 (1.42 수정)
          window.scrollTo(0, y);
        }
        return;
      }
      if ((b = el('[data-pre]'))) {
        if (b.dataset.pre === 'all') Preseason.finishAll(season, league, 'balance');
        else Preseason.advance(season, league);
        renderAll(); saveGame(); window.scrollTo(0, 0); return;
      }
      if ((b = el('[data-pre-focus]'))) { Preseason.advance(season, league, { focus: b.dataset.preFocus }); renderAll(); saveGame(); return; }
      if ((b = el('[data-staff-alert]'))) { openStaffAlert('notice'); return; }
      if ((b = el('[data-staff-go]'))) { closeDialog($('staffDialog')); offAction('new-season-go'); return; }
      if ((b = el('[data-staff-pool]'))) {
        if (b.dataset.staffPool) prefs.staffRole = b.dataset.staffPool;
        closeDialog($('staffDialog')); savePrefs(); setTab('staff'); renderStaff(); window.scrollTo(0, 0); return;
      }
      if ((b = el('[data-staff-role]'))) { prefs.staffRole = b.dataset.staffRole; staffAsk = null; savePrefs(); renderStaff(); return; }
      if ((b = el('[data-staff-cancel]'))) { staffAsk = null; renderStaff(); return; }
      if ((b = el('[data-staff-ask]'))) {
        const [kind, v] = b.dataset.staffAsk.split(':');
        staffAsk = kind === 'hire' ? { kind, id: v } : { kind, role: v };
        renderStaff(); return;
      }
      if ((b = el('[data-goto-staff]'))) { setTab('staff'); window.scrollTo(0, 0); return; }
      if ((b = el('[data-staff-do]'))) {
        const [kind, v] = b.dataset.staffDo.split(':');
        const me = season.myTeam;
        if (kind === 'fire') { const r = Offseason.fireStaff(season, league, me, v); staffNote = r ? `${esc(J(r.x.name, '을', '를'))} 경질했어요${r.cost > 0 ? ` (위약금 ${money(r.cost)})` : ''}. 임시 ${J(staffRole(v), '이', '가')} 맡고 있어요.` : ''; }
        else if (kind === 'hire') { const r = Offseason.hireStaff(season, league, me, v); staffNote = r.ok ? `${esc(r.cand.name)} ${J(staffRole(r.cand.role), '을', '를')} 영입했어요.` : r.text; }
        else if (kind === 'resign') { Offseason.resignStaff(season, league, me, v); staffNote = '재계약했어요.'; }
        else if (kind === 'release') { const x = league.teamState[me][v]; Offseason.releaseStaff(season, league, me, v); staffNote = `${esc(J(x.name, '을', '를'))} 떠나보냈어요. 임시 ${J(staffRole(v), '이', '가')} 맡고 있어요.`; }
        staffAsk = null;
        renderAll(); saveGame();
        if ($('staffDialog').open) renderStaffAlert();
        return;
      }
      if ((b = el('[data-scout]'))) { league.teamState[season.myTeam].scout = Number(b.dataset.scout); renderAll(); saveGame(); return; }
      if ((b = el('[data-logk]'))) { prefs.logKind = b.dataset.logk; savePrefs(); renderMarket(); return; }
      if ((b = el('[data-mk]'))) { prefs.mkMode = b.dataset.mk; savePrefs(); renderMarket(); return; }
      if ((b = el('[data-tstat]'))) { shopAction('stat', b.dataset.tstat); return; }
      if ((b = el('[data-shop-kind]'))) { shopAction('kind', b.dataset.shopKind); return; }
      if ((b = el('[data-shop-go]'))) { shopAction('go'); return; }
      if ((b = el('[data-shop-yes]'))) { shopAction('yes', b.dataset.shopYes); return; }
      if ((b = el('[data-shop-edit]'))) { shopAction('edit', b.dataset.shopEdit); return; }
      if ((b = el('[data-goto-fa]'))) { prefs.mkMode = 'fa'; renderMarket(); setTab('market'); window.scrollTo({ top: 0 }); return; }
      if ((b = el('[data-pftab]'))) { showPfTab(b.dataset.pftab); return; }
      if ((b = el('[data-player]'))) { waiveConfirm = null; closeDialog($('faDialog')); openPlayer(b.dataset.player); return; }
      if ((b = el('[data-game]'))) { openGame(b.dataset.game); return; }
      if ((b = el('[data-sim]'))) { runSim(b.dataset.sim); return; }
      if ((b = el('[data-tab]'))) { setTab(b.dataset.tab); window.scrollTo({ top: 0 }); return; }
      if ((b = el('[data-pick]'))) { prefs.pick = b.dataset.pick; savePrefs(); renderHome(); return; }
      if ((b = el('[data-pickconf]'))) { prefs.pickConf = b.dataset.pickconf; savePrefs(); renderHome(); window.scrollTo({ top: 0 }); return; }
      if ((b = el('[data-lkind]'))) return; // 2.17: 리그 탭은 NBA 하나뿐
      if ((b = el('[data-sched]'))) { prefs.schedMode = b.dataset.sched; savePrefs(); renderSchedule(); return; }
      if ((b = el('[data-day]'))) {
        prefs.viewDay = Math.max(0, Math.min(maxDay(), prefs.viewDay + Number(b.dataset.day)));
        renderSchedule();
        return;
      }
      if ((b = el('[data-sv]'))) { prefs.statsView = b.dataset.sv; statLimit = 50; savePrefs(); renderStats(); return; }
      if ((b = el('[data-spo]'))) { prefs.statsPO = b.dataset.spo === '1'; statLimit = 50; savePrefs(); renderStats(); return; }
      if ((b = el('[data-spos]'))) { prefs.statsPos = b.dataset.spos; statLimit = 50; savePrefs(); renderStats(); return; }
      if ((b = el('[data-ssort]'))) {
        const v = prefs.statsView === 't' ? 't' : 'p', k = b.dataset.ssort, so = statSort[v];
        if (so.k === k) so.dir = -so.dir;
        else { so.k = k; const c = STAT_COLS[v].find((x) => x[0] === k); so.dir = c && c[4] ? 1 : -1; } // 낮을수록 좋은 기록(수비 레이팅·실점·턴오버)은 작은 값부터
        renderStats(); return;
      }
      if ((b = el('[data-smore]'))) { statLimit += 50; renderStats(); return; }
      if ((b = el('[data-st]'))) { prefs.stMode = b.dataset.st; savePrefs(); renderStandings(); return; }
      if ((b = el('[data-rn-logo]'))) {
        const row = b.closest('[data-rn]'), box = row.querySelector('.rn-picks');
        const open = box.hidden;
        document.querySelectorAll('#renameDialog .rn-picks').forEach((x) => { x.hidden = true; });
        document.querySelectorAll('#renameDialog [data-rn-logo]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
        box.hidden = !open; b.setAttribute('aria-expanded', String(open));
        return;
      }
      if ((b = el('[data-gate]'))) { chooseMode(b.dataset.gate); return; }
      if ((b = el('[data-rn-conf]'))) {
        renameConf = b.dataset.rnConf;
        document.querySelectorAll('#renameDialog [data-rn-conf]').forEach((x) => { const on = x.dataset.rnConf === renameConf; x.setAttribute('aria-pressed', String(on)); x.setAttribute('aria-selected', String(on)); });
        document.querySelectorAll('#renameDialog .rn-div').forEach((x) => { x.hidden = x.dataset.conf !== renameConf; });
        document.querySelectorAll('#renameDialog .rn-picks').forEach((x) => { x.hidden = true; });
        return;
      }
      if ((b = el('[data-photo-pick]'))) { photoTarget = b.dataset.photoPick; $('rnFile').click(); return; }
      if ((b = el('[data-pick-logo]'))) {
        const row = b.closest('[data-rn]');
        row.dataset.logo = b.dataset.pickLogo;
        row.querySelector('.rn-picks').hidden = true;
        row.querySelector('[data-rn-logo]').setAttribute('aria-expanded', 'false');
        renameMarks();
        return;
      }
      if ((b = el('[data-act]'))) {
        const act = b.dataset.act;
        if (act === 'reroll') {
          prefs.draftSeed = randomSeed(league.seed);
          league = freshLeague(prefs.draftSeed);
          prefs.pick = null; prefs.rosterTeam = null; prefs.home = null; prefs.away = null;
          savePrefs();
          renderAll();
        } else if (act === 'start') {
          startSeason();
        } else if (act === 'gate') {
          showGate();
        } else if (act === 'export') {
          exportSave();
        } else if (act === 'rename') {
          openRename();
        } else if (act === 'rename-orig') {
          document.querySelectorAll('#renameDialog [data-rn]').forEach((row) => {
            const o = ORIGINAL[row.dataset.rn];
            row.querySelector('[data-f="city"]').value = o.city;
            row.querySelector('[data-f="name"]').value = o.name;
            row.querySelector('[data-f="abbr"]').value = o.id;
          });
          renameMarks();
        } else if (act === 'logo-orig') {
          document.querySelectorAll('#renameDialog [data-rn]').forEach((row) => { row.dataset.logo = row.dataset.rn; });
          document.querySelectorAll('#renameDialog .rn-picks').forEach((x) => { x.hidden = true; });
          renameMarks();
        } else if (act === 'rename-save') {
          saveRename();
        } else if (act === 'reset') {
          confirmReset = true; renderSettings(); setTab('settings');
          const c = document.querySelector('.confirm');
          if (c) c.scrollIntoView({ block: 'center' });
        } else if (act === 'reset-no') {
          confirmReset = false; renderSettings();
        } else if (act === 'reset-yes') {
          confirmReset = false;
          const seed = season.seed;
          season = null; lastMine = null;
          prefs.draftSeed = randomSeed(seed); prefs.pick = null; // 새 게임은 팀 전력이 새로 정해진 리그로
          prefs.teamNames = JSON.parse(JSON.stringify(league.teamNames || {})); // 새 게임도 지금 팀 이름으로
          league = freshLeague(prefs.draftSeed);
          Object.assign(saveState, { where: 'none', at: null });
          deleteSave();
          savePrefs();
          renderAll();
          setTab('home'); // 바로 구단 선택 화면으로
          window.scrollTo({ top: 0 });
        } else if (act === 'replay') {
          const my = season.myTeam;
          Object.values(league.teamState).forEach((ts) => { ts.dead = []; ts.mleUsed = 0; });
          L.refreshLeague(league);
          resetTrade();
          season = Season.newSeason(league, my, Math.floor(Math.random() * 1e9));
          Finance.init(season, league);
          lastMine = null;
          renderAll();
          saveGame();
          window.scrollTo({ top: 0 });
        }
        return;
      }
    });

    $('divisions').addEventListener('click', (e) => {
      const b = e.target.closest('[data-team]');
      if (!b) return;
      prefs.rosterTeam = b.dataset.team;
      renderRosterView();
      setTab('roster');
      window.scrollTo({ top: 0 });
    });
    $('teamSelect').addEventListener('change', (e) => { prefs.rosterTeam = e.target.value; renderRosterView(); savePrefs(); });
    $('prevTeam').addEventListener('click', () => stepTeam(-1));
    $('nextTeam').addEventListener('click', () => stepTeam(1));
    $('sortbar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-sort]');
      if (!b) return;
      prefs.sort = b.dataset.sort;
      renderSortBar();
      renderRoster();
      savePrefs();
    });


    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-photo-input]') || t.id === 'rnFile') { onPhotoFile(t); return; }
      if (t.id === 'importFile') { importSave(t); return; }
      if (t.matches('[data-numsel]')) { // 2.59 등번호 드롭다운
        const p = playerById(t.dataset.numsel), n = Number(t.value);
        if (!p || t.value === '') return;
        const prev = p.number;
        const other = league.players.find((x) => x !== p && x.teamId === p.teamId && x.number === n);
        const r = Market.setNumber(league, season, p, n, true);
        numFlash = !r.ok ? r.reason : other ? `서로 바꿨어요: ${p.name} #${n}, ${other.name} #${prev}` : `${p.name}: #${prev == null ? '-' : prev} → #${n}`;
        renderAll();
        if (r.ok) saveGame();
        return;
      }
      if (t.matches('[data-squal]')) { prefs.statsQual = t.checked; statLimit = 50; savePrefs(); renderStats(); return; }
      if (t.id === 'gateImport') { gateImport(t); return; }
      if (t.matches('[data-asset]')) {
        const [side, kind, id] = t.dataset.asset.split(':');
        const list = trade[side][kind === 'p' ? 'players' : 'picks'];
        const i = list.indexOf(id);
        if (t.checked && i < 0) list.push(id);
        if (!t.checked && i >= 0) list.splice(i, 1);
        trade.proposed = false; trade.note = '';
        renderMarket();
      } else if (t.matches('[data-shop-pick]')) {
        const id = t.dataset.shopPick;
        shop.ids = (shop.ids || []).filter((x) => x !== id);
        if (t.checked) shop.ids.push(id);
        renderMarket();
      } else if (t.matches('[data-sl]')) {
        const me = teamById(season.myTeam);
        const cur = new Set(Preseason.summerSquad(season, me).map((p) => p.id));
        if (t.checked) cur.add(t.dataset.sl); else cur.delete(t.dataset.sl);
        season.pre.summerRoster = [...cur];
        renderHome(); saveGame();
      } else if (t.matches('[data-cstart]')) {
        const c = ensureCoach(); const me = teamById(season.myTeam);
        const cur = Sim.planRotation(me).starters.map((p) => p.id);
        const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
        const pd = (x, y) => Math.abs(POS.indexOf(x.pos) - POS.indexOf(y.pos));
        const pl = playerById(t.dataset.cstart);
        let next = cur.filter((id) => id !== pl.id);
        if (t.checked) {
          // 6번째로 체크하면 같은(가까운) 포지션 선발과 바꾼다
          if (next.length >= 5) {
            const out = next.map(playerById).sort((x, y) => pd(x, pl) - pd(y, pl) || x.ca - y.ca)[0];
            next = next.filter((id) => id !== out.id);
            coachNote = `${pl.name} 선발, ${out.name} 벤치로 바꿨어요.`;
          }
          next.push(pl.id);
        } else {
          // 체크를 풀면 같은(가까운) 포지션의 다른 선수가 선발로 들어간다
          const sub = me.players.filter((x) => x.id !== pl.id && !next.includes(x.id)).sort((x, y) => pd(x, pl) - pd(y, pl) || y.ca - x.ca)[0];
          if (sub) { next.push(sub.id); coachNote = `${pl.name} 벤치, ${sub.name} 선발로 바꿨어요.`; }
        }
        c.starters = next;
        coachChanged();
      } else if (t.matches('[data-cmin]')) {
        const c = ensureCoach(); c.minutes = Object.assign({}, c.minutes, { [t.dataset.cmin]: Number(t.value) }); coachChanged();
      } else if (t.matches('[data-mv]')) {
        const [kind, id, from] = t.dataset.mv.split(':');
        trade3.moves = trade3.moves.filter((m) => !(m.kind === kind && m.id === id));
        if (t.value) trade3.moves.push({ kind, id, from, to: t.value });
        trade3.proposed = false; trade3.note = '';
        renderMarket();
      } else if (t.id === 't3A' || t.id === 't3B') {
        trade3[t.id === 't3A' ? 'a' : 'b'] = t.value || null;
        trade3.proposed = false; trade3.note = '';
        renderMarket();
      } else if (t.id === 'partnerSelect') {
        const keepGive = trade.give;
        resetTrade(t.value || null);
        trade.give = keepGive;
        renderMarket();
      } else if (t.id === 'faYears') {
        faState.years = Number(t.value);
        faFitSched();
        if (faState.years < 2) faState.option = '';
        faState.resp = null;
        renderFA(); // 옵션 칸 켜고 끄기
      } else if (t.id === 'faPromise' || t.id === 'faOption' || t.id === 'faNtc') {
        if (t.id === 'faPromise') faState.promise = t.value;
        else if (t.id === 'faOption') faState.option = t.value;
        else faState.ntc = t.checked;
        faState.resp = null;
        renderFA();
      }
    });
    document.addEventListener('input', (e) => {
      if (e.target.closest && e.target.closest('#renameDialog')) { renameMarks(); return; }
      if (e.target.id === 'pSearch') { renderSearch(); return; }
      // 2.45: 자유계약 표는 오프시즌에 단장실(FA 시장)과 이적시장 두 곳에 그려진다 → id 대신 표시로 찾아 모두 갱신
      if (e.target.matches && e.target.matches('[data-fa-search]')) {
        faQuery = e.target.value;
        const html = faRowsHTML();
        document.querySelectorAll('[data-fa-table]').forEach((tb) => { tb.innerHTML = html; });
        document.querySelectorAll('[data-fa-search]').forEach((x) => { if (x !== e.target) x.value = faQuery; });
        return;
      }
      if (e.target.matches && e.target.matches('[data-fa-sal]')) {
        faState.sched[Number(e.target.dataset.faSal)] = parseFloat(e.target.value) || 0;
        faState.salary = faState.sched[0];
        faState.resp = null;
        const p = playerById(faState.id);
        if (p && $('faPath')) $('faPath').innerHTML = faPathHTML(teamById(season.myTeam), p);
        if (p && $('faTotal')) $('faTotal').innerHTML = faTotalHTML(p);
      }
    });

    $('pSearch').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const only = $('pSearchRes').querySelectorAll('[data-player]');
      if (only.length === 1) openPlayer(only[0].dataset.player); else e.target.blur();
    });

    ['playerDialog', 'gameDialog', 'faDialog', 'renameDialog'].forEach((id) => {
      $(id).addEventListener('click', (e) => { if (e.target === e.currentTarget) closeDialog(e.currentTarget); });
    });
  }

  /* =========================================================
     시작
     ========================================================= */
  function start() {
    loadPrefs();
    applyTheme();
    loadPhotos();
    const local = readLocal();
    if (!(local && adoptSave(local, 'local'))) {
      season = null;
      if (!prefs.draftSeed) { prefs.draftSeed = randomSeed(); savePrefs(); } // 처음 열 때도 매번 다른 리그
      league = freshLeague(prefs.draftSeed);
    }
    applyMenuIcons();
    setupFullscreen(); // 2.55
    bind();
    renderAll();
    // 2.40: 같은 탭에서 새로고침했으면(이미 게임에 들어가 있었으면) 시작 화면 없이 보던 화면 그대로
    if (inGameSession()) { resumeAfterReload(); return; }
    // 처음 열 때는 시작 화면부터: 시작 화면 → (저장 없음) 구단 선택 → 단장실 / (저장 있음) 단장실
    showGate();
  }
  // 이 탭에서 게임에 들어갔는지 (sessionStorage — 새로고침에는 남고, 새 탭·브라우저를 닫으면 사라진다)
  const SESSION_KEY = 'oob.inGame';
  function inGameSession() { try { return sessionStorage.getItem(SESSION_KEY) === '1' && !!prefs.mode; } catch (e) { return false; } }
  function markInGame() { try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* 저장 불가 */ } }
  function saveScroll() { try { sessionStorage.setItem('oob.scroll', JSON.stringify({ tab: prefs.tab, y: Math.round(window.scrollY) })); } catch (e) { /* 저장 불가 */ } }
  window.addEventListener('pagehide', saveScroll);
  window.addEventListener('beforeunload', saveScroll);
  function resumeAfterReload() {
    const mode = prefs.mode;
    hideGate();
    setTab(season ? prefs.tab || 'home' : 'home');
    let sc = null;
    try { sc = JSON.parse(sessionStorage.getItem('oob.scroll') || 'null'); } catch (e) { sc = null; }
    if (sc && sc.tab === prefs.tab && sc.y > 0) requestAnimationFrame(() => setTimeout(() => window.scrollTo({ top: sc.y }), 60));
    if (mode === 'account') {
      // 계정 저장: 계정을 다시 확인하고 더 최근 저장이 있으면 그걸로 (화면은 그대로)
      probeAccount().then((ok) => { accountOk = ok; if (ok) syncCloud(); else { setMode('guest'); if (season) saveGame(); } });
    } else {
      accountOk = false;
      setMode('guest');
    }
  }

  /* =========================================================
     시작 화면: Claude 계정 / 게스트
     ========================================================= */
  let accountOk = null; // null = 확인 중
  let accountWhy = '';   // 안 될 때 이유 (안내 문구용)
  let probing = null;
  // 계정 사용 가능 여부. claude 런타임이 늦게 붙는 경우가 있어 최대 4초 기다리고, 실패해도 다시 누르면 다시 확인한다.
  function probeAccount() {
    if (probing) return probing;
    probing = (async () => {
      try {
        for (let i = 0; i < 20 && !(window.claude && typeof window.claude.use === 'function'); i++) await new Promise((r) => setTimeout(r, 200));
        if (!window.claude || typeof window.claude.use !== 'function') { accountWhy = 'runtime'; return false; }
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        if (!db || !user) { accountWhy = !user ? 'user' : 'db'; return false; }
        accountWhy = '';
        return true;
      } catch (e) { accountWhy = 'error'; return false; }
    })();
    const p = probing;
    p.finally(() => { if (probing === p) probing = null; });
    return p;
  }
  function showGate() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 저장 불가 */ } // 시작 화면으로 돌아오면 새로고침해도 시작 화면
    $('gate').hidden = false;
    document.body.classList.add('gated');
    $('gateMsg').textContent = '';
    renderGateSave();
    $('gateLogos').innerHTML = league.teams.map((t) => `<span>${logoHTML(t, logoKey(t))}</span>`).join('');
    renderGateAccount();
    if (accountOk !== true) probeAccount().then((ok) => { accountOk = ok; renderGateAccount(); });
  }
  function hideGate() {
    $('gate').hidden = true;
    document.body.classList.remove('gated');
  }
  function renderGateAccount() {
    const b = $('gateAccount');
    const cont = !!season;
    b.querySelector('small').textContent = accountOk === null ? '준비하고 있어요…'
      : `${cont ? '이어서 하기' : '구단을 고르고 시작'} · ${accountOk ? 'Claude 계정에 자동 저장' : '이 브라우저에 자동 저장'}`;
  }
  // 이 브라우저에 저장된 게임이 있으면 시작 화면에 '이어서 할 게임'을 보여 준다 (계정 저장은 계정을 고른 뒤 확인)
  function renderGateSave() {
    const el = $('gateSave');
    if (!el) return;
    if (season) {
      const t = teamById(season.myTeam);
      const rec = recordMap();
      const r = rec && rec[t.id];
      el.innerHTML = `<b>이어서 할 게임</b><span>${esc(t.city)} ${esc(t.name)} · ${seasonTag(season.off ? season.year + 1 : season.year)} 시즌${r && !season.off ? ` · ${r.w}승 ${r.l}패` : ''}</span>`;
    } else {
      el.innerHTML = '<b>새 게임</b><span>시작하면 맡을 구단을 고르는 화면으로 가요</span>';
    }
  }
  function enterGame() {
    markInGame();
    hideGate();
    setTab('home'); // 저장이 있으면 단장실(로비), 없으면 구단 선택
    window.scrollTo({ top: 0 });
  }

  // 저장 위치는 자동: claude.ai에서 로그인해 열면 계정, 그 밖(내려받은 HTML 파일 등)은 이 브라우저
  async function decideMode() {
    if (accountOk === null) { $('gateMsg').textContent = '준비하고 있어요…'; accountOk = await probeAccount(); renderGateAccount(); $('gateMsg').textContent = ''; }
    return accountOk ? 'account' : 'guest';
  }
  function setMode(mode) {
    prefs.mode = mode; savePrefs();
    if (mode === 'guest') {
      Cloud.db = null; cloudChecked = true;
      if (saveState.where === 'cloud') saveState.where = season ? 'local' : 'none';
    } else cloudChecked = false;
  }
  async function gateStart() {
    const mode = await decideMode();
    setMode(mode);
    renderAll();
    enterGame();
    if (mode === 'account') syncCloud(); // 계정에 더 최근 저장이 있으면 그걸로 이어서
    else if (season) saveGame();
  }
  // 시작 화면의 '게임 불러오기'
  async function gateImport(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const x = await readSaveFile(file);
    if (!x) { $('gateMsg').textContent = '이 파일은 이 게임의 저장 파일이 아니거나 손상됐어요. 설정 → 저장 파일 내려받기로 만든 .json 파일을 골라 주세요.'; return; }
    const mode = await decideMode();
    setMode(mode);
    if (!applySaveFile(x)) { $('gateMsg').textContent = '저장 파일을 여는 중에 문제가 생겼어요.'; return; }
    if (mode === 'account') { await Cloud.init(); cloudChecked = true; syncPhotos(); } // 불러온 게임으로 계정 저장을 덮어쓴다
    fileNote = `불러왔어요: ${teamById(season.myTeam).city} ${teamById(season.myTeam).name}, ${seasonTag(season.year)} 시즌.`;
    renderAll();
    enterGame();
    saveGame();
  }
  // 예전 버튼 이름(account/guest)으로 불려도 동작하게
  function chooseMode() { gateStart(); }

  /* ---------- 저장 파일 내려받기 / 불러오기 ---------- */
  async function exportSave() {
    if (!season) return;
    const { meta, boxes, world } = packSave();
    const data = JSON.stringify({ app: 'westgm', v: 1, exportedAt: meta.updatedAt, meta, boxes, world, photos: teamPhotos });
    const name = `농구단장_${teamById(season.myTeam).name}_${seasonTag(season.year)}.json`;
    let done = false;
    try {
      const dl = window.claude && typeof window.claude.use === 'function' ? await window.claude.use('downloads') : null;
      if (dl) { await dl.save({ filename: name, data }); done = true; }
    } catch (e) { if (e && e.code === 'declined') { fileNote = '내려받기를 취소했어요.'; renderSettings(); return; } }
    if (!done) {
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        done = true;
      } catch (e) { /* 아래 안내 */ }
    }
    fileNote = done ? '저장 파일을 내려받았어요. 다른 기기에서 설정 → 저장 파일 불러오기로 이어서 할 수 있어요.' : '이 화면에서는 파일을 내려받을 수 없어요. 크롬 브라우저에서 열어 주세요.';
    renderSettings();
  }
  async function readSaveFile(file) {
    try {
      const x = JSON.parse(await file.text());
      return x && x.app === 'westgm' && x.meta && x.world ? x : null;
    } catch (e) { return null; }
  }
  function applySaveFile(x) {
    if (!adoptSave({ meta: x.meta, boxes: x.boxes, world: x.world }, 'local')) return false;
    if (x.photos) { teamPhotos = Object.assign({}, teamPhotos, filterPhotos(x.photos)); savePhotos(); }
    return true;
  }
  async function importSave(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const x = await readSaveFile(file);
      if (!x || !applySaveFile(x)) throw new Error('format');
      fileNote = `불러왔어요: ${teamById(season.myTeam).city} ${teamById(season.myTeam).name}, ${seasonTag(season.year)} 시즌.`;
      renderAll();
      saveGame();
    } catch (e) {
      fileNote = '이 파일은 이 게임의 저장 파일이 아니거나 손상됐어요.';
      renderSettings();
    }
  }
  let fileNote = '';

  /* =========================================================
     2.34: 업데이트 안내 — 웹사이트(Vercel)에서만. 열 때·화면으로 돌아올 때·5분마다 version.json을 보고
     지금보다 새 버전이면 바뀐 점과 '새로고침' 버튼을 보여 준다. '나중에'를 누르면 30분 뒤에 다시.
     ========================================================= */
  const verNum = (v) => { const m = /(\d+)\.(\d+)/.exec(v || ''); return m ? +m[1] * 1000 + +m[2] : 0; };
  let updShown = '', updLater = {};
  async function checkUpdate() {
    if (!/^https?:$/.test(location.protocol) || /claude|anthropic/.test(location.hostname)) return;
    let info;
    try {
      const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      info = await r.json();
    } catch (e) { return; }
    if (!info || verNum(info.version) <= verNum(APP_VERSION)) return;
    if (updShown === info.version && $('updDialog').open) return;
    if (updLater[info.version] && Date.now() - updLater[info.version] < 30 * 60 * 1000) return;
    if (document.querySelector('dialog[open]:not(#updDialog)')) return; // 다른 창(경기 중계 등)이 열려 있으면 다음 확인 때
    showUpdate(info);
  }
  function showUpdate(info) {
    updShown = info.version;
    const newer = (info.recent || []).filter((x) => verNum(x.version) > verNum(APP_VERSION));
    const list = (newer.length ? newer : [info]).flatMap((x) => x.notes || []);
    const dlg = $('updDialog');
    dlg.innerHTML = `<div class="sheet"><h2 id="updTitle">새 버전이 나왔어요</h2>
      <p class="upd-ver"><span>지금 <b>${esc(APP_VERSION)}</b></span><span>→</span><span>새 버전 <b class="new">${esc(info.version)}</b></span></p>
      ${list.length ? `<ul>${list.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="note">새로고침하면 지금까지의 진행 상황을 저장한 뒤 새 버전으로 바뀌어요. 하던 게임은 그대로 이어져요.</p>
      <div class="actions"><button class="btn primary" type="button" data-upd-reload>새로고침</button><button class="btn" type="button" data-upd-later>나중에</button></div></div>`;
    openDialog(dlg);
  }
  async function doUpdateReload() {
    const b = document.querySelector('[data-upd-reload]');
    if (b) { b.disabled = true; b.textContent = '저장하는 중…'; }
    try { if (season) await Promise.race([saveGame(), new Promise((r) => setTimeout(r, 4000))]); } catch (e) { /* 저장 실패해도 새로고침 */ }
    // 한 번 새로고침했는데도 예전 버전이면(휴대폰 캐시) 주소에 버전을 붙여 새로 받는다
    let tried = '';
    try { tried = sessionStorage.getItem('oob.updTried') || ''; sessionStorage.setItem('oob.updTried', updShown); } catch (e) { /* 저장 불가 */ }
    if (tried === updShown) location.replace(`${location.pathname}?v=${encodeURIComponent(updShown)}`);
    else location.reload();
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-upd-reload]')) { doUpdateReload(); return; }
    if (e.target.closest('[data-upd-later]')) { updLater[updShown] = Date.now(); closeDialog($('updDialog')); }
  });
  setTimeout(checkUpdate, 4000);
  setInterval(checkUpdate, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
  window.__oobCheckUpdate = checkUpdate; // 시험용

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ tab: prefs.tab }));
  if (hot && hot.ready) hot.ready(start); else start();
})();
