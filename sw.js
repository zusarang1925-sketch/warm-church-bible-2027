/* 따뜻한 밥상 · 따뜻한 말씀한끼 — 서비스워커
   - 한 번 열어 두면 인터넷이 약해도 다시 열립니다(오프라인 캐시).
   - 화면(index.html)은 '인터넷 먼저'라서 새 배포가 바로 반영됩니다.
   - 성경 본문(bible/krv/*.json)은 '캐시 먼저' — 한 번 받은 권은 인터넷이 없어도 읽고 들을 수 있습니다.
   - 읽음 도장·메모(localStorage)는 서비스워커가 건드리지 않습니다. */
var CACHE = 'warm-bible-v1.5.1';
var BIBLE = 'warm-bible-bible-v1';
var ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './favicon.svg',
  './og-image.png',
  './qr-code.svg'
];

self.addEventListener('install', function (ev) {
  ev.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () { /* 없는 파일은 넘어감 */ });
      }));
    })
  );
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== BIBLE; })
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
  if (url.origin !== location.origin) { return; }   /* 폰트 등 바깥 주소는 그대로 */

  /* 성경 본문: 캐시 먼저(오프라인 확실), 없으면 받아서 저장 */
  if (url.pathname.indexOf('/bible/krv/') > -1) {
    ev.respondWith(
      caches.open(BIBLE).then(function (c) {
        return c.match(req).then(function (hit) {
          if (hit) { return hit; }
          return fetch(req).then(function (res) {
            if (res && res.ok) {
              var copy = res.clone();
              c.put(req, copy).catch(function () { /* 용량 초과 등은 무시 */ });
            }
            return res;
          });
        });
      })
    );
    return;
  }

  /* 화면 이동: 인터넷 먼저 → 실패하면 캐시 */
  if (req.mode === 'navigate') {
    ev.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./index.html');
        });
      })
    );
    return;
  }

  /* 그림·아이콘·매니페스트: 캐시 먼저, 뒤에서 조용히 새로 받아 둠 */
  ev.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
