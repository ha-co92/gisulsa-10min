/* train.js : 홈, 훈련(오늘/한 문항/실전/3분), 듣기 화면 (설계서 3·9·12절) */
(function () {
  'use strict';
  var GSN = window.GSN, h = GSN.h, SRS = window.SRS;
  var INTERVALS = SRS.INTERVALS || [1, 3, 7, 14, 30, 60];
  var ERR_PACK = '문항을 불러오지 못했어요. 훈련앱 폴더 안의 data 폴더가 그대로 있는지 확인한 뒤 새로 고쳐 주세요.';
  var AXIS = { issue: '쟁점', law: '법령·제도', alt: '대안 논리', exec: '실행과 한계' };
  var LAW_SHORT = { '국토의 계획 및 이용에 관한 법률': '국토계획법', '도시 및 주거환경정비법': '도시정비법', '국토의 계획 및 이용에 관한 법률 시행령': '국토계획법 시행령' };
  var PAGE_LINES = 22;
  var MIN_LINES = 8;

  /* ---------- 공통 도우미 ---------- */
  function pack() { return GSN.packs.active(); }
  function allItems() { var p = pack(); return p ? p.items : []; }
  function rec(id) { return GSN.progress().items[id]; }
  function attempted(id) { var s = rec(id); return !!(s && s.history && s.history.some(function (x) { return x.mode !== 'quick3'; })); }
  function isDueItem(id, t) { var s = rec(id); return !!(s && s.due) && SRS.isDue(s, t); } // 3분 모드 '헷갈림'(due만 있음)도 복습에 넣는다
  /* 점검 문장 「…을 씀」을 다음에 할 일 「…을 쓰기」로 */
  function todoText(s) {
    var end = '(?=\\.?(?:\\s*\\([^()]*\\))?\\.?$|\\s:\\s)';
    return String(s).replace(new RegExp('씀' + end, 'g'), '쓰기').replace(new RegExp('함' + end, 'g'), '하기').replace(new RegExp('힘' + end, 'g'), '히기').replace(new RegExp('짚음' + end, 'g'), '짚기');
  }
  function snippet(q, n) { return q.length > n ? q.slice(0, n) + '…' : q; }
  function typeLabel(it) { return it.type === 'short' ? '단답' : '논술'; }
  function recMin(it) { return it.type === 'short' ? 3 : 6; }
  function rand(a) { return a[Math.floor(Math.random() * a.length)]; }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  /* 국가법령정보센터 조문 링크 : https://www.law.go.kr/법령/<법령명 띄어쓰기 없앰>/<제N조 또는 제N조의M> */
  function lawUrl(title, article) {
    var name = String(title || '').replace(/[\s\/?#]+/g, '');
    if (!name) return null;
    var m = /^\s*(제\d+조(?:의\d+)?)/.exec(String(article || ''));
    if (/지침$/.test(name)) return 'https://www.law.go.kr/행정규칙/' + name; // 훈령·지침은 행정규칙 주소
    return 'https://www.law.go.kr/법령/' + name + (m ? '/' + m[1] : '');
  }
  function localDate(ms) { var d = new Date(ms); function p2(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function streakNote(sk) {
    if (sk.current >= 2) return '연속으로 훈련하는 중이에요';
    return sk.total <= 1 ? '첫 훈련을 마쳤어요. 내일도 이어 가 보세요.' : '오늘부터 다시 이어 가는 중이에요. 내일도 이어 가 보세요.';
  }
  function fmtDot(d) { return String(d || '').replace(/-/g, '.') + '.'; }
  function mmss(sec) { sec = Math.max(0, Math.floor(sec)); var m = Math.floor(sec / 60), s = sec % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function btn(label, cls, fn) { return h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick: fn }, label); }
  function actionbar() { return h('div', { class: 'actionbar' }, h('div', { class: 'actionbar-in' }, Array.prototype.slice.call(arguments))); }
  function fieldTag(fid) {
    var f = GSN.packs.field(fid) || { name: '기타', color: '#7B8794' };
    var col = (typeof f.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(f.color)) ? f.color : '#7B8794';
    return h('span', { class: 'field' }, h('span', { class: 'dot', style: { background: col }, 'aria-hidden': 'true' }), f.name);
  }
  function errView(root, text) {
    root.textContent = '';
    root.appendChild(h('div', { class: 'page' }, h('div', { class: 'err-box', role: 'alert' }, text), h('p', { style: 'margin-top:16px' }, h('a', { class: 'btn primary', href: '#/home' }, '홈으로'))));
  }

  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  function hintOf(word) {
    var out = '', first = true;
    Array.from(word).forEach(function (ch) {
      if (/\s/.test(ch)) { out += ' '; return; }
      if (first) {
        var c = ch.charCodeAt(0) - 0xAC00;
        out += (c >= 0 && c <= 11171) ? CHO.charAt(Math.floor(c / 588)) : ch;
        first = false;
      } else out += '○';
    });
    return out;
  }

  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·ㆍ‧∙・•_.,;:'"“”‘’()\[\]{}（）［］「」『』<>\-]/g, ''); }
  function matchKeywords(item, kws, body, over) {
    var hay = norm((kws || []).join(' ') + ' ' + (body || ''));
    over = over || {};
    return (item.keywords || []).map(function (k) {
      var alts = [k].concat((item.keywordAliases && item.keywordAliases[k]) || []);
      var found = alts.filter(function (a) { var n = norm(a); return n && hay.indexOf(n) >= 0; })[0];
      var auto = found !== undefined, manual = Object.prototype.hasOwnProperty.call(over, k) && !!over[k] !== auto;
      // via : 핵심어와 다른 말로 인정했을 때 그 말. manual : 사용자가 직접 바꾼 것
      return { kw: k, hit: manual ? !auto : auto, via: auto && norm(found) !== norm(k) ? found : '', manual: manual };
    });
  }
  /* 내가 쓴 글에서 핵심어로 인정된 부분의 범위(글자 위치) 찾기 */
  var SKIP_CH = /[\s·ㆍ‧∙・•_.,;:'"“”‘’()\[\]{}（）［］「」『』<>\-]/;
  function markRanges(item, text) {
    var ranges = [];
    (item.keywords || []).forEach(function (k) {
      [k].concat((item.keywordAliases && item.keywordAliases[k]) || []).forEach(function (a) {
        var chars = Array.from(String(a)).filter(function (ch) { return !SKIP_CH.test(ch); });
        if (!chars.length) return;
        var re;
        try { re = new RegExp(chars.map(function (ch) { return ch.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&'); }).join('[\\s·ㆍ‧∙・•_.,;:\'"“”‘’()\\[\\]{}\\-]*'), 'gi'); } catch (e) { return; }
        var m, guard = 0;
        while ((m = re.exec(text)) && guard++ < 200) { if (m[0].length) ranges.push([m.index, m.index + m[0].length]); else re.lastIndex++; }
      });
    });
    ranges.sort(function (x, y) { return x[0] - y[0]; });
    var out = [];
    ranges.forEach(function (r) { var l = out[out.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else out.push([r[0], r[1]]); });
    return out;
  }
  function markedText(item, text) {
    var rs = markRanges(item, text), nodes = [], pos = 0;
    rs.forEach(function (r) {
      if (r[0] > pos) nodes.push(document.createTextNode(text.slice(pos, r[0])));
      nodes.push(h('span', { class: 'kw-mark' }, text.slice(r[0], r[1])));
      pos = r[1];
    });
    if (pos < text.length) nodes.push(document.createTextNode(text.slice(pos)));
    return nodes;
  }
  /* 핵심어 맞춰 보기 : 글자가 같은지로 찾으므로, 사용자가 눌러서 바꿀 수 있게 한다 */
  function kwBoard(item, S, onChange) {
    var sum = h('div', { class: 'summary', role: 'status' }), chips = h('div', { class: 'chips' });
    function draw() {
      var res = matchKeywords(item, S.kw, S.body, S.kwOver); S.kwRes = res;
      sum.textContent = '예시 핵심어 ' + res.length + '개 중 ' + res.filter(function (r) { return r.hit; }).length + '개 썼어요';
      chips.textContent = '';
      res.forEach(function (r) {
        var note = r.hit ? (r.manual ? '다르게 씀' : (r.via ? '「' + r.via + '」로 찾음' : '')) : '놓침';
        chips.appendChild(h('button', { type: 'button', class: 'chip ' + (r.hit ? 'kw-hit' : 'kw-miss'), 'aria-label': r.kw + (r.hit ? ' 썼음' : ' 놓침') + (note && r.hit ? ', ' + note : '') + '. 누르면 ' + (r.hit ? '놓침' : '썼음') + '으로 바꿔요',
          onclick: function () {
            var ix = res.indexOf(r);
            S.kwOver[r.kw] = !r.hit; draw(); if (onChange) onChange();
            if (chips.children[ix]) chips.children[ix].focus({ preventScroll: true });
          } },
          r.hit ? h('span', { class: 'mk', 'aria-hidden': 'true' }, '✓') : null, h('span', { class: 't' }, r.kw), note ? h('span', { class: r.hit ? 'via' : 'mk' }, note) : null));
      });
    }
    draw();
    return { el: h('div', null, sum, chips, h('p', { class: 'muted kw-note' }, '예시에 나오는 핵심어를 내 글에서 찾아봤어요. 다르면 눌러서 바꾸세요.')), draw: draw,
      misses: function () { return S.kwRes.filter(function (r) { return !r.hit; }).map(function (r) { return r.kw; }); } };
  }

  /* 분야별 적중률(최근 시도 기준) */
  function fieldRates() {
    var pr = GSN.progress(), m = {};
    allItems().forEach(function (it) {
      var s = pr.items[it.id];
      if (!s || !s.lastChecks || !attempted(it.id)) return;
      var vals = Object.keys(s.lastChecks).map(function (k) { return s.lastChecks[k]; });
      var o = m[it.field] || (m[it.field] = { attempted: 0, ok: 0, total: 0 });
      o.attempted++; o.total += vals.length;
      o.ok += vals.filter(function (v) { return v === 'ok'; }).length;
    });
    return m;
  }
  function weakFieldIds() {
    var m = fieldRates();
    return Object.keys(m).filter(function (f) { return m[f].attempted >= 2 && m[f].total > 0 && m[f].ok / m[f].total < 0.75; })
      .sort(function (a, b) { return m[a].ok / m[a].total - m[b].ok / m[b].total; });
  }

  /* ---------- 오늘 목록 (설계서 3절) ---------- */
  /* 새 문항 고르기 : 약한 분야 문항은 하루 1개까지, 나머지는 안 푼 분야 -> 오늘 아직 안 나온 분야 -> 무작위 순서 */
  function newPicker(used, fieldsUsed, weakUsed) {
    var all = allItems(), weak = weakFieldIds(), seenFields = {};
    all.forEach(function (it) { if (attempted(it.id)) seenFields[it.field] = 1; });
    var self = { weakUsed: weakUsed || null };
    self.pick = function (type) {
      var c = all.filter(function (it) { return it.type === type && !attempted(it.id) && !used[it.id]; });
      if (!c.length) return null;
      var pick = null, i;
      for (i = 0; i < weak.length && !pick && !self.weakUsed; i++) {
        var x = c.filter(function (it) { return it.field === weak[i]; });
        if (x.length) { pick = rand(x); self.weakUsed = weak[i]; }
      }
      if (!pick) {
        var tiers = [
          c.filter(function (it) { return !seenFields[it.field] && !fieldsUsed[it.field] && weak.indexOf(it.field) < 0; }),
          c.filter(function (it) { return !fieldsUsed[it.field] && weak.indexOf(it.field) < 0; }),
          c.filter(function (it) { return !fieldsUsed[it.field]; }),
          c
        ];
        for (i = 0; i < tiers.length && !pick; i++) if (tiers[i].length) pick = rand(tiers[i]);
      }
      used[pick.id] = 1; fieldsUsed[pick.field] = 1;
      return pick;
    };
    return self;
  }
  function adjustTodayCount(pr, td, count) {
    if (td.count === count) return;
    if (td.count === undefined && td.queue.length === count) { td.count = count; GSN.saveProgress(pr); return; }
    var changed = false, i;
    if (td.queue.length < count) {
      var used = {}, fu = {};
      td.queue.forEach(function (id) { used[id] = 1; var it = GSN.packs.item(id); if (it) fu[it.field] = 1; });
      var pk = newPicker(used, fu, td.weak), types = ['essay', 'short'], guard = 0;
      while (td.queue.length < count && guard++ < 8) {
        var more = pk.pick(types[guard % 2]);
        if (more) { td.queue.push(more.id); changed = true; }
      }
      if (pk.weakUsed && !td.weak) td.weak = pk.weakUsed;
    } else if (td.queue.length > count) {
      td.review = td.review || [];
      for (var pass = 0; pass < 2; pass++) {
        for (i = td.queue.length - 1; i >= 0 && td.queue.length > count; i--) {
          var id = td.queue[i];
          if (td.done.indexOf(id) < 0 && (pass === 1 || td.review.indexOf(id) < 0)) { td.queue.splice(i, 1); changed = true; }
        }
      }
    }
    td.count = count;
    void changed;
    GSN.saveProgress(pr);
  }
  function buildToday() {
    var pr = GSN.progress(), t = GSN.today(), count = GSN.settings().dailyCount || 3;
    var cur = pr.today;
    if (cur && Array.isArray(cur.queue) && cur.queue.every(function (id) { return GSN.packs.item(id); })) {
      cur.done = cur.done || [];
      if (cur.date === t) { adjustTodayCount(pr, cur, count); return cur; }
      // 자정 전에 시작해 자정 뒤에 모두 끝낸 계획은 오늘 끝낸 것으로 보여 준다(새 계획을 바로 만들지 않음)
      if (cur.queue.length && cur.done.length >= cur.queue.length && cur.finishedAt && localDate(cur.finishedAt) === t) return cur;
    }
    var all = allItems();
    // 지난번 목록에서 못 푼 문항은 말없이 버리지 않고 이어서 넣는다(쓰다 만 것 먼저)
    var carry = [];
    if (cur && Array.isArray(cur.queue)) {
      cur.queue.filter(function (id) { return (cur.done || []).indexOf(id) < 0; }).concat(Array.isArray(cur.waiting) ? cur.waiting : []).forEach(function (id) {
        if (GSN.packs.item(id) && !attempted(id) && !isDueItem(id, t) && carry.indexOf(id) < 0) carry.push(id);
      });
      var hasDraft = function (id) { var d = (rec(id) || {}).draft; return d && ((d.kw || []).length || String(d.body || '').trim() || String(d.kwInput || '').trim()) ? 0 : 1; };
      carry = carry.map(function (id, i) { return { id: id, i: i }; }).sort(function (a, b) { return hasDraft(a.id) - hasDraft(b.id) || a.i - b.i; }).map(function (x) { return x.id; });
    }
    var due = all.filter(function (it) { return isDueItem(it.id, t); })
      .sort(function (a, b) { return rec(a.id).due < rec(b.id).due ? -1 : 1; }).slice(0, 2);
    var used = {}, fu = {}; due.forEach(function (it) { used[it.id] = 1; fu[it.field] = 1; });
    var pk = newPicker(used, fu, null);
    var room = Math.max(0, count - due.length), waiting = carry.slice(room);
    carry = carry.slice(0, room);
    carry.concat(waiting).forEach(function (id) { used[id] = 1; });
    carry.forEach(function (id) { fu[GSN.packs.item(id).field] = 1; });
    var queue = due.map(function (it) { return it.id; }).concat(carry);
    if (queue.length < count) {
    var ns = pk.pick('short'); if (ns) queue.push(ns.id);
    var ne = pk.pick('essay'); if (ne) queue.push(ne.id);
    }
    queue = queue.slice(0, count);
    var types = ['essay', 'short'], guard = 0;
    while (queue.length < count && guard++ < 8) {
      var more = pk.pick(types[guard % 2]);
      if (more) queue.push(more.id);
    }
    pr.today = { date: t, queue: queue, done: [], review: due.map(function (it) { return it.id; }), weak: pk.weakUsed, count: count };
    if (carry.length) pr.today.carry = carry;
    if (waiting.length) pr.today.waiting = waiting;
    GSN.saveProgress(pr);
    return pr.today;
  }

  /* ---------- 홈 ---------- */
  function pickExamItem() {
    var td = buildToday(), all = allItems();
    var id = td.queue.filter(function (i) { return td.done.indexOf(i) < 0 && GSN.packs.item(i).type === 'essay'; })[0];
    if (id) return id;
    var c = all.filter(function (it) { return it.type === 'essay' && !attempted(it.id); });
    if (!c.length) c = all.filter(function (it) { return it.type === 'essay'; });
    if (!c.length) c = all;
    return c.length ? rand(c).id : null;
  }

  function resumeAll() {
    var list = [];
    allItems().forEach(function (it) {
      var r = rec(it.id), d = r && r.draft;
      if (!d || typeof d !== 'object') return;
      var has = (Array.isArray(d.kw) && d.kw.length) || (d.body && String(d.body).trim()) || (d.kwInput && String(d.kwInput).trim());
      if (!has) return;
      var at = Number(d.at) || 0;
      list.push({ it: it, d: d, at: at });
    });
    return list.sort(function (a, b) { return b.at - a.at; });
  }
  function resumeCandidate() { return resumeAll()[0] || null; }

  /* 이어 쓸 글이 있던 자리로 : 오늘 목록의 글이면 오늘 훈련 안에서 이어 간다 */
  function inTodayLeft(id) { var td = GSN.progress().today; return !!(td && td.date === GSN.today() && td.queue.indexOf(id) >= 0 && td.done.indexOf(id) < 0); }
  function savedMore() {
    var m = GSN.store.get('more', null);
    return m && m.date === GSN.today() && m.pack === pack().packId && Array.isArray(m.queue) && Array.isArray(m.done) && m.queue.every(function (id) { return GSN.packs.item(id); }) ? m : null;
  }
  function resumeGo(rc) {
    var id = rc.it.id, m = savedMore();
    if (rc.d.stage === 'exam' || rc.d.from === 'exam') GSN.go('train', { mode: 'exam', id: id });
    else if (inTodayLeft(id)) GSN.go('train', { mode: 'today', id: id });
    else if (m && m.queue.indexOf(id) >= 0 && m.done.indexOf(id) < 0) GSN.go('train', { mode: 'more', field: m.field || undefined });
    else GSN.go('train', { mode: 'single', id: id });
  }
  /* 때가 된 복습 가운데 오늘 목록에 없는 것 */
  function dueLeft() {
    var t = GSN.today(), td = GSN.progress().today, q = (td && td.queue) || [];
    return allItems().filter(function (it) { return isDueItem(it.id, t) && q.indexOf(it.id) < 0; }).map(function (it) { return it.id; });
  }
  function minutesOf(ids) { return ids.reduce(function (a, id) { return a + recMin(GSN.packs.item(id)); }, 0); }

  function renderHome(root) {
    var p = pack();
    if (!p) { errView(root, ERR_PACK); return; }
    var t = GSN.today(), td = buildToday(), sk = GSN.streak(), pr = GSN.progress(), s = GSN.settings();
    var page = h('div', { class: 'page home' });
    var main = h('div', { class: 'home-main' });
    var aside = h('div', { class: 'home-aside stack' });
    var grid = h('div', { class: 'home-grid' }, main, aside);
    page.appendChild(grid);
    if (!GSN.store.available()) main.appendChild(h('div', { class: 'err-box', role: 'alert' }, GSN.ERR_NOSTORE + ' 지금 창에서 훈련은 할 수 있어요.'));

    var q = td.queue, left = q.filter(function (id) { return td.done.indexOf(id) < 0; }), doneN = q.length - left.length;
    var rc = resumeAll().filter(function (x) { return inTodayLeft(x.it.id); })[0] || null, rcToday = !!rc, extra = dueLeft();

    // 날짜와 시험일
    var dd = GSN.dday();
    main.appendChild(h('div', { class: 'home-top' },
      h('span', { class: 'home-date' }, GSN.fmtDate(t).replace(/\((.)\)/, ' $1요일')),
      h('a', { class: 'dday', href: '#/settings?open=exam', 'aria-label': '시험일 바꾸기' },
        !dd ? '시험일 정하기' : dd.past ? '시험일이 지났어요. 다시 정하기' : (dd.days === 0 ? dd.label + ' 오늘' : dd.label + ' D-' + dd.days))));

    // 오늘 할 일 한 줄
    var title, sub = [];
    if (!q.length) { title = '새 문항을 다 풀었어요'; sub.push(extra.length ? '' : '복습할 때가 되면 여기에 나와요.'); }
    else if (!left.length) { title = '오늘 할 것을 다 했어요'; }
    else { title = (doneN ? '오늘 ' + left.length + '문항 남았어요, 약 ' : '오늘 ' + left.length + '문항, 약 ') + minutesOf(left) + '분'; }
    if (left.length) {
      var rvN = left.filter(function (id) { return (td.review || []).indexOf(id) >= 0; }).length, nwN = left.length - rvN;
      sub.push(rvN && nwN ? '복습 ' + rvN + '개와 새 문항 ' + nwN + '개예요.' : (rvN ? '모두 복습 문항이에요.' : '모두 새 문항이에요.'));
    }
    sub.push(sk.current >= 2 ? sk.current + '일째 이어 가는 중이에요.' : (sk.current === 1 ? (sk.studiedToday ? '오늘이 1일째예요.' : '어제에 이어 2일째에 도전해요.') : (sk.total ? '오늘부터 다시 1일째예요.' : '')));
    main.appendChild(h('h1', { class: 'title home-title' }, title));
    main.appendChild(h('p', { class: 'home-sub' }, sub.filter(Boolean).join(' ')));

    if (GSN.grade) { var gc = GSN.grade.homeCard(); if (gc) main.appendChild(gc); }

    // 오늘 목록에 없는, 쓰다 만 글
    var others = resumeAll().filter(function (x) { return !inTodayLeft(x.it.id); });
    if (others.length) {
      main.appendChild(h('div', { class: 'resume-card' },
        h('b', null, others.length > 1 ? '쓰다 만 글이 ' + others.length + '개 있어요' : '쓰다 만 글이 있어요'),
        others.slice(0, 2).map(function (x) {
          return h('div', { class: 'resume-one' }, h('div', { class: 'qs' }, snippet(x.it.question, 46)),
            h('div', { class: 'row' }, btn('이어서 쓰기', 'small', function () { resumeGo(x); }),
              btn('지우기', 'text small', function () {
                var pg = GSN.progress(), keep = pg.items[x.it.id].draft; delete pg.items[x.it.id].draft; GSN.saveProgress(pg);
                GSN.toastNext('쓰다 만 글을 지웠어요.', 'info', { action: '되돌리기', onAction: function () { var p2 = GSN.progress(); (p2.items[x.it.id] || (p2.items[x.it.id] = {})).draft = keep; GSN.saveProgress(p2); GSN.go('home'); } });
                GSN.go('home');
              })));
        }),
        others.length > 2 ? h('p', { class: 'muted' }, '나머지는 문항 화면에 「쓰는 중」으로 표시돼요.') : null));
    }

    // 오늘 목록 : 누르면 그 문항부터, 끝낸 것은 다시 보기
    if (q.length) {
      main.appendChild(h('ul', { class: 'todo' }, q.map(function (id, qi) {
        var it = GSN.packs.item(id), dn = td.done.indexOf(id) >= 0, rv = (td.review || []).indexOf(id) >= 0, dr = dn ? null : resumeAll().filter(function (x) { return x.it.id === id; })[0], wr = !!dr;
        return h('li', { class: dn ? 'done' : '' }, h('button', { type: 'button', class: 'todo-row', 'aria-label': (qi + 1) + '번째, ' + (dn ? '끝냈어요. 다시 보기 : ' : '이 문항부터 풀기 : ') + it.question,
          onclick: function () { var gs = dn && GSN.grade ? GSN.grade.find(id, t) : null; if (gs) GSN.go('grade', { id: gs, q: id }); else if (dn) GSN.look(id); else if (wr) resumeGo(dr); else GSN.go('train', { mode: 'today', id: id }); } },
          h('span', { class: 'st', 'aria-hidden': 'true' }, dn ? '✓' : String(qi + 1)),
          h('span', { class: 'td-main' },
            h('span', { class: 'qs' }, snippet(it.question, 60)),
            h('span', { class: 'td-meta' }, wr ? h('span', { class: 'tag review' }, '쓰는 중') : (rv ? h('span', { class: 'tag review' }, '복습') : ((td.carry || []).indexOf(id) >= 0 && !dn ? h('span', { class: 'tag review' }, '못 푼 것') : null)), fieldTag(it.field), h('span', null, typeLabel(it) + ' ' + it.points + '점')))));
      })));
    }

    // 큰 버튼은 언제나 하나
    var primary;
    if (rcToday) primary = btn('이어서 쓰기', 'primary', function () { resumeGo(rc); });
    else if (left.length) primary = btn(doneN ? '오늘 훈련 이어서 하기' : '오늘 훈련 시작', 'primary', function () { GSN.go('train', { mode: 'today' }); });
    else if (extra.length) primary = btn('밀린 복습 ' + extra.length + '개 이어서 하기', '', function () { GSN.go('train', { mode: 'more' }); });
    else primary = btn('문항 더 풀기', '', function () { GSN.go('train', { mode: 'more' }); });
    main.appendChild(actionbar(primary));
    if (left.length && extra.length) main.appendChild(h('p', { class: 'muted home-extra' }, '복습할 때가 된 문항이 ' + extra.length + '개 더 있어요. 오늘 것을 마치면 이어서 할 수 있어요.'));

    if (left.length && (td.waiting || []).length) main.appendChild(h('p', { class: 'muted home-extra' }, '복습을 먼저 넣어 오늘 목록이 찼어요. 지난번에 못 푼 ' + td.waiting.length + '문항은 다음 목록에 자리가 나면 넣어요.'));

    // 약한 분야
    var weakF = weakFieldIds()[0], wf = weakF && GSN.packs.field(weakF);
    if (wf) main.appendChild(h('div', { class: 'info-line weak-line' }, h('span', null, '약한 분야 : ' + wf.name), btn('이 분야 연습하기', 'text small', function () { GSN.go('train', { mode: 'more', field: weakF }); })));

    // 다르게 하기
    function tile(name, desc, fn) { return h('button', { type: 'button', class: 'tile', onclick: fn }, h('b', null, name), h('span', null, desc)); }
    main.appendChild(h('div', { class: 'tiles', role: 'group', 'aria-label': '다르게 훈련하기' },
      tile('3분 핵심어', '3문항 빠르게', function () { GSN.go('train', { mode: 'quick3' }); }),
      tile('귀로 듣기', '이어폰으로', function () { GSN.go('listen'); }),
      tile('시험처럼 쓰기', '논술 ' + s.essayMin + '분', function () {
        var id = pickExamItem();
        if (id) GSN.go('train', { mode: 'exam', id: id }); else GSN.toast('풀 문항이 없어요. 설정에서 문항 파일을 확인해 주세요.', 'err');
      })));

    // 이번 주 7칸 (월~일)
    main.appendChild(h('p', { class: 'week-cap muted' }, '이번 주 훈련한 날'));
    var wd = GSN.weekday(t), mon = GSN.addDays(t, -((wd + 6) % 7)), names = ['월', '화', '수', '목', '금', '토', '일'];
    var week = h('div', { class: 'week', role: 'list', 'aria-label': '이번 주 훈련 기록' });
    for (var i = 0; i < 7; i++) {
      var d = GSN.addDays(mon, i), done = !!pr.days[d];
      week.appendChild(h('div', { class: 'wd' + (done ? ' done' : '') + (d === t ? ' today' : ''), role: 'listitem', 'aria-label': GSN.fmtDate(d) + (done ? ' 훈련함' : (d > t ? ' 아직 오지 않음' : ' 훈련 안 함')) },
        names[i], h('b', null, done ? '✓' : String(+d.slice(8)))));
    }
    main.appendChild(week);

    // 다른 화면이 넣는 조각(진도 요약, 백업 알림 등)
    (GSN.homeWidgets || []).forEach(function (fn) { try { fn(aside); } catch (e) { console.error(e); } });
    if (aside.childNodes.length) { grid.classList.add('has-aside'); page.classList.add('wide'); }
    root.appendChild(page);
  }

  /* ---------- 다시 보기 : 풀지 않고 지난 답안과 예시만 ---------- */
  function outlineBlocks(it) {
    return [h('h3', null, '예시 목차'), h('div', { class: 'ol' }, (it.outline || []).join('\n')),
      it.outlineAlt && it.outlineAlt.lines ? [h('h3', null, '다른 접근 : ' + (it.outlineAlt.label || '예시')), h('div', { class: 'ol' }, it.outlineAlt.lines.join('\n'))] : null];
  }
  function look(id, opts) {
    var it = GSN.packs.item(id); if (!it) return;
    var la = (rec(id) || {}).lastAnswer, ref = {}, ex = it.explain || {};
    var body = h('div', { class: 'look' },
      h('p', { class: 'q' }, it.question),
      la && ((la.body || '').trim() || (la.kw || []).length)
        ? [h('h3', null, '내가 쓴 답안' + (la.date ? ' (' + GSN.fmtDate(la.date).replace(/\(.\)/, '') + ')' : '')), (la.body || '').trim() ? h('div', { class: 'ol' }, markedText(it, la.body)) : null, (la.kw || []).length ? h('p', { class: 'muted' }, '핵심어 : ' + la.kw.join(', ')) : null]
        : null,
      outlineBlocks(it),
      ['issue', 'law', 'alt', 'exec'].map(function (k) { return ex[k] ? [h('h3', null, AXIS[k]), h('p', null, ex[k])] : null; }),
      opts && opts.noStart ? null : h('p', { style: 'margin-top:20px' }, btn('이 문항 풀기', 'primary block', function () { ref.s.close(); GSN.go('train', { mode: 'single', id: id }); })));
    ref.s = GSN.sheet(la ? '지난 답안과 예시' : '예시 보기', body);
  }

  /* 근거 조문·자료 : 접어 두고, 펼치면 링크와 인용문 */
  function sourcesBox(it) {
    var pk = pack(), badge = it.badge || 'check', builtinPack = GSN.packs.isBuiltin(pk.packId);
    var badgeText = badge === 'verified' ? (builtinPack ? '인용문 원문 대조됨' : '작성자 표시 : 원문 대조') : (badge === 'self' ? '자체 작성' : '대조 필요');
    var badgeCls = badge === 'verified' && !builtinPack ? 'author' : badge;
    var badgeNote = badge === 'verified' ? (builtinPack ? '조문 인용만 원문과 대조했어요. 해석은 예시예요.' : '작성자가 표시한 것이고, 이 앱이 대조한 것은 아니에요.') : null;
    var baseDate = pk.lawBaseDate || '';
    var list = (it.sources || []).filter(function (s) { return s && typeof s === 'object'; });
    list.forEach(function (s) { if (s.kind === 'law' && s.baseDate) baseDate = s.baseDate; });
    var box = h('div', null,
      badgeNote ? h('p', { class: 'src-note' }, badgeNote) : null,
      list.map(function (s) {
        if (s.kind === 'law') {
          var lu = lawUrl(s.title, s.article), lbl = String(s.title || '') + (s.article ? ' ' + s.article : '');
          return h('div', { class: 'src' }, lu ? h('a', { href: lu, target: '_blank', rel: 'noopener' }, lbl) : h('b', null, lbl), s.quote ? h('q', null, s.quote) : null);
        }
        var title = String(s.title || ''), u = typeof s.url === 'string' ? s.url.trim() : '', web = /^https?:\/\//i.test(u);
        return h('div', { class: 'src' }, web ? h('a', { href: u, target: '_blank', rel: 'noopener' }, title || u) : h('b', null, title || '(제목 없음)'),
          (s.publisher ? ' ' + s.publisher + (s.year ? ', ' + s.year : '') : ''), (u && !web) ? ' ' + u : null);
      }),
      baseDate ? h('p', { class: 'src' }, '법령 기준일 ' + fmtDot(baseDate) + (it.lastChecked ? ' 마지막 확인 ' + fmtDot(it.lastChecked) : '')) : null,
      it.laws && it.laws.length ? h('p', { class: 'src' }, '관련 법령 : ' + it.laws.map(function (l) { return (LAW_SHORT[l.name] || l.name) + (l.effective ? '(' + fmtDot(l.effective) + ' 시행본 기준)' : ''); }).join(', ')) : null);
    return [GSN.isStale(it) ? h('div', { class: 'banner', style: 'margin-top:12px' }, '확인한 지 오래된 문항이에요. 법령이 바뀌었는지 아래 조문 링크로 확인해 주세요.') : null,
      h('details', { class: 'ax srcs' }, h('summary', null, list.length ? '근거 자료 ' + list.length + '개' : '근거 자료', h('span', { class: 'badge ' + badgeCls }, badgeText)), box)];
  }

  function nextLonger(d) {
    for (var i = 0; i < INTERVALS.length; i++) if (INTERVALS[i] > d) return INTERVALS[i];
    return d;
  }
  function dayWord(n) { return n <= 1 ? '내일' : n + '일 뒤'; }

  /* ---------- 답안지 쓰기 칸 ---------- */
  function makePaper(value, placeholder, onInput, exam) {
    var ta = h('textarea', { class: 'paper-ta', spellcheck: 'false', placeholder: placeholder, 'aria-label': '답안 쓰기 칸', rows: '1' });
    ta.value = value || '';
    var nums = h('div', { class: 'paper-nums', 'aria-hidden': 'true' });
    var breaks = h('div', { class: 'paper-breaks', 'aria-hidden': 'true' });
    var paper = h('div', { class: 'paper' }, nums, h('div', { class: 'paper-body' }, ta, breaks));
    var status = h('div', { class: 'paper-status', role: 'status' });
    var shownTotal = 0, touched = false;
    ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) { ta.addEventListener(ev, function () { touched = true; }); });
    function fit() {
      if (!ta.isConnected) return;
      var lh = parseFloat(getComputedStyle(ta).lineHeight) || 36;
      var hOld = paper.offsetHeight;
      paper.style.height = hOld + 'px';
      ta.style.height = '1px';
      var sh = ta.scrollHeight;
      var used = ta.value ? Math.max(1, Math.round(sh / lh)) : 0;
      var pages = exam ? Math.max(1, Math.ceil(used / PAGE_LINES)) : 1;
      var total = exam ? pages * PAGE_LINES : Math.max(MIN_LINES, used + 1);
      ta.style.height = (total * lh) + 'px';
      if (total !== shownTotal) {
        shownTotal = total;
        nums.textContent = '';
        for (var i = 1; i <= total; i++) nums.appendChild(h('div', null, String(i)));
        breaks.textContent = '';
        if (exam) for (var k = 1; k < pages; k++) breaks.appendChild(h('div', { style: { top: (k * PAGE_LINES * lh) + 'px' } }, h('span', null, k + '쪽 끝')));
      }
      paper.style.height = '';
      status.dataset.used = String(used);
      status.textContent = used
        ? (exam ? ('현재 ' + used + '줄, ' + Math.ceil(used / PAGE_LINES) + '쪽째 (답안지 1쪽은 ' + PAGE_LINES + '줄)') : ('현재 ' + used + '줄 (답안지 1쪽은 ' + PAGE_LINES + '줄)'))
        : ('아직 비어 있어요 (답안지 1쪽은 ' + PAGE_LINES + '줄)');
    }
    /* 줄을 바꾸면 다음 번호(또는 '- ')를 넣어 준다. 번호를 직접 치면 겹치지 않게 하나만 남긴다 */
    var auto = null, busy = false; // auto : 방금 넣어 준 번호 { at: 줄 시작 위치, mark: '2. ' }
    function put(from, to, text) {
      busy = true;
      try {
        ta.setSelectionRange(from, to);
        var ok = false;
        try { ok = document.execCommand(text ? 'insertText' : 'delete', false, text || undefined); } catch (e) { ok = false; }
        if (!ok) { ta.setRangeText(text, from, to, 'end'); }
      } finally { busy = false; }
    }
    function numbering(e) {
      if (busy || e.isComposing) return;
      var pos = ta.selectionStart, v = ta.value;
      if (pos !== ta.selectionEnd) return;
      var ls = v.lastIndexOf('\n', pos - 1) + 1, line = v.slice(ls, pos);
      if ((e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') && line === '') {
        var ps = v.lastIndexOf('\n', ls - 2) + 1, prev = v.slice(ps, ls - 1);
        var m = /^(\s*)(?:(\d{1,2})\.|-)(\s*)(.*)$/.exec(prev);
        if (!m || !/^\s/.test(m[3] || (m[4] ? '' : ' '))) { auto = null; return; }
        if (!m[4].trim()) { if (auto && auto.at === ps) put(ps, pos, ''); auto = null; return; } // 빈 번호 줄에서 한 번 더 누르면 번호를 지운다
        var mark = m[1] + (m[2] ? (Number(m[2]) + 1) + '. ' : '- ');
        put(pos, pos, mark); auto = { at: ls, mark: mark };
      } else if (auto && auto.at === ls && line.length > auto.mark.length && line.slice(0, auto.mark.length) === auto.mark) {
        var rest = line.slice(auto.mark.length), key = auto.mark.trim();
        if (rest === key) { put(ls + auto.mark.length, pos, ''); auto = null; }  // '2. 2.' → '2. '
        else if (key.indexOf(rest) !== 0) auto = null;
      }
    }
    var skipSpace = false;
    ta.addEventListener('input', function (e) {
      if (busy) return;
      var before = ta.value;
      if (skipSpace) { // 직접 친 번호를 하나로 줄인 바로 뒤의 띄어쓰기는 이미 들어 있으므로 겹치지 않게 한다
        skipSpace = false;
        var c = ta.selectionStart;
        if (e.data === ' ' && /(^|\n)\s*(\d{1,2}\.|-)  $/.test(before.slice(0, c))) put(c - 1, c, '');
      }
      numbering(e);
      if (before.length > ta.value.length && /[.\-]/.test(e.data || '')) skipSpace = true;
      fit(); onInput(ta.value);
    });
    function insert(text, block) {
      var v = ta.value;
      var s = typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length;
      var e = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : s;
      var pre = v.slice(0, s), post = v.slice(e), ins = text;
      if (block) {
        if (pre && !/\n$/.test(pre)) ins = '\n' + ins;
        ins += '\n';
        if (/^\n/.test(post)) e++; // 뒤에 있던 줄바꿈과 겹치지 않게
      } else if (pre && !/\s$/.test(pre)) ins = ' ' + ins;
      ta.focus();
      put(s, e, ins); // 브라우저 편집으로 넣어 Ctrl+Z 로도 되돌릴 수 있다
      fit();
      onInput(ta.value);
    }
    /* 말로 받아 적은 글 넣기 : 자판이 열리지 않게 초점을 주지 않는다. 누른 곳이 있으면 거기, 없으면 맨 끝 */
    function dictate(text) {
      var v = ta.value, at = touched && typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length, to = Math.max(at, touched ? ta.selectionEnd : at);
      var pre = v.slice(0, at), atEnd = to >= v.length;
      ta.setRangeText((pre && !/\s$/.test(pre) && !/^\n/.test(text) ? ' ' : '') + text, at, to, 'end');
      fit(); onInput(ta.value);
      if (atEnd && ta.isConnected) requestAnimationFrame(function () {
        var b = ta.getBoundingClientRect().top + (ta.value ? (parseFloat(status.dataset.used) || 0) * (parseFloat(getComputedStyle(ta).lineHeight) || 36) : 0);
        if (b > window.innerHeight * 0.65) window.scrollTo({ top: window.scrollY + b - window.innerHeight * 0.55 });
      });
    }
    /* 놓친 핵심어 넣기 : 줄을 고른 적이 없으면 맨 아래에 '- 핵심어' 새 줄로 넣고 그 줄로 이동 */
    function insertKeyword(word) {
      if (touched) { insert(word, false); return 'cursor'; }
      var v = ta.value;
      ta.value = v + (v && !/\n$/.test(v) ? '\n' : '') + '- ' + word;
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (x) { /* 무시 */ }
      fit();
      onInput(ta.value);
      requestAnimationFrame(function () {
        var r = ta.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, window.scrollY + r.bottom - window.innerHeight * 0.6) });
      });
      return 'newline';
    }
    /* 틀·사례처럼 긴 글을 넣을 때 : 바로 되돌릴 수 있게 한다 */
    function insertBlock(text) {
      var old = ta.value;
      insert(text, true);
      GSN.toast('답안에 넣었어요.', 'info', { action: '되돌리기', onAction: function () { ta.value = old; fit(); onInput(old); } });
    }
    return { el: h('div', null, paper, status), ta: ta, fit: fit, insert: insert, insertBlock: insertBlock, insertKeyword: insertKeyword, dictate: dictate };
  }

  /* ---------- 말해서 적기 ---------- */
  var activeStop = null;
  function stopMicNow() { if (activeStop) { var f = activeStop; activeStop = null; f(); } }
  function micButton(onText) {
    if (!GSN.speech.canListen) return null;
    var b = h('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false' }, '말해서 적기');
    var stop = null;
    function reset() { stop = null; b.textContent = '말해서 적기'; b.setAttribute('aria-pressed', 'false'); if (activeStop === halt) activeStop = null; }
    function halt() { if (stop) { var s = stop; stop = null; s(); } }
    var busy = false;
    b.addEventListener('click', async function () {
      if (stop) { halt(); return; }
      if (busy) return;
      if (!GSN.settings().micNoticeSeen) {
        busy = true;
        var okNotice = await GSN.confirm('브라우저 음성 인식은 기기에 따라 음성이 인터넷으로 보내져 처리될 수 있습니다. 그래도 말해서 적기를 시작할까요?', '시작하기', '취소');
        busy = false;
        if (!okNotice || !b.isConnected) return;
        GSN.saveSettings({ micNoticeSeen: true });
      }
      stopMicNow();
      b.textContent = '듣는 중… 눌러서 멈추기';
      b.setAttribute('aria-pressed', 'true');
      stop = GSN.speech.listen(onText, reset);
      activeStop = halt;
    });
    return b;
  }

  /* 길게 말하기(한꺼번에 채점받기) : 멈추기를 누를 때까지 이어서 듣는다. live 에는 지금 들리는 말을 보인다 */
  var micDone = null;
  function longMic(onText, live) {
    if (!GSN.speech.canListen) return null;
    var stop = null, busy = false, ended = null, release = null;
    var b = h('button', { type: 'button', class: 'btn mic', 'aria-pressed': 'false' }, '말하기');
    function show(on) { b.textContent = on ? '멈추기' : '말하기'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); live.hidden = !on; live.textContent = on ? '듣고 있어요. 천천히 말하세요.' : ''; }
    function halt() { if (stop) { var f = stop; stop = null; f(); } }
    b.addEventListener('click', async function () {
      if (stop) { halt(); return; }
      if (busy) return;
      if (!GSN.settings().micNoticeSeen) {
        busy = true;
        var okNotice = await GSN.confirm('브라우저 음성 인식은 기기에 따라 음성이 인터넷으로 보내져 처리될 수 있습니다. 그래도 말하기를 시작할까요?', '시작하기', '취소');
        busy = false;
        if (!okNotice || !b.isConnected) return;
        GSN.saveSettings({ micNoticeSeen: true });
      }
      stopMicNow(); show(true);
      ended = new Promise(function (res) { release = res; }); micDone = ended;
      stop = GSN.speech.listen(onText, function (why) {
        stop = null; if (activeStop === halt) activeStop = null; show(false); release();
        if (why === 'quiet') GSN.toast('말소리가 없어 멈췄어요. 「말하기」를 누르면 이어서 적어요.');
      }, { keep: true, onInterim: function (t) { live.textContent = t || '듣고 있어요. 천천히 말하세요.'; } });
      activeStop = halt;
    });
    return b;
  }
  /* 화면을 옮기기 전에 마지막 말까지 받아 적기를 기다린다(길어도 1.5초) */
  function settleMic() {
    if (!activeStop) return Promise.resolve();
    var p = micDone; stopMicNow();
    return p ? Promise.race([p, new Promise(function (res) { setTimeout(res, 1500); })]) : Promise.resolve();
  }

  /* ---------- 틀 끼우기 (12.2) ---------- */
  function openTemplates(S, insert) {
    var it = S.item, T = GSN.packs.templates(), ref = {};
    var body = h('div');
    function pick(name, desc, fn, best) {
      return h('button', { type: 'button', class: 'pick' + (best ? ' best' : ''), onclick: function () { fn(); ref.s.close(); } },
        h('div', { class: 'pn' }, name), desc ? h('div', { class: 'pd' }, desc) : null);
    }
    var link = it.practiceLink || [];
    function caseScore(c) { return (c.field && c.field === it.field ? 2 : 0) + (link.indexOf(c.kind) >= 0 ? 1 : 0); }
    var cs = (GSN.cases() || []).slice().sort(function (a, b) { return caseScore(b) - caseScore(a); });
    body.appendChild(h('h3', null, '내 사례 카드'));
    if (S.memo && S.memo.trim()) body.appendChild(pick('이 문항의 내 사례 메모', S.memo, function () { S.cases.push(S.memo.trim()); insert(S.memo.trim(), true); }, true));
    if (!cs.length && !(S.memo && S.memo.trim())) {
      body.appendChild(h('p', { class: 'muted' }, '아직 사례 카드가 없어요. 아래 메뉴의 문항에서 「내 사례」를 누르면 만들 수 있어요.'));
    }
    cs.forEach(function (c) {
      var lines = c.lines || c.sentences || (c.summary ? [c.summary] : []);
      body.appendChild(pick(c.title || '(제목 없음)', (c.kind ? c.kind + ' · ' : '') + (c.summary || ''), function () { S.cases.push(lines.join('\n')); insert(lines.join('\n'), true); }, caseScore(c) > 0));
    });
    var outs = (T.outlines || []).filter(function (o) { return !o.forType || o.forType === 'any' || o.forType === it.type; });
    var best = outs.filter(function (o) { return o.id === it.outlineType; });
    var rest = outs.filter(function (o) { return o.id !== it.outlineType; });
    if (best.length) {
      body.appendChild(h('h3', null, '이 문항에 어울리는 틀'));
      best.forEach(function (o) { body.appendChild(pick(o.name, o.lines.join('\n'), function () { insert(o.lines.join('\n'), true); }, true)); });
    }
    if (rest.length) {
      body.appendChild(h('h3', null, '목차 틀'));
      rest.forEach(function (o) { body.appendChild(pick(o.name, o.lines.join('\n'), function () { insert(o.lines.join('\n'), true); })); });
    }
    if ((T.diagrams || []).length) {
      body.appendChild(h('h3', null, '그림·표 틀'));
      T.diagrams.forEach(function (d) { body.appendChild(pick(d.name, d.text, function () { insert(d.text, true); })); });
    }
    ref.s = GSN.sheet('틀·내 사례 넣기', body);
  }

  /* ---------- 훈련 ---------- */
  function pickQuick3() {
    var t = GSN.today(), all = allItems(), weak = weakFieldIds(), out = [];
    function seen(id) { var x = rec(id); return !!(x && x.quickAt === t); } // 오늘 3분 모드로 본 문항은 맨 뒤로
    var due = all.filter(function (it) { return isDueItem(it.id, t); }).sort(function (a, b) { return rec(a.id).due < rec(b.id).due ? -1 : 1; });
    var fresh = shuffle(all.filter(function (it) { return !attempted(it.id); }));
    fresh.sort(function (a, b) { return (weak.indexOf(a.field) >= 0 ? 0 : 1) - (weak.indexOf(b.field) >= 0 ? 0 : 1); });
    var order = due.concat(fresh, shuffle(all));
    [false, true].forEach(function (again) { order.forEach(function (it) { if (out.length < 3 && seen(it.id) === again && out.indexOf(it.id) < 0) out.push(it.id); }); });
    return out;
  }
  /* 분야 연습·더 풀기 : 쓰던 것 → 때가 된 복습 → 놓친 논점이 있는 것 → 안 푼 것 → 오래전에 푼 것. 오늘 푼 것은 맨 뒤 */
  function pickMore(field, n) {
    var t = GSN.today(), rc = resumeCandidate();
    var list = shuffle(allItems().filter(function (it) { return !field || it.field === field; }));
    function score(it) {
      var x = rec(it.id) || {}, hs = (x.history || []).filter(function (e) { return e.mode !== 'quick3'; }), last = hs.length ? hs[hs.length - 1] : null;
      if (rc && rc.it.id === it.id && field) return 0;
      if (last && last.date === t) return 9;
      if (isDueItem(it.id, t)) return 1;
      if (!field && inTodayLeft(it.id)) return 8;
      if (last && last.result !== 'good') return field ? 2 : 4;
      return last ? 5 : 3;
    }
    return list.map(function (it, i) { return { id: it.id, s: score(it), i: i }; }).sort(function (a, b) { return a.s - b.s || a.i - b.i; }).slice(0, n).map(function (x) { return x.id; });
  }

  function renderTrain(root, params) {
    var p = pack();
    if (!p) { errView(root, ERR_PACK); return; }
    var mode = ['today', 'single', 'exam', 'quick3', 'more'].indexOf(params.mode) >= 0 ? params.mode : 'today';
    var moreField = mode === 'more' && params.field && GSN.packs.field(params.field) ? params.field : '';
    var ai = !!(GSN.grade && GSN.grade.on()) && mode !== 'quick3'; // 한꺼번에 채점받기 : 비교 화면 없이 문항을 이어 풀고 끝에 완료를 누른다
    var todayObj = null, more = null, queue = [], baseDone = 0, totalN = 0, startAt = 0;
    if (mode === 'today') {
      todayObj = buildToday();
      queue = todayObj.queue.filter(function (id) { return todayObj.done.indexOf(id) < 0; });
      // 고른 문항(또는 쓰던 문항)부터 열고, 나머지는 그 뒤로 잇는다
      var rc0 = resumeCandidate(), firstId = params.id || (rc0 && rc0.it.id);
      if (ai) startAt = Math.max(0, queue.indexOf(firstId)); // 순서는 그대로 두고 그 문항부터 연다
      else if (firstId && queue.indexOf(firstId) > 0) { queue.splice(queue.indexOf(firstId), 1); queue.unshift(firstId); }
      baseDone = todayObj.done.length; totalN = todayObj.queue.length;
      if (!queue.length) {
        root.appendChild(h('div', { class: 'page stack' }, h('h1', { class: 'title' }, '오늘 할 것을 다 했어요'), h('p', null, '더 하고 싶으면 이어서 풀 수 있어요.')));
        root.appendChild(actionbar(btn('더 풀기', '', function () { GSN.go('train', { mode: 'more' }, { replace: true }); }), btn('홈으로', 'primary', function () { GSN.go('home', null, { replace: true }); })));
        return;
      }
    } else if (mode === 'more') {
      more = savedMore();
      if (!more || (more.field || '') !== moreField || more.done.length >= more.queue.length) {
        more = { date: GSN.today(), pack: p.packId, field: moreField, queue: pickMore(moreField, GSN.settings().dailyCount || 3), done: [] };
        GSN.store.set('more', more);
      }
      queue = more.queue.filter(function (id) { return more.done.indexOf(id) < 0; });
      baseDone = more.done.length; totalN = more.queue.length;
      if (ai && resumeCandidate()) startAt = Math.max(0, queue.indexOf(resumeCandidate().it.id));
      if (!queue.length) { errView(root, '이 분야에는 문항이 없어요. 문항 화면에서 다른 분야를 골라 주세요.'); return; }
    } else if (mode === 'quick3') {
      queue = pickQuick3(); totalN = queue.length;
      if (!queue.length) { errView(root, ERR_PACK); return; }
    } else {
      var one = GSN.packs.item(params.id);
      if (!one) { errView(root, '이 문항을 찾지 못했어요. 지금 쓰는 문항 파일에 없는 문항일 수 있어요. 문항 화면에서 다시 골라 주세요.'); return; }
      queue = [one.id]; totalN = 1;
    }

    var myHash = location.hash;
    var sessionDate = (mode === 'today' && todayObj) ? todayObj.date : GSN.today(); // 훈련을 연 날짜(자정을 넘겨도 이 날짜로 기록)
    var idx = startAt, stage = 1, S = null, moving = false, timer = null, tickN = 0, sessionMs = 0, sessionCount = 0;
    var quickRemember = 0, quickConfuse = 0, quickStep = 'input';
    var curPaper = null, memoTimer = null, finished = false, mainAction = null;
    var depth = 0, ignorePop = false; // depth : 단계를 넘어가며 쌓은 뒤로 가기 수

    function limitMin(it) { return it.type === 'short' ? GSN.settings().shortMin : GSN.settings().essayMin; }
    function examValid(at) { return !!at && Date.now() >= at && Date.now() - at <= 3 * 3600 * 1000; }

    function loadItem() {
      var it = GSN.packs.item(queue[idx]);
      var r = GSN.progress().items[it.id] || {};
      var d = mode === 'quick3' ? {} : (r.draft || {}); // 3분 모드는 일반 초안을 건드리지 않고 빈 핵심어로 시작
      var checksPrev = r.lastChecks || {};
      var missedBefore = Object.keys(checksPrev).filter(function (k) { return checksPrev[k] !== 'ok'; }).length;
      var known = {};
      (it.checkpoints || []).forEach(function (c) { if (d.checks && ['ok', 'miss', 'unknown'].indexOf(d.checks[c.id]) >= 0) known[c.id] = d.checks[c.id]; });
      S = { item: it, kw: (Array.isArray(d.kw) ? d.kw : []).slice(), kwInput: typeof d.kwInput === 'string' ? d.kwInput : '', body: d.body || '', examStart: d.examStart || null, checks: known, memo: r.memo || '',
        kwOver: d.kwOver && typeof d.kwOver === 'object' ? JSON.parse(JSON.stringify(d.kwOver)) : {},
        attemptNo: (r.history || []).length, answered: false,
        elapsed: (mode !== 'exam' && Number(d.elapsed) > 0) ? Number(d.elapsed) : 0, paused: false, last: Date.now(), dirty: false, hintN: 0, review: isDueItem(it.id, GSN.today()), missedBefore: missedBefore,
        cases: Array.isArray(d.cases) ? d.cases.slice() : [], last0: r.lastAnswer || null, rewrite: null, rewriteDone: {}, committed: null, kwRes: null,
        quickOnly: !!(r.history && r.history.length && r.history.every(function (x) { return x && x.mode === 'quick3'; })) };
      if (mode === 'exam') stage = d.stage === 3 && d.from === 'exam' ? 3 : (examValid(S.examStart) ? 'exam' : 'ready');
      else stage = d.stage === 3 ? 3 : ((d.stage === 2 || d.stage === 'exam' || (d.stage === undefined && d.body && String(d.body).trim())) ? 2 : 1);
      if (ai && stage === 3) stage = mode === 'exam' && examValid(S.examStart) ? 'exam' : 2;
      quickStep = 'input';
    }

    function saveDraft() {
      if (!S || S.committed || mode === 'quick3' || stage === 'ready') return;
      var pr = GSN.progress();
      var r = pr.items[S.item.id] || (pr.items[S.item.id] = {});
      r.draft = { kw: S.kw.slice(), kwInput: S.kwInput || '', body: S.body, examStart: S.examStart, stage: stage, elapsed: Math.round(S.elapsed), at: Date.now() };
      if (mode === 'exam') r.draft.from = 'exam';
      if (S.cases.length) r.draft.cases = S.cases.slice();
      if (Object.keys(S.checks).length) r.draft.checks = JSON.parse(JSON.stringify(S.checks));
      if (Object.keys(S.kwOver).length) r.draft.kwOver = JSON.parse(JSON.stringify(S.kwOver));
      GSN.saveProgress(pr);
      S.dirty = false;
    }
    function hasWriting() { return !!(S && !S.committed && (S.kw.length || S.kwInput.trim() || S.body.trim())); }
    function saveMemo() {
      if (!S) return;
      var pr = GSN.progress();
      var r = pr.items[S.item.id] || (pr.items[S.item.id] = {});
      r.memo = S.memo;
      GSN.saveProgress(pr);
    }

    /* 앞뒤 단계로 : 휴대폰 뒤로 가기를 눌러도 훈련 밖으로 나가지 않고 앞 단계로 간다 */
    function forward(to) {
      stage = to; saveDraft(); clearUndo();
      try { history.pushState({ gsn: to }, ''); depth++; } catch (e) { /* 무시 */ }
      show();
    }
    function prevStage() {
      if (ai) return mode === 'exam' ? null : (stage === 2 ? 1 : (idx > 0 ? 2 : null));
      if (mode === 'exam') return stage === 3 && examValid(S.examStart) ? 'exam' : (stage === 2 ? 3 : null);
      return stage === 3 ? 2 : (stage === 2 ? 1 : null);
    }
    function stepBack() {
      var to = prevStage();
      if (to === null) return;
      if (ai && stage === 1) { saveDraft(); idx--; loadItem(); }
      stage = to; saveDraft(); clearUndo(); show();
    }
    function goPrev() { if (depth > 0) history.back(); else stepBack(); }
    function onPop() {
      if (ignorePop || location.hash !== myHash || !S || finished) return;
      if (GSN.modalOpen()) { GSN.closeModal(); try { history.pushState({}, ''); } catch (e) { /* 무시 */ } return; }
      if (depth > 0) depth--;
      if (mode !== 'quick3' && !S.committed) stepBack();
    }
    window.addEventListener('popstate', onPop);
    // 쌓인 뒤로 가기를 걷어 낸 다음 fn 을 한다
    function unwind(fn) {
      if (!depth) { if (fn) fn(); return; }
      var d = depth, did = false;
      depth = 0; ignorePop = true;
      function done() {
        if (did) return;
        did = true; window.removeEventListener('popstate', done);
        setTimeout(function () { ignorePop = false; }, 0);
        if (fn) fn();
      }
      window.addEventListener('popstate', done);
      setTimeout(done, 400);
      history.go(-d);
    }
    function leaveTo(name, prm) { unwind(function () { GSN.go(name, prm, { replace: true }); }); }

    function updateClock() {
      var el = document.getElementById('clock-text');
      if (!el || !S) return;
      if (stage === 'exam') {
        var left = limitMin(S.item) * 60 - (Date.now() - S.examStart) / 1000;
        if (left >= 0) { el.textContent = mmss(Math.ceil(left)); el.classList.remove('over'); }
        else { el.textContent = '시간 초과 +' + mmss(Math.floor(-left)); el.classList.add('over'); }
      } else if (mode === 'quick3') {
        el.textContent = mmss(Math.ceil(180 - (sessionMs + S.elapsed) / 1000));
      } else {
        el.textContent = mmss(S.elapsed / 1000);
        var ov = document.getElementById('clock-over');
        if (ov) ov.hidden = !(S.elapsed / 60000 > recMin(S.item));
      }
    }
    function tick() {
      if (!S) return;
      var now = Date.now(), dt = Math.min(now - S.last, 3000);
      if (!S.paused && !S.committed && stage !== 'ready') S.elapsed += dt;
      S.last = now; tickN++;
      updateClock();
      if (S.dirty && tickN % 2 === 0) saveDraft();
    }
    timer = setInterval(tick, 500);
    function flushNow() { if (S && !finished) { saveDraft(); if (S.memo && !S.committed && stage === 3) saveMemo(); } }
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('gsn-flush', flushNow);
    function onVis() { if (document.hidden) flushNow(); }
    document.addEventListener('visibilitychange', onVis);
    function onKey(e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.repeat && mainAction && !GSN.modalOpen()) { e.preventDefault(); mainAction(); }
    }
    document.addEventListener('keydown', onKey);

    function clockEl() {
      var txt = h('span', { id: 'clock-text', role: 'timer', 'aria-label': mode === 'quick3' ? '남은 시간' : '걸린 시간' }, mode === 'quick3' ? mmss(180 - (sessionMs + S.elapsed) / 1000) : mmss(S.elapsed / 1000));
      var pb = h('button', { type: 'button', class: 'btn text', 'aria-pressed': S.paused ? 'true' : 'false', onclick: function () {
        S.paused = !S.paused; pb.textContent = S.paused ? '계속' : '멈춤'; pb.setAttribute('aria-pressed', S.paused ? 'true' : 'false');
      } }, S.paused ? '계속' : '멈춤');
      return h('span', { class: 'clock' }, mode === 'quick3' ? h('span', { class: 'clock-cap' }, '남은 시간') : null, txt, pb);
    }

    /* 위쪽 : 나가기, 몇 번째 문항인지, 지금 단계 이름 */
    function written(id) {
      if (S && S.item.id === id) return !!(S.kw.length || S.kwInput.trim() || S.body.trim());
      var d = (rec(id) || {}).draft; return !!(d && ((d.kw || []).length || String(d.kwInput || '').trim() || String(d.body || '').trim()));
    }
    /* 문항 옮기기(한꺼번에 채점받기) : 어느 문항이든 눌러서 오갈 수 있다 */
    async function jump(i) {
      if (moving || i === idx || !queue[i]) return;
      moving = true; await settleMic(); moving = false;
      if (!S || finished) return;
      saveDraft(); clearUndo(); idx = i; loadItem();
      try { history.pushState({ gsn: 'q' + i }, ''); depth++; } catch (e) { /* 무시 */ }
      show();
    }
    function questionTabs() {
      if (queue.length < 2) return null;
      return h('ol', { class: 'steps qtabs', style: { 'grid-template-columns': 'repeat(' + queue.length + ', 1fr)' }, 'aria-label': '문항 옮기기' }, queue.map(function (id, i) {
        var w = written(id);
        return h('li', { class: i === idx ? 'now' : (w ? 'done' : '') }, h('button', { type: 'button', 'aria-current': i === idx ? 'step' : null, 'aria-label': (baseDone + i + 1) + '번 문항' + (w ? ', 쓴 답이 있어요' : ', 아직 비어 있어요'), onclick: function () { jump(i); } }, (baseDone + i + 1) + '번' + (w ? ' ✓' : '')));
      }));
    }
    var STEPS = ['핵심어', '목차', '비교', '복습'];
    function head(withClock) {
      var no = baseDone + idx + 1;
      var where = mode === 'exam' ? '시험처럼 쓰기' : (totalN > 1 ? totalN + '문항 중 ' + no + '번째' : '');
      var cur = stage;
      return h('div', { class: 'tr-head' },
        h('div', { class: 'tr-bar' }, btn('나가기', 'text', quit), h('span', { class: 'tr-step' }, where), withClock ? clockEl() : (stage === 'exam' ? h('span', { id: 'clock-text', class: 'clock-exam', role: 'timer', 'aria-label': '남은 시간', 'aria-live': 'off' }, mmss(limitMin(S.item) * 60)) : h('span', { class: 'tr-gap' }))),
        stage === 'ready' || stage === 'exam' ? null : ai ? questionTabs() : mode === 'quick3'
          ? h('div', { class: 'prog', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(totalN), 'aria-valuenow': String(no), 'aria-label': '훈련 진행' }, h('i', { style: { width: Math.round((idx + (quickStep === 'result' ? 1 : 0.5)) / totalN * 100) + '%' } }))
          : h('ol', { class: 'steps', 'aria-label': '네 단계 가운데 ' + cur + '단계 ' + STEPS[cur - 1] }, STEPS.map(function (n, i) {
            return h('li', { class: i + 1 < cur ? 'done' : (i + 1 === cur ? 'now' : ''), 'aria-current': i + 1 === cur ? 'step' : null }, n);
          })));
    }
    function qmeta() {
      var it = S.item;
      return h('div', { class: 'qmeta' }, S.review && mode !== 'exam' ? h('span', { class: 'tag review' }, '복습') : null, fieldTag(it.field), h('span', { class: 'muted' }, typeLabel(it) + ' ' + it.points + '점'),
        (stage === 1 || stage === 2) && mode !== 'quick3' && mode !== 'exam' ? h('span', { class: 'muted' }, '권장 ' + recMin(it) + '분', h('span', { id: 'clock-over', hidden: !(S.elapsed / 60000 > recMin(it)) }, ' 지남')) : null,
        GSN.isStale(it) ? h('span', { class: 'tag stale' }, '법령 개정 확인 필요') : null);
    }
    // 아래 버튼 : 왼쪽 「이전」, 오른쪽 큰 버튼 하나. PC 에서는 Ctrl+Enter 로도 누른다
    function bar(main, fn, noPrev, mic, live) {
      mainAction = fn;
      var mb = btn(main, 'primary', fn);
      mb.title = 'Ctrl+Enter';
      var pv = !noPrev && prevStage() !== null ? btn('이전', 'prev', goPrev) : null;
      var el = actionbar(pv, mic || null, mb);
      if (live) el.insertBefore(live, el.firstChild);
      el.mainBtn = mb;
      return el;
    }

    async function quit() {
      if (stage === 'exam') {
        var pick = await GSN.choose('시험을 나갈까요? 쓴 글은 어느 쪽이든 남아요.', [
          { label: '계속 쓰기', value: null, primary: true },
          { label: '잠시 나가기 (시간은 계속 가요)', value: 'pause' },
          { label: '시험 그만두기 (보통 연습으로 바꿔요)', value: 'stop' }]);
        if (!pick || !S || finished) return;
        if (pick === 'stop') {
          if (hasWriting()) {
            saveDraft();
            var pg = GSN.progress(), dr = pg.items[S.item.id] && pg.items[S.item.id].draft;
            if (dr) { dr.examStart = null; dr.stage = 2; delete dr.from; GSN.saveProgress(pg); }
            GSN.toastNext('시험을 끝냈어요. 쓴 글은 보통 연습으로 이어 쓸 수 있어요.', 'ok');
          } else {
            var pe = GSN.progress(); if (pe.items[S.item.id]) { delete pe.items[S.item.id].draft; GSN.saveProgress(pe); }
          }
          S = null; // 나가면서 시험 상태로 다시 저장하지 않게
          leaveTo('home'); return;
        }
      }
      if (hasWriting()) { saveDraft(); GSN.toastNext('쓰던 글을 저장했어요. 「이어서 쓰기」를 누르면 그대로 이어져요.', 'ok'); }
      leaveTo('home');
    }

    /* 큰 버튼을 빠르게 두 번 누르면 둘째 누름이 새 화면의 버튼에 닿아 한 단계를 건너뛴다. 이어진 누름(두 번 누르기)만 넘긴다.
       마우스는 브라우저가 두 번 누르기로 센 것(detail 2 이상)만, 손가락은 그 표시가 없는 기기가 있어 화면이 바뀐 뒤 0.25초 안의 누름도 넘긴다.
       따로 누른 마우스와 키보드(detail 0)는 막지 않는다 */
    var shownAt = 0;
    function onQuick(e) {
      if (!e.target.closest || !e.target.closest('.actionbar')) return;
      var ms = Date.now() - shownAt;
      var again = e.detail > 1 && ms < 700;
      var finger = e.detail === 1 && e.pointerType !== 'mouse' && ms < 250;
      if (again || finger) { e.preventDefault(); e.stopPropagation(); }
    }
    root.addEventListener('click', onQuick, true);
    /* 앞 화면에서 뜬 「되돌리기」 알림은 다음 단계로 넘어가면 거둔다(화면을 가리고, 되돌릴 칸도 없음) */
    function clearUndo() { Array.prototype.forEach.call(document.querySelectorAll('#toasts .has-act'), function (x) { x.parentNode.removeChild(x); }); }

    function show() {
      shownAt = Date.now();
      stopMicNow(); curPaper = null; mainAction = null;
      root.textContent = '';
      if (mode === 'quick3') { (quickStep === 'input' ? quickInput : quickResult)(); }
      else if (stage === 1) stage1();
      else if (stage === 2) stage2();
      else if (stage === 'ready') stageReady();
      else if (stage === 'exam') stageExam();
      else if (stage === 3) stage3();
      else stage4();
      window.scrollTo(0, 0);
    }
    function focusOnPC(el) {
      if (window.innerWidth < 900 || !el) return; // 휴대폰에서는 자판이 문제를 가리지 않게 저절로 열지 않는다
      setTimeout(function () { if (el.isConnected && !GSN.modalOpen()) { try { el.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } } }, 0);
    }

    /* 핵심어 입력 도구(1단계·3분 모드 공통) */
    function kwTools(label) {
      var hintBox = h('div', { class: 'hintbox', 'aria-live': 'polite' });
      var chipsBox = h('div', { class: 'chips mine', 'aria-label': '내가 적은 핵심어' });
      var input = h('input', { id: 'kw-input', type: 'text', placeholder: '핵심어를 적고 쉼표나 엔터', autocomplete: 'off', enterkeyhint: 'done' });
      input.value = S.kwInput || '';
      function drawChips() {
        chipsBox.textContent = '';
        S.kw.forEach(function (k, i) {
          chipsBox.appendChild(h('button', { type: 'button', class: 'chip', 'aria-label': k + ' 지우기', onclick: function () {
            var mine = S;
            S.kw.splice(i, 1); S.dirty = true; drawChips(); saveDraft();
            GSN.toast('「' + k + '」 핵심어를 지웠어요.', 'info', { action: '되돌리기', onAction: function () {
              if (S !== mine || S.committed || S.kw.indexOf(k) >= 0) return;
              S.kw.splice(i, 0, k); S.dirty = true; saveDraft();
              if (chipsBox.isConnected) drawChips(); else if (stage === 2) show();
            } });
          } }, k, h('span', { class: 'x', 'aria-hidden': 'true' }, '×')));
        });
        if (!S.kw.length) chipsBox.appendChild(h('span', { class: 'muted' }, '적은 핵심어가 여기에 모여요.'));
        else chipsBox.appendChild(h('span', { class: 'muted chips-tip' }, '잘못 적었으면 눌러서 지우고 다시 적으세요.'));
      }
      function add(text) {
        String(text).split(/[,，、\n]/).forEach(function (w) {
          w = w.trim(); if (w && S.kw.indexOf(w) < 0) { S.kw.push(w); S.dirty = true; }
        });
        drawChips();
        saveDraft();
      }
      function flush() { if (input.value.trim()) add(input.value); input.value = ''; S.kwInput = ''; if (S.dirty) saveDraft(); }
      input.addEventListener('input', function () {
        if (/[,，、]/.test(input.value)) { var parts = input.value.split(/[,，、]/); var last = parts.pop(); add(parts.join(',')); input.value = last; }
        S.kwInput = input.value; S.dirty = true; saveDraft(); // 쉼표·엔터 전에 새로고침해도 남도록 바로 저장
      });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); flush(); } });
      input.addEventListener('blur', function () { if (input.isConnected) flush(); });
      function hintWord(w) { var c = Array.from(String(w)).filter(function (ch) { return !/\s/.test(ch); }).length; return hintOf(w) + ' (' + c + '글자)'; }
      function drawHint() {
        var ks = S.item.keywords, n = Math.min(S.hintN, ks.length), left = ks.length - n;
        hintBox.textContent = '';
        if (n) {
          hintBox.appendChild(h('div', { class: 'hint-ex' }, '첫 자음과 글자 수예요 : ' + ks.slice(0, n).map(hintWord).join(', ')));
          if (left) hintBox.appendChild(h('div', { class: 'hint-left' }, '남은 힌트 ' + left + '개'));
        }
        hintBtn.textContent = n ? '힌트 하나 더' : '힌트 보기';
        hintBtn.hidden = n >= ks.length;
      }
      var hintBtn = btn('힌트 보기', 'small', function () { S.hintN++; drawHint(); });
      var mic = micButton(function (txt) { add(txt.replace(/[.。]$/, '')); });
      drawChips(); drawHint(); focusOnPC(input);
      var el = h('div', null,
        h('label', { class: 'lbl', for: 'kw-input' }, label),
        h('div', { class: 'kw-entry' }, input, mic),
        chipsBox,
        h('div', { class: 'row' }, hintBtn, hintBox));
      return { el: el, flush: flush };
    }

    /* 1단계 : 핵심어 */
    function stage1() {
      var it = S.item;
      var kt = kwTools('떠오르는 핵심어를 3개 이상 적어 보세요');
      var go = async function () {
        if (ai) { await settleMic(); kt.flush(); if (stage === 1) forward(2); return; } // 비운 것은 마지막에 한 번만 묻는다
        kt.flush();
        if (!S.kw.length) {
          var ok = await GSN.confirm('핵심어를 하나도 안 적었어요. 그래도 넘어갈까요?', '넘어가기', '더 적기');
          if (!ok) return;
        }
        if (stage === 1) forward(2);
      };
      var canSwap = mode === 'today' && !S.review && !attempted(it.id);
      root.appendChild(head(true));
      root.appendChild(h('div', { class: 'page' },
        qmeta(),
        S.review ? h('div', { class: 'banner' }, S.missedBefore ? '지난번에 논점 ' + S.missedBefore + '개를 놓친 문항이에요.' : (S.quickOnly ? '3분 핵심어에서 헷갈렸던 문항이에요.' : '지난번에 쓴 것을 떠올려 보세요.')) : null,
        h('p', { class: 'q' }, it.question),
        kt.el,
        h('div', { class: 'more-row' },
          canSwap ? btn('다른 문항으로 바꾸기', 'text small', function () { kt.flush(); swapToday(); }) : null,
          it.type === 'essay' ? btn('시험처럼 ' + limitMin(it) + '분 재고 쓰기', 'text small', function () { kt.flush(); saveDraft(); leaveTo('train', { mode: 'exam', id: it.id }); }) : null,
          mode === 'single' ? btn(S.last0 ? '지난 답안과 예시 보기' : '풀지 않고 예시 보기', 'text small', function () { look(it.id, { noStart: true }); }) : null)));
      root.appendChild(bar(ai ? '다음 : 답 쓰기' : '다음 : 목차 쓰기', go));
    }
    /* 오늘 목록의 새 문항을 다른 새 문항으로 바꾼다 */
    function swapToday() {
      var pr = GSN.progress(), td = pr.today, id = S.item.id, pos = td ? td.queue.indexOf(id) : -1;
      if (pos < 0) return;
      var used = {}, fu = {}, had = hasWriting();
      td.skipped = (td.skipped || []).concat([id]);
      td.queue.concat(td.skipped).forEach(function (x) { used[x] = 1; });
      td.queue.forEach(function (x) { var q0 = GSN.packs.item(x); if (x !== id && q0) fu[q0.field] = 1; });
      var pk = newPicker(used, fu, td.weak || 'none');
      var nx = pk.pick(S.item.type) || pk.pick(S.item.type === 'essay' ? 'short' : 'essay');
      if (!nx) { td.skipped.pop(); GSN.toast('바꿀 새 문항이 남아 있지 않아요. 문항 화면에서 골라 풀 수 있어요.'); return; }
      if (!had && pr.items[id]) delete pr.items[id].draft;
      td.queue[pos] = nx.id; GSN.saveProgress(pr);
      queue[idx] = nx.id; loadItem(); show();
      GSN.toast(had ? '다른 문항으로 바꿨어요. 쓰던 글은 그 문항에 남아 있어요.' : '다른 문항으로 바꿨어요.');
    }

    /* 쓰기 칸 공통(2단계·시험) */
    function writeArea() {
      var it = S.item;
      var ph = it.type === 'short'
        ? '3~4줄이면 충분해요.\n예) 1. 정의\n    2. 특징\n    3. 사례'
        : '큰 제목 4~6줄과 실무 의견 한 줄이면 돼요.\n예) 1. 개요\n    2. 현황 및 문제점\n    3. 개선방안\n    4. 결론(실무 의견)';
      if (ai) ph = '말하거나 써서 답하세요.\n' + ph;
      var mine = S;
      var paper = makePaper(S.body, ph, function (v) {
        mine.body = v;
        if (mine === S) { S.dirty = true; return; }
        // 문항을 옮긴 뒤 늦게 도착한 말은 그 문항의 쓰던 글에 넣는다
        var pl = GSN.progress(), dl = pl.items[mine.item.id] && pl.items[mine.item.id].draft;
        if (dl) { dl.body = v; GSN.saveProgress(pl); }
      }, stage === 'exam');
      curPaper = paper;
      var tools = h('div', { class: 'tools' }, btn('틀·내 사례 넣기', 'small', function () { openTemplates(S, paper.insertBlock); }));
      var mic = ai ? null : micButton(function (txt) { paper.insert(txt + ' ', false); });
      if (ai) {
        S.live = h('p', { class: 'live', role: 'status', hidden: true });
        S.mic = longMic(function (txt) { paper.dictate(txt); }, S.live);
        if (S.mic) tools.appendChild(btn('줄 바꾸기', 'small', function () { paper.dictate('\n'); }));
      }
      if (mic) tools.appendChild(mic);
      var above = null;
      if (S.rewrite && S.rewrite.length) {
        above = h('div', { class: 'miss-row' },
          h('div', { class: 'lbl' }, '놓친 핵심어 넣기'),
          h('p', { class: 'muted', style: 'margin-bottom:8px' }, '넣을 줄을 먼저 누른 다음 핵심어를 누르세요. 줄을 안 고르면 맨 아래에 들어가요.'),
          h('div', { class: 'chips' }, S.rewrite.map(function (k) {
            var done = !!S.rewriteDone[k];
            var mk = h('span', { class: 'mk' }, done ? '넣음 ✓' : '넣기');
            var chip = h('button', { type: 'button', class: 'chip kw-miss' + (done ? ' inserted' : ''), 'aria-disabled': done ? 'true' : null, onclick: function () {
              if (S.rewriteDone[k]) return;
              S.rewriteDone[k] = true;
              paper.insertKeyword(k);
              chip.classList.add('inserted'); chip.setAttribute('aria-disabled', 'true'); mk.textContent = '넣음 ✓';
            } }, h('span', { class: 't' }, k), mk);
            return chip;
          })));
      } else if (S.kw.length) {
        above = h('div', { class: 'mykw' }, h('p', { class: 'muted' }, '내 핵심어예요. 누르면 답안에 들어가요.'),
          h('div', { class: 'chips' }, S.kw.map(function (k) { return h('button', { type: 'button', class: 'chip', 'aria-label': k + ' 답안에 넣기', onclick: function () { paper.insertKeyword(k); } }, k); })));
      }
      var el = h('div', null, above, paper.el, tools,
        mic || S.mic ? null : h('p', { class: 'voice-hint' }, '자판의 마이크 버튼으로 말해서 적을 수도 있어요.'));
      requestAnimationFrame(function () { paper.fit(); });
      focusOnPC(paper.ta);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { paper.fit(); });
      return el;
    }

    /* 완료 : 비운 문항과 내 사례를 확인하고 채점 화면으로 넘긴다. 답은 보내기 전에 이 기기에 먼저 저장된다 */
    async function submitAll() {
      if (moving || finished) return;
      moving = true;
      try {
        await settleMic();
        if (finished || !S) return;
        saveDraft();
        var list = queue.map(function (id) {
          var d = (rec(id) || {}).draft || {}, kw = (d.kw || []).slice(), body = String(d.body || '').trim();
          String(d.kwInput || '').split(/[,，、]/).forEach(function (w) { w = w.trim(); if (w && kw.indexOf(w) < 0) kw.push(w); });
          return { id: id, kw: kw, body: body, ms: Number(d.elapsed) || 0, cases: Array.isArray(d.cases) ? d.cases : [] };
        });
        var no = function (i) { return (baseDone + i + 1) + '번'; };
        var empty = []; list.forEach(function (e, i) { if (!e.kw.length && !e.body) empty.push(i); });
        if (empty.length) {
          var single = queue.length === 1;
          var pick = await GSN.choose(single ? '답이 비어 있어요. 그대로 채점받을까요? 빈 답은 0점이고 추천 답안은 볼 수 있어요.' : empty.map(no).join(', ') + ' 문항의 답이 비어 있어요. 빈 문항은 0점이고 추천 답안은 볼 수 있어요.', [
            { label: single ? '답 쓰기' : no(empty[0]) + ' 답 쓰러 가기', value: 'back', primary: true }, { label: '비운 채로 채점받기', value: 'go' }]);
          if (pick !== 'go') { if (pick === 'back' && empty[0] !== idx) { moving = false; await jump(empty[0]); } return; }
        }
        var found = GSN.grade.findCases(list);
        if (found.length) {
          var c = await GSN.choose('답안에 내 사례가 들어 있어요(' + found.map(function (f) { return no(f.index); }).join(', ') + '). 채점받으면 그 글도 구글로 보내져요. 비공개 내용이면 빼고 보내세요.', [
            { label: '내 사례를 빼고 보내기', value: 'cut', primary: true }, { label: '그대로 보내기', value: 'keep' }, { label: '돌아가서 고치기', value: 'back' }]);
          if (c !== 'cut' && c !== 'keep') { if (c === 'back' && found[0].index !== idx) { moving = false; await jump(found[0].index); } return; }
          if (c === 'cut') found.forEach(function (f) { list[f.index].send = f.rest; });
        }
        var gid = GSN.grade.submit(list, { date: sessionDate, mode: mode === 'exam' ? 'exam' : 'ai' });
        finished = true; clearInterval(timer); clearUndo();
        leaveTo('grade', { id: gid });
      } finally { moving = false; }
    }
    function nextOrSubmit() { if (idx < queue.length - 1) jump(idx + 1); else submitAll(); }

    async function submitBody() {
      var from = stage;
      if (!S.body.trim()) {
        var ok = await GSN.confirm('아직 아무것도 쓰지 않았어요. 그래도 비교할까요?', '비교하기', '더 쓰기');
        if (!ok) return;
      }
      if (stage !== from) return;
      S.rewrite = null; forward(3);
    }

    /* 2단계 : 목차 */
    function stage2() {
      root.appendChild(head(mode !== 'exam'));
      root.appendChild(h('div', { class: 'page' + (ai ? ' ai-write' : '') }, qmeta(), h('p', { class: 'q' }, S.item.question), writeArea()));
      if (ai) root.appendChild(bar(idx < queue.length - 1 ? '다음 문항' : '완료하고 채점받기', nextOrSubmit, false, S.mic, S.live));
      else root.appendChild(bar('다 썼어요, 비교하기', submitBody));
    }

    /* 시험처럼 쓰기 : 시작을 눌러야 시계가 간다 */
    function stageReady() {
      var it = S.item, n = limitMin(it);
      root.appendChild(head(false));
      root.appendChild(h('div', { class: 'page stack' },
        h('h1', { class: 'title' }, '시험처럼 ' + n + '분 쓰기'),
        h('p', null, typeLabel(it) + ' 한 문항을 답안지에 써요. 시작을 누르면 문제가 나오고 시계가 가요.'),
        h('ul', { class: 'plain' },
          h('li', null, '답안지 한 쪽은 ' + PAGE_LINES + '줄이고, 쪽이 넘어가는 곳에 선이 보여요.'),
          h('li', null, '시간이 지나도 계속 쓸 수 있어요.'),
          h('li', null, '시간은 설정에서 바꿀 수 있어요.'))));
      root.appendChild(bar(n + '분 시작', function () { S.examStart = Date.now(); S.elapsed = 0; S.last = Date.now(); stage = 'exam'; saveDraft(); show(); }, true));
    }
    function stageExam() {
      var it = S.item;
      if (!examValid(S.examStart)) { S.examStart = Date.now(); saveDraft(); }
      root.appendChild(head(false));
      root.appendChild(h('div', { class: 'page' }, qmeta(), h('p', { class: 'q' }, it.question), writeArea()));
      if (ai) root.appendChild(bar('완료하고 채점받기', submitAll, true, S.mic, S.live));
      else root.appendChild(bar('제출하고 비교하기', submitBody, true));
      updateClock();
    }

    /* 3단계 : 비교. 핵심어 → 목차 나란히 → 논점 점검 → 해설 → 근거 조문 → 사례 메모 */
    function stage3() {
      var it = S.item, cps = it.checkpoints || [];
      var rewriteBox = h('div', { class: 'rewrite-box' });
      function drawRewrite() {
        var miss = board.misses();
        rewriteBox.textContent = '';
        if (miss.length) rewriteBox.appendChild(btn('놓친 핵심어 넣어서 다시 쓰기', 'text small', function () {
          S.rewrite = miss; S.rewriteDone = {};
          if (mode === 'exam') { stage = 2; saveDraft(); show(); } else goPrev();
        }));
      }
      var board = kwBoard(it, S, function () { S.dirty = true; saveDraft(); drawRewrite(); });
      drawRewrite();

      var cmp = h('div', { class: 'cmp' },
        h('div', { class: 'pane pane-mine' }, h('h3', null, '내가 쓴 목차'),
          S.body.trim() ? h('div', { class: 'ol' }, markedText(it, S.body)) : h('div', { class: 'muted' }, '쓴 글이 없어요. 「이전」을 누르면 다시 쓸 수 있어요.'),
          S.kw.length ? h('p', { class: 'muted', style: 'margin-top:8px' }, '내 핵심어 : ' + S.kw.join(', ')) : null),
        h('div', { class: 'pane pane-outline' }, h('h3', null, '예시 목차'), h('div', { class: 'ol' }, (it.outline || []).join('\n')),
          it.outlineAlt && it.outlineAlt.lines ? h('details', { class: 'ax flat' }, h('summary', null, '다른 접근 : ' + (it.outlineAlt.label || '예시')), h('div', { class: 'ol' }, it.outlineAlt.lines.join('\n'))) : null));

      // 논점 점검
      var rows = {}, segs = {}, nextBar = null;
      function unset() { return cps.filter(function (c) { return !S.checks[c.id]; }); }
      var restBtn = btn('나머지는 모두 썼음', 'small', function () { unset().forEach(function (c) { S.checks[c.id] = 'ok'; }); S.dirty = true; saveDraft(); drawChecks(); });
      var left = h('span', { class: 'cp-left', role: 'status' });
      function drawChecks() {
        cps.forEach(function (c) {
          segs[c.id].forEach(function (b) { b.setAttribute('aria-pressed', S.checks[c.id] === b.dataset.v ? 'true' : 'false'); });
          if (S.checks[c.id]) rows[c.id].classList.remove('unset');
        });
        var n = unset().length;
        left.textContent = n ? cps.length + '개 중 ' + (cps.length - n) + '개 골랐어요' : '모두 골랐어요';
        restBtn.hidden = !(n >= 1 && n < cps.length);
        nextBar.mainBtn.textContent = n ? '논점 고르기 (' + n + '개 남음)' : '다음 : 복습 날짜 보기';
      }
      var cpBox = h('section', { class: 'cpbox', 'aria-label': '논점 점검' },
        h('h2', { class: 'sec-title' }, '이 논점을 썼나요?'),
        h('p', { class: 'muted' }, '알지만 안 썼으면 놓침, 처음 보면 몰랐음을 고르세요. 놓친 문항은 빨리 다시 나와요.'));
      cps.forEach(function (c) {
        var bs = [['ok', '✓ 썼음', 'ok'], ['miss', '△ 놓침', 'miss'], ['unknown', '✕ 몰랐음', 'unk']].map(function (o) {
          return h('button', { type: 'button', class: o[2], 'data-v': o[0], 'aria-pressed': 'false', onclick: function () { S.checks[c.id] = o[0]; S.dirty = true; saveDraft(); drawChecks(); } }, o[1]);
        });
        segs[c.id] = bs;
        rows[c.id] = h('div', { class: 'cp' }, h('div', { class: 'ax' }, AXIS[c.axis] || '논점'), h('div', { class: 'tx' }, c.text), h('div', { class: 'seg', role: 'group', 'aria-label': '논점 점검: ' + c.text }, bs));
        cpBox.appendChild(rows[c.id]);
      });
      cpBox.appendChild(h('div', { class: 'row cp-foot' }, left, restBtn));

      // 해설
      var ex = it.explain || {};
      var expl = h('section', null, h('h2', { class: 'sec-title' }, '해설'),
        h('p', { class: 'muted' }, '하나의 예시예요. 내 사례와 판단으로 바꿔 쓰세요.'),
        ['issue', 'law', 'alt', 'exec'].map(function (k, ki) {
          return ex[k] ? h('details', { class: 'ax', open: ki === 0 }, h('summary', null, AXIS[k]), h('div', null, ex[k])) : null;
        }));

      // 지난번 답안
      var la = S.last0;
      var lastBox = la && (la.body || '').trim()
        ? h('details', { class: 'ax' }, h('summary', null, '지난번에 쓴 목차' + (la.date ? ' (' + GSN.fmtDate(la.date).replace(/\(.\)/, '') + ')' : '')), h('div', { class: 'ol' }, markedText(it, la.body))) : null;

      // 내 사례 메모
      var memo = h('textarea', { class: 'memo', id: 'memo', 'aria-label': '내 사례 메모', placeholder: '예) 내가 맡았던 ○○ 계획에서 이 논점을 적용한 경험 한두 줄' });
      memo.value = S.memo;
      memo.addEventListener('input', function () { S.memo = memo.value; clearTimeout(memoTimer); memoTimer = setTimeout(saveMemo, 600); });
      var saveCaseBtn = btn('사례 카드로 저장', 'small', function () {
        var txt = (S.memo || '').trim();
        if (!txt) { GSN.toast('저장할 메모가 비어 있어요. 위 칸에 사례를 한 줄 적어 주세요.', 'err'); memo.focus(); return; }
        var lines = txt.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
        var card = { id: 'case-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: snippet(it.question, 20) + ' 사례', kind: (it.practiceLink && it.practiceLink[0]) || '기타',
          summary: snippet(lines[0], 40), sentences: lines, field: it.field, sample: false };
        if (GSN.saveCases((GSN.cases() || []).concat([card])) === false) return;
        saveCaseBtn.disabled = true; saveCaseBtn.textContent = '사례 카드로 저장했어요';
        GSN.toast('사례 카드로 저장했어요. 다른 문항에서도 「틀·내 사례 넣기」로 넣을 수 있어요.', 'ok');
      });
      var memoBox = h('details', { class: 'ax', open: !!S.memo }, h('summary', null, '내 사례 메모 (선택)'),
        h('div', null, h('p', { class: 'muted', style: 'margin-bottom:6px' }, '이 문항에 쓸 내 실무 사례를 적어 두세요. 다른 문항에서도 쓰려면 사례 카드로 저장하세요.'), memo, h('p', { style: 'margin-top:8px' }, saveCaseBtn)));

      root.appendChild(head(false));
      root.appendChild(h('div', { class: 'page cmp-page' }, qmeta(), h('p', { class: 'q' }, it.question), board.el, rewriteBox, cmp, cpBox, expl, sourcesBox(it), lastBox, memoBox));
      nextBar = bar('', function () {
        if (stage !== 3 || S.committed) return; // 빠른 두 번 누름 방지
        var un = unset();
        if (un.length) { // 고를 곳으로 데려간다
          cps.forEach(function (c) { rows[c.id].classList.toggle('unset', c === un[0]); });
          rows[un[0].id].scrollIntoView({ block: 'center' });
          try { segs[un[0].id][0].focus({ preventScroll: true }); } catch (e) { /* 무시 */ }
          return;
        }
        clearTimeout(memoTimer); commit(); stage = 4; clearUndo(); unwind(null); show();
      });
      nextBar.classList.add('wide');
      root.appendChild(nextBar);
      drawChecks();
    }

    /* 기록 남기기 (4단계로 들어갈 때 한 번) */
    function commit() {
      if (S.committed) return;
      var it = S.item, pr = GSN.progress(), t = sessionDate, realT = GSN.today();
      var r = pr.items[it.id] || (pr.items[it.id] = {});
      var checks = S.checks, vals = Object.keys(checks).map(function (k) { return checks[k]; });
      var result;
      try { result = SRS.resultFromChecks(checks); } catch (e) { result = null; }
      if (['again', 'hard', 'good'].indexOf(result) < 0) result = vals.indexOf('unknown') >= 0 ? 'again' : (vals.every(function (v) { return v === 'ok'; }) && vals.length ? 'good' : 'hard');
      var dup = (r.history || []).some(function (x) { return x && x.date === t && x.attempt === S.attemptNo; });
      var prev = { level: r.level, due: r.due, history: r.history || [] };
      var ns = SRS.nextReview(prev, result, realT);
      var minutes = Math.max(1, Math.round(S.elapsed / 60000));
      var kr = S.kwRes || [];
      if (!dup) r.level = ns.level;
      if (!dup) r.due = ns.due; else ns.due = r.due || ns.due;
      if (!dup) r.history = (r.history || []).concat([{ date: t, attempt: S.attemptNo, result: result, hit: vals.filter(function (v) { return v === 'ok'; }).length, total: vals.length,
        keyHit: kr.filter(function (x) { return x.hit; }).length, keyTotal: kr.length, minutes: minutes, mode: mode === 'exam' ? 'exam' : 'normal' }]);
      r.lastChecks = JSON.parse(JSON.stringify(checks));
      r.memo = S.memo;
      r.lastAnswer = { kw: S.kw.slice(), body: S.body, date: t };
      delete r.draft;
      var wp = pr.weakPoints[it.id] || (pr.weakPoints[it.id] = {});
      var weakList = [];
      (it.checkpoints || []).forEach(function (c) {
        var v = checks[c.id]; if (!v) return;
        var w = wp[c.id] || (wp[c.id] = { missCount: 0, last: v });
        if (v !== 'ok') { w.missCount++; weakList.push(c.text); }
        w.last = v;
      });
      if (pr.today && pr.today.date === t && pr.today.queue.indexOf(it.id) >= 0 && pr.today.done.indexOf(it.id) < 0) {
        pr.today.done.push(it.id);
        if (pr.today.done.length >= pr.today.queue.length) pr.today.finishedAt = Date.now();
      }
      GSN.saveProgress(pr);
      if (!dup) GSN.markStudied(minutes, t);
      var m = savedMore();
      if (m && m.queue.indexOf(it.id) >= 0 && m.done.indexOf(it.id) < 0) { m.done.push(it.id); GSN.store.set('more', m); }
      GSN.keepStorage();
      S.committed = { result: result, computed: ns.due, choice: 'keep', weak: weakList, vals: vals };
      sessionMs += S.elapsed; sessionCount++;
    }

    /* 4단계 : 복습 날짜 */
    function stage4() {
      var c = S.committed, last = idx >= queue.length - 1, t = GSN.today();
      var d0 = Math.max(1, GSN.daysBetween(t, c.computed)), dSlow = nextLonger(d0);
      var opts = [];
      if (d0 > 1) opts.push(['fast', 1]);
      opts.push(['keep', d0]);
      if (dSlow > d0) opts.push(['slow', dSlow]);
      var big = h('div', { class: 'next-date', 'aria-live': 'polite' });
      var seg = h('div', { class: 'seg', role: 'group', 'aria-label': '복습 날짜 바꾸기' }, opts.map(function (o) {
        return h('button', { type: 'button', class: 'day', 'aria-pressed': 'false', onclick: function () {
          c.choice = o[0];
          var pr = GSN.progress(); pr.items[S.item.id].due = GSN.addDays(t, o[1]); GSN.saveProgress(pr); draw();
        } }, dayWord(o[1]) + (o[0] === 'keep' ? ' (추천)' : ''));
      }));
      function draw() {
        var due = GSN.progress().items[S.item.id].due, n = GSN.daysBetween(t, due);
        big.textContent = GSN.fmtDate(due).replace(/\(.\)/, '') + ', ' + dayWord(n);
        Array.prototype.forEach.call(seg.children, function (b, i) { b.setAttribute('aria-pressed', opts[i][0] === c.choice ? 'true' : 'false'); });
      }
      var why = c.result === 'good' ? '논점을 모두 썼으니 간격을 늘려 다시 나와요.' : (c.result === 'again' ? '몰랐던 논점이 있어 빨리 다시 나와요.' : '놓친 논점이 있어 조금 빨리 다시 나와요.');
      root.appendChild(head(false));
      root.appendChild(h('div', { class: 'page' },
        h('p', { class: 'saved-line' }, '✓ 기록했어요'),
        h('h1', { class: 'sec-title' }, '이 문항은 이날 다시 나와요'), big, h('p', { class: 'muted' }, why),
        h('div', { class: 'lbl' }, '날짜 바꾸기'), seg,
        c.weak.length
          ? h('div', { class: 'weakbox' }, h('p', { style: 'font-weight:700' }, '다음에는 이렇게 ' + c.weak.length + '개'), h('ul', { class: 'weaklist' }, c.weak.map(function (w) { return h('li', null, todoText(w)); })))
          : h('p', { class: 'green weakbox', style: 'font-weight:700' }, '모든 논점을 썼어요. 잘하셨어요.'),
        h('div', { class: 'more-row' }, btn('예시 다시 보기', 'text small', function () { look(S.item.id, { noStart: true }); }),
          !last ? btn('여기까지 하고 끝내기', 'text small', function () { finish(); }) : null)));
      draw();
      root.appendChild(bar(last ? '끝내기' : '다음 문항 (' + (queue.length - idx - 1) + '개 남음)', function () {
        if (last) finish();
        else { idx++; loadItem(); show(); }
      }, true));
    }

    /* 끝 화면 : 한 만큼만 말하고, 남은 것을 이어 할 수 있게 한다 */
    function finish() {
      if (finished) return;
      finished = true; shownAt = Date.now(); clearInterval(timer); stopMicNow(); mainAction = null;
      var pr = GSN.progress(), t = GSN.today(), sk = GSN.streak(), tm = GSN.addDays(t, 1);
      var tomorrow = allItems().filter(function (it) { var r = rec(it.id); return !!(r && r.due) && r.due <= tm; }).length;
      var cnt = (pr.days[sessionDate] && pr.days[sessionDate].count) || 0;
      var mins = Math.max(sessionCount ? 1 : 0, Math.round(sessionMs / 60000));
      var td = pr.today, extra = dueLeft().length;
      var left = td && td.date === t ? td.queue.filter(function (id) { return td.done.indexOf(id) < 0; }).length : 0;
      var title = mode === 'today' && !left ? '오늘 할 것을 다 했어요' : '이번에 ' + sessionCount + '문항을 마쳤어요';
      root.textContent = '';
      root.appendChild(h('div', { class: 'page center' },
        h('h1', { class: 'title', style: 'margin-top:24px' }, title),
        h('div', { class: 'bignum' }, sk.current + '일째'),
        h('p', { class: 'muted' }, streakNote(sk)),
        h('div', { class: 'stats' },
          h('div', null, h('b', null, String(cnt)), h('span', null, '오늘 푼 문항')),
          h('div', null, h('b', null, mins + '분'), h('span', null, '이번에 쓴 시간')),
          h('div', null, h('b', null, String(tomorrow)), h('span', null, '내일 복습'))),
        h('p', null, left ? '오늘 목록에 ' + left + '문항이 남아 있어요.' : (tomorrow ? '내일은 복습 문항부터 나와요.' : '내일은 새 문항으로 이어 가요.'))));
      var second = left ? btn('남은 ' + left + '문항 하기', '', function () { GSN.go('train', { mode: 'today' }, { replace: true }); })
        : btn(moreField ? '이 분야 더 풀기' : (extra ? '밀린 복습 하기' : '더 풀기'), '', function () { GSN.go('train', { mode: 'more', field: moreField || undefined }, { replace: true }); });
      root.appendChild(actionbar(second, btn('홈으로', 'primary', function () { GSN.go('home', null, { replace: true }); })));
      window.scrollTo(0, 0);
    }

    /* 3분 핵심어 (12.5) */
    function quickInput() {
      var it = S.item;
      var kt = kwTools('떠오르는 핵심어만 적어 보세요');
      root.appendChild(head(true));
      root.appendChild(h('div', { class: 'page' }, idx === 0 ? h('p', { class: 'info-line quick-intro' }, totalN + '문항을 1분씩, 핵심어만 적고 맞춰 봐요.') : null, qmeta(), h('p', { class: 'q' }, it.question), kt.el));
      root.appendChild(bar('맞춰 보기', function () { kt.flush(); quickStep = 'result'; show(); }, true));
    }
    function quickResult() {
      var it = S.item, board = kwBoard(it, S);
      root.appendChild(head(false));
      root.appendChild(h('div', { class: 'page' }, qmeta(), h('p', { class: 'q' }, it.question),
        board.el,
        h('details', { class: 'ax' }, h('summary', null, '예시 목차'), h('div', { class: 'ol' }, (it.outline || []).join('\n'))),
        h('p', { class: 'muted', style: 'margin-top:16px' }, '「헷갈려요」를 누르면 내일 다시 나와요.')));
      root.appendChild(actionbar(btn('헷갈려요', '', function () { quickAnswer(true); }), btn('기억나요', 'primary', function () { quickAnswer(false); })));
    }
    function quickAnswer(confused) {
      if (S.answered) return;
      S.answered = true;
      var it = S.item, pr = GSN.progress(), t = sessionDate, realT = GSN.today(), kr = S.kwRes || [];
      var minutes = Math.max(1, Math.round(S.elapsed / 60000));
      var r = pr.items[it.id] || (pr.items[it.id] = {});
      r.quickAt = realT; // 오늘 다시 3분 모드를 열면 다른 문항이 먼저 나오게
      if (confused) {
        r.level = r.level || 0; r.due = GSN.addDays(realT, 1);
        r.history = (r.history || []).concat([{ date: t, result: 'again', hit: 0, total: 0, keyHit: kr.filter(function (x) { return x.hit; }).length, keyTotal: kr.length, minutes: minutes, mode: 'quick3' }]);
        quickConfuse++;
      } else quickRemember++;
      GSN.saveProgress(pr);
      GSN.markStudied(minutes, t);
      sessionMs += S.elapsed; sessionCount++;
      if (idx < queue.length - 1) { idx++; loadItem(); show(); } else quickFinish();
    }
    function quickFinish() {
      finished = true; shownAt = Date.now(); clearInterval(timer); mainAction = null;
      var sk = GSN.streak();
      root.textContent = '';
      root.appendChild(h('div', { class: 'page center' },
        h('h1', { class: 'title', style: 'margin-top:24px' }, '3분 핵심어를 마쳤어요'),
        h('div', { class: 'bignum' }, sk.current + '일째'),
        h('p', { class: 'muted' }, streakNote(sk)),
        h('div', { class: 'stats two' },
          h('div', null, h('b', null, String(quickRemember)), h('span', null, '기억나요')),
          h('div', null, h('b', null, String(quickConfuse)), h('span', null, '헷갈려요'))),
        h('p', null, quickConfuse ? '헷갈린 문항은 내일 다시 나와요. 오늘 공부한 날로 기록했어요.' : '오늘 공부한 날로 기록했어요.')));
      root.appendChild(actionbar(btn('3문항 더', '', function () { GSN.go('train', { mode: 'quick3' }); }), btn('홈으로', 'primary', function () { GSN.go('home', null, { replace: true }); })));
      window.scrollTo(0, 0);
    }

    loadItem();
    show();

    return function cleanup() {
      clearInterval(timer); clearTimeout(memoTimer); stopMicNow();
      window.removeEventListener('popstate', onPop); root.removeEventListener('click', onQuick, true);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('gsn-flush', flushNow);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onKey);
      if (!finished && S && !S.committed) {
        if (stage === 3 && S.memo) saveMemo();
        saveDraft();
      }
    };
  }

  /* ---------- 귀로 듣기 (12.5) ---------- */
  function listenRanges() {
    var t = GSN.today(), all = allItems(), td = buildToday(), out = [];
    function ids(list) { return list.map(function (it) { return it.id; }); }
    function add(v, label, list) { if (list.length) out.push({ value: v, label: label + ' (' + list.length + '문항)', ids: list }); }
    add('today', '오늘 목록', td.queue.slice());
    add('due', '복습할 때가 된 것', ids(all.filter(function (it) { return isDueItem(it.id, t); })));
    add('weak', '논점을 놓친 것', ids(all.filter(function (it) { var x = rec(it.id); return !!(x && x.lastChecks && Object.keys(x.lastChecks).some(function (k) { return x.lastChecks[k] !== 'ok'; })); })));
    add('all', '모든 문항', ids(all));
    ((pack() || {}).fields || []).forEach(function (f) { add('f:' + f.id, f.name, ids(all.filter(function (it) { return it.field === f.id; }))); });
    return out;
  }
  function renderListen(root) {
    var p = pack();
    if (!p) { errView(root, ERR_PACK); return; }
    var run = 0, playing = false, i = 0, partNow = -1, alive = true, lock = null, stopAll = function () {};
    var wrap = h('div', { class: 'page stack' });
    root.appendChild(h('div', { class: 'tr-head' }, h('div', { class: 'tr-bar' }, btn('나가기', 'text', function () { GSN.go('home', null, { replace: true }); }), h('h1', { class: 'tr-step' }, '귀로 듣기'), h('span', { class: 'tr-gap' }))));
    root.appendChild(wrap);

    function unsupported() {
      wrap.textContent = '';
      wrap.appendChild(h('div', { class: 'info-line warn' }, '이 기기에 한국어 읽기 음성이 없어 소리를 낼 수 없어요. 휴대폰이나 PC의 설정에서 한국어 음성을 설치한 뒤 다시 열어 주세요.'));
      wrap.appendChild(h('p', null, '소리 없이 짧게 하려면 3분 핵심어를 써 보세요.'));
      wrap.appendChild(btn('3분 핵심어 하기', 'primary', function () { GSN.go('train', { mode: 'quick3' }, { replace: true }); }));
    }
    // 화면이 꺼지면 소리가 멈추는 휴대폰이 많아, 듣는 동안에는 화면을 켜 둔다(지원할 때만)
    function keepAwake(on) {
      try {
        if (on && !lock && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) {
          if (!playing || !alive) { l.release(); return; }
          lock = l; l.addEventListener('release', function () { lock = null; });
        }).catch(function () {});
        if (!on && lock) { lock.release(); lock = null; }
      } catch (e) { /* 무시 */ }
    }
    function buildUI() {
      var ranges = listenRanges(), S = GSN.settings();
      var cur = ranges.filter(function (r) { return r.value === S.listenRange; })[0] || ranges[0];
      function startAt() { var ix = cur.ids.indexOf((GSN.settings().listenAt || {})[cur.value]); i = ix > 0 ? ix : 0; }
      function remember() { var at = Object.assign({}, GSN.settings().listenAt || {}); at[cur.value] = cur.ids[i]; GSN.saveSettings({ listenAt: at, listenRange: cur.value }); }
      startAt();
      var card = h('div', { class: 'listen-card' }), pos = h('p', { class: 'muted', role: 'status' });
      var playBtn = h('button', { type: 'button', class: 'btn primary' });
      var prevBtn = btn('이전', '', function () { move(-1); }), nextBtn = btn('다음', '', function () { move(1); });
      prevBtn.setAttribute('aria-label', '이전 문항'); nextBtn.setAttribute('aria-label', '다음 문항');
      var rangeSel = h('select', { class: 'sel', id: 'listen-range', onchange: function () {
        halt(); cur = ranges.filter(function (r) { return r.value === rangeSel.value; })[0]; startAt(); remember(); draw();
      } }, ranges.map(function (r) { return h('option', { value: r.value }, r.label); }));
      rangeSel.value = cur.value;
      var rateSel = h('select', { class: 'sel', id: 'listen-rate', onchange: function () { GSN.saveSettings({ speechRate: parseFloat(rateSel.value) }); } },
        [['0.9', '느리게'], ['1', '보통'], ['1.2', '빠르게']].map(function (o) { return h('option', { value: o[0] }, o[1]); }));
      rateSel.value = String(S.speechRate || 1);
      if (!rateSel.value) rateSel.value = '1';
      function partsOf(it) {
        var ks = it.keywords.join(', ');
        return [{ t: it.question, say: '문제. ' + it.question, cls: 'q' }, { t: '핵심어 : ' + ks, say: '핵심어. ' + ks, cls: 'lk' }]
          .concat((it.outline || []).map(function (o, k) { return { t: o, say: (k ? '' : '예시 목차. ') + o, cls: 'lo' }; }));
      }
      function draw() {
        var it = GSN.packs.item(cur.ids[i]);
        card.textContent = '';
        card.appendChild(h('div', { class: 'qmeta' }, fieldTag(it.field), h('span', { class: 'muted' }, typeLabel(it) + ' ' + it.points + '점')));
        partsOf(it).forEach(function (x, k) { card.appendChild(h('p', { class: x.cls + (k === partNow && playing ? ' saying' : '') }, x.t)); });
        pos.textContent = cur.ids.length + '문항 중 ' + (i + 1) + '번째';
        playBtn.textContent = playing ? '멈춤' : '듣기 시작';
        prevBtn.disabled = i === 0; nextBtn.disabled = i >= cur.ids.length - 1;
      }
      async function loop() {
        var my = ++run;
        playing = true; keepAwake(true);
        while (alive && my === run) {
          var parts = partsOf(GSN.packs.item(cur.ids[i]));
          remember();
          for (var k = 0; k < parts.length; k++) {
            if (!alive || my !== run) return;
            partNow = k; draw();
            await GSN.speech.speak(parts[k].say, { rate: GSN.settings().speechRate || 1 });
          }
          if (!alive || my !== run) return;
          partNow = -1;
          if (i < cur.ids.length - 1) { i++; draw(); }
          else { halt(); i = 0; remember(); draw(); GSN.toast('고른 문항을 모두 읽었어요.', 'ok'); return; }
        }
      }
      function halt() { run++; GSN.speech.stopSpeaking(); playing = false; partNow = -1; keepAwake(false); }
      function move(d) {
        var was = playing;
        halt();
        i = Math.max(0, Math.min(cur.ids.length - 1, i + d)); remember(); draw();
        if (was) setTimeout(function () { if (alive && !playing) loop(); }, 150);
      }
      playBtn.addEventListener('click', function () { if (playing) { halt(); draw(); } else loop(); });
      stopAll = halt;
      wrap.textContent = '';
      wrap.appendChild(h('div', { class: 'listen-opts' }, h('label', { for: 'listen-range' }, '들을 문항'), rangeSel, h('label', { for: 'listen-rate' }, '빠르기'), rateSel));
      wrap.appendChild(h('p', { class: 'muted' }, '문제, 핵심어, 예시 목차 순서로 읽어요. 듣는 동안에는 화면을 켜 두세요. 화면을 끄면 소리가 멈추는 휴대폰이 있어요.'));
      wrap.appendChild(pos); wrap.appendChild(card);
      root.appendChild(h('div', { class: 'actionbar listen-bar' }, h('div', { class: 'actionbar-in' }, prevBtn, playBtn, nextBtn)));
      draw();
    }
    if (GSN.speech.canSpeak) buildUI();
    else if ('speechSynthesis' in window) {
      wrap.appendChild(h('p', { class: 'muted' }, '읽기 음성을 찾고 있어요…'));
      var decided = false;
      var decide = function () { if (decided || !alive) return; decided = true; if (GSN.speech.canSpeak) buildUI(); else unsupported(); };
      try { window.speechSynthesis.addEventListener('voiceschanged', function () { if (!decided && GSN.speech.canSpeak) decide(); }); } catch (e) { /* 무시 */ }
      setTimeout(decide, 1500);
    } else unsupported();
    return function () { alive = false; run++; stopAll(); GSN.speech.stopSpeaking(); keepAwake(false); };
  }

  GSN.registerScreen('home', { render: renderHome, title: '오늘', tab: 'today' });
  GSN.registerScreen('train', { render: renderTrain, title: '훈련', tab: null });
  GSN.registerScreen('listen', { render: renderListen, title: '귀로 듣기', tab: null });
  GSN.buildToday = buildToday;
  GSN.look = look;
  /* grade.js 가 함께 쓰는 도우미 */
  GSN.trainUtil = { matchKeywords: matchKeywords, markedText: markedText, sourcesBox: sourcesBox, fieldTag: fieldTag, typeLabel: typeLabel, btn: btn, actionbar: actionbar, outlineBlocks: outlineBlocks, nextLonger: nextLonger, dayWord: dayWord, savedMore: savedMore, streakNote: streakNote, AXIS: AXIS, dueLeft: dueLeft };
})();
