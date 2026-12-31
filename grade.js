/* grade.js : 완료하고 채점받기. 답안 저장 → 중계에 보내기 → 채점표 보기 → 복습 날짜와 점수 기록 (window.GSN.grade)
   보내는 것은 문항 자료와 그 문항의 답안뿐이다. 내 사례 카드, 메모, 지난 기록은 보내지 않는다. */
(function () {
  'use strict';
  var GSN = window.GSN, h = GSN.h, SRS = window.SRS, U = GSN.trainUtil, btn = U.btn;
  var WAIT_MS = 170000, MAX_BODY = 8000, KEEP_FULL = 40, KEEP_ALL = 300, LIGHT_MS = 30000; // LIGHT_MS : 이만큼 기다리면 「가벼운 AI로 바로 받기」를 보여 준다
  var PARTS = [['keyword', '핵심어'], ['point', '논점'], ['structure', '구성'], ['accuracy', '정확성']];
  var running = {}, view = null; // view : 지금 열린 채점 화면 { id, draw }

  function url() { var u = String((window.GSN_CONFIG || {}).graderUrl || '').trim(); return /^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u) ? u : ''; }
  function on() { return GSN.settings().gradeMode !== 'self'; }

  /* ---------- 저장 : 문항팩마다 채점 기록을 따로 둔다 ---------- */
  function packId() { var p = GSN.packs.active(); return p ? p.packId : '_none'; }
  function key(pid) { return 'grades.' + (pid || packId()); }
  function all(pid) { var a = GSN.store.get(key(pid), []); return Array.isArray(a) ? a.filter(function (x) { return x && x.id && Array.isArray(x.items); }) : []; }
  function get(id, pid) { return all(pid).filter(function (x) { return x.id === id; })[0] || null; }
  function thin(s) { // 오래된 결과는 점수만 남겨 저장 공간을 아낀다
    return { id: s.id, pack: s.pack, date: s.date, at: s.at, mode: s.mode, status: s.status, applied: s.applied, thin: true,
      items: s.items.map(function (x) { return { id: x.id, kw: [], body: '', blank: x.blank }; }),
      result: s.result ? { percent: s.result.percent, items: s.result.items.map(function (r) { return { id: r.id, percent: r.percent, score: r.score, points: r.points }; }) } : null };
  }
  function put(s) {
    var a = all(s.pack), i = -1;
    a.forEach(function (x, k) { if (x.id === s.id) i = k; });
    if (i >= 0) a[i] = s; else a.push(s);
    a.sort(function (x, y) { return x.at - y.at; });
    var over = a.length - KEEP_FULL;
    a = a.map(function (x, k) { return k < over && x.status === 'done' && x.applied && !x.thin ? thin(x) : x; }).slice(-KEEP_ALL);
    return GSN.store.set(key(s.pack), a);
  }
  function patch(id, pid, o) { var s = get(id, pid); if (!s) return null; Object.keys(o).forEach(function (k) { s[k] = o[k]; }); put(s); return s; }
  /* 그 문항이 든 가장 최근 채점. date 를 주면 그날 것만 */
  function find(itemId, date) {
    var a = all().filter(function (s) { return !s.thin && (!date || s.date === date || s.doneDate === date) && s.items.some(function (x) { return x.id === itemId; }); });
    return a.length ? a[a.length - 1].id : null;
  }
  function waiting() { return all().filter(function (s) { return s.status !== 'done' && s.status !== 'skip'; }); }

  /* ---------- 내 사례가 답안에 들어 있는지 ---------- */
  function flat(s) { return String(s).replace(/\s+/g, ''); }
  function findCases(list) {
    var saved = [];
    (GSN.cases() || []).forEach(function (c) { var l = c.sentences || c.lines || c.phrases || (c.summary ? [c.summary] : []); saved = saved.concat(typeof l === 'string' ? l.split(/\n+/) : l); });
    var out = [];
    list.forEach(function (e, i) {
      var memo = (GSN.progress().items[e.id] || {}).memo || '';
      var lines = {};
      saved.concat(String(memo).split(/\n+/), (e.cases || []).join('\n').split(/\n+/)).forEach(function (l) { l = flat(l); if (l.length >= 8) lines[l] = 1; });
      var keys = Object.keys(lines), hit = false;
      var rest = e.body.split('\n').map(function (line) {
        var f = flat(line);
        // 사례 줄이 그대로 있거나, 넣은 뒤 조금 고친 줄(앞이나 뒤 12자가 같은 줄)을 찾는다
        var mine = keys.some(function (k) { return f.indexOf(k) >= 0 || (k.length >= 16 && (f.indexOf(k.slice(0, 12)) >= 0 || f.indexOf(k.slice(-12)) >= 0)); });
        if (!mine) return line;
        hit = true; return null;
      }).filter(function (x) { return x !== null; }).join('\n').trim();
      if (hit) out.push({ index: i, rest: rest });
    });
    return out;
  }

  /* ---------- 완료 : 답과 푼 기록을 먼저 저장한다 ---------- */
  function submit(list, o) {
    var pr = GSN.progress(), t = o.date, real = GSN.today(), minutes = 0, wrote = 0;
    var s = { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), pack: packId(), date: t, doneDate: real, at: Date.now(), mode: o.mode, status: 'new', code: null, applied: false, result: null, items: [] };
    list.forEach(function (e) {
      var it = GSN.packs.item(e.id); if (!it) return;
      var r = pr.items[e.id] || (pr.items[e.id] = {}), blank = !e.kw.length && !e.body;
      var loc = U.matchKeywords(it, e.kw, e.body), n = loc.filter(function (x) { return x.hit; }).length;
      var x = { id: e.id, kw: e.kw, body: e.body, blank: blank, prev: { level: r.level, due: r.due } };
      if (e.send !== undefined) x.send = e.send;
      s.items.push(x);
      // 채점 전 임시 결과 : 핵심어를 절반 넘게 썼으면 조금 빨리, 아니면 내일 다시. 채점이 끝나면 점수로 다시 정한다
      var res = !blank && n / loc.length >= 0.5 ? 'hard' : 'again', ns = SRS.nextReview({ level: r.level, due: r.due }, res, real);
      var min = blank ? 0 : Math.max(1, Math.round(e.ms / 60000));
      r.level = ns.level; r.due = ns.due;
      r.history = (r.history || []).concat([{ date: t, attempt: (r.history || []).length, result: res, hit: 0, total: 0, keyHit: n, keyTotal: loc.length, minutes: min, mode: o.mode === 'exam' ? 'exam' : 'ai', gid: s.id }]);
      if (!blank) { r.lastAnswer = { kw: e.kw.slice(), body: e.body, date: t }; minutes += min; wrote++; }
    });
    var ok = put(s);
    s.items.forEach(function (x) { // 답이 저장된 것을 확인한 뒤에만 쓰던 글을 지운다
      if (ok || !GSN.store.available()) delete pr.items[x.id].draft;
      if (pr.today && pr.today.date === t && pr.today.queue.indexOf(x.id) >= 0 && pr.today.done.indexOf(x.id) < 0) pr.today.done.push(x.id);
    });
    if (pr.today && pr.today.date === t && pr.today.done.length >= pr.today.queue.length) pr.today.finishedAt = Date.now();
    GSN.saveProgress(pr);
    for (var i = 0; i < wrote; i++) GSN.markStudied(i ? 0 : minutes, t);
    var m = U.savedMore();
    if (m) { s.items.forEach(function (x) { if (m.queue.indexOf(x.id) >= 0 && m.done.indexOf(x.id) < 0) m.done.push(x.id); }); GSN.store.set('more', m); }
    GSN.keepStorage();
    return s.id;
  }

  /* 채점 결과를 복습 날짜·약한 논점·푼 기록에 넣는다(한 번만) */
  function resultOf(p) { return p >= 80 ? 'good' : (p >= 50 ? 'hard' : 'again'); }
  function apply(s) {
    if (s.applied || s.status !== 'done' || s.pack !== packId()) return s;
    var pr = GSN.progress(), today = GSN.today();
    s.items.forEach(function (x) {
      var g = s.result.items.filter(function (y) { return y.id === x.id; })[0], r = pr.items[x.id], it = GSN.packs.item(x.id);
      if (!g || !r || !it) return;
      var hs = (r.history || []).filter(function (e) { return e && e.mode !== 'quick3'; });
      var e = hs.filter(function (y) { return y.gid === s.id; })[0], latest = !!e && hs[hs.length - 1] === e;
      var res = g.blank ? 'again' : resultOf(g.percent);
      if (e) { e.result = res; e.percent = g.percent; e.hit = g.checks.filter(function (c) { return c.s === 'ok'; }).length; e.total = g.checks.length; e.keyHit = g.keywords.filter(function (k) { return k.hit; }).length; e.keyTotal = g.keywords.length; }
      if (!latest) return; // 그 뒤에 다시 푼 문항은 새 기록을 그대로 둔다
      if (!x.dueSet) { var ns = SRS.nextReview(x.prev || {}, res, today); r.level = ns.level; r.due = ns.due; }
      if (g.blank) return;
      var wp = pr.weakPoints[x.id] || (pr.weakPoints[x.id] = {});
      r.lastChecks = {};
      g.checks.forEach(function (c) {
        var v = c.s === 'ok' ? 'ok' : (c.s === 'wrong' ? 'unknown' : 'miss');
        r.lastChecks[c.id] = v;
        var w = wp[c.id] || (wp[c.id] = { missCount: 0, last: v });
        if (v !== 'ok') w.missCount++;
        w.last = v;
      });
    });
    GSN.saveProgress(pr);
    s.applied = true; put(s);
    return s;
  }

  /* 미리 써 둔 추천 답안(data/model_answers.js). 기본 문항과 번호와 문제 글이 모두 같을 때만 쓴다(내가 고친 문항에 엉뚱한 답이 붙지 않게) */
  function modelAnswer(it) {
    var m = window.GSN_MODEL_ANSWERS, a = it && m && Object.prototype.hasOwnProperty.call(m, it.id) ? m[it.id] : '';
    if (typeof a !== 'string' || !a.trim()) return '';
    return (window.GSN10_PACKS || []).some(function (p) { return p && (p.items || []).some(function (x) { return x.id === it.id && x.question === it.question; }); }) ? a.trim() : '';
  }

  /* ---------- 보내기 ---------- */
  function payload(s, pass, light) {
    return JSON.stringify({ v: 1, action: 'grade', light: light ? true : undefined, pass: pass, items: s.items.map(function (x) {
      var it = GSN.packs.item(x.id);
      return { id: it.id, type: it.type, points: it.points, question: it.question, keywords: it.keywords, keywordAliases: it.keywordAliases || {},
        checkpoints: it.checkpoints.map(function (c) { return { id: c.id, text: c.text }; }), outline: it.outline, explain: it.explain, wantAnswer: modelAnswer(it) ? undefined : true, answer: { kw: x.kw, body: x.send !== undefined ? x.send : x.body } };
    }) });
  }
  async function call(body, ac) {
    if (navigator.onLine === false) return { ok: false, code: 'offline' };
    ac = ac || new AbortController();
    var late = false, timer = setTimeout(function () { late = true; ac.abort(); }, WAIT_MS);
    try {
      // text/plain 이라 브라우저가 사전 요청 없이 바로 보낸다
      var res = await fetch(url(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, redirect: 'follow', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ac.signal });
      var text = await res.text(), d = null;
      try { d = JSON.parse(text); } catch (e) { d = null; }
      if (!d || typeof d !== 'object') return { ok: false, code: 'server' };
      return d;
    } catch (e) { return { ok: false, code: late ? 'timeout' : (navigator.onLine === false ? 'offline' : 'net') }; }
    finally { clearTimeout(timer); }
  }
  function strs(v) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string' && x.trim(); }) : []; }
  /* 받은 채점표가 보낸 문항과 맞는지 확인하고 필요한 것만 남긴다. 맞지 않으면 null */
  function check(s, d) {
    if (!Array.isArray(d.items) || typeof d.percent !== 'number') return null;
    var items = s.items.map(function (x) {
      var g = d.items.filter(function (y) { return y && y.id === x.id; })[0];
      if (!g || !(g.percent >= 0 && g.percent <= 100) || !Array.isArray(g.keywords) || !Array.isArray(g.checks) || !g.parts) return null;
      return { id: x.id, blank: !!g.blank, percent: Math.round(g.percent), score: Number(g.score) || 0, points: Number(g.points) || 0, parts: g.parts, keywords: g.keywords, checks: g.checks,
        good: strs(g.good), wrong: strs(g.wrong), missing: strs(g.missing), answer: String(g.answer || ''), verify: strs(g.verify) };
    });
    if (items.indexOf(null) >= 0) return null;
    return { percent: Math.max(0, Math.min(100, Math.round(d.percent))), overall: String(d.overall || ''), light: !!d.light, items: items };
  }

  /* 처음 한 번 : 답안이 구글로 간다는 안내와 동의 */
  async function consent() {
    if (GSN.settings().gradeConsent) return true;
    var a = await GSN.choose('답안이 구글로 보내지고 구글이 서비스 개선에 쓸 수 있어요. 실제 과업의 비공개 내용은 쓰지 마세요.', [
      { label: '알겠어요, 채점받기', value: 'yes', primary: true }, { label: '보내지 않기', value: 'no' }]);
    if (a !== 'yes') return false;
    GSN.saveSettings({ gradeConsent: GSN.today() });
    return true;
  }
  /* 비밀번호는 이 기기에만 저장한다(백업 파일에도 넣지 않는다) */
  function askPass(note, label) {
    label = label || '저장하고 채점받기';
    return new Promise(function (resolve) {
      var done = false, ref = {};
      function end(v) { if (done) return; done = true; if (ref.s) ref.s.close(); resolve(v); }
      var inp = h('input', { type: 'password', inputmode: 'numeric', class: 'pass-in', id: 'grade-pass', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-autofocus': '1' });
      var msg = h('p', { class: 'red pass-msg', role: 'alert' }, note || '');
      var ok = h('button', { type: 'submit', class: 'btn primary block' }, label);
      var form = h('form', { onsubmit: async function (e) {
        e.preventDefault();
        var v = inp.value.trim();
        if (!v) { msg.textContent = '비밀번호를 넣어 주세요.'; inp.focus(); return; }
        ok.disabled = true; ok.textContent = '확인하고 있어요';
        var d = await call(JSON.stringify({ v: 1, action: 'check', pass: v }));
        ok.disabled = false; ok.textContent = label;
        if (d.ok) { GSN.store.set('graderPass', v); end(v); return; }
        msg.textContent = d.code === 'bad_pass' ? '비밀번호가 맞지 않아요. 다시 넣어 주세요.' : say(d).title + ' ' + say(d).text;
        inp.focus();
      } }, h('label', { class: 'lbl', for: 'grade-pass' }, '채점 비밀번호'), inp, msg,
        h('label', { class: 'pass-show' }, h('input', { type: 'checkbox', onchange: function () { inp.type = this.checked ? 'text' : 'password'; } }), '비밀번호 보기'),
        h('p', { class: 'muted pass-note' }, '처음 한 번만 넣으면 이 기기에 저장돼요. ' + (label === '저장하기' ? '' : '답안은 이미 저장했으니 나중에 넣어도 괜찮아요.')), ok);
      ref.s = GSN.sheet('비밀번호 넣기', form, function () { end(null); });
    });
  }

  /* light : 가벼운 AI로만. 이미 기다리는 중이면 앞 요청을 버리고 새로 보낸다 */
  async function run(id, pid, light) {
    var s = get(id, pid), old = running[id];
    if (!s || s.status === 'done' || (old && !(light && old.sent && !old.light))) return;
    var me = running[id] = { from: Date.now(), light: !!light, ac: new AbortController() };
    if (old) old.ac.abort();
    function mine() { return running[id] === me; } // 거짓이면 그사이 새 요청으로 바뀐 것
    function stop(code, extra) { if (!mine()) return; delete running[id]; patch(id, pid, Object.assign({ status: 'fail', code: code }, extra || {})); redraw(id); }
    if (!url()) { stop('nourl'); return; }
    var long = s.items.filter(function (x) { return (x.send !== undefined ? x.send : x.body).length > MAX_BODY; })[0];
    if (long) { stop('too_big'); return; }
    if (navigator.onLine === false) { stop('offline'); return; }
    if (!(await consent())) { stop('noconsent'); return; }
    var pass = GSN.store.get('graderPass', '');
    if (!pass) pass = await askPass(s.code === 'bad_pass' ? '비밀번호가 맞지 않아요. 다시 넣어 주세요.' : '');
    if (!pass) { stop('nopass'); return; }
    if (!get(id, pid)) { delete running[id]; return; }
    me.from = Date.now(); me.sent = true;
    patch(id, pid, { status: 'wait', code: null }); redraw(id);
    var d = await call(payload(s, pass, light), me.ac);
    if (!mine()) return; // 버린 요청의 답은 쓰지 않는다
    if (!d.ok) {
      if (d.code === 'bad_pass') GSN.store.remove('graderPass');
      stop(String(d.code || 'server'), { retryAfter: Number(d.retryAfter) || null });
      if (!view || view.id !== id) GSN.toast('채점을 받지 못했어요. 답안은 저장돼 있어요. ' + say(d).title, 'err');
      return;
    }
    var res = check(s, d);
    if (!res) { stop('broken'); return; }
    delete running[id];
    s = patch(id, pid, { status: 'done', code: null, result: res, gradedAt: Date.now() });
    if (!s) return; // 기다리는 동안 기록을 모두 지운 경우
    apply(s);
    if (view && view.id === id) redraw(id);
    else GSN.toast('채점이 끝났어요. ' + res.percent + '%예요.', 'ok', { action: '결과 보기', onAction: function () { GSN.go('grade', { id: id }); } });
  }
  function redraw(id) { if (view && view.id === id) view.draw(); }

  /* 안 될 때 할 말 : 무슨 일인지, 다음에 무엇을 하면 되는지 */
  function say(o) {
    var c = o.code, m = {
      offline: ['인터넷에 연결되어 있지 않아요.', '연결한 뒤 「다시 채점받기」를 누르세요.'],
      net: ['채점하는 곳에 닿지 못했어요.', '인터넷 연결을 확인하고 다시 해 보세요.'],
      quota_day: ['오늘 무료 채점 횟수를 다 썼어요.', '무료 횟수는 오후 4~5시쯤 다시 차요. 그 뒤에 다시 채점받으세요.'],
      limit_day: ['오늘 무료 채점 횟수를 다 썼어요.', '내일 다시 채점받으세요.'],
      limit_hour: ['한 시간에 채점할 수 있는 횟수를 다 썼어요.', '한 시간쯤 뒤에 다시 채점받으세요.'],
      quota_min: ['무료 사용량이 잠깐 찼어요.', (o.retryAfter > 90 ? Math.ceil(o.retryAfter / 60) + '분' : '1~2분') + ' 뒤에 다시 채점받으세요.'],
      busy: ['지금 채점하는 곳이 붐벼요.', '잠시 뒤 다시 채점받으세요.'],
      bad_pass: ['비밀번호가 맞지 않아요.', '「다시 채점받기」를 누르면 비밀번호를 새로 넣을 수 있어요.'],
      locked: ['비밀번호를 여러 번 틀려 잠시 막혔어요.', '한 시간쯤 뒤에 다시 해 보세요.'],
      nopass: ['비밀번호를 넣지 않았어요.', '「다시 채점받기」를 누르면 비밀번호를 넣을 수 있어요.'],
      noconsent: ['답안을 보내지 않았어요.', '채점받으려면 「다시 채점받기」를 누르세요. 보내지 않고 쓰려면 설정에서 「문항마다 스스로 비교」를 고르세요.'],
      timeout: ['채점이 너무 오래 걸려 멈췄어요.', '잠시 뒤 다시 채점받으세요.'],
      broken: ['채점 결과가 깨져서 왔어요.', '다시 채점받으면 대개 풀려요.'],
      stopped: ['채점이 중간에 멈췄어요.', '앱을 닫거나 새로 고치면 멈춰요. 다시 채점받으세요.'],
      too_big: ['답안이 너무 길어 보내지 못했어요.', '한 문항은 8,000자까지 채점받을 수 있어요.'],
      nourl: ['아직 채점받을 곳이 연결되지 않았어요.', '연결되기 전에는 핵심어 비교로 확인하세요.']
    }[c] || ['채점하는 곳의 설정에 문제가 있어요.', '앱을 준 사람에게 이 말을 전해 주세요 : ' + (c || 'server')];
    return { title: m[0], text: m[1] };
  }

  /* ---------- 채점 화면 ---------- */
  function pen(p) { return h('span', { class: 'pen' }, p + '%'); }
  function num(n) { return String(Math.round(n * 10) / 10); }
  function group(title, cls, arr) { return arr.length ? h('div', { class: 'fb ' + cls }, h('h4', null, title), h('ul', null, arr.map(function (t) { return h('li', null, t); }))) : null; }
  function fold(title, kids, open) { return h('details', { class: 'ax', open: !!open }, h('summary', null, title), h('div', null, kids)); }

  function dueLine(s, x) {
    var r = GSN.progress().items[x.id], t = GSN.today(); if (!r || !r.due || s.pack !== packId()) return null;
    var hs = (r.history || []).filter(function (e) { return e && e.mode !== 'quick3'; });
    if (!hs.length || hs[hs.length - 1].gid !== s.id || GSN.daysBetween(t, r.due) < 1) return null; // 다시 풀었거나 날짜가 지난 문항
    var d0 = GSN.daysBetween(t, r.due), txt = h('b', { 'aria-live': 'polite' }), box = h('div', { class: 'seg', role: 'group', 'aria-label': '복습 날짜 바꾸기', hidden: true });
    var days = [1, 3, 7, 14, 30, 60].filter(function (n) { return n !== d0; });
    var near = days.filter(function (n) { return n < d0; }).slice(-1).concat([d0], days.filter(function (n) { return n > d0; }).slice(0, 1));
    function draw() {
      var due = GSN.progress().items[x.id].due, n = GSN.daysBetween(t, due);
      txt.textContent = GSN.fmtDate(due).replace(/\(.\)/, '') + ', ' + U.dayWord(n);
      Array.prototype.forEach.call(box.children, function (b, i) { b.setAttribute('aria-pressed', near[i] === n ? 'true' : 'false'); });
    }
    near.forEach(function (n) { box.appendChild(h('button', { type: 'button', class: 'day', onclick: function () {
      var pr = GSN.progress(); pr.items[x.id].due = GSN.addDays(t, n); GSN.saveProgress(pr);
      var s2 = get(s.id, s.pack); s2.items.forEach(function (y) { if (y.id === x.id) y.dueSet = true; }); put(s2); draw(); // 직접 고른 날짜는 나중에 채점해도 바꾸지 않는다
    } }, U.dayWord(n))); });
    var ch = btn('바꾸기', 'text small', function () { box.hidden = !box.hidden; ch.setAttribute('aria-expanded', String(!box.hidden)); });
    ch.setAttribute('aria-expanded', 'false');
    draw();
    return h('div', { class: 'due' }, h('p', null, '다시 나오는 날 ', txt, ch), box);
  }

  function itemBlock(s, x, i, g) {
    var it = GSN.packs.item(x.id);
    var el = h('section', { class: 'gr-item', id: 'gr-' + x.id, 'aria-label': (i + 1) + '번 문항' });
    if (!it) { el.appendChild(h('p', { class: 'muted' }, '지금 쓰는 문항 파일에 없는 문항이에요.')); return el; }
    var loc = g ? g.keywords.map(function (k) { return { kw: k.k, hit: k.hit }; }) : U.matchKeywords(it, x.kw, x.body);
    var hit = loc.filter(function (k) { return k.hit; }), miss = loc.filter(function (k) { return !k.hit; });
    el.appendChild(h('div', { class: 'qmeta' }, s.items.length > 1 ? h('b', null, (i + 1) + '번') : null, U.fieldTag(it.field), h('span', { class: 'muted' }, U.typeLabel(it) + ' ' + it.points + '점')));
    el.appendChild(h('h2', { class: 'q' }, it.question));
    if (g) {
      el.appendChild(h('p', { class: 'gr-score' }, pen(g.percent), h('span', null, g.points + '점 중 ' + num(g.score) + '점')));
      if (x.blank) el.appendChild(h('p', { class: 'muted' }, '답을 비워 두어 0점이에요. ' + (modelAnswer(it) || g.answer ? '추천 답안을' : '예시 목차와 해설을') + ' 보고 내일 다시 풀어 보세요.'));
      else el.appendChild(h('ul', { class: 'gr-parts' }, PARTS.map(function (p) {
        var v = g.parts[p[0]] || { got: 0, max: 1 };
        return h('li', null, h('span', null, p[1]), h('span', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: { width: Math.round(v.got / v.max * 100) + '%' } })), h('span', { class: 'n' }, num(v.got) + '/' + v.max));
      })));
    }
    el.appendChild(h('h3', { class: 'gr-kw' }, '핵심어 ' + loc.length + '개 중 ' + hit.length + '개 썼어요'));
    if (miss.length) el.appendChild(h('div', { class: 'gr-miss' }, h('span', { class: 'cap' }, '놓친 핵심어'), h('div', { class: 'chips' }, miss.map(function (k) { return h('span', { class: 'chip kw-miss' }, k.kw); }))));
    if (hit.length) el.appendChild(h('p', { class: 'muted gr-hit' }, '쓴 핵심어 : ' + hit.map(function (k) { return k.kw; }).join(', ')));
    if (g) {
      [group('잘 쓴 점', 'good', g.good), group('틀린 내용', 'wrong', g.wrong), group('빠진 내용', 'missing', g.missing)].forEach(function (n) { if (n) el.appendChild(n); });
    }
    var folds = h('div', { class: 'gr-folds' });
    var ready = modelAnswer(it), answer = ready || (g ? g.answer : ''); // 미리 써 둔 것이 없으면 AI가 쓴 것
    if (g && g.verify.length && !g.answer) el.appendChild(h('p', { class: 'info-line warn' }, '위 설명에 문항 자료에 없는 번호나 숫자가 들어 있어요. 외우기 전에 확인하세요 : ' + g.verify.join(', ')));
    if (answer) folds.appendChild(fold('추천 답안', [h('div', { class: 'ol' }, answer),
      !ready ? h('p', { class: 'muted' }, 'AI가 쓴 답안이에요.') : null,
      g && g.verify.length && g.answer && !ready ? h('p', { class: 'info-line warn' }, '문항 자료에 없는 번호나 숫자가 들어 있어요. 외우기 전에 확인하세요 : ' + g.verify.join(', ')) : null]));
    if (!x.blank) folds.appendChild(fold('내가 쓴 답', [x.body ? h('div', { class: 'ol' }, U.markedText(it, x.body)) : null, x.kw.length ? h('p', { class: 'muted' }, '적은 핵심어 : ' + x.kw.join(', ')) : null,
      x.send !== undefined ? h('p', { class: 'muted' }, '내 사례는 빼고 채점받았어요.') : null]));
    var ex = it.explain || {};
    folds.appendChild(fold('예시 목차와 해설', [U.outlineBlocks(it), ['issue', 'law', 'alt', 'exec'].map(function (k) { return ex[k] ? [h('h3', null, U.AXIS[k]), h('p', null, ex[k])] : null; })]));
    U.sourcesBox(it).forEach(function (n) { if (n) folds.appendChild(n); });
    el.appendChild(folds);
    var due = dueLine(s, x); if (due) el.appendChild(due);
    el.appendChild(h('p', { class: 'more-row' }, btn('이 문항 다시 풀기', 'text small', function () { GSN.go('train', { mode: 'single', id: x.id }); })));
    return el;
  }

  function lightBox(s, note) {
    return h('div', { class: 'gr-light' }, h('p', null, note), btn('가벼운 AI로 바로 받기', '', function () { run(s.id, s.pack, true); if (view && view.id === s.id) view.draw(); }));
  }
  function topbar(s) {
    return h('div', { class: 'tr-head' }, h('div', { class: 'tr-bar' }, btn('나가기', 'text', function () { GSN.go('home', null, { replace: true }); }), h('h1', { class: 'tr-step' }, s ? '채점 결과' : '지난 채점'), h('span', { class: 'tr-gap' })));
  }
  function homeBtn() { return btn('홈으로', 'primary', function () { GSN.go('home', null, { replace: true }); }); }

  function drawWait(root, s) {
    var me = running[s.id] || {}, from = me.from || Date.now(), sk = GSN.streak(), clock = h('p', { class: 'gr-clock' }), more = h('div', { 'aria-live': 'polite' });
    root.appendChild(h('div', { class: 'page gr-wait' },
      h('h2', { class: 'title' }, '채점하고 있어요'),
      h('div', { class: 'gr-run', role: 'progressbar', 'aria-label': '채점하는 중' }, h('i')),
      clock,
      h('p', { class: 'saved-line' }, '✓ 답안은 저장돼 있어요'),
      h('p', null, me.light ? '가벼운 AI로 ' + s.items.length + '문항을 채점해요. 보통 10초쯤 걸려요.' : s.items.length + '문항을 한꺼번에 채점해요. 보통 10초쯤, 붐비면 1분쯤 걸려요.'),
      more,
      h('p', { class: 'muted' }, '홈이나 다른 화면에 가 있어도 계속 채점해요. 앱을 닫거나 화면을 끄지만 마세요.'),
      sk.studiedToday ? h('p', { class: 'muted' }, sk.current + '일째예요. ' + U.streakNote(sk)) : null));
    function tick() {
      var ms = Math.max(0, Date.now() - from), n = Math.floor(ms / 1000);
      clock.textContent = (n >= 60 ? Math.floor(n / 60) + '분 ' : '') + n % 60 + '초 지났어요';
      if (ms >= LIGHT_MS && me.sent && !me.light && !more.firstChild) more.appendChild(lightBox(s, '오래 걸리네요. 기다리던 채점을 버리고 가벼운 AI로 새로 받을 수 있어요.'));
    }
    tick();
    root.appendChild(U.actionbar(btn('홈에서 기다리기', '', function () { GSN.go('home', null, { replace: true }); })));
    return setInterval(tick, 1000);
  }

  function render(root, params) {
    var id = params.id, s0 = id ? get(id) : null, timer = null, lock = null, first = true;
    if (!s0) { drawList(root); return; }
    function awake(onNow) { // 채점하는 동안 화면이 꺼지지 않게 한다(지원할 때만)
      try {
        if (onNow && !lock && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (!running[id]) l.release(); else lock = l; }).catch(function () {});
        if (!onNow && lock) { lock.release(); lock = null; }
      } catch (e) { /* 무시 */ }
    }
    function draw() {
      clearInterval(timer); root.textContent = '';
      var s = get(id);
      if (!s) { drawList(root); return; }
      if (s.status === 'done') s = apply(s);
      root.appendChild(topbar(s));
      if (running[id]) { awake(true); timer = drawWait(root, s); window.scrollTo(0, 0); return; }
      awake(false);
      var page = h('div', { class: 'page gr' }), res = s.status === 'done' ? s.result : null;
      if (s.thin) page.appendChild(h('div', { class: 'gr-top' }, h('p', { class: 'gr-total' }, pen(res.percent)), h('p', { class: 'muted' }, '오래된 결과라 점수만 남아 있어요.')));
      else if (res) {
        page.appendChild(h('div', { class: 'gr-top' }, h('p', { class: 'gr-total' }, h('span', { class: 'cap' }, GSN.fmtDate(s.date).replace(/\(.\)/, '') + (s.items.length > 1 ? ' 종합' : '')), pen(res.percent)),
          res.overall ? h('p', { class: 'gr-say' }, res.overall) : null,
          s.items.length > 1 ? h('ul', { class: 'gr-nav' }, s.items.map(function (x, i) { return h('li', null, h('button', { type: 'button', 'aria-label': (i + 1) + '번 결과로 가기', onclick: function () { document.getElementById('gr-' + x.id).scrollIntoView(); } }, (i + 1) + '번 ', h('b', null, res.items[i].percent + '%'))); })) : null));
        page.appendChild(h('p', { class: 'muted gr-ai' }, 'AI가 매긴 점수라 실제 시험 점수와 다를 수 있어요.' + (res.light ? ' 오늘은 가벼운 AI로 채점했어요.' : '')));
      } else {
        var m = say(s);
        page.appendChild(h('div', { class: 'gr-fail', role: 'alert' }, h('h2', null, m.title), h('p', null, m.text), h('p', { class: 'muted' }, '답안은 이 기기에 저장돼 있어요. 나중에 홈에서도 채점받을 수 있어요.'),
          url() && ['busy', 'timeout', 'quota_min', 'broken', 'stopped'].indexOf(s.code) >= 0 ? lightBox(s, '바로 다시 받으려면 가벼운 AI로 받으세요.') : null));
        page.appendChild(h('p', { class: 'gr-local' }, '그동안 볼 수 있게 핵심어만 맞춰 봤어요.'));
      }
      if (!s.thin) s.items.forEach(function (x, i) { page.appendChild(itemBlock(s, x, i, res ? res.items[i] : null)); });
      root.appendChild(page);
      if (res || !url()) { var ex = U.dueLeft().length; root.appendChild(U.actionbar(btn(ex ? '밀린 복습 하기' : '더 풀기', '', function () { GSN.go('train', { mode: 'more' }); }), homeBtn())); }
      else root.appendChild(U.actionbar(btn('홈으로', '', function () { GSN.go('home', null, { replace: true }); }), btn('다시 채점받기', 'primary', function () { run(id, s.pack); draw(); })));
      var at = first && params.q && document.getElementById('gr-' + params.q);
      if (at && s.items.length > 1) requestAnimationFrame(function () { at.scrollIntoView(); }); else window.scrollTo(0, 0);
      first = false;
    }
    view = { id: id, draw: draw };
    if (s0.status === 'wait' && !running[id]) patch(id, s0.pack, { status: 'fail', code: 'stopped' }); // 지난번에 앱이 닫혀 멈춘 채점
    if (s0.status === 'new') run(id, s0.pack);
    draw();
    return function () { clearInterval(timer); view = null; awake(false); };
  }

  /* ---------- 지난 채점 목록·점수 추이 ---------- */
  function rows(list) {
    return h('ul', { class: 'gr-hist' }, list.map(function (s) {
      var p = s.status === 'done' ? s.result.percent : null, d = GSN.fmtDate(s.date).replace(/\(.\)/, '');
      return h('li', null, h('button', { type: 'button', 'aria-label': d + ', ' + s.items.length + '문항, ' + (p === null ? '채점 전' : p + '%') + '. 누르면 결과를 봐요.', onclick: function () { GSN.go('grade', { id: s.id }); } },
        h('span', { class: 'd' }, d, h('small', null, s.items.length + '문항')), h('span', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: { width: (p || 0) + '%' } })), h('b', null, p === null ? '채점 전' : p + '%')));
    }));
  }
  function drawList(root) {
    root.appendChild(topbar(null));
    var a = all().slice().reverse();
    root.appendChild(h('div', { class: 'page' }, a.length ? rows(a) : h('p', null, '아직 채점받은 답안이 없어요. 오늘 훈련을 풀고 「완료하고 채점받기」를 눌러 보세요.')));
    root.appendChild(U.actionbar(homeBtn()));
  }
  function historyCard() {
    var a = all(); if (!a.length) return null;
    var done = a.filter(function (s) { return s.status === 'done'; }), last = done.slice(-5), before = done.slice(-10, -5), note = '';
    function avg(l) { return Math.round(l.reduce(function (n, s) { return n + s.result.percent; }, 0) / l.length); }
    if (before.length >= 3) { var d = avg(last) - avg(before); note = '최근 5번 평균은 ' + avg(last) + '%로, 그 앞보다 ' + (d > 0 ? d + '%p 올랐어요.' : d < 0 ? -d + '%p 내렸어요.' : '그대로예요.'); }
    else if (last.length) note = '최근 ' + last.length + '번 평균은 ' + avg(last) + '%예요.';
    return h('section', { class: 'sx-card' }, h('h2', { class: 'sx-h2' }, '채점 점수'), h('p', { class: 'sx-hint' }, (note ? note + ' ' : '') + 'AI가 매긴 점수라 실제 시험 점수와 달라요.'), rows(a.slice(-7).reverse()),
      a.length > 7 ? btn('지난 채점 모두 보기', 'text small', function () { GSN.go('grade'); }) : null);
  }
  function homeCard() {
    var w = waiting(), busy = w.filter(function (s) { return running[s.id]; })[0], s = busy || w[w.length - 1];
    all().forEach(function (x) { if (x.status === 'done' && !x.applied) apply(x); });
    if (!s || (!url() && !busy)) return null;
    return h('div', { class: 'resume-card' }, h('b', null, busy ? '채점하고 있어요' : (w.length > 1 ? '채점받지 못한 답안이 ' + w.length + '묶음 있어요' : '채점받지 못한 답안이 있어요')),
      h('div', { class: 'qs' }, GSN.fmtDate(s.date).replace(/\(.\)/, '') + '에 푼 ' + s.items.length + '문항'),
      h('div', { class: 'row' }, btn(busy ? '채점 화면 보기' : '채점받기', 'small', function () { if (!busy) patch(s.id, s.pack, { status: 'new' }); GSN.go('grade', { id: s.id }); }),
        busy ? null : btn('채점 안 받기', 'text small', function () { patch(s.id, s.pack, { status: 'skip' }); GSN.go('home'); })));
  }
  function forgetPass() { GSN.store.remove('graderPass'); }
  function hasPass() { return !!GSN.store.get('graderPass', ''); }

  /* 백업 합치기 : 두 기기의 채점 기록을 모두 남긴다. 같은 채점이면 끝난 쪽 */
  function merge(a, b) {
    var m = {};
    (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).forEach(function (s) { if (!s || !s.id || !Array.isArray(s.items)) return; var o = m[s.id]; if (!o || (o.status !== 'done' && s.status === 'done') || (o.thin && !s.thin)) m[s.id] = s; });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (x, y) { return x.at - y.at; });
  }

  GSN.registerScreen('grade', { render: render, title: '채점 결과', tab: null });
  GSN.grade = { on: on, ready: function () { return !!url(); }, submit: submit, findCases: findCases, find: find, homeCard: homeCard, historyCard: historyCard, hasPass: hasPass, forgetPass: forgetPass, askPass: askPass, merge: merge, all: all };
})();
