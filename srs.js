/* srs.js : 간격 반복 복습 계산 (순수 함수, window.SRS)
   - 날짜는 'YYYY-MM-DD' 문자열만 쓴다. Date.UTC 로만 계산해 시간대·서머타임 영향이 없다.
   - 상태 : { level, due, history:[...] } (history 는 건드리지 않고 그대로 넘긴다. 기록 추가는 부르는 쪽 몫)
   - level 은 "다음에 쓸 간격표 번호"이다. 처음 풀고 모두 썼음 → level 1 → 3일 뒤.
*/
(function (root) {
  'use strict';

  var INTERVALS = [1, 3, 7, 14, 30, 60];
  var MAX_LEVEL = INTERVALS.length - 1;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // 'YYYY-MM-DD' → 하루 번호(UTC 자정 밀리초 / 86400000). 형식이 틀리면 NaN
  function dayNumber(s) {
    if (typeof s !== 'string') return NaN;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d);
    var back = new Date(t);
    // 2월 30일 같은 없는 날짜 거르기
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return NaN;
    return Math.round(t / 86400000);
  }

  function fromDayNumber(n) {
    var dt = new Date(n * 86400000);
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }

  function isDate(s) { return !isNaN(dayNumber(s)); }

  // 날짜에 n일 더하기(음수 가능). 날짜 형식이 틀리면 null
  function addDays(dateStr, n) {
    var d = dayNumber(dateStr);
    if (isNaN(d)) return null;
    return fromDayNumber(d + Math.round(Number(n) || 0));
  }

  // b - a (일). 형식이 틀리면 NaN
  function diffDays(a, b) {
    return dayNumber(b) - dayNumber(a);
  }

  // 요일 번호 0(일)~6(토)
  function weekday(dateStr) {
    var d = dayNumber(dateStr);
    if (isNaN(d)) return NaN;
    return new Date(d * 86400000).getUTCDay();
  }

  function clampLevel(l) {
    l = Math.floor(Number(l));
    if (isNaN(l) || l < 0) return 0;
    return l > MAX_LEVEL ? MAX_LEVEL : l;
  }

  function intervalFor(level) { return INTERVALS[clampLevel(level)]; }

  function copyState(state) {
    var out = {};
    if (state && typeof state === 'object') {
      for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k)) out[k] = state[k];
    }
    return out;
  }

  // 결과로 다음 복습 상태 계산. 원래 state 는 바꾸지 않는다.
  function nextReview(state, result, today) {
    var out = copyState(state);
    var first = !state || typeof state.level !== 'number' || isNaN(state.level);
    var level = first ? 0 : clampLevel(state.level);
    if (result === 'again') {
      level = 0;
    } else if (result === 'hard') {
      level = first ? 0 : Math.max(level - 1, 0);
    } else { // 'good'
      level = first ? 1 : Math.min(level + 1, MAX_LEVEL);
    }
    var days = Math.max(INTERVALS[level], 1);
    out.level = level;
    out.due = addDays(today, days);
    out.history = Array.isArray(out.history) ? out.history.slice() : [];
    return out;
  }

  // 논점 체크 결과 → 'again' | 'hard' | 'good'
  // checks : {cid:'ok'|'miss'|'unknown'} 또는 그 값들의 배열. 비어 있으면 'hard'(아무것도 확인하지 않았으므로 레벨을 올리지 않음)
  function resultFromChecks(checks) {
    var vals = [];
    if (Array.isArray(checks)) vals = checks;
    else if (checks && typeof checks === 'object') vals = Object.keys(checks).map(function (k) { return checks[k]; });
    if (!vals.length) return 'hard';
    var miss = 0, unknown = 0;
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] === 'unknown') unknown++;
      else if (vals[i] === 'miss') miss++;
      else if (vals[i] !== 'ok') miss++; // 모르는 값은 놓친 것으로 본다
    }
    if (unknown > 0) return 'again';
    if (miss > 0) return 'hard';
    return 'good';
  }

  // 복습일이 오늘이거나 지났으면 true. 푼 적 없는 문항(상태 없음)은 false
  function isDue(state, today) {
    if (!state || typeof state.due !== 'string') return false;
    var a = dayNumber(state.due), b = dayNumber(today);
    if (isNaN(a) || isNaN(b)) return false;
    return a <= b;
  }

  // 가장 최근의 "푼" 시도(논점 수 total 1개 이상). 3분 모드(핵심어만, mode 'quick3')는 푼 문항·적중률에 넣지 않는다(train.js 와 같은 기준)
  function lastAttempt(st) {
    if (!st || !Array.isArray(st.history) || !st.history.length) return null;
    for (var i = st.history.length - 1; i >= 0; i--) {
      var x = st.history[i];
      if (x && x.mode !== 'quick3' && typeof x.total === 'number' && x.total >= 1) return x;
    }
    return null;
  }

  // 분야별 통계. items : 문항 배열, progress : {items:{}}
  // hitRate : 푼 문항의 "가장 최근 시도" 논점 적중률(0~1), 푼 적 없으면 null
  // weakScore : 0~100, 클수록 약함(푼 적 없으면 0)
  function fieldStats(items, progress) {
    var map = {}, order = [];
    var pItems = (progress && progress.items) || {};
    (items || []).forEach(function (it) {
      var f = it.field;
      if (!map[f]) { map[f] = { field: f, attempted: 0, total: 0, hit: 0, tot: 0 }; order.push(f); }
      var m = map[f];
      m.total++;
      var la = lastAttempt(pItems[it.id]);
      if (la) {
        m.attempted++;
        if (typeof la.total === 'number' && la.total > 0 && typeof la.hit === 'number') {
          m.hit += la.hit; m.tot += la.total;
        }
      }
    });
    return order.map(function (f) {
      var m = map[f];
      var rate = m.tot > 0 ? m.hit / m.tot : null;
      return {
        field: f,
        attempted: m.attempted,
        total: m.total,
        hitRate: rate,
        weakScore: rate === null ? 0 : Math.round((1 - rate) * 100)
      };
    });
  }

  // 약한 분야 n개 : 2문항 이상 푼 분야 중 적중률이 낮은 순
  function weakFields(stats, n) {
    var list = (stats || []).filter(function (s) { return s.attempted >= 2 && s.hitRate !== null && s.hitRate !== undefined; });
    list.sort(function (a, b) {
      if (a.hitRate !== b.hitRate) return a.hitRate - b.hitRate;
      return b.attempted - a.attempted;
    });
    return list.slice(0, n === undefined ? 3 : n);
  }

  function studied(e) {
    if (!e || typeof e !== 'object') return false;
    if (e.count === 0 && !e.minutes) return false;
    return true;
  }

  // 연속 일수. 오늘 아직 안 했으면 어제까지의 연속을 센다(오늘 안 했다고 바로 끊기지 않음)
  function streak(daysMap, today) {
    if (isNaN(dayNumber(today))) return 0;
    var map = daysMap || {};
    var d = today;
    if (!studied(map[d])) d = addDays(today, -1);
    var n = 0;
    while (studied(map[d])) {
      n++;
      d = addDays(d, -1);
      if (n > 36600) break;
    }
    return n;
  }

  // 월요일 날짜(그 주의 시작)
  function mondayOf(dateStr) {
    var w = weekday(dateStr); // 0=일
    var back = (w + 6) % 7;
    return addDays(dateStr, -back);
  }

  function cell(map, date, today) {
    var e = map[date];
    var count = (e && typeof e.count === 'number') ? e.count : 0;
    var done = studied(e);
    var level = 0;
    if (done) level = count >= 5 ? 4 : count >= 3 ? 3 : count >= 2 ? 2 : 1;
    return {
      date: date,
      dow: DOW[weekday(date)],
      count: count,
      done: done,
      level: level,
      isToday: date === today,
      future: diffDays(today, date) > 0
    };
  }

  // 이번 주(월~일) 7칸
  function weekStrip(daysMap, today) {
    if (isNaN(dayNumber(today))) return [];
    var map = daysMap || {};
    var start = mondayOf(today), out = [];
    for (var i = 0; i < 7; i++) out.push(cell(map, addDays(start, i), today));
    return out;
  }

  // 최근 12주 : 12개 주(오래된 주 먼저), 각 주는 월~일 7칸. 마지막 주가 이번 주
  function calendar12w(daysMap, today) {
    if (isNaN(dayNumber(today))) return [];
    var map = daysMap || {};
    var start = addDays(mondayOf(today), -11 * 7), weeks = [];
    for (var w = 0; w < 12; w++) {
      var row = [];
      for (var i = 0; i < 7; i++) row.push(cell(map, addDays(start, w * 7 + i), today));
      weeks.push(row);
    }
    return weeks;
  }

  // 복습할 문항 목록(오늘까지 기한이 된 것). 많이 밀린 순
  function dueList(progress, today) {
    var pItems = (progress && progress.items) || {};
    var out = [];
    Object.keys(pItems).forEach(function (id) {
      var st = pItems[id];
      if (isDue(st, today)) out.push({ id: id, due: st.due, overdue: diffDays(st.due, today), level: st.level });
    });
    out.sort(function (a, b) {
      if (a.due !== b.due) return a.due < b.due ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return out;
  }

  // 오늘부터 days 일 안에(오늘 포함, 밀린 것 포함) 복습 기한이 되는 문항 수
  function dueWithin(progress, today, days) {
    var last = addDays(today, Math.max(days, 1) - 1);
    var pItems = (progress && progress.items) || {};
    var n = 0;
    Object.keys(pItems).forEach(function (id) {
      var st = pItems[id];
      if (st && typeof st.due === 'string' && isDate(st.due) && st.due <= last) n++;
    });
    return n;
  }

  // 마지막 확인일이 limit 일을 넘었으면 true(없으면 true)
  function isStale(lastChecked, today, limit) {
    if (!lastChecked || !isDate(lastChecked)) return true;
    return diffDays(lastChecked, today) > (limit === undefined ? 180 : limit);
  }

  var SRS = {
    INTERVALS: INTERVALS,
    nextReview: nextReview,
    resultFromChecks: resultFromChecks,
    addDays: addDays,
    diffDays: diffDays,
    isDate: isDate,
    weekday: weekday,
    intervalFor: intervalFor,
    isDue: isDue,
    fieldStats: fieldStats,
    weakFields: weakFields,
    streak: streak,
    weekStrip: weekStrip,
    calendar12w: calendar12w,
    dueList: dueList,
    dueWithin: dueWithin,
    isStale: isStale
  };

  root.SRS = SRS;
  if (typeof module !== 'undefined' && module.exports) module.exports = SRS;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
