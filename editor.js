/* 문항 만들기 (editor.html) : 순수 JS, 외부 라이브러리 없음.
   - 문항 글은 모두 textContent / value 로만 넣는다(innerHTML 사용 안 함).
   - 검사 규칙(validatePack)은 도구/pack_build.py 의 validate_pack 과 같게 맞춘다.
   - 팩에 있는 templates / practiceKinds / sampleCases / examSchedule 과 모르는 칸은 그대로 보존한다. */
(function () {
  'use strict';

  var PACK_KEY_ORDER = ['format', 'formatVersion', 'packId', 'title', 'examInfo', 'version', 'lawBaseDate',
    'author', 'license', 'fields', 'templates', 'practiceKinds', 'sampleCases', 'examSchedule', 'items'];
  var ITEM_KEY_ORDER = ['id', 'field', 'type', 'points', 'difficulty', 'question', 'keywords', 'keywordAliases',
    'checkpoints', 'outline', 'outlineAlt', 'explain', 'practiceNote', 'sources', 'badge', 'pastExam', 'tags',
    'outlineType', 'practiceLink', 'laws', 'lastChecked'];
  var AXES = ['issue', 'law', 'alt', 'exec'];
  var AXIS_NAMES = { issue: '쟁점', law: '법령·제도', alt: '대안 논리', exec: '실행과 한계' };
  var BADGES = ['verified', 'self', 'check'];
  var BADGE_NAMES = { verified: '원문 대조됨(verified)', self: '자체 작성(self)', check: '대조 필요(check)' };
  var ID_RE = /^[A-Za-z0-9]+-[A-Za-z0-9]+-([SE])-(\d{3})$/;
  var PACKID_RE = /^[A-Za-z0-9._-]+$/;      // core.js 의 팩 검사와 같은 기준
  var PACKID_STD_RE = /^[a-z0-9][a-z0-9-]*$/; // 권장 모양(영문 소문자·숫자·가로줄)
  var BASE_PACK_ID = 'urban-planning';
  var COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var DRAFT_KEY = 'gsn10.editor.draft';
  var ADV_KEYS = [
    ['templates', '틀(templates) : 목차 틀과 도식·표 틀'],
    ['practiceKinds', '실무 종류(practiceKinds) : 글자 목록'],
    ['sampleCases', '예시 사례 카드(sampleCases)'],
    ['examSchedule', '시험 일정(examSchedule)']
  ];

  var state = { pack: null, sel: -1, checked: false, dirty: false, issues: [], filter: '' };
  var uidN = 0;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 도우미 ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'selected') el.selected = !!v;
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  function uid(p) { uidN += 1; return (p || 'x') + uidN; }
  function isStr(v) { return typeof v === 'string' && v.trim() !== ''; }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function isDate(v) {
    if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
    var d = new Date(v + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(o) { return o !== null && typeof o === 'object' && !Array.isArray(o); }
  function splitList(s) {
    return String(s).split(/[,\uFF0C\n]/).map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
  }
  function setStatus(text, kind) {
    var s = $('status');
    s.textContent = text || '';
    s.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* 앱 안 대화상자(확인) : Promise<boolean> */
  function ask(text, okLabel) {
    return new Promise(function (resolve) {
      var dlg = $('dlg');
      $('dlgText').textContent = text;
      $('dlgYes').textContent = okLabel || '확인';
      function done(v) {
        $('dlgYes').removeEventListener('click', yes);
        $('dlgNo').removeEventListener('click', no);
        dlg.removeEventListener('cancel', no);
        if (dlg.open) dlg.close();
        resolve(v);
      }
      function yes() { done(true); }
      function no() { done(false); }
      $('dlgYes').addEventListener('click', yes);
      $('dlgNo').addEventListener('click', no);
      dlg.addEventListener('cancel', no);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      $('dlgNo').focus();
    });
  }

  /* ---------- 팩 만들기·정리 ---------- */
  function blankPack() {
    var t = today();
    return {
      format: 'gsn10-pack', formatVersion: 1, packId: '', title: '', examInfo: '',
      version: t.replace(/-/g, '.'), lawBaseDate: t, author: '', license: '개인 학습용. 무단 재배포 금지.',
      fields: [{ id: 'F01', name: '', color: '#8A6D3B' }], items: []
    };
  }
  function normalizeLoaded(p) {
    if (!Array.isArray(p.items)) p.items = [];
    if (!Array.isArray(p.fields)) p.fields = [];
    return p;
  }
  function orderKeys(obj, order) {
    var out = {};
    order.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k]; });
    Object.keys(obj).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = obj[k]; });
    return out;
  }
  function serialize() {
    var p = orderKeys(state.pack, PACK_KEY_ORDER);
    p.items = state.pack.items.map(function (it) { return orderKeys(it, ITEM_KEY_ORDER); });
    return JSON.stringify(p, null, 1) + '\n';
  }
  function newItem() {
    var p = state.pack;
    var f = p.fields.length ? p.fields[0].id : '';
    var it = {
      id: '', field: f, type: 'essay', points: 25, difficulty: 2, question: '', keywords: [],
      checkpoints: [{ id: 'c1', axis: 'issue', text: '' }, { id: 'c2', axis: 'law', text: '' }, { id: 'c3', axis: 'alt', text: '' }],
      outline: [], explain: { issue: '', law: '', alt: '', exec: '' }, sources: [], badge: 'self', pastExam: null, tags: []
    };
    it.id = makeId(f, 'essay');
    return it;
  }
  function idPrefix() {
    var items = state.pack.items;
    for (var i = 0; i < items.length; i++) {
      if (items[i] && typeof items[i].id === 'string' && ID_RE.test(items[i].id)) return items[i].id.split('-')[0];
    }
    var parts = String(state.pack.packId || '').split('-').filter(Boolean);
    if (parts.length > 1) return parts.map(function (x) { return x.charAt(0); }).join('').toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return 'XX';
  }
  function makeId(field, type, skip) {
    var pre = idPrefix(), st = type === 'short' ? 'S' : 'E', max = 0;
    state.pack.items.forEach(function (it) {
      if (it === skip) return;
      var m = it && typeof it.id === 'string' && ID_RE.exec(it.id);
      if (m && it.id.split('-')[1] === field && m[1] === st) max = Math.max(max, parseInt(m[2], 10));
    });
    var n = max + 1, id;
    do { id = pre + '-' + (field || 'F00') + '-' + st + '-' + String(n).padStart(3, '0'); n += 1; }
    while (state.pack.items.some(function (it) { return it !== skip && it && it.id === id; }));
    return id;
  }

  /* ---------- 검사(pack_build.py 의 validate_pack 과 같은 규칙) ---------- */
  function isBaseId(id) {
    if (id === BASE_PACK_ID) return true;
    var l = window.GSN10_PACKS;
    return Array.isArray(l) && l.some(function (p) { return p && p.packId === id; });
  }
  function validatePack(pack) {
    var out = [];
    function E(scope, idx, col, msg) { out.push({ lvl: 'err', scope: scope, idx: idx, col: col, msg: msg }); }
    function W(scope, idx, col, msg) { out.push({ lvl: 'warn', scope: scope, idx: idx, col: col, msg: msg }); }
    function PE(col, msg) { E('pack', -1, col, msg); }
    if (!isObj(pack)) { PE('format', '팩 파일이 올바른 형식이 아닙니다.'); return out; }
    if (pack.format !== 'gsn10-pack') PE('format', "'format'은 gsn10-pack 이어야 합니다.");
    if (pack.formatVersion !== 1) PE('formatVersion', "'formatVersion'은 1 이어야 합니다.");
    if (!isStr(pack.packId) || !PACKID_RE.test(pack.packId)) PE('packId', "'packId'는 영문·숫자·-·_·. 만 쓸 수 있고 비워 둘 수 없습니다.");
    else {
      if (!PACKID_STD_RE.test(pack.packId)) W('pack', -1, 'packId', "'packId'는 영문 소문자·숫자·가로줄(-)만 쓰기를 권합니다.");
      if (isBaseId(pack.packId)) W('pack', -1, 'packId', 'packId 가 앱에 들어 있는 기본 팩(' + pack.packId + ')과 같습니다. 이 이름으로 저장한 파일은 앱에서 불러올 때 거절되므로 다른 이름으로 바꿔 주세요.');
    }
    [['title', '종목 이름'], ['examInfo', '시험 안내'], ['version', '판'], ['author', '작성자'], ['license', '이용 조건']].forEach(function (p) {
      if (!isStr(pack[p[0]])) PE(p[0], "'" + p[1] + "'이(가) 비어 있습니다.");
    });
    if (!isDate(pack.lawBaseDate)) PE('lawBaseDate', "'법령 기준일'이 YYYY-MM-DD 모양이 아닙니다.");

    var fids = {};
    if (!Array.isArray(pack.fields) || !pack.fields.length) {
      PE('fields', '분야가 하나도 없습니다. 1개 이상 만들어 주세요.');
    } else {
      pack.fields.forEach(function (f, j) {
        var fl = '분야 ' + (j + 1) + '번 : ';
        if (!isObj(f)) { PE('fields', fl + '올바른 형식이 아닙니다.'); return; }
        if (!isStr(f.id)) PE('fields', fl + "'id'가 비어 있습니다.");
        else if (fids[f.id]) PE('fields', fl + "분야 id '" + f.id + "' 가 겹칩니다.");
        else fids[f.id] = true;
        if (!isStr(f.name)) PE('fields', fl + "'이름'이 비어 있습니다.");
        if (typeof f.color !== 'string' || !COLOR_RE.test(f.color)) PE('fields', fl + "'색'은 #RRGGBB 모양이어야 합니다.");
      });
    }
    var outlineIds = null, pk = null;
    if (pack.templates !== undefined && pack.templates !== null) {
      if (!isObj(pack.templates)) PE('templates', "'templates'는 {outlines, diagrams} 모양이어야 합니다.");
      else {
        outlineIds = {};
        (pack.templates.outlines || []).forEach(function (o, j) {
          if (!isObj(o) || !isStr(o.id) || !isStr(o.name) || ['essay', 'short', 'any'].indexOf(o.forType) < 0 ||
              !Array.isArray(o.lines) || !o.lines.length) {
            PE('templates', 'templates.outlines ' + (j + 1) + '번은 {id, name, forType(essay|short|any), lines} 모양이어야 합니다.');
          } else outlineIds[o.id] = true;
        });
        (pack.templates.diagrams || []).forEach(function (o, j) {
          if (!isObj(o) || !isStr(o.id) || !isStr(o.name) || !isStr(o.text)) PE('templates', 'templates.diagrams ' + (j + 1) + '번은 {id, name, text} 모양이어야 합니다.');
        });
      }
    }
    if (pack.practiceKinds !== undefined && pack.practiceKinds !== null) {
      if (!Array.isArray(pack.practiceKinds) || pack.practiceKinds.some(function (x) { return !isStr(x); })) {
        PE('practiceKinds', 'practiceKinds 는 글자 목록이어야 합니다.');
      } else pk = pack.practiceKinds;
    }
    if (pack.sampleCases !== undefined && pack.sampleCases !== null) {
      if (!Array.isArray(pack.sampleCases)) PE('sampleCases', 'sampleCases 는 목록이어야 합니다.');
      else pack.sampleCases.forEach(function (c, j) {
        if (!isObj(c) || !isStr(c.id) || !isStr(c.title) || !Array.isArray(c.lines)) PE('sampleCases', 'sampleCases ' + (j + 1) + '번은 {id, title, kind, summary, lines, fields} 모양이어야 합니다.');
      });
    }
    if (pack.examSchedule !== undefined && pack.examSchedule !== null) {
      if (!Array.isArray(pack.examSchedule)) PE('examSchedule', 'examSchedule 은 목록이어야 합니다.');
      else pack.examSchedule.forEach(function (c, j) {
        if (!isObj(c) || !isInt(c.round) || !isStr(c.label) || !isDate(c.date) || !isStr(c.source) || !isDate(c.checkedAt)) {
          PE('examSchedule', 'examSchedule ' + (j + 1) + '번은 {round(숫자), label, date(YYYY-MM-DD), source, checkedAt(YYYY-MM-DD)} 모양이어야 합니다.');
        }
      });
    }
    var items = pack.items;
    if (!Array.isArray(items) || !items.length) { PE('items', '문항이 하나도 없습니다.'); items = []; }
    var seen = {};
    items.forEach(function (it, i) {
      validateItem(it, i, fids, outlineIds, pk, E, W);
      if (isObj(it) && isStr(it.id)) {
        if (Object.prototype.hasOwnProperty.call(seen, it.id)) E('item', i, 'id', '문항 ' + (seen[it.id] + 1) + '번과 id 가 겹칩니다.');
        else seen[it.id] = i;
      }
    });
    return out;
  }

  function validateItem(it, i, fids, outlineIds, pk, Eg, Wg) {
    if (!isObj(it)) { Eg('item', i, 'id', '문항이 올바른 형식이 아닙니다.'); return; }
    var E = function (col, msg) { Eg('item', i, col, msg); };
    var W = function (col, msg) { Wg('item', i, col, msg); };
    var m = null;
    if (!isStr(it.id)) E('id', "'id'가 비어 있습니다.");
    else {
      m = ID_RE.exec(it.id);
      if (!m) E('id', "'id'는 '약칭-분야-S 또는 E-세 자리 숫자' 모양이어야 합니다(예 UP-F02-E-001).");
    }
    if (!isStr(it.field)) E('field', "'분야'가 비어 있습니다.");
    else if (!fids[it.field]) E('field', "'분야' " + it.field + ' 이(가) 팩의 분야 목록에 없습니다.');
    var typ = it.type;
    if (typ !== 'short' && typ !== 'essay') E('type', "'유형'은 short(단답) 또는 essay(논술)이어야 합니다.");
    if (m) {
      if ((typ === 'short' || typ === 'essay') && m[1] !== (typ === 'short' ? 'S' : 'E')) W('id', 'id의 S/E 표시가 유형과 다릅니다.');
      if (isStr(it.field) && it.id.split('-')[1] !== it.field) W('id', "id 가운데의 분야 표시가 '분야' 칸과 다릅니다.");
    }
    if (!isInt(it.points) || it.points <= 0) E('points', "'배점'은 1 이상의 정수여야 합니다.");
    else if ((typ === 'short' && it.points !== 10) || (typ === 'essay' && it.points !== 25)) W('points', '배점이 보통과 다릅니다(단답 10점, 논술 25점).');
    if ([1, 2, 3].indexOf(it.difficulty) < 0) E('difficulty', "'난이도'는 1, 2, 3 중 하나여야 합니다.");
    if (!isStr(it.question)) E('question', "'문제 글'이 비어 있습니다.");
    else if (it.question.replace(/\s+$/, '').slice(-1) !== '.') W('question', "문제 글이 '~하시오.'처럼 마침표로 끝나지 않습니다.");

    var kws = it.keywords;
    if (!Array.isArray(kws) || kws.some(function (k) { return !isStr(k); })) {
      E('keywords', "'핵심어'는 글자가 있는 낱말 목록이어야 합니다."); kws = [];
    } else {
      if (kws.length < 3) E('keywords', "'핵심어'가 " + kws.length + '개입니다. 3개 이상 적어 주세요.');
      else if (kws.length < 5 || kws.length > 8) W('keywords', '핵심어는 5~8개를 권합니다(지금 ' + kws.length + '개).');
      var set = {};
      kws.forEach(function (k) { set[k.trim()] = true; });
      if (Object.keys(set).length !== kws.length) E('keywords', "'핵심어'에 같은 낱말이 두 번 들어 있습니다.");
    }
    var al = it.keywordAliases;
    if (al !== undefined && al !== null) {
      if (!isObj(al)) E('keywordAliases', "'같은 뜻 표현'은 {핵심어: [표현…]} 모양이어야 합니다.");
      else Object.keys(al).forEach(function (k) {
        if (kws.indexOf(k) < 0) E('keywordAliases', "'" + k + "' 은(는) 핵심어 목록에 없습니다.");
        if (!Array.isArray(al[k]) || al[k].some(function (x) { return !isStr(x); })) E('keywordAliases', "'" + k + "' 의 같은 뜻 표현은 글자 목록이어야 합니다.");
      });
    }
    var cps = it.checkpoints;
    if (!Array.isArray(cps)) E('checkpoints', "'논점표'가 없습니다.");
    else {
      if (cps.length < 2) E('checkpoints', "'논점'이 " + cps.length + '개입니다. 2개 이상 적어 주세요.');
      else if (cps.length < 3 || cps.length > 6) W('checkpoints', '논점은 3~6개를 권합니다(지금 ' + cps.length + '개).');
      var cs = {};
      cps.forEach(function (c, j) {
        var cl = '논점 ' + (j + 1) + '번';
        if (!isObj(c)) { E('checkpoints', cl + '이 올바른 형식이 아닙니다.'); return; }
        if (!isStr(c.id)) E('checkpoints', cl + "의 'id'가 비어 있습니다.");
        else if (cs[c.id]) E('checkpoints', cl + "의 id '" + c.id + "' 가 겹칩니다.");
        else cs[c.id] = true;
        if (AXES.indexOf(c.axis) < 0) E('checkpoints', cl + "의 '축'은 issue, law, alt, exec 중 하나여야 합니다.");
        if (!isStr(c.text)) E('checkpoints', cl + "의 '논점 문장'이 비어 있습니다.");
      });
    }
    var ol = it.outline;
    if (!Array.isArray(ol) || ol.some(function (x) { return !isStr(x); })) E('outline', "'예시 목차'는 글자가 있는 줄의 목록이어야 합니다.");
    else if (ol.length < 3) E('outline', "'예시 목차'가 " + ol.length + '줄입니다. 3줄 이상 적어 주세요.');
    else if (typ === 'essay' && ol.length < 4) W('outline', '논술의 예시 목차는 4줄 이상을 권합니다.');
    var oa = it.outlineAlt;
    if (oa !== undefined && oa !== null) {
      if (!isObj(oa) || !isStr(oa.label) || !Array.isArray(oa.lines) || !oa.lines.length || oa.lines.some(function (x) { return !isStr(x); })) {
        E('outlineAlt', "'다른 접근'은 {label, lines(1줄 이상)} 모양이어야 합니다.");
      }
    }
    var ex = it.explain;
    if (!isObj(ex)) E('explain', "'4축 해설'이 없습니다.");
    else AXES.forEach(function (a) { if (!isStr(ex[a])) E('explain', "'" + AXIS_NAMES[a] + "' 해설이 비어 있습니다."); });
    if (it.practiceNote !== undefined && it.practiceNote !== null && typeof it.practiceNote !== 'string') E('practiceNote', "'실무 의견'은 글이어야 합니다.");

    var srcs = it.sources, nlaw = 0;
    if (!Array.isArray(srcs)) { E('sources', "'출처'는 목록이어야 합니다(없으면 빈 목록)."); srcs = []; }
    srcs.forEach(function (s, j) {
      var sl = '출처 ' + (j + 1) + '번';
      if (!isObj(s)) { E('sources', sl + '이 올바른 형식이 아닙니다.'); return; }
      ['title', 'article', 'quote', 'url', 'publisher', 'baseDate', 'kind'].forEach(function (k) {
        if (s[k] !== undefined && s[k] !== null && typeof s[k] !== 'string') E('sources', sl + "의 '" + k + "' 칸은 글이어야 합니다.");
      });
      if (s.year !== undefined && s.year !== null && typeof s.year !== 'number' && typeof s.year !== 'string') E('sources', sl + "의 '연도' 칸은 숫자여야 합니다.");
      if (typeof s.url === 'string' && s.url.trim() && !/^https?:\/\//i.test(s.url.trim())) {
        W('sources', sl + "의 '주소'가 http:// 또는 https:// 로 시작하지 않아 앱에서 링크로 열리지 않습니다.");
      }
      if (s.kind === 'law') {
        nlaw += 1;
        if (!isStr(s.title)) E('sources', sl + "(법령)의 '법령명'이 비어 있습니다.");
        if (!isStr(s.article)) E('sources', sl + "(법령)의 '조문'이 비어 있습니다.");
        if (!isStr(s.quote)) E('sources', sl + "(법령)의 '인용문'이 비어 있습니다.");
        else {
          var n = s.quote.replace(/\s/g, '').length;
          if (n < 10 || n > 120) W('sources', sl + '의 인용문 길이가 ' + n + '자입니다(20~80자를 권합니다).');
        }
        if (!isDate(s.baseDate)) E('sources', sl + "(법령)의 '기준일'이 YYYY-MM-DD 모양이 아닙니다.");
      } else if (s.kind === 'policy') {
        if (!isStr(s.title)) E('sources', sl + "(정책자료)의 '이름'이 비어 있습니다.");
        if (!isStr(s.publisher)) E('sources', sl + "(정책자료)의 '발행처'가 비어 있습니다.");
        if (!isInt(s.year)) E('sources', sl + "(정책자료)의 '연도'는 숫자여야 합니다.");
      } else E('sources', sl + '의 종류는 law(법령) 또는 policy(정책자료)여야 합니다.');
    });
    var b = it.badge;
    if (BADGES.indexOf(b) < 0) E('badge', "'배지'는 verified, self, check 중 하나여야 합니다.");
    else if (b === 'self' && nlaw) W('badge', '법령 출처가 있는데 배지가 self입니다(law_check.py 가 다시 판정합니다).');
    else if (b === 'verified' && !nlaw) W('badge', '법령 출처가 없는데 배지가 verified입니다(law_check.py 가 다시 판정합니다).');
    var pe = it.pastExam;
    if (pe !== undefined && pe !== null) {
      if (!isObj(pe) || !isInt(pe.round) || !isInt(pe.session) || !isInt(pe.no)) E('pastExam', "'기출 정보'는 비우거나 회차·교시·번호를 모두 숫자로 적어야 합니다.");
    }
    if (it.tags !== undefined && it.tags !== null && (!Array.isArray(it.tags) || it.tags.some(function (x) { return !isStr(x); }))) E('tags', "'태그'는 글자 목록이어야 합니다.");

    var ot = it.outlineType;
    if (ot !== undefined && ot !== null) {
      if (!isStr(ot)) E('outlineType', "'outlineType'은 틀 id(글자)여야 합니다.");
      else if (outlineIds && !outlineIds[ot]) W('outlineType', "'outlineType' " + ot + ' 이(가) 팩의 목차 틀에 없습니다(기본 팩의 틀을 쓰는 경우는 무시해도 됩니다).');
    }
    var pl = it.practiceLink;
    if (pl !== undefined && pl !== null) {
      if (!Array.isArray(pl) || pl.some(function (x) { return !isStr(x); })) E('practiceLink', "'practiceLink'는 실무 종류 글자 목록이어야 합니다.");
      else if (pk) pl.forEach(function (x) { if (pk.indexOf(x) < 0) W('practiceLink', "실무 종류 '" + x + "' 이(가) 팩의 practiceKinds 에 없습니다."); });
    }
    var lw = it.laws;
    if (lw !== undefined && lw !== null) {
      if (!Array.isArray(lw)) E('laws', "'laws'는 목록이어야 합니다.");
      else if (lw.some(function (x) { return !isObj(x) || !isStr(x.name) || !isDate(x.effective); })) E('laws', "'laws' 항목은 {name, effective(YYYY-MM-DD)} 모양이어야 합니다.");
    }
    if (it.lastChecked !== undefined && it.lastChecked !== null && !isDate(it.lastChecked)) E('lastChecked', "'lastChecked'는 YYYY-MM-DD 모양이어야 합니다.");
  }

  /* ---------- 저장·임시 저장 ---------- */
  var autoTimer = null, checkTimer = null;
  function touch() {
    state.dirty = true;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(saveDraft, 400);
    if (state.checked) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(function () { runCheck(false); }, 300);
    }
  }
  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ pack: state.pack, sel: state.sel, savedAt: Date.now() }));
      var d = new Date();
      $('draftInfo') && ($('draftInfo').textContent = '임시 저장됨 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
    } catch (e) {
      setStatus('이 브라우저에서는 임시 저장을 할 수 없습니다. 작업이 끝나면 꼭 「팩 파일 저장」을 눌러 주세요.', 'bad');
    }
  }
  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (d && isObj(d.pack)) return d;
    } catch (e) { /* 무시 */ }
    return null;
  }
  window.addEventListener('beforeunload', function (e) {
    if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  function stamp() {
    var d = new Date();
    return String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }
  function download(name, text) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function savePack() {
    var res = runCheck(false);
    var go = function () {
      var name = (state.pack.packId || 'pack') + '_' + stamp() + '.json';
      download(name, serialize());
      state.dirty = false;
      saveDraft();
      setStatus('「' + name + '」로 저장했습니다. 앱의 설정 화면 「문항 파일 불러오기」에서 이 파일을 열 수 있습니다.', 'ok');
    };
    if (!res.errors && state.pack && isBaseId(state.pack.packId)) {
      ask("팩 이름 코드(packId) '" + state.pack.packId + "' 는 앱에 들어 있는 기본 팩과 같습니다.\n이 이름의 파일은 앱의 「문항 파일 불러오기」에서 거절됩니다. 그래도 저장할까요?", '그래도 저장').then(function (ok) { if (ok) go(); });
    } else if (res.errors) {
      ask('검사에서 오류가 ' + res.errors + '건 나왔습니다. 그래도 파일로 저장할까요?\n(오류가 있는 파일은 앱에서 불러올 때 거절될 수 있습니다.)', '그래도 저장').then(function (ok) { if (ok) go(); });
    } else go();
  }

  /* ---------- 검사 결과 표시 ---------- */
  function issueLabel(is) {
    if (is.scope === 'pack') return '팩 정보 [' + is.col + ']';
    var it = state.pack.items[is.idx];
    return '문항 ' + (is.idx + 1) + '번' + (it && isStr(it.id) ? '(' + it.id + ')' : '') + ' [' + is.col + ']';
  }
  function runCheck(show) {
    state.checked = true;
    state.issues = validatePack(state.pack);
    var errors = state.issues.filter(function (x) { return x.lvl === 'err'; }).length;
    var warns = state.issues.length - errors;
    renderSummary(errors, warns);
    showIssues();
    renderList();
    if (show) { var s = $('summary'); s.scrollIntoView && s.scrollIntoView({ block: 'nearest' }); }
    return { errors: errors, warns: warns };
  }
  function renderSummary(errors, warns) {
    var box = $('summary');
    box.hidden = false;
    box.className = errors ? 'bad' : 'ok';
    box.textContent = '';
    var n = state.pack.items.length;
    box.appendChild(h('strong', null, errors ? ('검사 결과 : 오류 ' + errors + '건, 경고 ' + warns + '건 (문항 ' + n + '개)')
      : ('검사 결과 : 오류가 없습니다. 경고 ' + warns + '건 (문항 ' + n + '개). 저장할 수 있습니다.')));
    if (state.issues.length) {
      var ul = h('ul');
      state.issues.slice(0, 80).forEach(function (is) {
        ul.appendChild(h('li', null, h('button', {
          type: 'button', class: 'link',
          onclick: function () { jumpTo(is); }
        }, (is.lvl === 'err' ? '오류 ' : '경고 ') + issueLabel(is) + ' : ' + is.msg)));
      });
      if (state.issues.length > 80) ul.appendChild(h('li', { class: 'hint' }, '나머지 ' + (state.issues.length - 80) + '건은 각 문항 화면에서 확인해 주세요.'));
      box.appendChild(ul);
    }
  }
  function jumpTo(is) {
    var target;
    if (is.scope === 'pack') {
      $('packPanel').open = true;
      target = document.querySelector('[data-pcol="' + is.col + '"]');
    } else {
      if (state.sel !== is.idx) selectItem(is.idx);
      target = document.querySelector('#formArea [data-col="' + is.col + '"]');
    }
    if (target) {
      var box = target.closest('.f') || target;
      box.scrollIntoView({ block: 'center' });
      var inp = box.querySelector('input,select,textarea');
      if (inp) inp.focus();
    }
  }
  function showIssues() {
    var i, nodes = document.querySelectorAll('[data-col],[data-pcol]');
    for (i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.classList.contains('err') || n.classList.contains('warn')) n.textContent = '';
      var f = n.closest('.f');
      if (f) f.classList.remove('has-err');
    }
    state.issues.forEach(function (is) {
      var sel;
      if (is.scope === 'pack') sel = '[data-pcol="' + is.col + '"]';
      else if (is.idx === state.sel) sel = '#formArea [data-col="' + is.col + '"]';
      else return;
      var nodeList = document.querySelectorAll(sel);
      for (var k = 0; k < nodeList.length; k++) {
        var holder = nodeList[k];
        var want = is.lvl === 'err' ? 'err' : 'warn';
        if (!holder.classList.contains(want)) continue;
        holder.appendChild(h('div', null, is.msg));
        if (is.lvl === 'err') { var ff = holder.closest('.f'); if (ff) ff.classList.add('has-err'); }
      }
    });
  }
  /* 칸 아래에 오류·경고 자리를 만든다 */
  function slots(col, pack) {
    var a = pack ? 'data-pcol' : 'data-col', e = { class: 'err' }, w = { class: 'warn' };
    e[a] = col; w[a] = col;
    return [h('div', e), h('div', w)];
  }

  /* ---------- 팩 정보 화면 ---------- */
  function textField(label, obj, key, opts) {
    opts = opts || {};
    var id = uid('t');
    var inp = h(opts.area ? 'textarea' : 'input', {
      id: id, type: opts.area ? null : (opts.type || 'text'), rows: opts.rows, value: obj[key] === undefined || obj[key] === null ? '' : obj[key],
      placeholder: opts.placeholder, autocomplete: 'off', spellcheck: opts.area ? 'false' : null,
      oninput: function () { obj[key] = inp.value; if (opts.after) opts.after(); touch(); }
    });
    var holder = [h('label', { for: id }, label), inp, opts.hint ? h('div', { class: 'hint' }, opts.hint) : null];
    holder = holder.concat(slots(opts.col || key, opts.pack));
    return h('div', { class: 'f' }, holder);
  }
  function renderPackForm() {
    var p = state.pack, box = $('packForm');
    box.textContent = '';
    var P = function (label, key, o) { o = o || {}; o.pack = true; box.appendChild(textField(label, p, key, o)); };
    P('종목 이름', 'title', { placeholder: '예 : 도시계획기술사', after: renderList });
    P('팩 약칭(packId)', 'packId', { hint: '영문 소문자·숫자·가로줄(-)만. 예 : urban-planning', placeholder: 'urban-planning', after: function () { } });
    P('시험 안내', 'examInfo', { placeholder: '예 : 1교시 단답형(10점), 2~4교시 논술형(25점)' });
    P('판', 'version', { placeholder: '2026.12.23' });
    P('법령 기준일', 'lawBaseDate', { type: 'date', hint: '이 팩의 법령 내용이 맞춰진 날짜입니다.' });
    P('작성자', 'author', {});
    P('이용 조건', 'license', {});
    renderFieldRows();
    renderAdv();
  }
  function renderFieldRows() {
    var p = state.pack, box = $('fieldRows');
    box.textContent = '';
    p.fields.forEach(function (f, j) {
      if (!isObj(f)) return;
      var idI = h('input', { type: 'text', value: f.id || '', 'aria-label': '분야 ' + (j + 1) + ' id', placeholder: 'F01', autocomplete: 'off' });
      var oldId = f.id;
      idI.addEventListener('input', function () { f.id = idI.value.trim(); touch(); });
      idI.addEventListener('change', function () {
        // 분야 id 를 바꾸면 그 분야를 쓰던 문항도 함께 바꾼다
        if (oldId && f.id && oldId !== f.id) p.items.forEach(function (it) { if (it && it.field === oldId) it.field = f.id; });
        oldId = f.id;
        renderList();
        if (state.sel >= 0) renderForm();
        touch();
      });
      var nameI = h('input', { type: 'text', value: f.name || '', 'aria-label': '분야 ' + (j + 1) + ' 이름', placeholder: '분야 이름', autocomplete: 'off' });
      nameI.addEventListener('input', function () { f.name = nameI.value; touch(); });
      nameI.addEventListener('change', function () { renderList(); if (state.sel >= 0) renderForm(); });
      var colI = h('input', { type: 'color', value: COLOR_RE.test(f.color || '') ? f.color : '#7B8794', 'aria-label': '분야 ' + (j + 1) + ' 색' });
      colI.addEventListener('input', function () { f.color = colI.value.toUpperCase(); renderList(); touch(); });
      var del = h('button', { type: 'button', class: 'danger', 'aria-label': '분야 ' + (j + 1) + ' 지우기' }, '지우기');
      del.addEventListener('click', function () {
        var used = p.items.filter(function (it) { return it && it.field === f.id; }).length;
        if (used) { setStatus('이 분야를 쓰는 문항이 ' + used + '개 있어 지울 수 없습니다. 먼저 문항의 분야를 바꿔 주세요.', 'bad'); return; }
        p.fields.splice(j, 1);
        renderFieldRows(); renderList(); if (state.sel >= 0) renderForm(); touch();
      });
      box.appendChild(h('div', { class: 'fieldrow' }, idI, h('div', { class: 'fname' }, nameI), colI, del));
    });
  }
  $('btnAddField').addEventListener('click', function () {
    var p = state.pack, n = p.fields.length + 1, id;
    do { id = 'F' + String(n).padStart(2, '0'); n += 1; } while (p.fields.some(function (f) { return f && f.id === id; }));
    p.fields.push({ id: id, name: '', color: '#7B8794' });
    renderFieldRows(); touch();
    var rows = $('fieldRows').querySelectorAll('.fname input');
    if (rows.length) rows[rows.length - 1].focus();
  });

  function renderAdv() {
    var box = $('advForm'), p = state.pack;
    box.textContent = '';
    ADV_KEYS.forEach(function (kv) {
      var key = kv[0], id = uid('adv');
      var ta = h('textarea', { id: id, rows: 6, spellcheck: 'false', class: 'mono', style: 'font-family:ui-monospace,Consolas,monospace;font-size:15px;line-height:1.5',
        value: p[key] === undefined ? '' : JSON.stringify(p[key], null, 1) });
      var msg = h('div', { class: 'err', 'data-pcol': key });
      var okMsg = h('div', { class: 'hint' }, '');
      ta.addEventListener('input', function () {
        var t = ta.value.trim();
        msg.textContent = '';
        if (t === '') { delete p[key]; okMsg.textContent = '비어 있어 이 항목은 팩에서 빠집니다.'; touch(); return; }
        try { p[key] = JSON.parse(t); okMsg.textContent = '적용했습니다.'; touch(); }
        catch (e) { okMsg.textContent = ''; msg.appendChild(h('div', null, 'JSON 모양이 올바르지 않아 아직 적용되지 않았습니다 : ' + e.message)); }
      });
      box.appendChild(h('div', { class: 'f' }, h('label', { for: id }, kv[1]), ta, okMsg, msg, h('div', { class: 'warn', 'data-pcol': key })));
    });
  }

  /* ---------- 문항 목록 ---------- */
  function fieldInfo(id) {
    var f = state.pack.fields.filter(function (x) { return x && x.id === id; })[0];
    return f || null;
  }
  function renderList() {
    var ul = $('itemlist'), p = state.pack, q = state.filter.trim();
    ul.textContent = '';
    var shown = 0;
    p.items.forEach(function (it, i) {
      if (!isObj(it)) return;
      var text = (it.id || '') + ' ' + (it.question || '') + ' ' + (it.tags || []).join(' ');
      if (q && text.indexOf(q) < 0) return;
      shown += 1;
      var f = fieldInfo(it.field);
      var ne = 0, nw = 0;
      if (state.checked) state.issues.forEach(function (is) { if (is.scope === 'item' && is.idx === i) { if (is.lvl === 'err') ne += 1; else nw += 1; } });
      var dot = h('span', { class: 'dot', 'aria-hidden': 'true' });
      if (f && COLOR_RE.test(f.color || '')) dot.style.background = f.color;
      var q60 = (it.question || '(문제 글을 아직 안 썼어요)');
      if (q60.length > 38) q60 = q60.slice(0, 38) + '…';
      var typeName = it.type === 'short' ? '단답' : it.type === 'essay' ? '논술' : '유형 미정';
      var btn = h('button', { type: 'button', 'aria-current': i === state.sel ? 'true' : null, onclick: function () { selectItem(i); } },
        dot,
        h('span', { class: 't' }, h('b', null, (it.id || '(id 없음)') + ' ' + typeName), q60),
        ne ? h('span', { class: 'n' }, '오류 ' + ne) : (nw ? h('span', { class: 'n w' }, '경고 ' + nw) : null));
      ul.appendChild(h('li', null, btn));
    });
    $('listCount').textContent = p.items.length ? ('문항 ' + p.items.length + '개' + (q ? ', 찾은 것 ' + shown + '개' : '')) : '';
    if (!p.items.length) ul.appendChild(h('li', { class: 'empty' }, '문항이 아직 없어요. 「새 문항」을 눌러 첫 문항을 써 보세요.'));
  }
  function selectItem(i) {
    state.sel = i;
    renderList();
    renderForm();
    var fa = $('formArea');
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) fa.scrollIntoView({ block: 'start' });
  }
  $('listFilter').addEventListener('input', function (e) { state.filter = e.target.value; renderList(); });
  $('btnAddItem').addEventListener('click', function () {
    if (!state.pack.fields.length) { setStatus('먼저 분야를 하나 이상 만들어 주세요.', 'bad'); $('packPanel').open = true; return; }
    state.pack.items.push(newItem());
    touch();
    selectItem(state.pack.items.length - 1);
    var q = document.querySelector('#formArea textarea');
    if (q) q.focus();
  });
  $('btnCheck').addEventListener('click', function () { runCheck(true); });
  $('btnSave').addEventListener('click', savePack);

  /* ---------- 문항 양식 ---------- */
  function curItem() { return state.pack.items[state.sel]; }
  function section(title, hint) { return [h('h3', null, title), hint ? h('div', { class: 'hint' }, hint) : null]; }
  function optionList(sel, pairs, blank) {
    var out = [];
    if (blank) out.push(h('option', { value: '', selected: !sel }, blank));
    pairs.forEach(function (pr) { out.push(h('option', { value: pr[0], selected: pr[0] === sel }, pr[1])); });
    return out;
  }
  function lineSheet(value, onchange, rows, placeholder) {
    var ta = h('textarea', { class: 'sheet', rows: rows || 8, spellcheck: 'false', placeholder: placeholder, value: value });
    ta.addEventListener('input', function () { onchange(ta.value); });
    return ta;
  }
  function textToLines(s) {
    return s.split('\n').map(function (x) { return x.replace(/\s+$/, ''); }).filter(function (x) { return x.trim() !== ''; });
  }
  function dropEmpty(obj, key, isEmpty) { if (isEmpty) delete obj[key]; }

  function renderForm() {
    var area = $('formArea');
    area.textContent = '';
    var it = curItem();
    if (!it) {
      area.appendChild(h('div', { class: 'panel empty' }, '왼쪽(휴대폰은 위) 목록에서 문항을 고르거나 「새 문항」을 눌러 주세요.'));
      return;
    }
    var p = state.pack;
    var rd = function () { renderList(); touch(); };
    var panel = h('div', { class: 'panel' });
    panel.appendChild(h('h2', null, '문항 ' + (state.sel + 1) + '번'));

    /* 기본 */
    var auto = { f: it.field, t: it.type };   // 마지막으로 자동 규칙에 쓴 분야·유형
    var idAuto = function () { // id 가 자동 규칙대로 만들어진 것인지(손으로 고쳤으면 건드리지 않음)
      var m = ID_RE.exec(it.id || '');
      return !it.id || !!(m && it.id.split('-')[1] === auto.f && m[1] === (auto.t === 'short' ? 'S' : 'E'));
    };
    var idInp, ptInp, fldSel, typSel;
    var fid = uid('f');
    fldSel = h('select', { id: fid }, optionList(it.field, p.fields.filter(isObj).map(function (f) { return [f.id, (f.name || '(이름 없음)') + ' ' + f.id]; }), '(분야를 고르세요)'));
    var tid = uid('f');
    typSel = h('select', { id: tid }, optionList(it.type, [['essay', '논술(25점)'], ['short', '단답(10점)']], '(유형을 고르세요)'));
    var did = uid('f');
    var difSel = h('select', { id: did }, optionList(String(it.difficulty), [['1', '1 쉬움'], ['2', '2 보통'], ['3', '3 어려움']]));
    var pid = uid('f');
    ptInp = h('input', { id: pid, type: 'number', min: 1, step: 1, value: it.points === undefined ? '' : it.points });
    var iid = uid('f');
    idInp = h('input', { id: iid, type: 'text', value: it.id || '', autocomplete: 'off', placeholder: 'UP-F02-E-001' });
    var regen = function () {
      if (!isStr(it.field) || (it.type !== 'short' && it.type !== 'essay')) return;
      it.id = makeId(it.field, it.type, it); idInp.value = it.id;
    };
    var onFT = function (kind) {
      var wasAuto = idAuto();
      if (kind === 'field') it.field = fldSel.value;
      else {
        var oldDef = it.type === 'short' ? 10 : 25;
        it.type = typSel.value;
        if (it.points === oldDef || it.points === undefined) { it.points = it.type === 'short' ? 10 : 25; ptInp.value = it.points; }
      }
      if (wasAuto) regen();
      auto.f = it.field; auto.t = it.type;
      rd();
    };
    fldSel.addEventListener('change', function () { onFT('field'); });
    typSel.addEventListener('change', function () { onFT('type'); });
    difSel.addEventListener('change', function () { it.difficulty = parseInt(difSel.value, 10); touch(); });
    ptInp.addEventListener('input', function () { it.points = ptInp.value === '' ? null : Number(ptInp.value); touch(); });
    idInp.addEventListener('input', function () { it.id = idInp.value.trim(); auto.f = null; renderList(); touch(); });
    panel.appendChild(h('div', { class: 'grid2' },
      h('div', { class: 'f' }, h('label', { for: fid }, '분야'), fldSel, slots('field')),
      h('div', { class: 'f' }, h('label', { for: tid }, '유형'), typSel, slots('type')),
      h('div', { class: 'f' }, h('label', { for: did }, '난이도'), difSel, slots('difficulty')),
      h('div', { class: 'f' }, h('label', { for: pid }, '배점'), ptInp, slots('points'))));
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: iid }, 'id'),
      h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:200px' }, idInp),
        h('button', { type: 'button', onclick: function () { regen(); rd(); } }, 'id 다시 만들기')),
      h('div', { class: 'hint' }, '모양 : 약칭-분야-S(단답) 또는 E(논술)-세 자리 숫자. 팩 안에서 겹치면 안 됩니다.'), slots('id')));

    /* 문제 글 */
    panel.appendChild(textFieldEl('문제 글', it, 'question', { area: true, rows: 4, col: 'question', hint: "출제 문체로 '~하시오.'처럼 끝내 주세요.", after: renderList }));

    /* 핵심어 */
    panel.appendChild(h('h3', null, '핵심어'));
    var kid = uid('f');
    var kwInp = h('input', { id: kid, type: 'text', autocomplete: 'off', value: (it.keywords || []).join(', '), placeholder: '지구단위계획, 용도지역, 기반시설' });
    kwInp.addEventListener('input', function () { it.keywords = splitList(kwInp.value); touch(); });
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: kid }, '핵심어(쉼표로 나눔)'),
      kwInp, h('div', { class: 'hint' }, '5~8개, 짧은 명사구로 적어 주세요. 앱이 내 답안에 들어 있는지 자동으로 맞춰 봅니다.'), slots('keywords')));
    var aid = uid('f');
    var aliasTxt = '';
    if (isObj(it.keywordAliases)) aliasTxt = Object.keys(it.keywordAliases).map(function (k) { return k + ' : ' + (Array.isArray(it.keywordAliases[k]) ? it.keywordAliases[k].join(', ') : ''); }).join('\n');
    var alInp = h('textarea', { id: aid, rows: 3, spellcheck: 'false', value: aliasTxt, placeholder: '지구단위계획 : 지구단위계획구역, 지구단위' });
    alInp.addEventListener('input', function () {
      var o = {};
      alInp.value.split('\n').forEach(function (ln) {
        var ix = ln.search(/[:\uFF1A]/);
        if (ix < 0) return;
        var k = ln.slice(0, ix).trim(), v = splitList(ln.slice(ix + 1));
        if (k) o[k] = v;
      });
      if (Object.keys(o).length) it.keywordAliases = o; else delete it.keywordAliases;
      touch();
    });
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: aid }, '같은 뜻 표현(선택)'), alInp,
      h('div', { class: 'hint' }, "한 줄에 하나씩 '핵심어 : 같은 뜻 표현1, 표현2' 모양으로 적습니다."), slots('keywordAliases')));

    /* 논점표 */
    panel.appendChild(h('h3', null, '논점표'));
    panel.appendChild(h('div', { class: 'hint' }, '답안에 들어가야 할 논점 3~6개를 한 문장씩 적습니다. 축 : 쟁점·법령 제도·대안 논리·실행과 한계.'));
    var cpBox = h('div');
    panel.appendChild(cpBox);
    var renderCps = function () {
      cpBox.textContent = '';
      it.checkpoints = Array.isArray(it.checkpoints) ? it.checkpoints : [];
      it.checkpoints.forEach(function (c, j) {
        if (!isObj(c)) return;
        var sel = h('select', { 'aria-label': '논점 ' + (j + 1) + ' 축' }, optionList(c.axis, AXES.map(function (a) { return [a, AXIS_NAMES[a]]; }), '(축)'));
        sel.addEventListener('change', function () { c.axis = sel.value; touch(); });
        var tx = h('input', { type: 'text', value: c.text || '', 'aria-label': '논점 ' + (j + 1) + ' 문장', autocomplete: 'off', placeholder: '논점 한 문장' });
        tx.addEventListener('input', function () { c.text = tx.value; touch(); });
        var del = h('button', { type: 'button', class: 'danger', 'aria-label': '논점 ' + (j + 1) + ' 지우기', onclick: function () { it.checkpoints.splice(j, 1); renderCps(); touch(); } }, '지우기');
        cpBox.appendChild(h('div', { class: 'cprow' }, sel, tx, del));
      });
    };
    renderCps();
    panel.appendChild(h('button', {
      type: 'button', onclick: function () {
        var n = 1, id;
        do { id = 'c' + n; n += 1; } while (it.checkpoints.some(function (c) { return c && c.id === id; }));
        it.checkpoints.push({ id: id, axis: 'issue', text: '' });
        renderCps(); touch();
        var inps = cpBox.querySelectorAll('input'); if (inps.length) inps[inps.length - 1].focus();
      }
    }, '논점 줄 추가'));
    panel.appendChild(h('div', { class: 'f', 'data-holder': '1' }, slots('checkpoints')));

    /* 예시 목차 */
    panel.appendChild(h('h3', null, '예시 목차(예시 틀)'));
    var oid = uid('f');
    var olInp = lineSheet((it.outline || []).join('\n'), function (v) { it.outline = textToLines(v); touch(); }, 8,
      '1. 개요\n2. 현황 및 문제점\n3. 개선방안\n4. 결론(실무 의견)');
    olInp.id = oid;
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: oid }, '줄마다 한 줄씩(소제목은 앞에 공백 두 칸)'), olInp,
      h('div', { class: 'hint' }, '단답은 3~4줄, 논술은 4~6줄 + 필요하면 소제목을 적습니다. 하나의 예시 목차입니다.'), slots('outline')));
    var oa = isObj(it.outlineAlt) ? it.outlineAlt : null;
    var laid = uid('f'), laid2 = uid('f');
    var laInp = h('input', { id: laid, type: 'text', autocomplete: 'off', value: oa ? (oa.label || '') : '', placeholder: '예 : 다른 접근' });
    var lnInp = h('textarea', { id: laid2, rows: 4, spellcheck: 'false', value: oa && Array.isArray(oa.lines) ? oa.lines.join('\n') : '' });
    var syncAlt = function () {
      var lines = textToLines(lnInp.value), label = laInp.value;
      if (!label.trim() && !lines.length) delete it.outlineAlt; else it.outlineAlt = { label: label, lines: lines };
      touch();
    };
    laInp.addEventListener('input', syncAlt); lnInp.addEventListener('input', syncAlt);
    panel.appendChild(h('details', { class: 'sub', open: !!oa },
      h('summary', null, '다른 접근(선택)'),
      h('div', { class: 'f' }, h('label', { for: laid }, '이름'), laInp),
      h('div', { class: 'f' }, h('label', { for: laid2 }, '줄마다 한 줄씩'), lnInp, slots('outlineAlt'))));

    /* 4축 해설 */
    panel.appendChild(h('h3', null, '4축 해설'));
    panel.appendChild(h('div', { class: 'hint' }, '각 축 2~4문장(단답은 짧게). 남의 교재·학원 자료 문장은 옮기지 말고 직접 쓰세요.'));
    it.explain = isObj(it.explain) ? it.explain : {};
    AXES.forEach(function (a) {
      var id = uid('f');
      var ta = h('textarea', { id: id, rows: 4, value: it.explain[a] || '' });
      ta.addEventListener('input', function () { it.explain[a] = ta.value; touch(); });
      panel.appendChild(h('div', { class: 'f' }, h('label', { for: id }, AXIS_NAMES[a] + ' (' + a + ')'), ta));
    });
    panel.appendChild(h('div', { class: 'f' }, slots('explain')));
    var pnid = uid('f');
    var pn = h('input', { id: pnid, type: 'text', autocomplete: 'off', value: it.practiceNote || '', placeholder: '실무 의견 한 줄 예시(선택)' });
    pn.addEventListener('input', function () { if (pn.value.trim()) it.practiceNote = pn.value; else delete it.practiceNote; touch(); });
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: pnid }, '실무 의견 한 줄(선택)'), pn, slots('practiceNote')));

    /* 출처 */
    panel.appendChild(h('h3', null, '출처'));
    panel.appendChild(h('div', { class: 'hint' }, '법령은 조문과 원문 그대로의 인용문(20~80자)을 적습니다. 정책자료는 이름·발행처·연도를 적습니다.'));
    var srBox = h('div');
    panel.appendChild(srBox);
    var renderSrcs = function () {
      srBox.textContent = '';
      it.sources = Array.isArray(it.sources) ? it.sources : [];
      it.sources.forEach(function (s, j) { if (isObj(s)) srBox.appendChild(sourceRow(it, s, j, renderSrcs)); });
    };
    renderSrcs();
    panel.appendChild(h('div', { class: 'toolbar' },
      h('button', { type: 'button', onclick: function () { it.sources.push({ kind: 'law', title: '', article: '', quote: '', baseDate: p.lawBaseDate || today() }); renderSrcs(); touch(); } }, '법령 출처 추가'),
      h('button', { type: 'button', onclick: function () { it.sources.push({ kind: 'policy', title: '', publisher: '', year: new Date().getFullYear() }); renderSrcs(); touch(); } }, '정책자료 출처 추가')));
    panel.appendChild(h('div', { class: 'f' }, slots('sources')));

    /* 배지·기출·태그 */
    panel.appendChild(h('h3', null, '배지·기출·태그'));
    var bid = uid('f');
    var bSel = h('select', { id: bid }, optionList(it.badge, BADGES.map(function (b) { return [b, BADGE_NAMES[b]]; }), '(배지를 고르세요)'));
    bSel.addEventListener('change', function () { it.badge = bSel.value; touch(); });
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: bid }, '출처 배지'), bSel,
      h('div', { class: 'hint' }, '법령 출처가 없으면 self, 있으면 check 로 두세요. 도구/law_check.py 가 원문과 대조해 다시 판정합니다.'), slots('badge')));
    var pe = isObj(it.pastExam) ? it.pastExam : {};
    var peIn = ['round', 'session', 'no'].map(function (k, n) {
      var id = uid('f');
      var inp = h('input', { id: id, type: 'number', min: 1, step: 1, value: pe[k] === undefined || pe[k] === null ? '' : pe[k] });
      inp.addEventListener('input', function () {
        var vals = peIn.map(function (x) { return x.inp.value === '' ? null : Number(x.inp.value); });
        if (vals.every(function (v) { return v === null; })) it.pastExam = null;
        else it.pastExam = { round: vals[0], session: vals[1], no: vals[2] };
        touch();
      });
      return { id: id, inp: inp, label: ['회차', '교시', '번호'][n] };
    });
    panel.appendChild(h('div', { class: 'f' }, h('div', { class: 'lab' }, '공개 기출(선택)'),
      h('div', { class: 'hint' }, '공개된 기출에서 회차·교시·번호를 직접 확인한 경우만 세 칸을 모두 적습니다. 문제 글은 자체 작성이어야 합니다.'),
      h('div', { class: 'grid2' }, peIn.map(function (x) { return h('div', null, h('label', { for: x.id, class: 'hint' }, x.label), x.inp); })),
      slots('pastExam')));
    var tgid = uid('f');
    var tg = h('input', { id: tgid, type: 'text', autocomplete: 'off', value: (it.tags || []).join(', '), placeholder: '지구단위계획, 용도지역' });
    tg.addEventListener('input', function () { it.tags = splitList(tg.value); touch(); });
    panel.appendChild(h('div', { class: 'f' }, h('label', { for: tgid }, '태그(쉼표로 나눔)'), tg, slots('tags')));

    /* 선택 칸 : 12.2~12.4 */
    var adv = h('details', { class: 'sub', open: !!(it.outlineType || it.practiceLink || it.laws || it.lastChecked) });
    adv.appendChild(h('summary', null, '선택 칸 : 틀·실무 종류·법령 최신성'));
    var otid = uid('f');
    var oids = [];
    if (isObj(p.templates) && Array.isArray(p.templates.outlines)) p.templates.outlines.forEach(function (o) { if (isObj(o) && o.id) oids.push([o.id, (o.name || o.id) + ' (' + o.id + ')']); });
    if (it.outlineType && !oids.some(function (x) { return x[0] === it.outlineType; })) oids.push([it.outlineType, it.outlineType]);
    var otSel = h('select', { id: otid }, optionList(it.outlineType || '', oids, '(없음 : 앱이 알아서 고름)'));
    otSel.addEventListener('change', function () { if (otSel.value) it.outlineType = otSel.value; else delete it.outlineType; touch(); });
    adv.appendChild(h('div', { class: 'f' }, h('label', { for: otid }, '어울리는 목차 틀(outlineType)'), otSel,
      h('div', { class: 'hint' }, '목록은 위 「고급 : JSON」의 templates.outlines 에서 가져옵니다.'), slots('outlineType')));
    var kinds = Array.isArray(p.practiceKinds) ? p.practiceKinds.filter(isStr) : [];
    var cur = Array.isArray(it.practiceLink) ? it.practiceLink : [];
    cur.forEach(function (k) { if (kinds.indexOf(k) < 0) kinds.push(k); });
    var plBox = h('div');
    kinds.forEach(function (k) {
      var cb = h('input', { type: 'checkbox', checked: cur.indexOf(k) >= 0 });
      cb.addEventListener('change', function () {
        var list = Array.isArray(it.practiceLink) ? it.practiceLink.slice() : [];
        var ix = list.indexOf(k);
        if (cb.checked && ix < 0) list.push(k);
        if (!cb.checked && ix >= 0) list.splice(ix, 1);
        if (list.length) it.practiceLink = list; else delete it.practiceLink;
        touch();
      });
      plBox.appendChild(h('label', { class: 'chk' }, cb, k));
    });
    if (!kinds.length) plBox.appendChild(h('div', { class: 'hint' }, '이 팩에는 실무 종류(practiceKinds)가 없습니다. 위 「고급 : JSON」에서 먼저 만들 수 있습니다.'));
    adv.appendChild(h('div', { class: 'f' }, h('div', { class: 'lab' }, '관련 실무 종류(practiceLink)'), plBox, slots('practiceLink')));
    var lwid = uid('f');
    var lwTxt = Array.isArray(it.laws) ? it.laws.map(function (x) { return isObj(x) ? (x.name || '') + ' | ' + (x.effective || '') : ''; }).join('\n') : '';
    var lwIn = h('textarea', { id: lwid, rows: 3, spellcheck: 'false', value: lwTxt, placeholder: '국토의 계획 및 이용에 관한 법률 | 2026-12-17' });
    lwIn.addEventListener('input', function () {
      var arr = [];
      lwIn.value.split('\n').forEach(function (ln) {
        if (!ln.trim()) return;
        var ix = ln.lastIndexOf('|');
        if (ix < 0) arr.push({ name: ln.trim(), effective: '' });
        else arr.push({ name: ln.slice(0, ix).trim(), effective: ln.slice(ix + 1).trim() });
      });
      if (arr.length) it.laws = arr; else delete it.laws;
      touch();
    });
    adv.appendChild(h('div', { class: 'f' }, h('label', { for: lwid }, '관련 법령과 시행일(laws)'), lwIn,
      h('div', { class: 'hint' }, "한 줄에 하나씩 '법령명 | 시행일(YYYY-MM-DD)'. 도구/law_check.py --write 가 원문 파일에서 채워 줍니다."), slots('laws')));
    var lcid = uid('f');
    var lc = h('input', { id: lcid, type: 'date', value: it.lastChecked || '' });
    lc.addEventListener('input', function () { if (lc.value) it.lastChecked = lc.value; else delete it.lastChecked; touch(); });
    adv.appendChild(h('div', { class: 'f' }, h('label', { for: lcid }, '마지막 확인일(lastChecked)'), lc,
      h('div', { class: 'hint' }, '법령 개정 여부를 마지막으로 확인한 날입니다. 180일이 넘으면 앱이 「오래된 문항」으로 표시합니다.'), slots('lastChecked')));
    panel.appendChild(adv);

    /* 문항 단위 버튼 */
    panel.appendChild(h('div', { class: 'toolbar', style: 'margin-top:20px' },
      h('button', { type: 'button', class: 'primary', onclick: function () { runCheck(true); } }, '검사'),
      h('button', {
        type: 'button', onclick: function () {
          var c = clone(it);
          c.id = makeId(c.field, c.type, null);
          p.items.splice(state.sel + 1, 0, c); touch(); selectItem(state.sel + 1);
        }
      }, '이 문항 복제'),
      h('button', {
        type: 'button', class: 'danger', onclick: function () {
          ask('문항 ' + (state.sel + 1) + '번(' + (it.id || 'id 없음') + ')을 지울까요? 되돌릴 수 없습니다.', '지우기').then(function (ok) {
            if (!ok) return;
            p.items.splice(state.sel, 1);
            state.sel = Math.min(state.sel, p.items.length - 1);
            touch(); renderList(); renderForm(); if (state.checked) runCheck(false);
          });
        }
      }, '이 문항 지우기')));
    area.appendChild(panel);
    showIssues();
  }
  function textFieldEl(label, obj, key, opts) { return textField(label, obj, key, opts); }

  function sourceRow(it, s, j, rerender) {
    var box = h('div', { class: 'rowbox' });
    var kid = uid('f');
    var kSel = h('select', { id: kid }, optionList(s.kind, [['law', '법령'], ['policy', '정책자료']]));
    kSel.addEventListener('change', function () {
      var old = s.kind; s.kind = kSel.value;
      if (old !== s.kind) {
        if (s.kind === 'law') { delete s.publisher; delete s.year; delete s.url; s.article = s.article || ''; s.quote = s.quote || ''; s.baseDate = s.baseDate || state.pack.lawBaseDate || today(); }
        else { delete s.article; delete s.quote; delete s.baseDate; s.publisher = s.publisher || ''; s.year = s.year || new Date().getFullYear(); }
      }
      rerender(); touch();
    });
    var del = h('button', { type: 'button', class: 'danger', onclick: function () { it.sources.splice(j, 1); rerender(); touch(); } }, '이 출처 지우기');
    box.appendChild(h('div', { class: 'row' }, h('strong', null, '출처 ' + (j + 1) + '번'), h('label', { for: kid, class: 'hint' }, '종류'), kSel, del));
    var F = function (label, key, o) {
      o = o || {};
      var id = uid('f');
      var el = h(o.area ? 'textarea' : 'input', { id: id, type: o.area ? null : (o.type || 'text'), rows: o.rows, autocomplete: 'off', placeholder: o.placeholder, value: s[key] === undefined || s[key] === null ? '' : s[key], min: o.min });
      var count = o.count ? h('div', { class: 'hint' }) : null;
      var upd = function () { if (count) count.textContent = '공백을 뺀 글자 수 ' + el.value.replace(/\s/g, '').length + '자'; };
      el.addEventListener('input', function () {
        if (o.num) s[key] = el.value === '' ? null : Number(el.value); else s[key] = el.value;
        upd(); touch();
      });
      upd();
      return h('div', { class: 'f' }, h('label', { for: id }, label), el, count);
    };
    if (s.kind === 'law') {
      box.appendChild(h('div', { class: 'grid2' }, F('법령명', 'title', { placeholder: '국토의 계획 및 이용에 관한 법률' }), F('조문', 'article', { placeholder: '제2조제5호' })));
      box.appendChild(F('인용문(원문 그대로 일부)', 'quote', { area: true, rows: 3, count: true }));
      box.appendChild(F('기준일', 'baseDate', { type: 'date' }));
    } else {
      box.appendChild(h('div', { class: 'grid2' }, F('자료 이름', 'title', {}), F('발행처', 'publisher', { placeholder: '국토교통부' }), F('연도', 'year', { type: 'number', num: true, min: 1900 }), F('주소(선택)', 'url', {})));
    }
    return box;
  }

  /* ---------- 불러오기·새 팩 ---------- */
  function loadPack(p, sel, note) {
    state.pack = normalizeLoaded(p);
    state.sel = typeof sel === 'number' && sel < p.items.length ? sel : (p.items.length ? 0 : -1);
    state.checked = false; state.issues = []; state.filter = '';
    $('listFilter').value = '';
    $('summary').hidden = true;
    renderPackForm(); renderList(); renderForm();
    if (note) setStatus(note, 'ok');
  }
  $('btnNew').addEventListener('click', function () {
    var go = function () { state.dirty = false; loadPack(blankPack(), -1, '새 팩을 열었습니다. 팩 정보와 분야부터 채워 주세요.'); touch(); state.dirty = false; };
    if (state.dirty) ask('저장하지 않은 내용이 있습니다. 비우고 새 팩을 시작할까요?', '새 팩 시작').then(function (ok) { if (ok) go(); });
    else go();
  });
  $('fileOpen').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onerror = function () { setStatus('파일을 읽지 못했습니다. 다시 골라 주세요.', 'bad'); };
    reader.onload = function () {
      var text = String(reader.result || '').replace(/^\uFEFF/, ''), data;
      try { data = JSON.parse(text); } catch (err) { setStatus('불러온 파일이 올바른 JSON 이 아닙니다. 문항 만들기 화면에서 저장한 .json 파일을 골라 주세요.', 'bad'); return; }
      if (!isObj(data) || data.format !== 'gsn10-pack') { setStatus('불러온 파일이 문항 파일 형식이 아닙니다. 문항 만들기 화면에서 저장한 .json 파일을 골라 주세요.', 'bad'); return; }
      var go = function () { state.dirty = false; loadPack(data, 0, '「' + file.name + '」을 불러왔습니다(문항 ' + (Array.isArray(data.items) ? data.items.length : 0) + '개).'); touch(); state.dirty = false; };
      if (state.dirty) ask('저장하지 않은 내용이 있습니다. 파일 내용으로 바꿀까요?', '파일로 바꾸기').then(function (ok) { if (ok) go(); });
      else go();
    };
    reader.readAsText(file, 'utf-8');
  });
  if (window.GSN10_PACKS && window.GSN10_PACKS.length) {
    var bb = $('btnBuiltin');
    bb.hidden = false;
    bb.addEventListener('click', function () {
      var go = function () { state.dirty = false; var src = window.GSN10_PACKS[0]; loadPack(clone(src), 0, '앱에 들어 있는 「' + (src.title || src.packId) + '」 팩을 열었습니다. 고친 뒤 「팩 파일 저장」으로 내려받으세요.'); touch(); state.dirty = false; };
      if (state.dirty) ask('저장하지 않은 내용이 있습니다. 바꿀까요?', '바꾸기').then(function (ok) { if (ok) go(); });
      else go();
    });
  }

  /* ---------- 시작 ---------- */
  function init() {
    var info = h('span', { id: 'draftInfo', class: 'hint', style: 'margin-left:auto' }, '');
    document.querySelector('.topbar').appendChild(info);
    var d = loadDraft();
    if (d) {
      var when = d.savedAt ? new Date(d.savedAt) : null;
      loadPack(d.pack, d.sel);
      var bn = $('draftBanner');
      bn.hidden = false;
      bn.textContent = '지난번에 쓰던 내용을 이어서 열었습니다' + (when ? ' (' + (when.getMonth() + 1) + '월 ' + when.getDate() + '일 ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0') + ' 저장). ' : '. ');
      bn.appendChild(h('button', {
        type: 'button', class: 'link', onclick: function () {
          ask('임시 저장된 내용을 지우고 빈 팩으로 시작할까요?', '비우고 시작').then(function (ok) {
            if (ok) { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { } state.dirty = false; loadPack(blankPack(), -1); bn.hidden = true; }
          });
        }
      }, '비우고 새로 시작'));
    } else {
      loadPack(blankPack(), -1);
    }
    state.dirty = false;
  }
  init();

  /* 시험·확인용 : 화면 조작 없이 검사 규칙만 쓸 수 있게 노출 */
  window.GSN10_EDITOR = { validatePack: validatePack, state: state };
})();
