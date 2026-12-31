/* core.js : 저장·문항팩·설정·진도·화면 전환·공통 도우미 (window.GSN)
   설계서 13절 약속. 순수 JS, 외부 라이브러리 없음. file:// 에서도 동작. */
(function () {
  'use strict';

  var PREFIX = 'gsn10.';
  var VERSION = '1.3.0';
  var ERR_FULL = '저장 공간이 가득 찼어요. 설정에서 백업 파일을 저장한 뒤, 불러온 다른 종목 문항을 지워 주세요.';
  var ERR_NOSTORE = '이 브라우저에서는 기록을 저장할 수 없어요. 시크릿 창이라면 일반 창에서 다시 열어 주세요.';
  var ERR_PACKFILE = '고른 파일은 문항 파일이 아니에요. 「문항 만들기」에서 저장한 파일을 골라 주세요.';
  var APP_TITLE = '하루 10분 기술사 논술 훈련';
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var DEFAULT_KINDS = ['군기본계획', '공업지역기본계획', '관리지역 세분(군관리계획)', '도시개발(환지)', '경제자유구역', '탄소중립 계획', '지구단위계획', '정비사업', '기타'];

  /* ---------- 간단한 대체 SRS (srs.js 가 없을 때만) ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayNum(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return NaN;
    return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
  }
  function addDays(s, n) {
    var d = dayNum(s);
    if (isNaN(d)) return null;
    var dt = new Date((d + Math.round(Number(n) || 0)) * 86400000);
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }
  function daysBetween(a, b) { return dayNum(b) - dayNum(a); }

  if (!window.SRS) {
    window.SRS = {
      INTERVALS: [1, 3, 7, 14, 30, 60],
      addDays: addDays,
      isDue: function (st, today) { return !!(st && st.due && st.due <= today); },
      resultFromChecks: function (checks) {
        var vals = Array.isArray(checks) ? checks : Object.keys(checks || {}).map(function (k) { return checks[k]; });
        if (!vals.length) return 'hard';
        if (vals.indexOf('unknown') >= 0) return 'again';
        for (var i = 0; i < vals.length; i++) if (vals[i] !== 'ok') return 'hard';
        return 'good';
      },
      nextReview: function (st, result, today) {
        var out = {};
        for (var k in (st || {})) out[k] = st[k];
        out.level = 0;
        out.due = addDays(today, 1);
        out.history = (st && st.history || []).slice();
        return out;
      },
      fieldStats: function (items, progress) {
        var map = {}, out = [];
        (items || []).forEach(function (it) {
          var o = map[it.field] || (map[it.field] = { field: it.field, attempted: 0, total: 0, hitRate: null, weakScore: 0 });
          o.total++;
          var st = progress && progress.items && progress.items[it.id];
          if (st && st.history && st.history.length) o.attempted++;
        });
        for (var f in map) out.push(map[f]);
        return out;
      }
    };
  }

  /* ---------- 저장 ---------- */
  var ls = null, mem = {}, storeOK = false;
  try {
    ls = window.localStorage;
    ls.setItem(PREFIX + '__t', '1');
    ls.removeItem(PREFIX + '__t');
    storeOK = true;
  } catch (e) { ls = null; }

  var lastWarn = 0;
  function warnStore(msg) {
    var now = Date.now();
    if (now - lastWarn < 6000) return;
    lastWarn = now;
    GSN.toast(msg, 'err');
  }
  var progressCache = {};
  // 같은 브라우저의 다른 탭이 기록을 바꾸면 이 탭의 기록 사본을 버려, 다음 저장 때 그 기록을 덮지 않게 한다
  try {
    window.addEventListener('storage', function (e) {
      if (!e.key || e.key.indexOf(PREFIX + 'progress.') === 0) progressCache = {};
    });
  } catch (e) { /* 무시 */ }

  var store = {
    available: function () { return storeOK; },
    get: function (key, fallback) {
      var raw = null;
      if (key in mem) raw = mem[key]; // 저장 공간이 가득 차 못 쓴 값은 이번 열람 동안 메모리 값을 먼저 쓴다
      else { try { raw = ls ? ls.getItem(PREFIX + key) : null; } catch (e) { raw = null; } }
      if (raw === null || raw === undefined) return fallback;
      try { return JSON.parse(raw); } catch (e) { return fallback; }
    },
    set: function (key, value) {
      var s;
      try { s = JSON.stringify(value); } catch (e) { return false; }
      if (key.indexOf('progress.') === 0) delete progressCache[key.slice(9)];
      if (!ls) { if (key.indexOf('packs.') !== 0) mem[key] = s; return false; }
      try { ls.setItem(PREFIX + key, s); delete mem[key]; return true; }
      catch (e) {
        if (key.indexOf('packs.') !== 0) mem[key] = s; // 불러온 문항팩은 메모리에 남기지 않는다
        var quota = e && (e.name === 'QuotaExceededError' || e.code === 22 || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
        warnStore(quota ? ERR_FULL : ERR_NOSTORE);
        return false;
      }
    },
    remove: function (key) {
      if (key.indexOf('progress.') === 0) delete progressCache[key.slice(9)];
      delete mem[key];
      try { if (ls) ls.removeItem(PREFIX + key); } catch (e) { /* 무시 */ }
    },
    // 접두어('gsn10.')를 뗀 키 목록
    keys: function () {
      var out = [];
      try {
        if (ls) {
          for (var i = 0; i < ls.length; i++) {
            var k = ls.key(i);
            if (k && k.indexOf(PREFIX) === 0 && k !== PREFIX + '__t') out.push(k.slice(PREFIX.length));
          }
        } else { for (var m in mem) out.push(m); }
      } catch (e) { /* 무시 */ }
      return out;
    }
  };

  /* ---------- 날짜 ---------- */
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function weekday(s) { return new Date(dayNum(s) * 86400000).getUTCDay(); }
  function fmtDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return '';
    return (+m[2]) + '월 ' + (+m[3]) + '일(' + DOW[weekday(s)] + ')';
  }

  /* ---------- 문항팩 ---------- */
  function builtinList() {
    var l = window.GSN10_PACKS;
    return Array.isArray(l) ? l.filter(function (p) { return p && typeof p === 'object' && Array.isArray(p.items); }) : [];
  }
  function importedIds() {
    return store.keys().filter(function (k) { return k.indexOf('packs.') === 0; }).map(function (k) { return k.slice(6); });
  }
  function packById(id) {
    var b = builtinList();
    for (var i = 0; i < b.length; i++) if (b[i].packId === id) return b[i];
    var p = store.get('packs.' + id, null);
    if (!p || !Array.isArray(p.items)) return null;
    // 저장된 팩도 형식 검사를 통과한 것만 쓴다(검사 결과는 팩 이름·판·문항 수로 기억)
    var ck = id + '|' + p.version + '|' + p.items.length;
    if (!(ck in packValidCache)) packValidCache[ck] = validatePack(p).length === 0;
    return packValidCache[ck] ? p : null;
  }
  var packValidCache = {};
  var indexCache = { id: null, ref: null, map: null };
  function indexOf(pack) {
    if (indexCache.ref === pack) return indexCache.map;
    var m = {};
    pack.items.forEach(function (it) { m[it.id] = it; });
    indexCache = { id: pack.packId, ref: pack, map: m };
    return m;
  }

  var MAX_PACK_CHARS = 4000000;
  var FIELD_LABELS = { id: '문항 번호(id)', field: '분야', type: '유형(short 또는 essay)', question: '문제 글', keywords: '핵심어', checkpoints: '논점표', outline: '예시 목차', explain: '해설', sources: '출처', outlineAlt: '다른 접근 목차', laws: '관련 법령', keywordAliases: '핵심어 같은말', practiceLink: '사례 연결', tags: '꼬리표' };
  var COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
  function safeColor(c) { return typeof c === 'string' && COLOR_RE.test(c) ? c : '#7B8794'; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isStr(v) { return typeof v === 'string'; }
  function strArr(v) { return Array.isArray(v) && v.every(isStr); }
  function validatePack(pack) {
    var errs = [];
    if (!pack || typeof pack !== 'object' || Array.isArray(pack) || pack.format !== 'gsn10-pack') return [ERR_PACKFILE];
    function bad(msg) { if (errs.length < 20) errs.push(msg); }
    if (pack.formatVersion !== 1) bad('문항 파일의 형식 번호(formatVersion)가 1이 아닙니다.');
    if (!pack.packId || typeof pack.packId !== 'string' || !/^[A-Za-z0-9._-]+$/.test(pack.packId)) bad("문항팩 이름 코드(packId)가 비어 있거나 영문·숫자·-·_ 이외의 글자가 있습니다.");
    if (!pack.title || !isStr(pack.title)) bad("문항팩 '제목(title)'이 비어 있거나 형식이 틀렸습니다.");
    var fieldIds = {};
    if (!Array.isArray(pack.fields)) bad("'분야 목록(fields)' 칸 형식이 틀렸습니다(목록이어야 합니다).");
    else if (!pack.fields.length) bad("'분야 목록(fields)'이 비어 있습니다.");
    else pack.fields.forEach(function (f, i) {
      if (!isObj(f) || !isStr(f.id) || !f.id) bad((i + 1) + "번째 분야 칸 형식이 틀렸습니다(번호 id가 글자여야 합니다).");
      else {
        fieldIds[f.id] = 1;
        if (f.color !== undefined && f.color !== null && !(isStr(f.color) && COLOR_RE.test(f.color))) bad((i + 1) + "번째 분야의 색 칸 형식이 틀렸습니다(#RRGGBB 처럼 # 와 영문·숫자 6자리여야 합니다).");
      }
    });
    ['templates', 'examSchedule', 'practiceKinds', 'sampleCases'].forEach(function (k) {
      if (pack[k] === undefined || pack[k] === null) return;
      if (k === 'templates' ? !isObj(pack[k]) : !Array.isArray(pack[k])) bad("문항팩의 '" + k + "' 칸 형식이 틀렸습니다.");
    });
    if (isObj(pack.templates)) {
      if (pack.templates.outlines !== undefined && !(Array.isArray(pack.templates.outlines) && pack.templates.outlines.every(function (o) { return isObj(o) && strArr(o.lines); }))) bad("문항팩의 'templates.outlines' 칸 형식이 틀렸습니다.");
      if (pack.templates.diagrams !== undefined && !(Array.isArray(pack.templates.diagrams) && pack.templates.diagrams.every(function (o) { return isObj(o) && isStr(o.text); }))) bad("문항팩의 'templates.diagrams' 칸 형식이 틀렸습니다.");
    }
    if (Array.isArray(pack.practiceKinds) && !strArr(pack.practiceKinds)) bad("문항팩의 'practiceKinds' 칸 형식이 틀렸습니다.");
    if (Array.isArray(pack.examSchedule) && !pack.examSchedule.every(isObj)) bad("문항팩의 'examSchedule' 칸 형식이 틀렸습니다.");
    if (Array.isArray(pack.sampleCases) && !pack.sampleCases.every(isObj)) bad("문항팩의 'sampleCases' 칸 형식이 틀렸습니다.");
    if (!Array.isArray(pack.items)) { bad("'문항 목록(items)' 칸 형식이 틀렸습니다(목록이어야 합니다)."); return errs; }
    if (!pack.items.length) { bad('문항이 하나도 없습니다.'); return errs; }
    var seen = {};
    pack.items.forEach(function (it, i) {
      var n = (i + 1) + '번째 문항';
      if (errs.length >= 20) return;
      function fmt(k) { bad(n + "의 '" + (FIELD_LABELS[k] || k) + "' 칸 형식이 틀렸습니다."); }
      if (!isObj(it)) { bad(n + '이 올바른 형식이 아닙니다.'); return; }
      ['id', 'question'].forEach(function (k) {
        if (it[k] === undefined || it[k] === null || (isStr(it[k]) && !it[k].trim())) bad(n + "에 '" + FIELD_LABELS[k] + "'이 비어 있습니다.");
        else if (!isStr(it[k])) fmt(k);
      });
      if (isStr(it.id) && it.id) { if (seen[it.id]) bad(n + "의 번호 '" + it.id + "'가 다른 문항과 겹칩니다."); seen[it.id] = 1; }
      if (!isStr(it.field) || !it.field || !fieldIds[it.field]) bad(n + "의 '분야'가 분야 목록에 없습니다.");
      if (it.type !== 'short' && it.type !== 'essay') bad(n + "의 '유형'은 short 또는 essay 여야 합니다.");
      if (it.points !== undefined && it.points !== null && typeof it.points !== 'number') fmt('points');
      if (it.keywords === undefined || it.keywords === null || (Array.isArray(it.keywords) && !it.keywords.length)) bad(n + "에 '핵심어'가 비어 있습니다.");
      else if (!strArr(it.keywords)) fmt('keywords');
      if (it.checkpoints === undefined || it.checkpoints === null || (Array.isArray(it.checkpoints) && !it.checkpoints.length)) bad(n + "에 '논점표'가 비어 있습니다.");
      else if (!Array.isArray(it.checkpoints) || !it.checkpoints.every(isObj)) fmt('checkpoints');
      else {
        var cs = {};
        it.checkpoints.forEach(function (c) {
          if (!c.id || !c.text) bad(n + "의 논점표에 번호나 글이 빈 줄이 있습니다.");
          else if (!isStr(c.id) || !isStr(c.text)) fmt('checkpoints');
          else if (cs[c.id]) bad(n + "의 논점 번호 '" + c.id + "'가 겹칩니다.");
          else cs[c.id] = 1;
        });
      }
      if (it.outline === undefined || it.outline === null || (Array.isArray(it.outline) && !it.outline.length)) bad(n + "에 '예시 목차'가 비어 있습니다.");
      else if (!strArr(it.outline)) fmt('outline');
      if (it.explain === undefined || it.explain === null) bad(n + "에 '해설'이 없습니다.");
      else if (!isObj(it.explain) || Object.keys(it.explain).some(function (k) { return it.explain[k] !== null && !isStr(it.explain[k]); })) fmt('explain');
      if (it.sources !== undefined && it.sources !== null) {
        if (!Array.isArray(it.sources) || !it.sources.every(function (s) {
          return isObj(s) && (s.title === undefined || isStr(s.title)) && ['article', 'quote', 'url', 'publisher', 'baseDate', 'kind'].every(function (k) { return s[k] === undefined || s[k] === null || isStr(s[k]); }) && (s.year === undefined || s.year === null || typeof s.year === 'number' || isStr(s.year));
        })) fmt('sources');
      }
      if (it.outlineAlt !== undefined && it.outlineAlt !== null && !(isObj(it.outlineAlt) && (it.outlineAlt.lines === undefined || strArr(it.outlineAlt.lines)))) fmt('outlineAlt');
      if (it.laws !== undefined && it.laws !== null && !(Array.isArray(it.laws) && it.laws.every(isObj))) fmt('laws');
      if (it.keywordAliases !== undefined && it.keywordAliases !== null) {
        if (!isObj(it.keywordAliases) || Object.keys(it.keywordAliases).some(function (k) { return !strArr(it.keywordAliases[k]); })) fmt('keywordAliases');
      }
      if (it.practiceLink !== undefined && it.practiceLink !== null && !strArr(it.practiceLink)) fmt('practiceLink');
      if (it.tags !== undefined && it.tags !== null && !strArr(it.tags)) fmt('tags');
    });
    return errs;
  }

  var packs = {
    list: function () {
      var out = [], seen = {};
      builtinList().forEach(function (p) { seen[p.packId] = 1; out.push({ packId: p.packId, title: p.title, count: p.items.length, builtin: true }); });
      importedIds().forEach(function (id) {
        if (seen[id]) return;
        var p = packById(id);
        if (p) out.push({ packId: id, title: p.title, count: p.items.length, builtin: false });
      });
      return out;
    },
    active: function () {
      var id = GSN.settings().activePackId;
      return packById(id) || builtinList()[0] || null;
    },
    setActive: function (packId) {
      if (!packById(packId)) return false;
      GSN.saveSettings({ activePackId: packId });
      return true;
    },
    importJSON: function (text, opts) {
      var data;
      text = String(text);
      if (text.length > MAX_PACK_CHARS) {
        return { ok: false, errors: ['문항팩 파일이 너무 큽니다(약 ' + (text.length / 1000000).toFixed(1) + 'MB). 4MB 이하로 줄이거나 두 팩으로 나눠 주세요.'] };
      }
      try { data = JSON.parse(String(text).replace(/^\uFEFF/, '')); }
      catch (e) { return { ok: false, errors: [ERR_PACKFILE] }; }
      var errs = validatePack(data);
      if (errs.length) return { ok: false, errors: errs };
      var isBuiltin = builtinList().some(function (p) { return p.packId === data.packId; });
      if (isBuiltin) return { ok: false, errors: ['기본 팩과 이름 코드(packId)가 같습니다. 문항 만들기에서 이름 코드를 바꿔 저장해 주세요.'] };
      var old = store.get('packs.' + data.packId, null);
      if (old && Array.isArray(old.items) && !(opts && opts.replace)) {
        return { ok: false, exists: true, pack: data, oldCount: old.items.length, newCount: data.items.length,
          errors: ["'" + (data.title || data.packId) + "' 팩이 이미 있습니다(문항 " + old.items.length + '개 → ' + data.items.length + '개). 바꾸려면 확인을 받아야 합니다. 이 팩의 진도는 그대로 이어집니다.'] };
      }
      store.set('packs.' + data.packId, data);
      if (!packById(data.packId)) return { ok: false, errors: [ls ? ERR_FULL : ERR_NOSTORE] };
      return { ok: true, pack: data, errors: [] };
    },
    remove: function (packId) {
      var isBuiltin = builtinList().some(function (p) { return p.packId === packId; });
      if (isBuiltin) return false;
      store.remove('packs.' + packId);
      if (GSN.settings().activePackId === packId) {
        var b = builtinList()[0];
        GSN.saveSettings({ activePackId: b ? b.packId : '' });
      }
      return true;
    },
    validate: validatePack,
    isBuiltin: function (packId) { return builtinList().some(function (p) { return p.packId === packId; }); },
    field: function (fieldId) {
      var p = packs.active();
      if (!p || !p.fields) return null;
      for (var i = 0; i < p.fields.length; i++) if (p.fields[i].id === fieldId) {
        var f = p.fields[i], o = {};
        for (var k in f) o[k] = f[k];
        o.color = safeColor(f.color); // 색 칸에 다른 글이 들어 있어도 화면에는 안전한 색만 쓴다
        return o;
      }
      return null;
    },
    item: function (itemId) {
      var p = packs.active();
      if (p) { var it = indexOf(p)[itemId]; if (it) return it; }
      return null;
    },
    templates: function () {
      var p = packs.active(), base = builtinList()[0];
      var t = (p && p.templates) || {}, b = (base && base.templates) || {};
      return {
        outlines: (t.outlines && t.outlines.length) ? t.outlines : (b.outlines || []),
        diagrams: (t.diagrams && t.diagrams.length) ? t.diagrams : (b.diagrams || [])
      };
    },
    practiceKinds: function () {
      var p = packs.active(), base = builtinList()[0];
      if (p && p.practiceKinds && p.practiceKinds.length) return p.practiceKinds;
      if (base && base.practiceKinds && base.practiceKinds.length) return base.practiceKinds;
      return DEFAULT_KINDS.slice();
    },
    sampleCases: function () {
      var p = packs.active(), base = builtinList()[0];
      if (p && p.sampleCases && p.sampleCases.length) return p.sampleCases;
      return (base && base.sampleCases) || [];
    }
  };

  /* ---------- 설정·진도·사례 ---------- */
  var DEFAULTS = {
    dailyCount: 3, bigText: false, theme: 'auto', examDate: null, examRound: null,
    gradeMode: (window.GSN_CONFIG || {}).gradeMode === 'self' ? 'self' : 'ai', gradeConsent: null, essayMin: 25, shortMin: 10, speechRate: 1.0, reminderTime: '07:30', onboarded: false, micNoticeSeen: false,
    activePackId: 'urban-planning', telegram: { token: '', chatId: '', autoDaily: false }, lastBackup: null
  };
  function settings() {
    var s = store.get('settings', {}) || {};
    var out = {};
    for (var k in DEFAULTS) out[k] = DEFAULTS[k];
    for (var k2 in s) out[k2] = s[k2];
    out.telegram = { token: '', chatId: '', autoDaily: false };
    var t = s.telegram || {};
    for (var k3 in t) out.telegram[k3] = t[k3];
    return out;
  }
  function saveSettings(patch) {
    var cur = store.get('settings', {}) || {};
    for (var k in patch) cur[k] = patch[k];
    var ok = store.set('settings', cur);
    applyPrefs();
    return ok;
  }
  function applyPrefs() {
    var s = settings();
    document.body.classList.toggle('big-text', !!s.bigText);
    var root = document.documentElement;
    if (s.theme === 'dark' || s.theme === 'light') root.setAttribute('data-theme', s.theme);
    else root.removeAttribute('data-theme');
  }
  function progress() {
    var p = packs.active();
    var id = p ? p.packId : '_none';
    if (progressCache[id]) return progressCache[id];
    var v = store.get('progress.' + id, null);
    if (!v || typeof v !== 'object') v = {};
    v.items = v.items || {}; v.weakPoints = v.weakPoints || {}; v.days = v.days || {}; if (!('today' in v)) v.today = null;
    progressCache[id] = v;
    if (progressBase) progressBase.set(v, clone(v));
    return v;
  }
  var progressBase = (typeof WeakMap === 'function') ? new WeakMap() : null;
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }
  function normProgress(v) {
    if (!v || typeof v !== 'object') v = {};
    v.items = v.items || {}; v.weakPoints = v.weakPoints || {}; v.days = v.days || {}; if (!('today' in v)) v.today = null;
    return v;
  }
  function saveProgress(pr) {
    var p = packs.active();
    var id = p ? p.packId : '_none';
    var base = progressBase && progressBase.get(pr);
    var out = pr, conflict = false;
    if (base) {
      // 저장 직전에 저장소의 최신 기록을 다시 읽어, 이 탭에서 바뀐 부분만 얹는다
      var latest = normProgress(store.get('progress.' + id, null));
      var k;
      for (k in pr.items) if (!same(pr.items[k], base.items[k])) {
        if (!same(latest.items[k], base.items[k])) conflict = true;
        latest.items[k] = pr.items[k];
      }
      for (k in base.items) if (!(k in pr.items)) delete latest.items[k];
      for (k in pr.weakPoints) if (!same(pr.weakPoints[k], base.weakPoints[k])) latest.weakPoints[k] = pr.weakPoints[k];
      for (k in base.weakPoints) if (!(k in pr.weakPoints)) delete latest.weakPoints[k];
      if (!same(pr.today, base.today)) latest.today = pr.today;
      for (k in pr.days) {
        var nd = pr.days[k] || {}, od = base.days[k] || {};
        var dc = (nd.count || 0) - (od.count || 0), dm = (nd.minutes || 0) - (od.minutes || 0);
        if (!dc && !dm) continue;
        var ld = latest.days[k] || (latest.days[k] = { count: 0, minutes: 0 });
        ld.count = (ld.count || 0) + dc; ld.minutes = (ld.minutes || 0) + dm;
      }
      out = latest;
    }
    var ok = store.set('progress.' + id, out);
    if (out !== pr) { // 이 탭이 들고 있는 객체도 합친 값으로 맞춘다
      var key;
      for (key in pr) delete pr[key];
      for (key in out) pr[key] = out[key];
    }
    progressCache[id] = pr;
    if (progressBase) progressBase.set(pr, clone(pr));
    if (conflict) toast('다른 창에서 이 문항 기록이 바뀌어 지금 창의 기록으로 저장했어요.');
    return ok;
  }
  function cases() {
    var c = store.get('cases', null);
    if (!Array.isArray(c)) {
      c = JSON.parse(JSON.stringify(packs.sampleCases()));
      store.set('cases', c);
    }
    return c;
  }
  function saveCases(arr) { return store.set('cases', arr); }

  function dday() {
    var s = settings(), p = packs.active(), t = today();
    var sched = (p && p.examSchedule) || [];
    var date = null, label = '시험일';
    if (s.examDate && dayNum(s.examDate) === dayNum(s.examDate)) { date = s.examDate; sched.forEach(function (e) { if (e.date === date) label = e.label || label; }); }
    else if (s.examRound != null) {
      for (var i = 0; i < sched.length; i++) if (String(sched[i].round) === String(s.examRound)) { date = sched[i].date; label = sched[i].label || label; }
    }
    if (!date && !s.examDate) {
      var best = null;
      sched.forEach(function (e) { if (e.date >= t && (!best || e.date < best.date)) best = e; });
      if (best) { date = best.date; label = best.label || label; }
    }
    if (!date) return null;
    var days = daysBetween(t, date);
    if (isNaN(days)) return null;
    if (days < 0) return { label: label, days: days, date: date, past: true };
    return { label: label, days: days, date: date };
  }

  function markStudied(minutes, date) {
    var pr = progress(), t = (typeof date === 'string' && dayNum(date) === dayNum(date)) ? date : today();
    var d = pr.days[t] || (pr.days[t] = { count: 0, minutes: 0 });
    d.count = (d.count || 0) + 1;
    d.minutes = (d.minutes || 0) + (Number(minutes) || 0);
    saveProgress(pr);
  }
  function streak() {
    var days = progress().days, t = today(), cur = 0;
    var d = days[t] ? t : addDays(t, -1);
    while (days[d]) { cur++; d = addDays(d, -1); }
    return { current: cur, total: Object.keys(days).length, studiedToday: !!days[t] };
  }
  function isStale(item) {
    if (!item || !item.lastChecked) return false;
    var n = daysBetween(item.lastChecked, today());
    return !isNaN(n) && n > 180;
  }

  /* ---------- DOM 도우미 ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var i = 2;
    if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { i = 1; attrs = null; }
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else Object.keys(v).forEach(function (s) { el.style.setProperty(s.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }), v[s]); }); }
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = v;
        else if (k === 'for') el.htmlFor = v;
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, String(v));
      });
    }
    function add(c) {
      if (c === null || c === undefined || c === false || c === true) return;
      if (Array.isArray(c)) { c.forEach(add); return; }
      if (c.nodeType) el.appendChild(c);
      else el.appendChild(document.createTextNode(String(c)));
    }
    for (; i < arguments.length; i++) add(arguments[i]);
    return el;
  }

  /* 알림 : 글이 길수록 오래 보인다. opts.action/onAction 을 주면 「되돌리기」 같은 버튼이 붙는다 */
  function toast(text, kind, opts) {
    var box = document.getElementById('toasts');
    if (!box) return;
    opts = opts || {};
    var t = h('div', { class: 'toast ' + (kind || 'info') + (opts.action ? ' has-act' : ''), role: kind === 'err' ? 'alert' : 'status' }, h('span', null, text));
    function gone() { if (t.parentNode) t.parentNode.removeChild(t); }
    if (opts.action) t.appendChild(h('button', { type: 'button', class: 'toast-act', onclick: function () { gone(); if (opts.onAction) opts.onAction(); } }, opts.action));
    while (box.childNodes.length > 1) box.removeChild(box.firstChild); // 겹쳐 쌓여 화면을 가리지 않게 두 개까지만
    box.appendChild(t);
    var ms = Math.min(12000, Math.max(kind === 'err' ? 6000 : 3200, 1500 + String(text).length * 75));
    if (opts.action) ms = Math.max(ms, 8000);
    setTimeout(gone, ms);
  }
  // 화면을 옮긴 뒤에 보일 알림
  var pendingToast = null;
  function toastNext(text, kind, opts) { pendingToast = [text, kind, opts]; }

  var modalStack = [];
  function openModal(el, onClose) {
    var prev = document.activeElement;
    var overlay = h('div', { class: 'overlay' }, el);
    var entry = { overlay: overlay, closed: false };
    function close(result) {
      if (entry.closed) return;
      entry.closed = true;
      var ix = modalStack.indexOf(entry);
      if (ix >= 0) modalStack.splice(ix, 1);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.body.classList.toggle('modal-open', modalStack.length > 0);
      if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* 무시 */ } }
      if (onClose) onClose(result);
    }
    entry.close = close;
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(false); });
    modalStack.push(entry);
    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');
    var f = el.querySelector('[data-autofocus]') || el.querySelector('button, [href], input, select, textarea');
    if (f) f.focus();
    return entry;
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalStack.length) { modalStack[modalStack.length - 1].close(false); return; }
    if (e.key === 'Tab' && modalStack.length) {
      var top = modalStack[modalStack.length - 1].overlay;
      var f = top.querySelectorAll('button:not([disabled]), [href], input, select, textarea, summary');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (!top.contains(document.activeElement)) { first.focus(); e.preventDefault(); }
      else if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    }
  });

  function confirmDialog(text, okLabel, cancelLabel) {
    return new Promise(function (resolve) {
      var m;
      var box = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': text },
        h('p', { class: 'dialog-text' }, text),
        h('div', { class: 'dialog-btns' },
          h('button', { class: 'btn', type: 'button', onclick: function () { m.close(false); } }, cancelLabel || '취소'),
          h('button', { class: 'btn primary', type: 'button', 'data-autofocus': '1', onclick: function () { m.close(true); } }, okLabel || '확인')));
      m = openModal(box, function (r) { resolve(r === true); });
    });
  }

  // 여러 개 중 하나 고르기 : opts = [{label, value, primary, danger}] → 고른 value, 닫으면 null
  function choose(text, opts) {
    return new Promise(function (resolve) {
      var m, picked = null, first = opts.filter(function (o) { return o.primary; })[0] || opts[0];
      var box = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': text },
        h('p', { class: 'dialog-text' }, text),
        h('div', { class: 'dialog-list' }, opts.map(function (o) {
          return h('button', { class: 'btn' + (o.primary ? ' primary' : '') + (o.danger ? ' danger' : ''), type: 'button', 'data-autofocus': o === first ? '1' : null,
            onclick: function () { picked = o.value === undefined ? null : o.value; m.close(true); } }, o.label);
        })));
      m = openModal(box, function () { resolve(picked); });
    });
  }

  function sheet(title, contentEl, onClose) {
    var m;
    var box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' },
        h('h2', null, title),
        h('button', { class: 'btn text', type: 'button', onclick: function () { m.close(false); } }, '닫기')),
      h('div', { class: 'sheet-body', tabindex: '0' }, contentEl));
    m = openModal(box, onClose);
    return { close: function () { m.close(false); } };
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: filename, style: 'display:none' });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
  }

  /* ---------- 음성 ---------- */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function koVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = window.speechSynthesis.getVoices() || [];
    var ko = [];
    for (var i = 0; i < vs.length; i++) if (/^ko([-_]|$)/i.test(vs[i].lang)) ko.push(vs[i]);
    for (var j = 0; j < ko.length; j++) if (ko[j].localService === true) return ko[j]; // 기기 안 음성을 먼저 쓴다(글이 밖으로 나가지 않게)
    return ko[0] || null;
  }
  var speakToken = 0;
  function micError(code) {
    if (code === 'not-allowed' || code === 'service-not-allowed') return '마이크 사용이 허락되지 않았어요. 주소창 옆 자물쇠에서 마이크를 허용하거나, 휴대폰 자판의 마이크 버튼을 써 주세요.';
    if (code === 'network') return '인터넷 연결이 불안정해 말소리를 받아 적지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.';
    if (code === 'audio-capture') return '마이크를 찾지 못했어요. 마이크가 연결되어 있는지 확인해 주세요.';
    if (code === 'language-not-supported') return '이 기기는 한국어 음성 받아 적기를 지원하지 않아요. 휴대폰 자판의 마이크 버튼을 써 주세요.';
    return '말소리를 받아 적지 못했어요. 잠시 뒤 다시 눌러 주세요.';
  }
  function listenLong(onText, onEnd, opts) {
    var stopped = false, over = false, fatal = false, rec = null, heard = Date.now(), quick = 0, wait = null;
    // 안드로이드 크롬은 이어 듣기(continuous)에서 같은 말을 겹쳐 돌려주는 일이 있어, 한 마디씩 듣고 바로 다시 켠다
    var android = /Android/i.test(navigator.userAgent || '');
    function finish(why) { if (over) return; over = true; clearTimeout(wait); if (onEnd) onEnd(why); }
    function begin() {
      wait = null;
      if (stopped) { finish('stopped'); return; }
      var t0 = Date.now(), done = false;
      rec = new SR(); rec.lang = 'ko-KR'; rec.continuous = !android; rec.interimResults = true;
      rec.onresult = function (ev) {
        var live = '';
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var t = ev.results[i][0].transcript.trim();
          if (!t) continue;
          heard = Date.now();
          if (ev.results[i].isFinal) onText(t); else live += (live ? ' ' : '') + t;
        }
        if (opts.onInterim && !over) opts.onInterim(live);
      };
      rec.onerror = function (ev) {
        if (ev.error === 'no-speech' || ev.error === 'aborted') return;
        fatal = true; toast(micError(ev.error), 'err');
      };
      rec.onend = function () {
        if (done) return; done = true;
        if (stopped) { finish('stopped'); return; }
        quick = Date.now() - t0 < 400 ? quick + 1 : 0;
        if (fatal || quick >= 4) { finish('error'); return; }
        if (Date.now() - heard > 60000) { finish('quiet'); return; }
        wait = setTimeout(begin, 150);
      };
      try { rec.start(); } catch (e) { done = true; finish('error'); }
    }
    if (!SR) { if (onEnd) onEnd('unsupported'); return function () {}; }
    if (navigator.onLine === false) {
      toast('인터넷에 연결되어 있지 않아 말하기를 쓸 수 없어요. 연결을 확인하거나 휴대폰 자판의 마이크 버튼을 써 주세요.', 'err');
      setTimeout(function () { finish('offline'); }, 0);
      return function () {};
    }
    begin();
    return function stop() { stopped = true; if (wait) { finish('stopped'); return; } try { rec.stop(); } catch (e) { finish('stopped'); } };
  }
  var speech = {
    /* opts.keep : 말이 끊겨도 멈추기를 누를 때까지 이어 듣는다(1분 동안 조용하면 멈춤). opts.onInterim : 아직 확정되지 않은 말 */
    listen: function (onText, onEnd, opts) {
      if (opts && opts.keep) return listenLong(onText, onEnd, opts);
      if (!SR) { if (onEnd) onEnd('unsupported'); return function () {}; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        toast('인터넷에 연결되어 있지 않아 말해서 적기를 쓸 수 없어요. 연결을 확인하거나 휴대폰 자판의 마이크 버튼을 써 주세요.', 'err');
        if (onEnd) setTimeout(function () { onEnd('offline'); }, 0);
        return function () {};
      }
      var rec = new SR(), stopped = false, ended = false;
      rec.lang = 'ko-KR'; rec.continuous = true; rec.interimResults = false;
      rec.onresult = function (ev) {
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) { var t = ev.results[i][0].transcript.trim(); if (t) onText(t); }
        }
      };
      rec.onerror = function (ev) {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('마이크 사용이 허락되지 않았어요. 주소창 옆 자물쇠에서 마이크를 허용하거나, 휴대폰 자판의 마이크 버튼을 써 주세요.', 'err');
        else if (ev.error === 'no-speech') { /* 조용함 */ }
        else if (ev.error === 'network') toast('인터넷 연결이 불안정해 말소리를 받아 적지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.', 'err');
        else if (ev.error === 'audio-capture') toast('마이크를 찾지 못했어요. 마이크가 연결되어 있는지 확인해 주세요.', 'err');
        else if (ev.error === 'language-not-supported') toast('이 기기는 한국어 음성 받아 적기를 지원하지 않아요. 휴대폰 자판의 마이크 버튼을 써 주세요.', 'err');
        else if (ev.error !== 'aborted') toast('말소리를 받아 적지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'err');
      };
      rec.onend = function () { if (ended) return; ended = true; if (onEnd) onEnd(stopped ? 'stopped' : 'ended'); };
      try { rec.start(); } catch (e) { ended = true; if (onEnd) onEnd('error'); }
      return function stop() { stopped = true; try { rec.stop(); } catch (e) { /* 무시 */ } };
    },
    speak: function (text, opts) {
      opts = opts || {};
      return new Promise(function (resolve) {
        if (!('speechSynthesis' in window)) { resolve(); return; }
        var u = new SpeechSynthesisUtterance(text);
        var v = koVoice();
        u.lang = 'ko-KR'; if (v) u.voice = v;
        u.rate = opts.rate || 1;
        var done = false;
        function fin() { if (done) return; done = true; resolve(); }
        u.onend = fin; u.onerror = fin;
        window.speechSynthesis.speak(u);
        // 끝났다는 신호가 오지 않는 기기에서 듣기가 멈춰 버리지 않게, 넉넉한 시간이 지나면 다음으로 넘어간다
        setTimeout(fin, 6000 + String(text).length * 500 / (opts.rate || 1));
      });
    },
    stopSpeaking: function () { speakToken++; try { window.speechSynthesis.cancel(); } catch (e) { /* 무시 */ } }
  };
  Object.defineProperty(speech, 'canListen', { get: function () { return !!SR; } });
  Object.defineProperty(speech, 'canSpeak', { get: function () { return !!koVoice(); } });

  /* ---------- 화면 전환 ---------- */
  var screens = {}, current = null, cleanup = null, navDepth = 0, started = false;
  function registerScreen(name, def) { screens[name] = def; }
  function parseHash() {
    var hs = location.hash.replace(/^#\/?/, '');
    var q = hs.indexOf('?');
    var name = (q >= 0 ? hs.slice(0, q) : hs) || 'home';
    var params = {};
    if (q >= 0) hs.slice(q + 1).split('&').forEach(function (kv) {
      if (!kv) return;
      var e = kv.indexOf('=');
      var k = decodeURIComponent(e >= 0 ? kv.slice(0, e) : kv);
      try { params[k] = decodeURIComponent(e >= 0 ? kv.slice(e + 1) : ''); } catch (x) { params[k] = ''; }
    });
    return { name: name, params: params };
  }
  function go(name, params, opts) {
    var hs = '#/' + name;
    var q = Object.keys(params || {}).filter(function (k) { return params[k] !== undefined && params[k] !== null; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    if (q) hs += '?' + q;
    if (location.hash === hs) route();
    else if (opts && opts.replace) location.replace(hs); // 뒤로 가기에 지금 화면을 남기지 않는다
    else location.hash = hs;
  }
  function back() {
    if (navDepth > 0) { navDepth = Math.max(0, navDepth - 2); history.back(); } else go('home');
  }
  var TAB_LIST = [['today', '오늘', 'home'], ['items', '문항', 'items'], ['progress', '진도', 'progress'], ['settings', '설정', 'settings']];
  function renderTabs(active) {
    var nav = document.getElementById('tabs');
    if (!nav) return;
    nav.textContent = '';
    TAB_LIST.forEach(function (t) {
      nav.appendChild(h('a', { href: '#/' + t[2], class: 'tab' + (active === t[0] ? ' on' : ''), 'aria-current': active === t[0] ? 'page' : null }, t[1]));
    });
    nav.hidden = !active;
    document.body.classList.toggle('has-tabs', !!active);
  }
  function notReady(root, name) {
    root.appendChild(h('div', { class: 'page' },
      h('h1', { class: 'title' }, '없는 화면이에요'),
      h('p', { class: 'muted' }, '주소가 잘못됐거나 옛 주소예요. 홈으로 돌아가 주세요.'),
      h('p', null, h('a', { class: 'btn primary', href: '#/home' }, '홈으로'))));
  }
  function route() {
    var view = document.getElementById('view');
    if (!view) return;
    var r = parseHash();
    if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
    cleanup = null;
    GSN.speech.stopSpeaking();
    var tb = document.getElementById('toasts'); if (tb) tb.textContent = '';
    if (pendingToast) { var pt = pendingToast; pendingToast = null; toast(pt[0], pt[1], pt[2]); }
    modalStack.slice().forEach(function (m) { m.close(false); });
    if (!settings().onboarded && screens.onboarding && r.name !== 'onboarding' && r.name !== 'about') { location.replace('#/onboarding'); return; }
    var def = screens[r.name];
    view.textContent = '';
    current = r.name;
    if (!def) { renderTabs(null); document.title = '없는 화면 - ' + APP_TITLE; notReady(view, r.name); return; }
    renderTabs(def.tab || null);
    document.title = (def.title ? def.title + ' - ' : '') + APP_TITLE;
    try {
      var c = def.render(view, r.params);
      if (typeof c === 'function') cleanup = c;
    } catch (e) {
      console.error(e);
      view.textContent = '';
      view.appendChild(h('div', { class: 'page' },
        h('h1', { class: 'title' }, '이 화면을 열지 못했어요'),
        h('p', { class: 'muted' }, '홈으로 돌아가 다시 열어 주세요. 기록은 그대로 있어요. 계속되면 설정에서 백업 파일을 저장한 뒤 앱을 새로 고쳐 주세요.'),
        h('p', null, h('a', { class: 'btn primary', href: '#/home' }, '홈으로'))));
    }
    window.scrollTo(0, 0);
    view.focus({ preventScroll: true });
  }

  /* ---------- 홈 화면에 아이콘 만들기(브라우저가 지원할 때) ---------- */
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });
  window.addEventListener('appinstalled', function () { installEvt = null; });
  var install = {
    available: function () { return !!installEvt; },
    prompt: function () {
      if (!installEvt) return Promise.resolve(false);
      var ev = installEvt; installEvt = null;
      try { ev.prompt(); } catch (e) { return Promise.resolve(false); }
      return ev.userChoice.then(function (c) { return !!c && c.outcome === 'accepted'; });
    }
  };
  // 기기 저장 공간이 모자랄 때 브라우저가 기록을 먼저 지우지 않도록 부탁한다(지원할 때만, 창은 뜨지 않음)
  function keepStorage() {
    try { if (/^https?:$/.test(location.protocol) && navigator.storage && navigator.storage.persist && !/firefox/i.test(navigator.userAgent)) navigator.storage.persist().catch(function () {}); } catch (e) { /* 무시 */ }
  }

  /* ---------- 새 판 알림 (자동 새로고침은 하지 않는다) ---------- */
  function showUpdate() {
    if (document.getElementById('updatebar')) return;
    try { window.dispatchEvent(new Event('gsn-flush')); } catch (e) { /* 무시 */ }
    var bar = h('div', { id: 'updatebar', class: 'updatebar', role: 'status' },
      h('span', null, '새 판이 준비됐어요. 쓰던 글은 저장했어요.'),
      h('button', { type: 'button', class: 'btn small', onclick: function () {
        try { window.dispatchEvent(new Event('gsn-flush')); } catch (e) { /* 무시 */ }
        // 기다리는 새 판에 적용하라고 알리고, 바뀌면(controllerchange) 새로고침한다
        var w = swReg && swReg.waiting;
        if (w) { swWantReload = true; w.postMessage({ type: 'SKIP_WAITING' }); setTimeout(function () { location.reload(); }, 4000); }
        else location.reload();
      } }, '새로 고침'),
      h('button', { type: 'button', class: 'btn text small', 'aria-label': '알림 닫기', onclick: function () { if (bar.parentNode) bar.parentNode.removeChild(bar); } }, '닫기'));
    document.body.appendChild(bar);
  }
  var swReg = null, swWantReload = false, swReloading = false;
  function watchUpdate() {
    var sw = navigator.serviceWorker, hadController = !!sw.controller;
    sw.addEventListener('controllerchange', function () {
      if (swWantReload) { if (!swReloading) { swReloading = true; location.reload(); } return; }
      if (hadController) showUpdate();
      hadController = true;
    });
    sw.register('sw.js').then(function (reg) {
      swReg = reg;
      function check(w) {
        if (!w) return;
        w.addEventListener('statechange', function () { if (w.state === 'installed' && sw.controller) showUpdate(); });
      }
      if (reg.waiting && sw.controller) showUpdate();
      check(reg.installing);
      reg.addEventListener('updatefound', function () { check(reg.installing); });
    }).catch(function () { /* 오프라인 저장만 실패 */ });
  }

  /* ---------- 휴대폰 키보드가 열렸을 때 아래 고정 버튼 위치 ---------- */
  function bindKeyboard() {
    var vv = window.visualViewport;
    if (!vv) return;
    function upd() {
      var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      var open = kb > 80;
      document.documentElement.style.setProperty('--kb', (open ? kb : 0) + 'px');
      document.body.classList.toggle('kb-open', open);
    }
    vv.addEventListener('resize', upd);
    vv.addEventListener('scroll', upd);
    upd();
  }

  function start() {
    if (started) return;
    started = true;
    applyPrefs();
    if (!storeOK) setTimeout(function () { toast(ERR_NOSTORE, 'err'); }, 300);
    window.addEventListener('hashchange', function () { navDepth++; route(); });
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      if ('serviceWorker' in navigator) watchUpdate();
    }
    bindKeyboard();
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      document.body.classList.toggle('reduce-motion', mq.matches);
    }
    route();
  }

  var GSN = window.GSN = {
    version: VERSION,
    store: store,
    packs: packs,
    settings: settings, saveSettings: saveSettings,
    progress: progress, saveProgress: saveProgress,
    cases: cases, saveCases: saveCases,
    today: today, fmtDate: fmtDate, dday: dday,
    markStudied: markStudied,
    screens: screens, registerScreen: registerScreen,
    go: go, back: back,
    h: h, toast: toast, toastNext: toastNext, confirm: confirmDialog, choose: choose, sheet: sheet,
    install: install, keepStorage: keepStorage,
    modalOpen: function () { return modalStack.length > 0; },
    closeModal: function () { if (modalStack.length) modalStack[modalStack.length - 1].close(false); },
    speech: speech, download: download,
    start: start,
    homeWidgets: [],
    /* 아래는 약속(13절) 밖의 보조 도우미 */
    addDays: addDays, daysBetween: daysBetween, weekday: weekday,
    streak: streak, isStale: isStale,
    currentScreen: function () { return current; },
    resetCache: function () { progressCache = {}; indexCache = { id: null, ref: null, map: null }; },
    ERR_NOSTORE: ERR_NOSTORE, ERR_FULL: ERR_FULL
  };
  GSN.screens = screens;
})();
