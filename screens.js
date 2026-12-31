/* screens.js : 문항·진도·인쇄·설정·내 사례·처음 안내·앱 정보 화면 + 홈 조각
   core.js(13절 약속)만 쓴다. 문항 글은 innerHTML 로 넣지 않고 항상 textContent(= 글 노드)로 넣는다. */
(function () {
  'use strict';
  var GSN = window.GSN;
  if (!GSN || typeof GSN.registerScreen !== 'function') {
    if (window.console) console.error('screens.js : core.js 가 먼저 불러와져야 합니다.');
    return;
  }
  var SRS = window.SRS;
  var DEFAULT_COLOR = '#7B8794';
  var STALE_DAYS = 180;

  /* ------------------------------------------------------------------ 도우미 */
  var SET_AS_PROP = { value: 1, checked: 1, disabled: 1, selected: 1, readOnly: 1, indeterminate: 1 };

  function flat(list, out) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c === null || c === undefined || c === false || c === true) continue;
      if (Array.isArray(c)) flat(c, out);
      else out.push(typeof c === 'number' ? String(c) : c);
    }
    return out;
  }

  // GSN.h 를 감싼 도우미 : 빈 값 무시, 배열 자식 펼치기, value/checked/disabled 는 속성값으로 직접 지정
  function h(tag, attrs) {
    var kids = flat(Array.prototype.slice.call(arguments, 2), []);
    var plain = {}, props = {}, flags = [], k, v;
    if (attrs) {
      for (k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        v = attrs[k];
        if (SET_AS_PROP[k]) { props[k] = v; continue; }
        if (v === null || v === undefined || v === false) continue;
        if (v === true) { flags.push(k); continue; }
        plain[k] = (typeof v === 'number') ? String(v) : v;
      }
    }
    var el = GSN.h.apply(GSN, [tag, plain].concat(kids));
    flags.forEach(function (f) { el.setAttribute(f, ''); });
    for (k in props) el[k] = props[k];
    return el;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function dot(color) {
    var s = h('span', { class: 'sx-dot', 'aria-hidden': 'true' });
    s.style.background = (typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color)) ? color : DEFAULT_COLOR;
    return s;
  }

  function snippet(text, n) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    return text.length > n ? text.slice(0, n) + '…' : text;
  }

  function pack() { return GSN.packs.active() || { items: [], fields: [] }; }
  function packItems() { return pack().items || []; }
  var ERR_NOPACK = '문항 파일을 읽지 못했어요. 훈련앱 폴더의 data 폴더가 그대로 있는지 확인해 주세요.';
  // 문항팩이 하나도 없으면 안내와 단추를 보이고 true 를 돌려준다
  function noPack(root) {
    if (GSN.packs.active()) return false;
    root.appendChild(emptyBox(ERR_NOPACK, '설정에서 문항 파일 불러오기', function () { GSN.go('settings', { open: 'packs' }); }));
    return true;
  }
  function hasDraftFor(id) {
    var st = GSN.progress().items && GSN.progress().items[id];
    var d = st && st.draft;
    if (!d || typeof d !== 'object') return false;
    return !!((Array.isArray(d.kw) && d.kw.length) || (d.body && String(d.body).trim()) || (d.kwInput && String(d.kwInput).trim()));
  }
  function fieldOf(id) {
    var f = null;
    try { f = GSN.packs.field(id); } catch (e) { f = null; }
    return f || { id: id, name: id || '', color: DEFAULT_COLOR };
  }
  function itemById(id) {
    var it = null;
    try { it = GSN.packs.item(id); } catch (e) { it = null; }
    if (it) return it;
    var list = packItems();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function typeName(t) { return t === 'short' ? '단답' : '논술'; }
  function pct(r) { return Math.round(r * 100) + '%'; }

  // 2026-12-23 → 2026.12.23.
  function dotDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? m[1] + '.' + m[2] + '.' + m[3] + '.' : '';
  }
  function yymmdd(s) { return String(s || '').replace(/-/g, '').slice(2, 8); }

  function ddayText(d) {
    if (!d) return '';
    var label = d.label || '시험일';
    if (/D[-+]/.test(label)) return label;
    var n = d.days;
    if (n > 0) return label + '까지 D-' + n;
    if (n === 0) return label + ' D-day';
    return label + ' D+' + (-n);
  }

  function isOldItem(it, today) {
    return !!(it && it.lastChecked && SRS.isStale(it.lastChecked, today, STALE_DAYS));
  }

  function isWeakEntry(w) {
    if (!w) return false;
    var last = w.last || w.lastResult;
    if (last) return last !== 'ok' && (w.missCount || 0) > 0;
    return (w.missCount || 0) > 0;
  }
  function hasWeak(progress, id) {
    var wp = progress.weakPoints && progress.weakPoints[id];
    if (!wp) return false;
    return Object.keys(wp).some(function (c) { return isWeakEntry(wp[c]); });
  }
  function attempted(progress, id) {
    var st = progress.items && progress.items[id];
    return !!(st && st.history && st.history.some(function (x) { return x && x.mode !== 'quick3'; }));
  }

  function openItem(id) { GSN.go('train', { mode: 'single', id: id }); }
  // 그 분야를 하루 문항 수만큼 이어서 풀기(없는 앱이면 그 분야 문항 목록으로)
  function practiceField(fieldId) { GSN.go('train', { mode: 'more', field: fieldId }); }
  // 풀지 않고 지난 답안과 예시 보기(없는 앱이면 문항을 열어 줌)
  function lookItem(id) { if (typeof GSN.look === 'function') GSN.look(id); else openItem(id); }

  function mountScreen(name, opts, build) {
    GSN.registerScreen(name, {
      title: opts.title,
      tab: opts.tab,
      render: function (root, params) {
        var wrap = h('div', { class: 'page sx sx-' + name });
        clear(root);
        root.appendChild(wrap);
        function draw() {
          clear(wrap);
          build(wrap, params || {}, draw);
        }
        draw();
      }
    });
  }

  function pageHead(title, sub, backTo) {
    return h('header', { class: 'sx-head' },
      backTo ? h('button', { class: 'sx-linkbtn', type: 'button', onclick: backTo.fn }, backTo.label) : null,
      h('h1', { class: 'sx-title' }, title),
      sub ? h('p', { class: 'sx-sub' }, sub) : null);
  }

  // 여러 선택지 중 하나 고르기(그 자리에서 표시 갱신)
  function choice(options, current, onPick, label) {
    var wrap = h('div', { class: 'sx-seg', role: 'group', 'aria-label': label || '' });
    var btns = [];
    options.forEach(function (o) {
      var b = h('button', {
        type: 'button', class: 'sx-segbtn', 'aria-pressed': String(o.value === current),
        onclick: function () {
          btns.forEach(function (x) { x.btn.setAttribute('aria-pressed', String(x.value === o.value)); });
          onPick(o.value);
        }
      }, o.label);
      btns.push({ btn: b, value: o.value });
      wrap.appendChild(b);
    });
    return wrap;
  }

  function saveSettings(patch) {
    var ok = GSN.saveSettings(patch);
    if (typeof GSN.applySettings === 'function') {
      try { GSN.applySettings(); } catch (e) { /* 무시 */ }
    }
    return ok;
  }

  function section(title, hint) {
    var kids = Array.prototype.slice.call(arguments, 2);
    return h('section', { class: 'sx-card' },
      h('h2', { class: 'sx-h2' }, title),
      hint ? h('p', { class: 'sx-hint' }, hint) : null,
      kids);
  }

  function field(label, control, hint) {
    var plain = control && /^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName || '');
    return h(plain ? 'label' : 'div', { class: 'sx-field' },
      h('span', { class: 'sx-label' }, label),
      control,
      hint ? h('span', { class: 'sx-hint' }, hint) : null);
  }

  function emptyBox(text, btnLabel, onclick) {
    return h('div', { class: 'sx-empty' },
      h('p', null, text),
      btnLabel ? h('button', { class: 'sx-primary', type: 'button', onclick: onclick }, btnLabel) : null);
  }

  /* ------------------------------------------------------------------ 문항 화면 */
  var F = { field: '', type: '', status: '', q: '' };

  function normText(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  function matchItem(it, q) {
    if (!q) return true;
    var nq = normText(q);
    var hay = [it.question, it.id, (it.keywords || []).join(' '), (it.tags || []).join(' ')].join(' ');
    return normText(hay).indexOf(nq) !== -1;
  }

  function itemStatus(it, P, today) {
    var st = P.items && P.items[it.id];
    return {
      isNew: !attempted(P, it.id),
      isDue: SRS.isDue(st, today),
      isWeak: hasWeak(P, it.id),
      due: st && st.due
    };
  }

  function selectBox(label, opts, key, draw) {
    return h('select', {
      class: 'sx-select sx-filterselect', 'aria-label': label,
      onchange: function (ev) { F[key] = ev.target.value; draw(); }
    }, opts.map(function (o) { return h('option', { value: o.value, selected: F[key] === o.value }, o.label); }));
  }

  mountScreen('items', { title: '문항', tab: 'items' }, function (root, params, draw) {
    if (params.field !== undefined) F.field = params.field || '';
    if (params.type !== undefined) F.type = params.type || '';
    if (params.status !== undefined) F.status = params.status || '';
    if (params.q !== undefined) F.q = params.q || '';
    var P = GSN.progress(), today = GSN.today(), pk = pack();
    var all = packItems();
    var shown = 100;

    root.appendChild(pageHead('문항'));
    if (noPack(root)) return;
    root.appendChild(h('div', { class: 'sx-tabs', role: 'tablist' },
      h('button', { class: 'sx-tabbtn', type: 'button', role: 'tab', 'aria-selected': 'true' }, '문항'),
      h('button', { class: 'sx-tabbtn', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: function () { GSN.go('cases'); } }, '내 사례')));

    var search = h('input', {
      type: 'search', class: 'sx-input', placeholder: '문제 글이나 핵심어로 찾기', 'aria-label': '문항 찾기', value: F.q, autocomplete: 'off',
      oninput: function () { F.q = search.value; shown = 100; refresh(); }
    });
    var clearBtn = h('button', { type: 'button', class: 'sx-btn sx-searchclear', 'aria-label': '검색어 지우기', onclick: function () { F.q = ''; search.value = ''; shown = 100; refresh(); search.focus(); } }, '지우기');
    root.appendChild(h('div', { class: 'sx-searchrow' }, search, clearBtn));

    var fieldOpts = [{ value: '', label: '전체 분야' }].concat((pk.fields || []).map(function (f) { return { value: f.id, label: f.name }; }));
    var typeOpts = [{ value: '', label: '전체 유형' }, { value: 'short', label: '단답' }, { value: 'essay', label: '논술' }];
    root.appendChild(h('div', { class: 'sx-selrow' }, selectBox('분야', fieldOpts, 'field', draw), selectBox('유형', typeOpts, 'type', draw)));

    var stRow = h('div', { class: 'sx-chiprow', role: 'group', 'aria-label': '상태' });
    stRow.appendChild(h('span', { class: 'sx-chiplabel' }, '상태'));
    [{ value: '', label: '전체' }, { value: 'new', label: '안 푼 것' }, { value: 'due', label: '복습할 것' }, { value: 'weak', label: '약한 것' }].forEach(function (o) {
      stRow.appendChild(h('button', {
        type: 'button', class: 'sx-chip', 'aria-pressed': String(F.status === o.value),
        onclick: function () { F.status = o.value; shown = 100; draw(); }
      }, o.label));
    });
    root.appendChild(stRow);

    if (F.field) {
      root.appendChild(h('button', { class: 'sx-btn sx-wide', type: 'button', onclick: function () { practiceField(F.field); } }, '이 분야 문제 이어서 풀기'));
    }

    var count = h('p', { class: 'sx-count', 'aria-live': 'polite' });
    var list = h('ul', { class: 'sx-list' });
    root.appendChild(count);
    root.appendChild(list);

    function resetAll() { F.field = F.type = F.status = F.q = ''; draw(); }

    function refresh() {
      clear(list);
      var rows = all.filter(function (it) {
        if (F.field && it.field !== F.field) return false;
        if (F.type && it.type !== F.type) return false;
        var s = itemStatus(it, P, today);
        if (F.status === 'new' && !s.isNew) return false;
        if (F.status === 'due' && !s.isDue) return false;
        if (F.status === 'weak' && !s.isWeak) return false;
        return matchItem(it, F.q);
      });
      var qq = F.q.trim();
      clearBtn.hidden = !F.q;
      clear(count);
      if (qq) {
        count.appendChild(document.createTextNode('\u2018' + qq + '\u2019로 찾은 문항 ' + rows.length + '개 '));
        count.appendChild(h('button', { type: 'button', class: 'sx-linkbtn sx-inlinelink', onclick: function () { F.q = ''; search.value = ''; shown = 100; refresh(); } }, '전체 보기'));
      } else {
        count.textContent = '문항 ' + rows.length + '개';
      }
      if (!rows.length) {
        var msg = qq ? "'" + qq + "'에 맞는 문항이 없어요. 다른 낱말로 찾거나 「모두 보기」를 눌러 보세요."
          : (all.length ? '고른 조건에 맞는 문항이 없어요. 「모두 보기」를 누르면 거르기를 풀어요.' : '이 문항 파일에는 문항이 없어요. 설정에서 다른 문항 파일을 골라 주세요.');
        var box = h('li', { class: 'sx-empty' }, h('p', null, msg));
        if (F.field || F.type || F.status || qq) box.appendChild(h('button', { class: 'sx-btn', type: 'button', onclick: resetAll }, '모두 보기'));
        list.appendChild(box);
        return;
      }
      rows.slice(0, shown).forEach(function (it) {
        var s = itemStatus(it, P, today), f = fieldOf(it.field);
        var tag = null;
        if (s.isDue) tag = ['복습할 때예요', 'is-due'];
        else if (s.isWeak) tag = ['약한 논점 있음', 'is-weak'];
        else if (hasDraftFor(it.id)) tag = ['쓰는 중', 'is-draft'];
        else if (!s.isNew) tag = ['풀었어요', 'is-done'];
        var btn = h('button', { class: 'sx-row sx-itemrow', type: 'button', onclick: function () { openItem(it.id); } },
          h('span', { class: 'sx-rowq' }, snippet(it.question, 110)),
          h('span', { class: 'sx-itemmeta' },
            dot(f.color),
            h('span', { class: 'sx-metaname' }, f.name),
            h('span', { class: 'sx-metatype' }, typeName(it.type) + ' ' + (it.points || (it.type === 'short' ? 10 : 25)) + '점'),
            tag ? h('span', { class: 'sx-state ' + tag[1] }, tag[0]) : null,
            isOldItem(it, today) ? h('span', { class: 'sx-old' }, '오래된 문항, 법령 개정 여부를 확인하세요') : null));
        var look = s.isNew ? null : h('button', { class: 'sx-linkbtn sx-lookbtn', type: 'button', 'aria-label': '지난 답안 보기 : ' + snippet(it.question, 24),
          onclick: function () { lookItem(it.id); } }, '지난 답안 보기');
        list.appendChild(h('li', { class: 'sx-itemli' }, btn, look));
      });
      if (rows.length > shown) {
        list.appendChild(h('li', null, h('button', {
          class: 'sx-btn', type: 'button',
          onclick: function () { shown += 100; refresh(); }
        }, '더 보기 (' + (rows.length - shown) + '개 남음)')));
      }
    }
    refresh();
  });

  /* ------------------------------------------------------------------ 진도 화면 */
  var sortWeak = false;

  function studyDayCount(days) {
    var n = 0;
    Object.keys(days || {}).forEach(function (d) { var e = days[d]; if (e && !(e.count === 0 && !e.minutes)) n++; });
    return n;
  }

  function weakPointList(P, limit) {
    var out = [];
    var wp = P.weakPoints || {};
    Object.keys(wp).forEach(function (id) {
      var it = itemById(id);
      if (!it) return;
      Object.keys(wp[id] || {}).forEach(function (cid) {
        var w = wp[id][cid];
        if (!isWeakEntry(w)) return;
        var cp = (it.checkpoints || []).filter(function (c) { return c.id === cid; })[0];
        out.push({ item: it, text: cp ? cp.text : cid, miss: w.missCount || 0 });
      });
    });
    out.sort(function (a, b) { return b.miss - a.miss; });
    return out.slice(0, limit);
  }

  function summaryData() {
    var P = GSN.progress(), today = GSN.today(), items = packItems();
    var stats = SRS.fieldStats(items, P);
    var tried = stats.reduce(function (n, s) { return n + s.attempted; }, 0);
    return {
      P: P, today: today, items: items, stats: stats, tried: tried,
      streak: SRS.streak(P.days, today),
      studyDays: studyDayCount(P.days),
      dueToday: SRS.dueList(P, today).length,
      dueWeek: SRS.dueWithin(P, today, 7),
      weak: SRS.weakFields(stats, 3)
    };
  }

  function calendarEl(daysMap, today) {
    var weeks = SRS.calendar12w(daysMap, today);
    var totalDays = 0, totalCount = 0;
    weeks.forEach(function (w) { w.forEach(function (c) { if (c.done) totalDays++; totalCount += c.count; }); });
    var wrap = h('div', { class: 'sx-cal-wrap' });
    var dows = ['월', '화', '수', '목', '금', '토', '일'];
    var grid = h('div', { class: 'sx-cal', role: 'img', 'aria-label': '최근 12주 학습 달력. ' + totalDays + '일 공부했고 문항은 모두 ' + totalCount + '개 풀었습니다.' });
    var labels = h('div', { class: 'sx-cal-col sx-cal-labels', 'aria-hidden': 'true' });
    dows.forEach(function (d) { labels.appendChild(h('span', { class: 'sx-cal-lab' }, d)); });
    grid.appendChild(labels);
    weeks.forEach(function (w) {
      var col = h('div', { class: 'sx-cal-col' });
      w.forEach(function (c) {
        var tip = GSN.fmtDate(c.date) + (c.future ? ' (아직 오지 않은 날)' : ' : ' + (c.count > 0 ? c.count + '문항' : '쉬었어요'));
        var cellEl = h('span', {
          class: 'sx-cal-cell lv' + c.level + (c.isToday ? ' is-today' : '') + (c.future ? ' is-future' : ''),
          title: tip
        }, c.count > 0 ? String(c.count) : '');
        col.appendChild(cellEl);
      });
      grid.appendChild(col);
    });
    wrap.appendChild(grid);
    wrap.appendChild(h('p', { class: 'sx-hint' }, '칸 안 숫자는 그날 푼 횟수예요. 3분 핵심어도 함께 세요. 많을수록 진해요.'));
    var tbl = h('table', { class: 'sx-table' },
      h('caption', null, '최근 12주 푼 횟수 (3분 핵심어 포함)'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, '주 시작'), dows.map(function (d) { return h('th', { scope: 'col' }, d); }))),
      h('tbody', null, weeks.map(function (w) {
        return h('tr', null, h('th', { scope: 'row' }, w[0].date.slice(5).replace('-', '.')),
          w.map(function (c) { return h('td', null, c.future ? '' : (c.count > 0 ? String(c.count) : '-')); }));
      })));
    wrap.appendChild(h('details', { class: 'sx-details' }, h('summary', null, '표로 보기'), tbl));
    return wrap;
  }

  mountScreen('progress', { title: '진도', tab: 'progress' }, function (root, params, draw) {
    var D = summaryData();
    root.appendChild(pageHead('진도'));
    if (noPack(root)) return;
    var hasRec = !!(D.tried || D.studyDays);

    if (hasRec) {
      root.appendChild(h('div', { class: 'sx-stats' },
        h('div', { class: 'sx-stat sx-stat-big' }, h('span', { class: 'sx-num' }, String(D.streak)), h('span', { class: 'sx-statlab' }, '일 연속')),
        h('div', { class: 'sx-stat' }, h('span', { class: 'sx-num2' }, String(D.studyDays)), h('span', { class: 'sx-statlab' }, '공부한 날')),
        h('div', { class: 'sx-stat' }, h('span', { class: 'sx-num2' }, D.tried + '/' + D.items.length), h('span', { class: 'sx-statlab' }, '목차까지 푼 문항')),
        h('div', { class: 'sx-stat' }, h('span', { class: 'sx-num2' }, String(D.dueToday)), h('span', { class: 'sx-statlab' }, '오늘 복습할 문항')),
        h('div', { class: 'sx-stat' }, h('span', { class: 'sx-num2' }, String(D.dueWeek)), h('span', { class: 'sx-statlab' }, '이번 주 복습할 문항'))));
    }

    var gradeCard = GSN.grade && GSN.grade.historyCard();
    if (gradeCard) root.appendChild(gradeCard);

    if (D.weak.length) {
      var wk = h('section', { class: 'sx-card sx-weakcard' }, h('h2', { class: 'sx-h2' }, '약한 분야 ' + D.weak.length + '개'),
        h('p', { class: 'sx-hint' }, '2문항 넘게 푼 분야 중 쓴 논점이 적은 순서예요. 연습 기록일 뿐 시험 결과와는 관계가 없어요.'));
      D.weak.forEach(function (s) {
        var f = fieldOf(s.field);
        wk.appendChild(h('button', { class: 'sx-row sx-weakrow', type: 'button', onclick: function () { practiceField(s.field); } },
          dot(f.color),
          h('span', { class: 'sx-rowmain' },
            h('span', { class: 'sx-rowq' }, f.name),
            h('span', { class: 'sx-rowmeta' }, '쓴 논점 ' + pct(s.hitRate))),
          h('span', { class: 'sx-state is-due' }, '이 분야 연습하기')));
      });
      root.appendChild(wk);
    } else {
      root.appendChild(h('section', { class: 'sx-card' },
        h('h2', { class: 'sx-h2' }, '약한 분야'),
        h('p', { class: 'sx-hint' }, hasRec ? '한 분야에서 2문항 넘게 풀면 약한 분야를 알려 드려요. 아래에서 분야를 골라 연습할 수 있어요.' : '아직 푼 문항이 없어요. 한 분야에서 2문항 넘게 풀면 약한 분야를 알려 드려요. 아래에서 분야를 골라 연습할 수 있어요.'),
        hasRec ? null : h('button', { class: 'sx-primary', type: 'button', onclick: function () { GSN.go('train', { mode: 'today' }); } }, '오늘 훈련 하기')));
    }

    var head = h('div', { class: 'sx-rowhead' },
      h('h2', { class: 'sx-h2' }, '분야별 진도'),
      D.tried ? h('button', { class: 'sx-btn sx-small', type: 'button', 'aria-pressed': String(sortWeak), onclick: function () { sortWeak = !sortWeak; draw(); } },
        sortWeak ? '원래 순서로 보기' : '덜 쓴 분야부터 보기') : null);
    root.appendChild(head);
    root.appendChild(h('p', { class: 'sx-hint' }, '분야를 누르면 그 분야 연습이 시작돼요. 막대는 쓴 글에 들어간 논점의 비율이에요.'));
    var stats = D.stats.slice();
    if (sortWeak) {
      stats.sort(function (a, b) {
        var ra = a.hitRate === null ? 2 : a.hitRate, rb = b.hitRate === null ? 2 : b.hitRate;
        return ra - rb;
      });
    }
    var ul = h('ul', { class: 'sx-fieldlist' });
    stats.forEach(function (s) {
      var f = fieldOf(s.field);
      var fill = h('span', { class: 'sx-bar-fill' });
      fill.style.width = (s.hitRate === null ? 0 : Math.round(s.hitRate * 100)) + '%';
      var pctText = s.hitRate === null ? '아직' : '쓴 논점 ' + pct(s.hitRate);
      ul.appendChild(h('li', null, h('button', {
        class: 'sx-frow', type: 'button',
        'aria-label': f.name + ', ' + s.attempted + '/' + s.total + '문항, ' + pctText + '. 누르면 이 분야 연습을 시작해요.',
        onclick: function () { practiceField(s.field); }
      },
      h('span', { class: 'sx-frow-top' }, dot(f.color), h('span', { class: 'sx-barname' }, f.name), h('span', { class: 'sx-barnum' }, s.attempted + '/' + s.total + '문항')),
      h('span', { class: 'sx-frow-bot' }, h('span', { class: 'sx-bar', 'aria-hidden': 'true' }, fill), h('span', { class: 'sx-barpct' }, pctText)))));
    });
    root.appendChild(ul);

    if (!hasRec) return;
    var wps = weakPointList(D.P, 10);
    var wsec = h('section', { class: 'sx-card' }, h('h2', { class: 'sx-h2' }, '약한 논점'));
    if (!wps.length) {
      wsec.appendChild(h('p', { class: 'sx-hint' }, '놓친 논점이 아직 없어요.'));
    } else {
      wsec.appendChild(h('p', { class: 'sx-hint' }, '자주 놓친 순서예요. 누르면 그 문항을 다시 풀 수 있어요.'));
      var wl = h('ul', { class: 'sx-list' });
      wps.forEach(function (w) {
        wl.appendChild(h('li', null, h('button', { class: 'sx-row sx-wprow', type: 'button', onclick: function () { openItem(w.item.id); } },
          dot(fieldOf(w.item.field).color),
          h('span', { class: 'sx-rowmain' }, h('span', { class: 'sx-rowq sx-wptext' }, snippet(w.text, 110)), h('span', { class: 'sx-rowmeta' }, snippet(w.item.question, 40))),
          h('span', { class: 'sx-state is-weak' }, w.miss + '번 놓침'))));
      });
      wsec.appendChild(wl);
    }
    root.appendChild(wsec);

    root.appendChild(section('최근 12주 달력', null, calendarEl(D.P.days, D.today)));

    root.appendChild(h('div', { class: 'sx-actions' },
      h('button', { class: 'sx-btn', type: 'button', onclick: function () { GSN.go('print'); } }, '1쪽 요약 인쇄')));
  });

  /* ------------------------------------------------------------------ 1쪽 요약 인쇄 */
  function printOffHandler() {
    if (!/^#\/print/.test(location.hash)) {
      document.body.classList.remove('sx-print-on');
      window.removeEventListener('hashchange', printOffHandler);
    }
  }

  mountScreen('print', { title: '진도 요약 인쇄', tab: null }, function (root) {
    document.body.classList.add('sx-print-on');
    window.removeEventListener('hashchange', printOffHandler);
    window.addEventListener('hashchange', printOffHandler);
    if (noPack(root)) return;
    var D = summaryData(), pk = pack();

    root.appendChild(h('div', { class: 'sx-printbar sx-noprint' },
      h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () { GSN.go('progress'); } }, '진도로 돌아가기'),
      h('button', { class: 'sx-primary sx-inline', type: 'button', onclick: function () { window.print(); } }, '인쇄하기 (PDF로 저장 가능)')));
    root.appendChild(h('p', { class: 'sx-hint sx-noprint' }, '인쇄 창에서 "대상"을 "PDF로 저장"으로 고르면 파일로 저장됩니다. A4 세로 한 쪽입니다.'));

    var sheet = h('article', { class: 'sx-sheet' });
    sheet.appendChild(h('h1', { class: 'sx-sheet-title' }, '기술사 논술 훈련 진도 요약 (' + dotDate(D.today) + ')'));
    var dd = GSN.dday && GSN.dday();
    sheet.appendChild(h('p', { class: 'sx-sheet-sub' }, (pk.title || '') + (dd ? '  |  ' + ddayText(dd) : '')));
    sheet.appendChild(h('table', { class: 'sx-sheet-sum' }, h('tbody', null, h('tr', null,
      h('td', null, h('b', null, String(D.studyDays)), ' 일 학습'),
      h('td', null, h('b', null, String(D.streak)), ' 일 연속'),
      h('td', null, h('b', null, D.tried + '/' + D.items.length), ' 문항 풀이'),
      h('td', null, h('b', null, String(D.dueWeek)), ' 개 복습 예정(7일)')))));

    var t = h('table', { class: 'sx-sheet-table' },
      h('thead', null, h('tr', null, h('th', null, '분야'), h('th', null, '푼 수/전체'), h('th', null, '쓴 논점'))),
      h('tbody', null, D.stats.map(function (s) {
        var f = fieldOf(s.field);
        return h('tr', null, h('td', null, f.name), h('td', null, s.attempted + '/' + s.total), h('td', null, s.hitRate === null ? '아직 안 풀었어요' : pct(s.hitRate)));
      })));
    sheet.appendChild(h('h2', { class: 'sx-sheet-h2' }, '분야별 진도'));
    sheet.appendChild(t);

    sheet.appendChild(h('h2', { class: 'sx-sheet-h2' }, '약한 분야 3개'));
    if (D.weak.length) {
      sheet.appendChild(h('ol', { class: 'sx-sheet-ol' }, D.weak.map(function (s) { return h('li', null, fieldOf(s.field).name + ' (쓴 논점 ' + pct(s.hitRate) + ', ' + s.attempted + '문항 풀었어요)'); })));
    } else {
      sheet.appendChild(h('p', { class: 'sx-sheet-p' }, '2문항 이상 푼 분야가 생기면 여기에 나타납니다.'));
    }
    sheet.appendChild(h('h2', { class: 'sx-sheet-h2' }, '자주 놓친 논점 5개'));
    var wps = weakPointList(D.P, 5);
    if (wps.length) {
      sheet.appendChild(h('ol', { class: 'sx-sheet-ol' }, wps.map(function (w) { return h('li', null, snippet(w.text, 80) + ' (' + w.miss + '번 놓침)'); })));
    } else {
      sheet.appendChild(h('p', { class: 'sx-sheet-p' }, '놓친 논점이 아직 없어요.'));
    }
    sheet.appendChild(h('h2', { class: 'sx-sheet-h2' }, '다음 7일 복습 예정'));
    var days = [];
    for (var i = 0; i < 7; i++) {
      var d = SRS.addDays(D.today, i), n = 0;
      Object.keys(D.P.items || {}).forEach(function (id) {
        var st = D.P.items[id];
        if (st && st.due && (i === 0 ? st.due <= d : st.due === d)) n++;
      });
      days.push(n);
    }
    sheet.appendChild(h('table', { class: 'sx-sheet-table sx-sheet-week' },
      h('thead', null, h('tr', null, days.map(function (x, i) { return h('th', null, i === 0 ? '오늘' : GSN.fmtDate(SRS.addDays(D.today, i)).replace(/^\d+월 /, '')); }))),
      h('tbody', null, h('tr', null, days.map(function (n) { return h('td', null, n + '개'); })))));
    sheet.appendChild(h('p', { class: 'sx-sheet-foot' }, '이 요약은 이 기기에 저장된 연습 기록을 모은 것이며, 시험 결과를 예측하지 않습니다.'));
    root.appendChild(sheet);
  });

  /* ------------------------------------------------------------------ 백업·합치기·되돌리기 도우미 */
  var PREFIX = 'gsn10.';
  var TRASH_MS = 24 * 60 * 60 * 1000;
  // 백업·되돌리기용 복사본에 넣지 않는 키(임시 글과 되돌리기 보관본 자신)
  var SKIP_KEYS = { 'graderPass': 1, 'more': 1, 'editor.draft': 1, 'cases.draft': 1, 'trash': 1 };

  GSN.screensUtil = GSN.screensUtil || {};

  // 저장소 키(앞에 'gsn10.' 붙임). localStorage 가 막힌 브라우저에서는 메모리 기록도 포함한다
  function rawKeys() {
    var out = [];
    try { out = GSN.store.keys().map(function (k) { return PREFIX + k; }); } catch (e) { out = []; }
    return out;
  }

  function isPlainObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

  // 설정 복사본 : 텔레그램 접속 정보는 비우고, 마지막 백업은 지금(저장하는 날)으로 적는다
  function backupSettings(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    var copy = JSON.parse(JSON.stringify(v));
    copy.telegram = { token: '', chatId: '', autoDaily: false };
    copy.lastBackup = GSN.today();
    return copy;
  }

  function collectBackup() {
    var data = {};
    rawKeys().forEach(function (k) {
      if (SKIP_KEYS[k.slice(PREFIX.length)]) return;
      var v = GSN.store.get(k.slice(PREFIX.length), null);
      if (v === null || v === undefined) return;
      data[k] = (k === PREFIX + 'settings') ? backupSettings(v) : v;
    });
    return { format: 'gsn10-backup', version: 1, savedAt: new Date().toISOString(), savedDate: GSN.today(), data: data };
  }

  function checkBackup(text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { return { error: '파일을 읽지 못했어요. 이 앱에서 저장하거나 보낸 백업 파일을 골라 주세요.' }; }
    if (!o || o.format !== 'gsn10-backup') return { error: '백업 파일이 아니에요. 「백업 파일 저장」이나 「다른 기기로 보내기」로 만든 파일을 골라 주세요.' };
    if (o.version !== 1) return { error: '이 앱이 읽을 수 없는 백업 파일이에요. 같은 앱에서 만든 백업 파일을 골라 주세요.' };
    if (!o.data || typeof o.data !== 'object' || Array.isArray(o.data)) return { error: '백업 파일 안에 기록이 없어요.' };
    return { backup: o };
  }

  /* ---- 합치기(순수 함수) : 어느 쪽 기록도 잃지 않는다 ---- */
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var ITEM_KNOWN = { history: 1, level: 1, due: 1, lastChecks: 1, lastAnswer: 1, memo: 1, draft: 1 };

  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function histOf(st) { return st && Array.isArray(st.history) ? st.history : []; }
  function lastDateOf(st) {
    var m = '';
    histOf(st).forEach(function (x) { if (x && typeof x.date === 'string' && x.date > m) m = x.date; });
    return m;
  }
  function mergeHistory(a, b) {
    var seen = {}, out = [], graded = {};
    var both = histOf(a).concat(histOf(b));
    both.forEach(function (x) { if (x && x.gid && typeof x.percent === 'number') graded[x.gid] = x; });
    both.forEach(function (x, i) {
      if (x && x.gid && graded[x.gid]) x = graded[x.gid]; // 같은 답안을 한 기기에서만 채점받았으면 채점된 기록 하나로
      var k = stable(x);
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ x: x, i: i });
    });
    out.sort(function (p, q) {
      var d1 = (p.x && p.x.date) || '', d2 = (q.x && q.x.date) || '';
      return d1 < d2 ? -1 : (d1 > d2 ? 1 : p.i - q.i);
    });
    return out.map(function (o) { return clone(o.x); });
  }
  // 'a'(이 기기) 또는 'b'(상대) : history 마지막 날짜가 늦은 쪽, 같으면 시도 수가 많은 쪽, 그것도 같으면 이 기기
  function itemWinner(a, b) {
    var la = lastDateOf(a), lb = lastDateOf(b);
    if (lb > la) return 'b';
    if (la > lb) return 'a';
    return histOf(b).length > histOf(a).length ? 'b' : 'a';
  }
  function mergeMemo(x, y) {
    var ma = typeof x === 'string' && x.trim() ? x : '', mb = typeof y === 'string' && y.trim() ? y : '';
    if (!ma) return mb || (typeof x === 'string' ? x : y);
    if (!mb || ma === mb) return ma;
    if (ma.indexOf(mb) >= 0) return ma;
    if (mb.indexOf(ma) >= 0) return mb;
    return ma + '\n' + mb;
  }
  function mergeItem(a, b) {
    if (!isPlainObj(a)) return clone(b);
    if (!isPlainObj(b)) return clone(a);
    var win = itemWinner(a, b) === 'b' ? b : a, lose = win === a ? b : a;
    var out = clone(a);
    Object.keys(b).forEach(function (k) { if (!(k in out)) out[k] = clone(b[k]); });
    ['level', 'due', 'lastChecks', 'lastAnswer'].forEach(function (k) {
      if (k in win) out[k] = clone(win[k]); else if (k in lose) out[k] = clone(lose[k]);
    });
    if ('history' in a || 'history' in b) out.history = mergeHistory(a, b);
    if ('memo' in a || 'memo' in b) out.memo = mergeMemo(a.memo, b.memo);
    var da = isPlainObj(a.draft) ? a.draft : null, db = isPlainObj(b.draft) ? b.draft : null;
    if (da && db) out.draft = clone((Number(db.at) || 0) > (Number(da.at) || 0) ? db : da);
    else if (da || db) out.draft = clone(da || db);
    else delete out.draft;
    Object.keys(out).forEach(function (k) {
      if (ITEM_KNOWN[k]) return;
      var x = a[k], y = b[k];
      if (typeof x === 'string' && typeof y === 'string' && DATE_RE.test(x) && DATE_RE.test(y)) out[k] = x >= y ? x : y;
    });
    return out;
  }

  function mergeProgress(mine, theirs, todayStr) {
    var a = isPlainObj(mine) ? mine : {}, b = isPlainObj(theirs) ? theirs : {};
    var t = todayStr || GSN.today();
    var out = clone(a);
    Object.keys(b).forEach(function (k) { if (!(k in out)) out[k] = clone(b[k]); });
    var ai = isPlainObj(a.items) ? a.items : {}, bi = isPlainObj(b.items) ? b.items : {};
    var items = {}, win = {};
    Object.keys(ai).concat(Object.keys(bi)).forEach(function (id) {
      if (id in items) return;
      var x = ai[id], y = bi[id];
      if (isPlainObj(x) && isPlainObj(y)) { items[id] = mergeItem(x, y); win[id] = itemWinner(x, y); }
      else if (isPlainObj(x)) { items[id] = clone(x); win[id] = 'a'; }
      else if (isPlainObj(y)) { items[id] = clone(y); win[id] = 'b'; }
      else { items[id] = clone(x !== undefined ? x : y); win[id] = 'a'; }
    });
    out.items = items;

    var aw = isPlainObj(a.weakPoints) ? a.weakPoints : {}, bw = isPlainObj(b.weakPoints) ? b.weakPoints : {};
    var wp = clone(aw);
    Object.keys(bw).forEach(function (id) {
      if (!isPlainObj(bw[id])) return;
      var mine1 = isPlainObj(wp[id]) ? wp[id] : (wp[id] = {});
      Object.keys(bw[id]).forEach(function (cid) {
        var wa = mine1[cid], wb = bw[id][cid];
        if (!isPlainObj(wa)) { mine1[cid] = clone(wb); return; }
        if (!isPlainObj(wb)) return;
        var w = clone(wa);
        Object.keys(wb).forEach(function (k) { if (!(k in w)) w[k] = clone(wb[k]); });
        w.missCount = Math.max(Number(wa.missCount) || 0, Number(wb.missCount) || 0);
        var first = win[id] === 'b' ? wb : wa, second = first === wa ? wb : wa;
        if (first.last !== undefined) w.last = first.last; else if (second.last !== undefined) w.last = second.last;
        mine1[cid] = w;
      });
    });
    out.weakPoints = wp;

    var ad = isPlainObj(a.days) ? a.days : {}, bd = isPlainObj(b.days) ? b.days : {};
    var hc = {}, hm = {};
    Object.keys(items).forEach(function (id) {
      histOf(items[id]).forEach(function (x) {
        if (!x || typeof x.date !== 'string') return;
        hc[x.date] = (hc[x.date] || 0) + 1;
        hm[x.date] = (hm[x.date] || 0) + (Number(x.minutes) || 0);
      });
    });
    var days = {};
    Object.keys(ad).concat(Object.keys(bd)).forEach(function (d) {
      if (d in days) return;
      var x = isPlainObj(ad[d]) ? ad[d] : {}, y = isPlainObj(bd[d]) ? bd[d] : {};
      var e = clone(x);
      Object.keys(y).forEach(function (k) { if (!(k in e)) e[k] = clone(y[k]); });
      e.count = Math.max(Number(x.count) || 0, Number(y.count) || 0, hc[d] || 0);
      e.minutes = Math.max(Number(x.minutes) || 0, Number(y.minutes) || 0, hm[d] || 0);
      days[d] = e;
    });
    out.days = days;

    var ta = a.today, tb = b.today;
    if (isPlainObj(ta) && isPlainObj(tb) && ta.date === tb.date) {
      var td = clone(ta), q = Array.isArray(ta.queue) ? ta.queue : [], dn = Array.isArray(td.done) ? td.done : [];
      (Array.isArray(tb.done) ? tb.done : []).forEach(function (id) { if (q.indexOf(id) >= 0 && dn.indexOf(id) < 0) dn.push(id); });
      td.done = dn;
      if (q.length && dn.length >= q.length && !td.finishedAt && tb.finishedAt) td.finishedAt = tb.finishedAt;
      out.today = td;
    } else if (!(isPlainObj(ta) && ta.date === t) && isPlainObj(tb) && tb.date === t) {
      out.today = clone(tb);
    } else {
      out.today = ta === undefined ? null : clone(ta);
    }
    return out;
  }

  function caseTitleKey(c) { return ('title' in c || !('name' in c)) ? 'title' : 'name'; }
  function withoutId(c) { var o = clone(c); delete o.id; return stable(o); }
  function mergeCases(mine, theirs) {
    var out = Array.isArray(mine) ? clone(mine) : [];
    (Array.isArray(theirs) ? theirs : []).forEach(function (c) {
      if (!isPlainObj(c)) return;
      var same = out.filter(function (x) { return isPlainObj(x) && x.id === c.id; })[0];
      if (same && stable(same) === stable(c)) return;
      if (out.some(function (x) { return isPlainObj(x) && withoutId(x) === withoutId(c); })) return;
      var add = clone(c);
      if (same) {
        var tk = caseTitleKey(add);
        add[tk] = String(add[tk] || '') + ' (다른 기기)';
        var base = String(c.id) + '-b', nid = base, n = 2;
        add.id = nid;
        while (out.some(function (x) { return isPlainObj(x) && x.id === nid; })) {
          if (out.some(function (x) { return isPlainObj(x) && x.id === nid && stable(x) === stable(add); })) return;
          nid = base + n; n++; add.id = nid;
        }
        if (out.some(function (x) { return isPlainObj(x) && withoutId(x) === withoutId(add); })) return;
      }
      out.push(add);
    });
    return out;
  }
  GSN.screensUtil.mergeProgress = mergeProgress;
  GSN.screensUtil.mergeCases = mergeCases;

  /* ---- 되돌리기 보관본(trash) ---- */
  function trashInfo() {
    var t = GSN.store.get('trash', null);
    if (!isPlainObj(t) || !t.at || !isPlainObj(t.data) || Date.now() - t.at > TRASH_MS) return null;
    return t;
  }
  // 앱이 열릴 때 24시간이 지난 보관본을 지운다
  try {
    var oldTrash = GSN.store.get('trash', null);
    if (oldTrash !== null && !trashInfo()) GSN.store.remove('trash');
  } catch (e) { /* 무시 */ }

  function trashSnapshot() {
    var data = {};
    rawKeys().forEach(function (k) {
      var n = k.slice(PREFIX.length);
      if (n.indexOf('packs.') === 0 || SKIP_KEYS[n]) return;
      var v = GSN.store.get(n, null);
      if (v === null || v === undefined) return;
      if (n === 'settings' && isPlainObj(v)) { v = clone(v); v.telegram = { token: '', chatId: '', autoDaily: false }; }
      data[n] = v;
    });
    return data;
  }

  // 저장되면 true 로 풀리는 약속. 공간이 모자라면 계속할지 묻는다
  function saveTrash(why) {
    var ok = GSN.store.set('trash', { at: Date.now(), why: why, data: trashSnapshot() });
    if (ok) return Promise.resolve(true);
    GSN.store.remove('trash');
    return GSN.confirm('저장 공간이 모자라 지금 기록을 되돌릴 수 있게 따로 남기지 못했어요. 계속하면 되돌릴 수 없어요. 그래도 계속할까요?', '그래도 계속하기', '그만두기');
  }

  function undoTrash() {
    var t = trashInfo();
    if (!t) { GSN.toast('되돌릴 기록이 이미 없어요.', 'info'); return; }
    var curTg = Object.assign({ token: '', chatId: '', autoDaily: false }, (GSN.settings() || {}).telegram || {});
    var failed = 0;
    rawKeys().forEach(function (k) {
      var n = k.slice(PREFIX.length);
      if (n.indexOf('packs.') === 0 || SKIP_KEYS[n]) return;
      if (!(n in t.data)) GSN.store.remove(n);
    });
    Object.keys(t.data).forEach(function (n) {
      var v = t.data[n];
      if (n === 'settings' && isPlainObj(v)) { v = clone(v); v.telegram = curTg; }
      if (!GSN.store.set(n, v) && GSN.store.available()) failed++;
    });
    if (failed) { GSN.toast('일부 기록을 되돌리지 못했어요. 저장 공간을 확인해 주세요.', 'err'); return; }
    GSN.store.remove('trash');
    GSN.toast('기록을 되돌렸어요. 화면을 다시 열어요.', 'ok');
    try { if (/^#\/onboarding/.test(location.hash)) history.replaceState(null, '', '#/home'); } catch (e) { /* 무시 */ }
    setTimeout(function () { location.reload(); }, 700);
  }

  // 맨 위에 보이는 「방금 기록을 ...」 줄. 보관본이 없으면 null
  function trashBar() {
    var t = trashInfo();
    if (!t) return null;
    var erased = t.why === 'erase';
    var bar = h('div', { class: 'sx-trashbar', role: 'status' },
      h('span', { class: 'sx-trashtext' }, erased ? '방금 기록을 지웠어요. 하루 동안은 되돌릴 수 있어요.' : '방금 기록을 불러왔어요. 하루 동안은 되돌릴 수 있어요.'),
      h('span', { class: 'sx-trashbtns' },
        h('button', { class: 'sx-btn sx-small', type: 'button', onclick: undoTrash }, '되돌리기'),
        h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () {
          GSN.store.remove('trash');
          if (bar.parentNode) bar.parentNode.removeChild(bar);
        } }, erased ? '완전히 지우기' : '이대로 두기')));
    return bar;
  }

  /* ---- 파일로 저장·다른 기기로 보내기 ---- */
  function backupName(ext) { return '기술사훈련_백업_' + yymmdd(GSN.today()) + ext; }

  function saveBackupFile() {
    var b = collectBackup();
    if (!Object.keys(b.data).length) { GSN.toast('저장할 기록이 아직 없어요.', 'info'); return false; }
    var fname = backupName('.json');
    GSN.download(fname, JSON.stringify(b, null, 1), 'application/json');
    saveSettings({ lastBackup: GSN.today() });
    GSN.toast(fname.replace(/\.json$/, '') + ' 파일을 저장했어요. 휴대폰은 「내 파일」의 다운로드 폴더, PC는 브라우저의 다운로드 폴더에 있어요.', 'ok');
    return true;
  }

  function canShareBackup() {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File !== 'function') return false;
      return !!navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] });
    } catch (e) { return false; }
  }

  function shareBackupFile(after) {
    var b = collectBackup();
    if (!Object.keys(b.data).length) { GSN.toast('보낼 기록이 아직 없어요.', 'info'); return; }
    var file = new File([JSON.stringify(b, null, 1)], backupName('.txt'), { type: 'text/plain' });
    var p;
    try { p = navigator.share({ files: [file], title: '기술사 훈련 기록' }); } catch (e) { p = Promise.reject(e); }
    p.then(function () {
      saveSettings({ lastBackup: GSN.today() });
      GSN.toast('다른 기기로 보냈어요. 새 기기에서 앱을 열고 「백업 파일 불러오기」를 눌러 주세요.', 'ok');
      if (after) after();
    }, function (e) {
      if (e && e.name === 'AbortError') return;
      GSN.toast('보내지 못했어요. 「백업 파일 저장」으로 저장한 뒤 직접 보내 주세요.', 'err');
    });
  }
  GSN.screensUtil.collectBackup = collectBackup;

  /* ------------------------------------------------------------------ 알림 파일(.ics) */
  function utf8len(ch) {
    var c = ch.codePointAt(0);
    return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  function foldLine(line) {
    var out = [], cur = '', n = 0, ch, l;
    for (var i = 0; i < line.length;) {
      var cp = line.codePointAt(i);
      ch = String.fromCodePoint(cp);
      i += ch.length;
      l = utf8len(ch);
      if (n + l > 75) { out.push(cur); cur = ' ' + ch; n = 1 + l; }
      else { cur += ch; n += l; }
    }
    out.push(cur);
    return out.join('\r\n');
  }
  function icsEscape(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function utcStamp(d) {
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  }

  // 공개 주소일 때만 주소를 돌려준다. file:, localhost, 127.0.0.1, ::1, 사설 IP 는 빈 글
  function publicUrl() {
    if (!/^https?:$/.test(location.protocol)) return '';
    var host = String(location.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || /\.localhost$/.test(host) || host === '::1' || host === '0.0.0.0') return '';
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return '';
    var m = /^172\.(\d+)\./.exec(host);
    if (m && +m[1] >= 16 && +m[1] <= 31) return '';
    if (/^169\.254\./.test(host) || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return '';
    return location.href.split('#')[0];
  }

  // time : 'HH:MM', today : 'YYYY-MM-DD', url : 선택
  function buildIcs(time, today, url) {
    var m = /^(\d{2}):(\d{2})$/.exec(time || '');
    var hh = m ? m[1] : '07', mm = m ? m[2] : '30';
    var desc = '기술사 논술 훈련 — 오늘 10분' + (url ? ' ' + url : '');
    var uid = 'gsn10-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + '@gsn10.local';
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//gsn10//ESSAY-TRAINING//KO',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + uid,
      'DTSTAMP:' + utcStamp(new Date()),
      'DTSTART:' + String(today).replace(/-/g, '') + 'T' + hh + mm + '00',
      'DURATION:PT10M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:' + icsEscape('기술사 논술 훈련 — 오늘 10분'),
      'DESCRIPTION:' + icsEscape(desc),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + icsEscape('기술사 논술 훈련 — 오늘 10분'),
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ];
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }
  GSN.screensUtil.buildIcs = buildIcs;
  GSN.screensUtil.collectBackup = collectBackup;

  /* ------------------------------------------------------------------ 텔레그램 */
  function telegramSend(text, token, chatId) {
    token = String(token || '').trim();
    chatId = String(chatId || '').trim();
    if (!token || !chatId) return Promise.resolve(false);
    var body = new URLSearchParams();
    body.set('chat_id', chatId);
    body.set('text', String(text).slice(0, 4000));
    return fetch('https://api.telegram.org/bot' + encodeURIComponent(token).replace(/%3A/gi, ':') + '/sendMessage', { method: 'POST', body: body })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (j) { return !!(j && j.ok); })
      .catch(function () { return false; });
  }

  function todayMessage() {
    var P = GSN.progress(), today = GSN.today();
    var q = (P.today && P.today.date === today && P.today.queue) ? P.today.queue : [];
    var lines = ['기술사 논술 훈련 — 오늘 문항 (' + GSN.fmtDate(today) + ')'];
    if (!q.length) {
      lines.push('아직 오늘 목록이 만들어지지 않았어요. 앱에서 "오늘 훈련 시작"을 눌러 주세요.');
    } else {
      q.forEach(function (id, i) {
        var it = itemById(id);
        if (it) lines.push((i + 1) + '. [' + fieldOf(it.field).name + '] ' + typeName(it.type) + ' ' + (it.points || '') + '점\n' + it.question);
      });
    }
    return lines.join('\n\n');
  }

  var FAIL_MSG = '텔레그램에 보내지 못했어요. 접속 키와 채팅 번호를 확인해 주세요.';

  GSN.telegram = {
    send: function (text) {
      var t = GSN.settings().telegram || {};
      return telegramSend(text, t.token, t.chatId);
    },
    sendToday: function () {
      var t = GSN.settings().telegram || {};
      return telegramSend(todayMessage(), t.token, t.chatId);
    }
  };

  /* ------------------------------------------------------------------ 설정 화면 */
  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(new Error('read')); };
      r.readAsText(file, 'utf-8');
    });
  }

  function pickFile(accept, onText) {
    var inp = h('input', { type: 'file', accept: accept, class: 'sx-hidden', 'aria-hidden': 'true', tabindex: '-1' });
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      if (!f) return;
      readFileText(f).then(onText, function () { GSN.toast('파일을 읽지 못했어요. 다시 골라 주세요.', 'err'); });
    });
    document.body.appendChild(inp);
    inp.click();
  }

  function localDateOf(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }

  function selectNum(values, current, unit, onPick) {
    var vals = values.slice();
    if (current && vals.indexOf(current) === -1) { vals.push(current); vals.sort(function (a, b) { return a - b; }); }
    var sel = h('select', { class: 'sx-select', onchange: function () { onPick(Number(sel.value)); } },
      vals.map(function (v) { return h('option', { value: String(v), selected: v === current }, v + unit); }));
    return sel;
  }

  // 접히는 구역. 닫혀 있을 때도 제목 줄 아래에 지금 값을 한 줄로 보인다
  var foldOpen = {};
  function fold(key, title, valueText, kids) {
    var val = h('span', { class: 'sx-foldval' }, valueText);
    var det = h('details', { class: 'sx-fold', id: 'sx-sec-' + key, open: !!foldOpen[key] },
      h('summary', { class: 'sx-foldsum' }, h('span', { class: 'sx-foldtitle' }, title), val),
      h('div', { class: 'sx-foldbody' }, kids));
    det.addEventListener('toggle', function () { foldOpen[key] = det.open; });
    return { el: det, setVal: function (t) { val.textContent = t; } };
  }

  function settingsDaily(S) {
    return h('section', { class: 'sx-card', id: 'sx-sec-train' },
      h('h2', { class: 'sx-h2' }, '훈련'),
      field('하루 문항 수', h('div', { class: 'sx-segcol' }, choice([{ value: 2, label: '2문항, 6~9분' }, { value: 3, label: '3문항, 9~15분' }, { value: 4, label: '4문항, 12~20분' }], S.dailyCount, function (v) { saveSettings({ dailyCount: v }); }, '하루 문항 수')),
        '풀이 시간에 따라 달라져요.'),
      field('시험처럼 쓰기 시간', h('div', { class: 'sx-twocol' },
        h('label', { class: 'sx-mini' }, '논술 ', selectNum([10, 15, 20, 25, 30, 35, 40], S.essayMin, '분', function (v) { saveSettings({ essayMin: v }); })),
        h('label', { class: 'sx-mini' }, '단답 ', selectNum([5, 8, 10, 12, 15, 20], S.shortMin, '분', function (v) { saveSettings({ shortMin: v }); }))),
        '「시험처럼 쓰기」에서 재는 시간이에요. 시간이 지나도 쓰기는 막지 않아요.'),
      field('듣기 속도', choice([{ value: 0.9, label: '느리게' }, { value: 1.0, label: '보통' }, { value: 1.2, label: '빠르게' }], Number(S.speechRate) || 1.0, function (v) { saveSettings({ speechRate: v }); }, '듣기 속도')));
  }

  function settingsGrade(S, draw) {
    var G = GSN.grade, has = G.hasPass();
    return h('section', { class: 'sx-card', id: 'sx-sec-grade' }, h('h2', { class: 'sx-h2' }, '채점'),
      field('답을 확인하는 방법', h('div', { class: 'sx-segcol' }, choice([{ value: 'ai', label: '다 풀고 한꺼번에 채점받기' }, { value: 'self', label: '문항마다 스스로 비교하기' }], G.on() ? 'ai' : 'self', function (v) { saveSettings({ gradeMode: v }); }, '답을 확인하는 방법')),
        '채점받으면 문항과 답안만 구글 AI로 보내져요. 스스로 비교하면 아무것도 보내지 않아요.'),
      field('채점 비밀번호', h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-btn', type: 'button', onclick: function () { G.askPass('', '저장하기').then(function (v) { if (v) { GSN.toast('비밀번호를 저장했어요.', 'ok'); draw(); } }); } }, has ? '바꾸기' : '비밀번호 넣기'),
        has ? h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () { G.forgetPass(); GSN.toast('비밀번호를 지웠어요.', 'ok'); draw(); } }, '지우기') : null),
        has ? '이 기기에 저장돼 있어요. 백업 파일에는 넣지 않아요.' : '처음 채점받을 때 넣어도 돼요. 이 기기에만 저장돼요.'));
  }

  function settingsLook(S) {
    var big = h('input', { type: 'checkbox', checked: !!S.bigText, onchange: function () { saveSettings({ bigText: big.checked }); } });
    return section('보기', null,
      h('label', { class: 'sx-check' }, big, h('span', null, '글자 크게 보기')),
      field('화면 밝기', choice([{ value: 'auto', label: '기기 설정 따름' }, { value: 'light', label: '밝게' }, { value: 'dark', label: '어둡게' }], S.theme || 'auto', function (v) { saveSettings({ theme: v }); }, '화면 밝기')));
  }

  function settingsExam(S, draw) {
    var pk = pack(), sched = (pk.examSchedule || []).filter(function (e) { return e && e.date; });
    var dd = GSN.dday && GSN.dday();
    var kids = [];
    kids.push(h('p', { class: 'sx-big' }, dd ? (dd.past ? '정한 시험일(' + dotDate(dd.date) + ')이 지났어요. 새 시험일을 정해 주세요.' : ddayText(dd)) : '시험일을 정하면 홈에 남은 날이 보여요.'));
    var dateInp = h('input', {
      type: 'date', class: 'sx-input', value: S.examDate || '',
      onchange: function () { saveSettings({ examDate: dateInp.value || null, examRound: null }); draw(); }
    });
    if (sched.length) {
      var sel = h('select', { class: 'sx-select', onchange: function () {
        var r = sel.value;
        if (!r) { return; }
        var e = sched.filter(function (x) { return String(x.round) === r; })[0];
        if (e) { saveSettings({ examRound: e.round, examDate: e.date }); draw(); }
      } },
      h('option', { value: '' }, '회차를 고르세요'),
      sched.map(function (e) { return h('option', { value: String(e.round), selected: S.examRound === e.round }, (e.label || ('제' + e.round + '회')) + ' (' + dotDate(e.date) + ')'); }));
      kids.push(field('시험 회차', sel));
      var cur = sched.filter(function (x) { return x.round === S.examRound; })[0];
      if (cur && (cur.source || cur.checkedAt)) {
        kids.push(h('p', { class: 'sx-hint' }, '출처 : ' + (cur.source || '') + (cur.checkedAt ? ' (확인일 ' + dotDate(cur.checkedAt) + ')' : '') + '. 시험일은 바뀔 수 있으니 공식 공고를 한 번 더 확인해 주세요.'));
      }
    }
    kids.push(field('날짜 직접 입력', dateInp));
    if (S.examDate) {
      kids.push(h('button', { class: 'sx-btn', type: 'button', onclick: function () { saveSettings({ examDate: null, examRound: null }); draw(); } }, '시험일 지우기'));
    }
    var sec = section('목표 시험일', '정하지 않아도 돼요.', kids);
    sec.id = 'sx-sec-exam';
    return sec;
  }

  function settingsReminder(S) {
    var time = h('input', { type: 'time', class: 'sx-input sx-time', value: S.reminderTime || '07:30', 'aria-label': '알림 시각' });
    var f = fold('reminder', '매일 알림', '매일 ' + (S.reminderTime || '07:30'), [
      h('p', { class: 'sx-hint' }, '누르면 달력 파일이 내려받아져요. 그 파일을 열어 달력에 추가하면 매일 알려 줘요.'),
      field('알림 시각', time),
      h('button', { class: 'sx-btn', type: 'button', onclick: function () {
        var t = time.value || '07:30';
        saveSettings({ reminderTime: t });
        var url = publicUrl();
        GSN.download('기술사훈련_매일알림.ics', buildIcs(t, GSN.today(), url), 'text/calendar');
        GSN.toast('달력 파일을 내려받았어요. 다음에는 내려받은 파일을 열어 달력에 추가해 주세요.', 'ok');
      } }, '달력에 매일 알림 넣기'),
      h('p', { class: 'sx-hint' }, '알림을 끄려면 달력에서 이 일정을 지우면 돼요.')]);
    time.addEventListener('change', function () { if (time.value) { saveSettings({ reminderTime: time.value }); f.setVal('매일 ' + time.value); } });
    return f.el;
  }

  function showErrors(box, errors) {
    clear(box);
    box.hidden = false;
    box.appendChild(h('p', { class: 'sx-errtitle' }, '문항 파일을 불러오지 못했어요. 아래를 고친 뒤 다시 골라 주세요.'));
    var ul = h('ul', null);
    errors.slice(0, 20).forEach(function (e) { ul.appendChild(h('li', null, String(e))); });
    if (errors.length > 20) ul.appendChild(h('li', null, '그 밖에 ' + (errors.length - 20) + '개가 더 있어요.'));
    box.appendChild(ul);
  }

  function settingsPacks(draw) {
    var list = GSN.packs.list() || [];
    var active = pack().packId;
    var errBox = h('div', { class: 'sx-errbox', role: 'alert', hidden: true });
    var ul = h('ul', { class: 'sx-list' });
    list.forEach(function (p) {
      var isActive = p.packId === active;
      ul.appendChild(h('li', { class: 'sx-packrow' },
        h('span', { class: 'sx-rowmain' },
          h('span', { class: 'sx-rowq' }, p.title || p.packId),
          h('span', { class: 'sx-rowmeta' }, '문항 ' + p.count + '개, ' + (p.builtin ? '기본 문항' : '불러온 문항'))),
        isActive
          ? h('span', { class: 'sx-state is-done' }, '쓰는 중')
          : h('button', { class: 'sx-btn sx-small', type: 'button', onclick: function () { GSN.packs.setActive(p.packId); draw(); } }, '이 문항으로 바꾸기'),
        (!p.builtin && !isActive)
          ? h('button', { class: 'sx-btn sx-small sx-danger', type: 'button', onclick: function () {
            GSN.confirm('"' + (p.title || p.packId) + '" 문항을 지울까요? 이 문항으로 푼 기록은 그대로 남아요.', '지우기').then(function (ok) {
              if (ok) { GSN.packs.remove(p.packId); draw(); }
            });
          } }, '지우기') : null));
    });

    var pk = pack();
    var basic = list.filter(function (p) { return p.builtin; })[0];
    var f = fold('packs', '다른 종목 문항 쓰기', (pk.title || '') + ' ' + packItems().length + '문항', [
      h('p', { class: 'sx-hint' }, '다른 종목을 준비한다면 한 종목의 문항을 모은 파일(문항팩)을 불러와 쓸 수 있어요.'),
      h('p', null, '지금 쓰는 문항 : ', h('b', null, pk.title || ''), ' ' + packItems().length + '문항' + (pk.lawBaseDate ? ', 법령 기준일 ' + dotDate(pk.lawBaseDate) : '')),
      ul,
      h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-btn', type: 'button', onclick: function () {
          pickFile('.json,application/json', function (text) {
            var res = GSN.packs.importJSON(text);
            if (res && res.exists) {
              var np = res.pack || {};
              GSN.confirm("'" + (np.title || np.packId) + "' 문항이 이미 있어요(" + res.oldCount + '문항에서 ' + res.newCount + '문항으로). 바꿀까요? 이 문항으로 푼 기록은 그대로 이어져요.', '바꾸기').then(function (ok) {
                if (!ok) return;
                var r2 = GSN.packs.importJSON(text, { replace: true });
                if (r2 && r2.ok) { errBox.hidden = true; GSN.toast('문항을 바꿨어요.', 'ok'); draw(); }
                else showErrors(errBox, (r2 && r2.errors) || []);
              });
              return;
            }
            if (res && res.ok) {
              errBox.hidden = true;
              GSN.toast('문항 파일을 불러왔어요.', 'ok');
              var pkg = res.pack || {};
              GSN.confirm('"' + (pkg.title || pkg.packId || '새 문항') + '" 문항으로 바꿀까요?', '바꾸기').then(function (ok) {
                if (ok && pkg.packId) GSN.packs.setActive(pkg.packId);
                draw();
              });
            } else {
              showErrors(errBox, (res && res.errors) || ['불러온 파일이 문항 파일이 아니에요. 문항 만들기 화면에서 저장한 파일을 골라 주세요.']);
            }
          });
        } }, '문항 파일 불러오기'),
        (basic && basic.packId !== active) ? h('button', { class: 'sx-btn', type: 'button', onclick: function () { GSN.packs.setActive(basic.packId); draw(); } }, '기본 문항으로 돌아가기') : null,
        h('a', { class: 'sx-btn sx-linkas', href: 'editor.html', target: '_blank', rel: 'noopener' }, '문항 만들기 열기')),
      errBox]);
    return f.el;
  }

  function settingsRecords(S, draw) {
    var last = S.lastBackup;
    var lastTxt = last ? ('마지막 백업 : ' + dotDate(String(last).slice(0, 10))) : '아직 백업한 적이 없어요.';
    var sec = section('내 기록과 기기 옮기기', null,
      h('p', { class: 'sx-lastbackup' }, lastTxt),
      h('p', { class: 'sx-hint' }, '기록은 이 기기와 이 브라우저에만 저장돼요.'),
      h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-btn', type: 'button', onclick: function () { if (saveBackupFile()) draw(); } }, '백업 파일 저장'),
        h('button', { class: 'sx-btn', type: 'button', onclick: restoreFlow }, '백업 파일 불러오기'),
        canShareBackup() ? h('button', { class: 'sx-btn', type: 'button', onclick: function () { shareBackupFile(draw); } }, '다른 기기로 보내기') : null),
      h('p', { class: 'sx-hint' }, '옮길 때는 이 기기에서 저장(또는 보내기)한 뒤, 새 기기에서 불러오면 돼요.'),
      h('p', { class: 'sx-hint' }, '백업 파일에는 내 답안이 들어 있으니 남에게 주지 마세요.'),
      h('div', { class: 'sx-actions sx-dangerzone' },
        h('button', { class: 'sx-btn sx-danger', type: 'button', onclick: eraseFlow }, '모든 기록 지우기')));
    sec.id = 'sx-sec-records';
    return sec;
  }

  // 백업에서 받을 수 있는 키만 고른다 : settings, cases, cases.seeded, telegram.lastAuto, progress.*, grades.*, packs.*
  function planRestore(b) {
    var plan = { keys: [], skipped: [] };
    Object.keys(b.data).forEach(function (k) {
      if (k.indexOf(PREFIX) !== 0) return;
      var n = k.slice(PREFIX.length), v = b.data[k];
      if (n === 'settings') { if (isPlainObj(v)) plan.keys.push(k); }
      else if (n === 'cases') { if (Array.isArray(v)) plan.keys.push(k); }
      else if (n === 'cases.seeded') { if (v === true) plan.keys.push(k); }
      else if (n === 'telegram.lastAuto') { if (v === null || typeof v === 'string') plan.keys.push(k); }
      else if (/^progress\.[^\s]{1,80}$/.test(n)) { if (isPlainObj(v)) plan.keys.push(k); }
      else if (/^grades\.[^\s]{1,80}$/.test(n)) { if (Array.isArray(v)) plan.keys.push(k); }
      else if (/^packs\.[^\s]{1,80}$/.test(n)) {
        var name = (isPlainObj(v) && (v.title || v.packId)) || n.slice(6);
        var errs = isPlainObj(v) ? GSN.packs.validate(v) : ['형식'];
        if (errs.length || v.packId !== n.slice(6)) plan.skipped.push('문항 파일 ' + name + '은 올바르지 않아 불러오지 않았어요.');
        else if (GSN.packs.isBuiltin(v.packId)) plan.skipped.push('문항 파일 ' + name + '은 기본 문항과 이름이 같아 불러오지 않았어요.');
        else plan.keys.push(k);
      }
    });
    return plan;
  }

  // 이 기기에 훈련 기록(푼 문항·공부한 날·내가 만든 사례)이 있는지
  function hasLocalRecords() {
    var yes = false;
    rawKeys().forEach(function (k) {
      var n = k.slice(PREFIX.length);
      if (n.indexOf('progress.') === 0) {
        var v = GSN.store.get(n, null);
        if (isPlainObj(v) && (Object.keys(v.items || {}).length || Object.keys(v.days || {}).length)) yes = true;
      } else if (n === 'cases') {
        var c = GSN.store.get('cases', null);
        if (Array.isArray(c) && c.some(function (x) { return x && !x.sample; })) yes = true;
      }
    });
    return yes;
  }

  function choose(text, options) {
    if (typeof GSN.choose === 'function') return GSN.choose(text, options);
    return GSN.confirm(text, options[0].label, '취소').then(function (ok) { return ok ? options[0].value : null; });
  }

  function applyRestore(b, plan, mode) {
    saveTrash('restore').then(function (go) {
      if (!go) return;
      var curTg = Object.assign({ token: '', chatId: '', autoDaily: false }, GSN.settings().telegram || {});
      var failed = 0;
      var merge = mode === 'merge';
      plan.keys.filter(function (k) { return k !== PREFIX + 'settings'; }).forEach(function (k) {
        var n = k.slice(PREFIX.length), v = b.data[k];
        if (merge) {
          if (n.indexOf('progress.') === 0) v = mergeProgress(GSN.store.get(n, null), v, GSN.today());
          else if (n.indexOf('grades.') === 0) v = GSN.grade.merge(GSN.store.get(n, null), v);
          else if (n === 'cases') { var mine = GSN.store.get('cases', null); if (Array.isArray(mine)) v = mergeCases(mine, v); }
          else if (n.indexOf('packs.') === 0) { if (GSN.store.get(n, null)) return; }
          else if (n === 'telegram.lastAuto') return;
        }
        if (!GSN.store.set(n, v) && GSN.store.available()) failed++;
      });
      if (plan.keys.indexOf(PREFIX + 'settings') !== -1 && !(merge && isPlainObj(GSN.store.get('settings', null)))) {
        var st = JSON.parse(JSON.stringify(b.data[PREFIX + 'settings']));
        st.onboarded = true;
        st.telegram = curTg; // 남의 접속 정보가 들어오지 않게 이 기기 값을 그대로 둔다
        var list = [];
        try { list = GSN.packs.list() || []; } catch (e) { list = []; }
        var ids = list.map(function (p) { return p.packId; });
        if (ids.indexOf(st.activePackId) === -1) {
          var base = list.filter(function (p) { return p.builtin; })[0];
          st.activePackId = base ? base.packId : '';
        }
        if (!GSN.store.set('settings', st) && GSN.store.available()) failed++;
      }
      if (failed) { GSN.toast('일부 기록을 저장하지 못했어요. 저장 공간을 확인해 주세요.', 'err'); return; }
      if (!GSN.store.available()) {
        GSN.toast('이 브라우저는 기록 저장이 막혀 있어 지금 열려 있는 동안만 불러왔어요.', 'info');
        GSN.go('home');
        return;
      }
      GSN.toast((merge ? '두 기록을 합쳤어요.' : '백업 파일의 기록으로 바꿨어요.') + (plan.skipped.length ? ' ' + plan.skipped.join(' ') : '')+ ' 오늘 화면을 열어요.', plan.skipped.length ? 'err' : 'ok');
      if (!(GSN.store.get('settings', null) || {}).onboarded) saveSettings({ onboarded: true });
      // 결과가 바로 보이게 오늘 화면 맨 위(되돌리기 줄이 있는 곳)로 연다
      setTimeout(function () { try { history.replaceState(null, '', '#/home'); } catch (e) { /* 무시 */ } location.reload(); }, plan.skipped.length ? 3500 : 900);
    });
  }

  function restoreFlow() {
    pickFile('.json,.txt,application/json,text/plain', function (text) {
      var res = checkBackup(text);
      if (res.error) { GSN.toast(res.error, 'err'); return; }
      var b = res.backup, plan = planRestore(b), keys = plan.keys;
      if (!keys.length) { GSN.toast(plan.skipped.length ? plan.skipped.join(' ') : '백업 파일 안에 불러올 기록이 없어요.', 'err'); return; }
      if (!hasLocalRecords()) { applyRestore(b, plan, 'replace'); return; }
      var d = /^\d{4}-\d{2}-\d{2}$/.test(String(b.savedDate || '')) ? b.savedDate : (b.savedAt ? localDateOf(b.savedAt) : '');
      var when = d ? dotDate(d) + ' 저장' : '저장한 날짜를 알 수 없음';
      var msg = '백업 파일(' + when + ')과 이 기기 모두 기록이 있어요. 합치면 두 쪽 기록이 모두 남아요. 바꾸면 이 기기의 기록이 백업 파일의 기록으로 바뀌어요. 어느 쪽이든 하루 동안은 되돌릴 수 있어요. 텔레그램 연결 정보는 이 기기 것을 그대로 써요.';
      choose(msg, [
        { label: '합치기(추천)', value: 'merge', primary: true },
        { label: '백업 파일의 기록으로 바꾸기', value: 'replace', danger: true },
        { label: '취소', value: null }
      ]).then(function (pick) {
        if (pick === 'merge' || pick === 'replace') applyRestore(b, plan, pick);
      });
    });
  }

  function eraseFlow() {
    var hasTg = !!((GSN.settings().telegram || {}).token);
    GSN.confirm('이 기기의 모든 훈련 기록(푼 기록, 설정, 내 사례, 메모)을 지워요. 하루 동안은 되돌릴 수 있어요. 불러온 문항 파일은 남겨 둬요.' + (hasTg ? ' 텔레그램 연결 정보는 되돌릴 수 없어서 다시 넣어야 해요.' : ''), '모든 기록 지우기').then(function (ok) {
      if (!ok) return;
      saveTrash('erase').then(function (go) {
        if (!go) return;
        rawKeys().forEach(function (k) {
          var n = k.slice(PREFIX.length);
          if (n.indexOf('packs.') === 0 || n === 'trash') return;
          GSN.store.remove(n);
        });
        GSN.toast('모든 기록을 지웠어요. 화면을 다시 열어요.', 'ok');
        setTimeout(function () { location.href = location.href.split('#')[0]; }, 700);
      });
    });
  }

  function settingsTelegram(S) {
    var T = S.telegram || { token: '', chatId: '', autoDaily: false };
    var token = h('input', { type: 'password', class: 'sx-input', value: T.token || '', autocomplete: 'off', placeholder: '텔레그램 봇 접속 키', 'aria-label': '텔레그램 봇 접속 키' });
    var chat = h('input', { type: 'text', class: 'sx-input', value: T.chatId || '', autocomplete: 'off', placeholder: '채팅 번호', inputmode: 'numeric', 'aria-label': '텔레그램 채팅 번호' });
    var auto = h('input', { type: 'checkbox', checked: !!T.autoDaily });
    var status = h('p', { class: 'sx-status', 'aria-live': 'polite' });
    function current() { return { token: token.value.trim(), chatId: chat.value.trim(), autoDaily: auto.checked }; }
    function summaryText(c) { return (c.token && c.chatId) ? (c.autoDaily ? '하루 한 번 자동으로 받음' : '연결해 둠') : '쓰지 않음'; }
    var f = fold('telegram', '텔레그램으로 받기(선택)', summaryText(T), [
      h('p', { class: 'sx-hint' }, '내 텔레그램 봇을 만들어 접속 키와 채팅 번호를 넣으면 오늘 문항을 텔레그램으로 받을 수 있어요.'),
      h('p', { class: 'sx-hint' }, '접속 키는 이 기기에만 저장되고 백업 파일에는 들어가지 않아요. 여럿이 쓰는 PC에서는 넣지 마세요.'),
      field('봇 접속 키', token), field('채팅 번호', chat),
      h('label', { class: 'sx-check' }, auto, h('span', null, '앱을 열 때 하루 한 번 오늘 문항 보내기')),
      h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-btn', type: 'button', onclick: function () {
          GSN.saveSettings({ telegram: current() });
          status.textContent = '저장했어요.';
          status.className = 'sx-status is-ok';
          f.setVal(summaryText(current()));
        } }, '저장'),
        h('button', { class: 'sx-btn', type: 'button', onclick: function () {
          var c = current();
          status.className = 'sx-status';
          status.textContent = '보내는 중이에요.';
          telegramSend('기술사 논술 훈련 : 연결 확인용 글이에요. 이 글이 보이면 설정이 맞아요.', c.token, c.chatId).then(function (ok) {
            status.textContent = ok ? '보냈어요. 텔레그램을 확인해 주세요.' : FAIL_MSG;
            status.className = 'sx-status ' + (ok ? 'is-ok' : 'is-err');
          });
        } }, '연결 확인용 한 번 보내기'),
        h('button', { class: 'sx-btn', type: 'button', onclick: function () {
          var c = current();
          status.className = 'sx-status';
          status.textContent = '보내는 중이에요.';
          telegramSend(todayMessage(), c.token, c.chatId).then(function (ok) {
            status.textContent = ok ? '오늘 문항을 보냈어요.' : FAIL_MSG;
            status.className = 'sx-status ' + (ok ? 'is-ok' : 'is-err');
          });
        } }, '오늘 문항 보내기')),
      status]);
    return f.el;
  }

  mountScreen('settings', { title: '설정', tab: 'settings' }, function (root, params, draw) {
    var S = GSN.settings();
    var tb = trashBar();
    if (tb) root.appendChild(tb);
    root.appendChild(pageHead('설정'));
    var openKey = params.open === 'pack' ? 'packs' : params.open;
    if (openKey && !params.__opened) { foldOpen[openKey] = true; }
    root.appendChild(settingsDaily(S));
    if (GSN.grade) root.appendChild(settingsGrade(S, draw));
    root.appendChild(settingsLook(S));
    root.appendChild(settingsExam(S, draw));
    root.appendChild(settingsRecords(S, draw));
    root.appendChild(settingsReminder(S));
    root.appendChild(settingsPacks(draw));
    root.appendChild(settingsTelegram(S));
    root.appendChild(section('도움말', null,
      h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-btn', type: 'button', onclick: function () { GSN.go('help'); } }, '쓰는 방법 보기'),
        h('button', { class: 'sx-btn', type: 'button', onclick: function () { GSN.go('onboarding', { replay: '1' }); } }, '처음 안내 다시 보기'),
        h('button', { class: 'sx-btn', type: 'button', onclick: function () { GSN.go('about'); } }, '이 앱에 대해'))));
    if (openKey && !params.__opened) {
      params.__opened = true;
      setTimeout(function () {
        var el = document.getElementById('sx-sec-' + openKey);
        if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'start' }); } catch (e) { /* 무시 */ } }
      }, 80);
    }
  });

  /* ------------------------------------------------------------------ 내 사례 카드 */
  var DEFAULT_KINDS = ['군기본계획', '공업지역기본계획', '관리지역 세분(군관리계획)', '도시개발(환지)', '경제자유구역', '탄소중립 계획', '지구단위계획', '정비사업', '기타'];

  function kindNames() {
    var list = [];
    try { list = GSN.packs.practiceKinds() || []; } catch (e) { list = []; }
    var names = list.map(function (k) { return typeof k === 'string' ? k : (k && (k.name || k.label || k.id)); }).filter(Boolean);
    if (!names.length) names = DEFAULT_KINDS.slice();
    if (names.indexOf('기타') === -1) names.push('기타');
    return names;
  }

  // 카드 한 장을 같은 이름으로 읽기(예시 카드의 이름이 조금 달라도 읽힘). 저장할 때는 아래 이름으로 쓴다.
  function normCase(c) {
    var s = c.sentences || c.lines || c.phrases || [];
    if (typeof s === 'string') s = s.split(/\n+/);
    return {
      id: c.id,
      title: c.title || c.name || '',
      kind: c.kind || c.practiceKind || c.type || '기타',
      summary: c.summary || c.oneLine || '',
      sentences: s.filter(Boolean),
      field: c.field || c.fieldId || '',
      sample: !!c.sample || /^예시/.test(c.title || c.name || '')
    };
  }

  // 예시 카드는 'cases' 기록이 처음 만들어질 때 한 번만 들어간다. 다 지워 빈 목록이 되어도 다시 넣지 않는다.
  function loadCases() {
    var existed = Array.isArray(GSN.store.get('cases', null));
    var cs = GSN.cases() || [];
    if (!existed) {
      var changed = false;
      cs = cs.map(function (c, i) {
        var n = normCase(c);
        if (!n.id || !n.sample) changed = true;
        return Object.assign({}, c, { id: n.id || ('sample-' + (i + 1)), sample: true });
      });
      if (changed || cs.length) GSN.saveCases(cs);
    }
    if (!GSN.store.get('cases.seeded', false)) GSN.store.set('cases.seeded', true);
    return cs;
  }

  var caseFilter = '';
  var CASE_DRAFT = 'cases.draft';

  function caseDraftHasText(d) {
    if (!isPlainObj(d)) return false;
    return !!((d.title && String(d.title).trim()) || (d.summary && String(d.summary).trim()) ||
      (Array.isArray(d.sentences) && d.sentences.some(function (s) { return s && String(s).trim(); })));
  }

  mountScreen('cases', { title: '내 사례', tab: 'items' }, function (root, params, draw) {
    var cs = loadCases();
    var editing = null; // null | 'new' | 카드 id
    var kinds = kindNames();
    var pk = pack();
    var resumed = false;

    // 쓰던 글이 남아 있으면 그 자리에서 다시 연다
    var dr = GSN.store.get(CASE_DRAFT, null);
    if (caseDraftHasText(dr)) {
      var exists = dr.editing && dr.editing !== 'new' && cs.some(function (c) { return c.id === dr.editing; });
      editing = exists ? dr.editing : 'new';
      resumed = true;
    }

    root.appendChild(pageHead('내 사례'));
    root.appendChild(h('div', { class: 'sx-tabs', role: 'tablist' },
      h('button', { class: 'sx-tabbtn', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: function () { GSN.go('items'); } }, '문항'),
      h('button', { class: 'sx-tabbtn', type: 'button', role: 'tab', 'aria-selected': 'true' }, '내 사례')));
    root.appendChild(h('p', { class: 'sx-hint' }, '내 실무 경험을 답안에 쓸 문장으로 적어 두는 곳이에요. 훈련 중 「틀·내 사례 넣기」에서 골라 넣을 수 있어요.'));
    root.appendChild(h('p', { class: 'sx-hint' }, '실제 사업명이나 발주처는 적지 않는 게 좋아요. 카드는 이 기기에만 저장돼요.'));

    var holder = h('div', { class: 'sx-casearea' });
    root.appendChild(holder);
    var lastSavedId = null;
    var undoToast = typeof GSN.toastNext === 'function'; // 되돌리기 단추가 달린 알림을 쓸 수 있는 앱일 때만

    function save(arr) {
      if (GSN.saveCases(arr) === false) return false;
      return true;
    }
    function closeForm() { GSN.store.remove(CASE_DRAFT); editing = null; resumed = false; render(); }

    function deleteCard(c) {
      var idx = -1;
      cs.forEach(function (x, i) { if (x.id === c.id) idx = i; });
      var removed = cs[idx];
      cs = cs.filter(function (x) { return x.id !== c.id; });
      if (save(cs)) {
        GSN.toast('카드를 지웠어요.', 'ok', {
          action: '되돌리기',
          onAction: function () {
            var back = cs.slice();
            back.splice(Math.min(Math.max(idx, 0), back.length), 0, removed);
            cs = back;
            save(cs);
            render();
          }
        });
      }
      render();
    }

    function render() {
      clear(holder);
      if (editing) { holder.appendChild(formEl()); return; }
      holder.appendChild(h('button', { class: 'sx-primary', type: 'button', onclick: function () { editing = 'new'; render(); } }, '사례 카드 만들기'));
      var present = [];
      cs.forEach(function (c) { var k = normCase(c).kind; if (present.indexOf(k) === -1) present.push(k); });
      if (present.length > 1) {
        var row = h('div', { class: 'sx-chiprow', role: 'group', 'aria-label': '실무 종류' }, h('span', { class: 'sx-chiplabel' }, '실무 종류'));
        [''].concat(present).forEach(function (k) {
          row.appendChild(h('button', { type: 'button', class: 'sx-chip', 'aria-pressed': String(caseFilter === k), onclick: function () { caseFilter = k; render(); } }, k || '전체'));
        });
        holder.appendChild(row);
      }
      var shown = cs.map(normCase).filter(function (c) { return !caseFilter || c.kind === caseFilter; });
      // 내가 만든 카드를 예시 카드 위에 둔다(같은 쪽끼리는 저장 순서 그대로)
      shown = shown.filter(function (c) { return !c.sample; }).concat(shown.filter(function (c) { return c.sample; }));
      if (!cs.length) {
        holder.appendChild(h('div', { class: 'sx-empty' }, h('p', null, '아직 사례 카드가 없어요. 「사례 카드 만들기」로 내 실무 경험을 한두 장 적어 보세요.')));
        return;
      }
      shown.forEach(function (c) {
        var f = c.field ? fieldOf(c.field) : null;
        holder.appendChild(h('article', { class: 'sx-case' + (c.id === lastSavedId ? ' is-saved' : ''), 'data-caseid': c.id },
          h('div', { class: 'sx-casehead' },
            h('h3', { class: 'sx-casetitle' }, c.title || '(제목 없음)'),
            c.sample ? h('span', { class: 'sx-badge' }, '예시') : null),
          h('p', { class: 'sx-rowmeta sx-itemmeta' }, h('span', { class: 'sx-metaname' }, c.kind), f ? [dot(f.color), h('span', { class: 'sx-metaname' }, f.name)] : null),
          c.summary ? h('p', { class: 'sx-casesum' }, c.summary) : null,
          c.sentences.length ? h('ul', { class: 'sx-casesent' }, c.sentences.map(function (s) { return h('li', null, s); })) : null,
          h('div', { class: 'sx-actions' },
            h('button', { class: 'sx-btn sx-small', type: 'button', onclick: function () { editing = c.id; render(); } }, '고치기'),
            h('button', { class: 'sx-btn sx-small sx-danger', type: 'button', onclick: function () {
              if (undoToast) { deleteCard(c); return; }
              GSN.confirm('"' + (c.title || '이 카드') + '" 카드를 지울까요?', '지우기').then(function (ok) { if (ok) deleteCard(c); });
            } }, '지우기'))));
      });
      if (cs.length && !shown.length) holder.appendChild(h('div', { class: 'sx-empty' }, h('p', null, '이 실무 종류의 카드가 없어요.')));
      if (lastSavedId) {
        var savedId = lastSavedId; lastSavedId = null;
        var arts = holder.querySelectorAll('article.sx-case');
        for (var ai = 0; ai < arts.length; ai++) {
          if (arts[ai].getAttribute('data-caseid') === savedId) {
            var el = arts[ai];
            try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* 무시 */ }
            setTimeout(function () { el.classList.remove('is-saved'); }, 2600);
            break;
          }
        }
      }
    }

    function formEl() {
      var orig = editing === 'new' ? null : cs.filter(function (c) { return c.id === editing; })[0];
      var cur = orig ? normCase(orig) : { id: null, title: '', kind: '기타', summary: '', sentences: [], field: '', sample: false };
      var init = { title: cur.title, kind: cur.kind, summary: cur.summary, sentences: [cur.sentences[0] || '', cur.sentences[1] || '', cur.sentences[2] || ''], field: cur.field };
      var draft = GSN.store.get(CASE_DRAFT, null);
      var fromDraft = false;
      if (resumed && caseDraftHasText(draft) && (draft.editing === editing || (editing === 'new' && !orig))) {
        fromDraft = true;
        cur = Object.assign({}, cur, { title: String(draft.title || ''), kind: draft.kind || cur.kind, summary: String(draft.summary || ''), field: draft.field || '',
          sentences: (Array.isArray(draft.sentences) ? draft.sentences : []).map(String) });
      }
      var title = h('input', { type: 'text', class: 'sx-input', value: cur.title, maxlength: '60', placeholder: '예 : ○○군 기본계획(가상)' });
      var kindSel = h('select', { class: 'sx-select' }, (kinds.indexOf(cur.kind) === -1 ? kinds.concat([cur.kind]) : kinds).map(function (k) { return h('option', { value: k, selected: k === cur.kind }, k); }));
      var sum = h('input', { type: 'text', class: 'sx-input', value: cur.summary, maxlength: '120', placeholder: '한 줄로 어떤 일이었는지' });
      var sents = [0, 1, 2].map(function (i) {
        return h('textarea', { class: 'sx-input sx-area', rows: '2', placeholder: i < 2 ? '답안에 쓸 문장 ' + (i + 1) : '답안에 쓸 문장 3 (선택)' }, '');
      });
      sents.forEach(function (t, i) { t.value = cur.sentences[i] || ''; });
      var fSel = h('select', { class: 'sx-select' },
        h('option', { value: '' }, '관련 분야 없음'),
        (pk.fields || []).map(function (f) { return h('option', { value: f.id, selected: f.id === cur.field }, f.name); }));
      var err = h('p', { class: 'sx-err', role: 'alert' });
      function values() {
        return { title: title.value.trim(), kind: kindSel.value, summary: sum.value.trim(), sentences: sents.map(function (x) { return x.value.trim(); }), field: fSel.value };
      }
      function dirty() {
        var v = values();
        if (v.title !== String(init.title).trim() || v.summary !== String(init.summary).trim() || v.field !== init.field) return true;
        if (orig && v.kind !== init.kind) return true;
        return v.sentences.some(function (s, i) { return s !== String(init.sentences[i] || '').trim(); });
      }
      function persist() {
        var v = values();
        GSN.store.set(CASE_DRAFT, { editing: editing, title: v.title, kind: v.kind, summary: v.summary, sentences: v.sentences, field: v.field, at: Date.now() });
      }
      [title, kindSel, sum, fSel].concat(sents).forEach(function (el) {
        el.addEventListener('input', persist);
        el.addEventListener('change', persist);
      });
      return h('form', { class: 'sx-card sx-form', onsubmit: function (ev) {
        ev.preventDefault();
        var t = title.value.trim();
        var ss = sents.map(function (x) { return x.value.trim(); }).filter(Boolean);
        if (!t) { err.textContent = '제목을 적어 주세요.'; title.focus(); return; }
        if (!ss.length) { err.textContent = '답안에 쓸 문장을 한 개 이상 적어 주세요. 2~3개를 권해요.'; sents[0].focus(); return; }
        var next = Object.assign({}, orig || {}, {
          id: cur.id || ('case-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
          title: t, kind: kindSel.value, summary: sum.value.trim(), sentences: ss, field: fSel.value,
          sample: orig ? !!normCase(orig).sample && t === init.title : false
        });
        var arr = orig ? cs.map(function (x) { return x.id === orig.id ? next : x; }) : cs.concat([next]);
        if (save(arr)) { cs = arr; GSN.toast('카드를 저장했어요.', 'ok'); GSN.store.remove(CASE_DRAFT); editing = null; resumed = false; lastSavedId = next.id; render(); }
      } },
      h('h2', { class: 'sx-h2' }, orig ? '카드 고치기' : '새 사례 카드'),
      fromDraft ? h('p', { class: 'sx-hint' }, '쓰던 글을 그대로 불러왔어요.') : null,
      field('제목', title, '실제 사업명 대신 「○○군 기본계획」처럼 적는 걸 권해요.'),
      field('실무 종류', kindSel, '문항과 이어진 실무 종류의 카드가 훈련 중 「틀·내 사례 넣기」 목록 위에 보여요.'), field('한 줄 요약', sum),
      h('div', { class: 'sx-field' }, h('span', { class: 'sx-label' }, '답안에 쓸 문장 (2~3개)'), sents),
      field('관련 분야', fSel, '문항 분야와 맞춰 두는 참고용 분류예요.'), err,
      h('div', { class: 'sx-actions' },
        h('button', { class: 'sx-primary sx-inline', type: 'submit' }, '저장'),
        h('button', { class: 'sx-btn', type: 'button', onclick: function () {
          if (!dirty()) { closeForm(); return; }
          GSN.confirm('쓴 내용을 버릴까요?', '버리기', '계속 쓰기').then(function (ok) { if (ok) closeForm(); });
        } }, '취소')));
    }
    render();
  });

  /* ------------------------------------------------------------------ 처음 사용 안내(한 장) */
  mountScreen('onboarding', { title: '처음 안내', tab: null }, function (root, params) {
    var replay = !!params.replay;
    var holder = h('div', { class: 'sx-onb' });
    root.appendChild(holder);

    // 안내 화면이 뒤로 가기에 남지 않게 주소를 바꿔 끼운다
    function leave(hash) { location.replace(hash); }
    function markDone() { saveSettings({ onboarded: true }); }

    var ai = !!(GSN.grade && GSN.grade.on());
    var steps = ai ? ['핵심어 적기', '말하거나 써서 답하기', '한꺼번에 채점받기', '잊을 때쯤 다시'] : ['핵심어 적기', '목차 쓰기', '예시와 비교', '잊을 때쯤 다시'];
    holder.appendChild(h('h1', { class: 'sx-onb-title' }, ai ? '하루 10분, 답안 쓰는 연습' : '하루 10분, 목차 쓰는 연습'));
    holder.appendChild(h('p', { class: 'sx-onb-text' }, ai ? '문항을 이어서 풀고, 끝에 한 번 채점받아요.' : '문제를 보고 답안 목차를 먼저 세워 보는 연습이에요.'));
    holder.appendChild(h('ol', { class: 'sx-flow' }, steps.map(function (s, i) {
      return h('li', null, h('span', { class: 'sx-flownum', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'sx-flowtext' }, s));
    })));
    holder.appendChild(h('p', { class: 'sx-onb-note' }, '하루 3문항부터 시작해요. 설정에서 바꿀 수 있어요. 기록은 이 기기에 저장돼요.' + (ai ? ' 채점받을 때만 답안을 보내요.' : '')));
    var tb = replay ? null : trashBar();
    holder.appendChild(h('div', { class: 'sx-onb-bottom' },
      replay
        ? h('button', { class: 'sx-primary', type: 'button', onclick: function () { GSN.back(); } }, '닫기')
        : h('button', { class: 'sx-primary', type: 'button', onclick: function () { markDone(); leave('#/train?mode=today'); } }, '첫 문제 바로 풀기'),
      replay ? null : h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () { markDone(); leave('#/home'); } }, '먼저 둘러보기'),
      replay ? null : h('button', { class: 'sx-linkbtn', type: 'button', onclick: restoreFlow }, '쓰던 기록 불러오기'),
      tb));
  });

  /* ------------------------------------------------------------------ 이 앱에 대해 */
  mountScreen('about', { title: '이 앱에 대해', tab: 'settings' }, function (root) {
    var pk = pack();
    root.appendChild(pageHead('이 앱에 대해', null, { label: '설정으로 돌아가기', fn: function () { GSN.go('settings'); } }));
    root.appendChild(section('판 번호', null,
      h('p', null, '하루 10분 기술사 논술 훈련 ' + (GSN.version || '')),
      h('p', null, '문항 : ' + (pk.title || '') + (pk.version ? ' (' + pk.version + '판)' : '') + (pk.lawBaseDate ? ', 법령 기준일 ' + dotDate(pk.lawBaseDate) : ''))));
    root.appendChild(section('출처 원칙', null,
      h('ul', { class: 'sx-bullets' },
        h('li', null, '문제 글, 해설, 예시 목차는 모두 직접 썼고, 다른 교재나 학원 자료의 문장을 옮기지 않았어요.'),
        h('li', null, '법령 인용은 받아 둔 현행 원문과 대조해 「원문 대조됨」으로 표시해요. 대조하지 못한 것은 「대조 필요」로 표시해요.'),
        h('li', null, '해설은 하나의 「예시 목차」, 「예시 틀」이에요. 법령은 개정될 수 있으니 시험 전에 현행 조문을 꼭 확인해 주세요.'),
        h('li', null, '실제 기출은 회차, 교시, 번호를 확인한 경우에만 표시해요.'))));
    root.appendChild(section('꼭 알아 두세요', null,
      h('p', { class: 'sx-big' }, '이 앱은 꾸준한 연습을 돕는 도구예요. 시험 결과와는 관계가 없어요.'),
      h('p', null, '채점 점수는 AI가 매긴 연습용 점수라 실제 시험 점수와 다를 수 있어요. 기록은 이 기기와 이 브라우저에 저장돼요. 채점받을 때만 문항과 답안이 구글로 보내져요.')));
    root.appendChild(section('글꼴', null,
      h('p', null, '글꼴 Pretendard는 SIL 오픈 폰트 라이선스 1.1에 따라 앱에 넣어 쓰고 있어요. 라이선스 전문은 앱 폴더의 fonts 폴더(LICENSE-Pretendard.txt)에 있어요. 글꼴만 따로 파는 것은 라이선스로 금지되어 있어요.')));
    root.appendChild(section('문항 이용 조건', null, h('p', null, pk.license || '문항 안내를 찾지 못했어요.'), pk.author ? h('p', { class: 'sx-hint' }, '작성 : ' + pk.author) : null));
  });

  /* ------------------------------------------------------------------ 도움말(쓰는 방법) */
  function helpFold(title, open, kids) {
    return h('details', { class: 'sx-fold sx-helpfold', open: !!open },
      h('summary', { class: 'sx-foldsum' }, h('span', { class: 'sx-foldtitle' }, title)),
      h('div', { class: 'sx-foldbody' }, kids));
  }
  function bullets(list) { return h('ul', { class: 'sx-bullets' }, list.map(function (t) { return h('li', null, t); })); }

  mountScreen('help', { title: '도움말', tab: 'settings' }, function (root) {
    root.appendChild(pageHead('도움말', '궁금한 제목을 눌러 펼쳐 보세요.', { label: '설정으로 돌아가기', fn: function () { GSN.go('settings'); } }));
    root.appendChild(helpFold('다 풀고 한꺼번에 채점받기', true, [
      h('ol', { class: 'sx-steps' },
        h('li', null, '핵심어 적기 : 문제를 보고 떠오르는 핵심어를 적어요.'),
        h('li', null, '답 쓰기 : 「말하기」를 누르고 말하거나 직접 써요. 말이 끊겨도 「멈추기」를 누를 때까지 이어서 적어요.'),
        h('li', null, '다음 문항으로 넘어가요. 위의 1번, 2번을 누르면 오갈 수 있어요.'),
        h('li', null, '「완료하고 채점받기」를 누르면 문항마다 점수, 놓친 핵심어, 틀린 내용, 추천 답안이 나와요.')),
      bullets(['점수에 따라 다시 나오는 날이 정해져요. 80% 이상이면 늦게, 50%보다 낮으면 내일 나와요. 결과 화면에서 바꿀 수 있어요.',
        '채점이 안 되면 답안은 그대로 남아요. 나중에 홈의 「채점받기」를 누르세요.',
        '문항마다 스스로 비교하고 싶으면 설정의 「채점」에서 바꾸세요.'])]));
    root.appendChild(helpFold('하루 10분, 네 단계(스스로 비교할 때)', false, [
      h('ol', { class: 'sx-steps' },
        h('li', null, '핵심어 적기 : 문제를 보고 떠오르는 핵심어를 3개 이상 적어요.'),
        h('li', null, '목차 쓰기 : 답안지 모양 칸에 목차를 써요. 먼저 내 힘으로 써 보는 게 중요해요.'),
        h('li', null, '예시와 비교 : 예시 목차와 견주고, 논점마다 썼음, 놓침, 몰랐음을 골라요.'),
        h('li', null, '잊을 때쯤 다시 : 놓친 논점이 많을수록 빨리 다시 나와요.'))]));
    root.appendChild(helpFold('앞 단계로 돌아가기', false, [
      bullets(['훈련 화면 위쪽의 「이전」을 누르면 앞 단계로 가요.', '휴대폰의 뒤로 가기도 앞 단계로 가요. 쓴 글은 그대로 남아요.'])]));
    root.appendChild(helpFold('이어 쓰기', false, [
      bullets(['쓰던 글은 저절로 저장돼요. 나갔다가 다시 열면 오늘 화면의 「이어서 쓰기」로 그 자리에서 이어 쓸 수 있어요.', '문항 화면의 「지난 답안 보기」로는 풀지 않고 지난번 답안과 예시를 볼 수 있어요.'])]));
    root.appendChild(helpFold('바쁜 날', false, [
      h('p', null, '홈의 「3분, 핵심어만」은 핵심어만 적고 맞춰 봐요. 「귀로 듣기」는 화면을 보지 않고 문제와 목차를 들려줘요. 3분 모드를 마치면 오늘 공부한 날로 세어요. 듣기는 진도에 넣지 않아요.')]));
    root.appendChild(helpFold('내 기록과 백업', false, [
      bullets([
        '기록은 이 기기와 이 브라우저에 저장돼요. 채점받을 때만 그 문항과 답안이 구글로 보내져요. 내 사례 카드, 메모, 지난 기록은 보내지 않아요.',
        '브라우저 기록을 지우면 같이 사라질 수 있어요. 일주일에 한 번 설정의 「백업 파일 저장」을 눌러 두세요.',
        'PC에서 파일로 열어 쓴다면 폴더를 옮기거나 이름을 바꾸기 전에 백업 파일을 저장해 두세요.',
        '실수로 지우거나 불러와도 하루 안에는 「되돌리기」로 돌아갈 수 있어요.'])]));
    root.appendChild(helpFold('기기 두 대로 쓰기(기록 합치기)', false, [
      bullets([
        '한 기기에서 「백업 파일 저장」을 눌러요. 휴대폰에서는 「다른 기기로 보내기」로 바로 보낼 수도 있어요.',
        '다른 기기에서 「백업 파일 불러오기」를 눌러 그 파일을 골라요.',
        '그 기기에도 기록이 있으면 「합치기」를 골라요. 풀이 기록, 약한 논점, 메모, 내 사례가 양쪽 모두 남아요.',
        '설정과 텔레그램 연결은 지금 쓰는 기기 것을 그대로 써요.',
        '같은 파일을 두 번 합쳐도 기록이 늘지 않아요.',
        '백업 파일에는 내 답안이 들어 있으니 남에게 주지 마세요.'])]));
    root.appendChild(helpFold('인터넷을 쓰는 기능 4가지', false, [
      h('p', { class: 'sx-hint' }, '나머지 훈련은 인터넷 없이 돼요.'),
      bullets([
        '완료하고 채점받기 : 문항과 답안을 구글 AI(제미나이 무료)로 보내요. 구글이 서비스 개선에 쓸 수 있으니 실제 과업의 비공개 내용은 쓰지 마세요.',
        '말해서 적기 : 기기에 따라 음성이 인터넷으로 보내져 글로 바뀔 수 있어요.',
        '텔레그램으로 보내기 : 설정에서 연결했을 때만 써요.',
        '조문 원문 링크 : 누르면 국가법령정보센터 누리집이 열려요.'])]));
  });

  /* ------------------------------------------------------------------ 홈 조각 */
  GSN.homeWidgets = GSN.homeWidgets || [];

  // 맨 위의 「방금 기록을 ...」 줄 : 홈 본문 맨 위에 끼워 넣는다
  function widgetTrash(root) {
    var bar = trashBar();
    if (!bar) return;
    var page = root.closest ? root.closest('.page') : null;
    if (page) page.insertBefore(bar, page.firstChild);
    else root.insertBefore(bar, root.firstChild);
  }

  // 공부한 날이 3일 이상이고 백업이 없거나 7일이 넘었을 때만
  function widgetBackup(root) {
    var P = GSN.progress(), S = GSN.settings(), today = GSN.today();
    if (studyDayCount(P.days) < 3) return;
    var last = S.lastBackup ? String(S.lastBackup).slice(0, 10) : null;
    var ago = last ? SRS.diffDays(last, today) : null;
    if (last && ago <= 7) return;
    var box = h('div', { class: 'sx-widget sx-wbackup' },
      h('span', null, last ? '백업한 지 ' + ago + '일이 지났어요.' : '아직 백업한 적이 없어요.'),
      h('button', { class: 'sx-btn sx-small', type: 'button', onclick: function () {
        if (saveBackupFile() && box.parentNode) box.parentNode.removeChild(box);
      } }, '지금 백업 파일 저장'));
    root.appendChild(box);
  }

  function isStandalone() {
    try { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; } catch (e) { return false; }
  }
  function isIOS() {
    var ua = (navigator.userAgent || '');
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  // 휴대폰에서 홈 화면 아이콘 만들기 안내
  function widgetInstall(root) {
    try {
      var P = GSN.progress(), S = GSN.settings();
      if (studyDayCount(P.days) < 1 || S.installHintClosed) return;
      if (!/^https?:$/.test(location.protocol) || isStandalone()) return;
      if (window.matchMedia && window.matchMedia('(min-width: 1024px)').matches) return;
      var canPrompt = !!(GSN.install && typeof GSN.install.available === 'function' && GSN.install.available());
      var ios = isIOS();
      if (!canPrompt && !ios) return;
      var box = h('div', { class: 'sx-widget sx-winstall' },
        h('p', { class: 'sx-wtext' }, '홈 화면에 아이콘을 만들면 앱처럼 열려요.'),
        ios && !canPrompt ? h('p', { class: 'sx-hint' }, '사파리 공유 버튼에서 홈 화면에 추가를 누르세요.') : null,
        h('div', { class: 'sx-actions' },
          canPrompt ? h('button', { class: 'sx-btn sx-small', type: 'button', onclick: function () { try { GSN.install.prompt(); } catch (e) { /* 무시 */ } } }, '아이콘 만들기') : null,
          h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () {
            saveSettings({ installHintClosed: true });
            if (box.parentNode) box.parentNode.removeChild(box);
          } }, '닫기')));
      root.appendChild(box);
    } catch (e) { /* 안내 실패는 훈련을 막지 않는다 */ }
  }

  function widgetTelegram() {
    try {
      var S = GSN.settings(), T = S.telegram || {};
      if (!T.autoDaily || !T.token || !T.chatId) return;
      var today = GSN.today();
      if (GSN.store.get('telegram.lastAuto', null) === today) return;
      GSN.store.set('telegram.lastAuto', today);
      telegramSend(todayMessage(), T.token, T.chatId).then(function (ok) {
        if (!ok) { GSN.store.set('telegram.lastAuto', null); GSN.toast(FAIL_MSG, 'err'); }
      });
    } catch (e) { /* 보내기 실패는 훈련을 막지 않는다 */ }
  }

  // 넓은 화면의 오른쪽 칸 : 진도 요약(푼 문항이 많은 분야 3개, 약한 논점 수, 마지막 백업)
  function widgetSummary(root) {
    var P = GSN.progress(), S = GSN.settings();
    if (!GSN.packs.active()) return;
    var items = packItems(), stats = SRS.fieldStats(items, P).filter(function (x) { return x.attempted > 0; });
    var wcount = weakPointList(P, 9999).length;
    if (!stats.length && !studyDayCount(P.days)) return;
    stats.sort(function (a, b) { return b.attempted - a.attempted; });
    var card = h('section', { class: 'sx-widget sx-wsummary' }, h('h2', { class: 'sx-h2' }, '내 진도'));
    if (stats.length) {
      stats.slice(0, 3).forEach(function (x) {
        var f = fieldOf(x.field);
        card.appendChild(h('p', { class: 'sx-wline' }, dot(f.color), h('span', { class: 'sx-wname' }, f.name), h('span', { class: 'sx-wnum' }, x.attempted + '/' + x.total + '문항')));
      });
    } else {
      card.appendChild(h('p', { class: 'sx-hint' }, '아직 끝까지 푼 문항이 없어요.'));
    }
    card.appendChild(h('p', { class: 'sx-wline' }, h('span', { class: 'sx-wname' }, '다시 볼 약한 논점'), h('span', { class: 'sx-wnum' }, wcount + '개')));
    card.appendChild(h('p', { class: 'sx-wline' }, h('span', { class: 'sx-wname' }, '마지막 백업'), h('span', { class: 'sx-wnum' }, S.lastBackup ? dotDate(String(S.lastBackup).slice(0, 10)) : '아직 없음')));
    card.appendChild(h('button', { class: 'sx-linkbtn', type: 'button', onclick: function () { GSN.go('progress'); } }, '진도 자세히 보기'));
    root.appendChild(card);
  }

  GSN.homeWidgets.push(widgetTrash, widgetSummary, widgetBackup, widgetInstall, widgetTelegram);
})();
