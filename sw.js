/* 기술사 논술 훈련 서비스워커 : 앱 파일을 미리 저장해 인터넷 없이도 열리게 한다.
   판이 바뀌면 CACHE 이름의 번호를 올린다(옛 캐시는 activate 때 지운다).
   새 판은 skipWaiting 하지 않고 기다리다가, 메시지 'SKIP_WAITING' (또는 {type:'SKIP_WAITING'})을 받으면 적용한다. */
var CACHE = 'gsn10-v1.6';
var FILES = [
  './', 'index.html', 'styles.css', 'core.js', 'train.js', 'srs.js', 'screens.js', 'screens.css', 'grade.js', 'grade.css', 'config.js',
  'editor.html', 'editor.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'fonts/PretendardVariable.woff2',
  'data/questions.js', 'data/model_answers.js', 'data/packs/urban-planning.json'
];

self.addEventListener('install', function (e) {
  // 새 판은 새 캐시 이름에 한꺼번에 받는다(활성 판 캐시는 건드리지 않는다).
  e.waitUntil(caches.open(CACHE).then(function (cache) {
    // 파일 하나가 없어도 설치가 실패하지 않도록 하나씩 저장하고 오류는 무시한다.
    return Promise.all(FILES.map(function (f) {
      return cache.add(typeof Request === 'function' ? new Request(f, { cache: 'reload' }) : f).catch(function () {});
    }));
  }));
  // skipWaiting 은 하지 않는다. 사용자가 새로고침 버튼을 누르면 SKIP_WAITING 메시지로 적용한다.
});

self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'SKIP_WAITING' || e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('gsn10-') === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function isCore(url) {
  var path = url.pathname;
  if (path.slice(-1) === '/') return true;
  return FILES.some(function (f) {
    return f !== './' && (path === '/' + f || path.slice(-(f.length + 1)) === '/' + f);
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 다른 출처(채점 중계, api.telegram.org 등)는 건드리지도 저장하지도 않는다.
  var core = isCore(url);
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      if (core) {
        // 앱 핵심 파일은 활성 캐시에서만 준다. 캐시에 없을 때만 네트워크에서 받아 저장한다.
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
          return res;
        });
      }
      var net = fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
