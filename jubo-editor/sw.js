/* 따뜻한교회 주보 스튜디오 v4.0 — 서비스워커(오프라인 캐시)
   · 범위: /jubo-editor/ 폴더 안에서만 동작합니다 (다른 앱 캐시는 건드리지 않음).
   · 화면(index.html)은 '인터넷 먼저' → 새 버전이 바로 반영되고, 인터넷이 없으면 캐시로 엽니다.
   · 그림·아이콘·글꼴은 '캐시 먼저' → 한 번 받은 것은 오프라인에서도 그대로 보입니다.
   · 캐시 이름은 모두 'jubo-studio-' 로 시작 — activate 때 이 접두사만 골라 지웁니다. */
var CACHE = 'jubo-studio-v4.0';
var PREFIX = 'jubo-studio-';
var CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './assets/logo-color.webp',
  './assets/qr.png',
  './assets/theme-newyear.webp',
  './assets/theme-warm.webp',
  './assets/theme-clean.webp',
  './assets/theme-festive.webp'
];

self.addEventListener('install', function (ev) {
  ev.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () { /* 없는 파일은 넘어감 */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (ev) {
  if (ev.data && ev.data.type === 'SKIP_WAITING') { self.skipWaiting(); }
});

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET') { return; }
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== location.origin) { return; }                       /* 폰트 CDN·바깥 주소는 그대로 */
  if (url.pathname.indexOf('/jubo-editor/') < 0) { return; }           /* 이 앱 범위 밖은 건드리지 않음 */
  if (req.headers.get('range')) { return; }

  /* 화면 이동: 인터넷 먼저 → 실패하면 캐시 */
  if (req.mode === 'navigate') {
    ev.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./index.html', copy).catch(function () {}); });
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          return hit || caches.match('./index.html');
        });
      })
    );
    return;
  }

  /* 그림·아이콘·글꼴·manifest 등: 캐시 먼저, 없으면 받아서 저장 */
  ev.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) { return hit; }
      return fetch(req).then(function (res) {
        if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy).catch(function () {}); });
        }
        return res;
      });
    })
  );
});
