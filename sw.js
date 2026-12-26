/* 따뜻한 밥상 · 따뜻한 말씀한끼 — 서비스워커
   - 한 번 열어 두면 인터넷이 약해도 다시 열립니다(오프라인 캐시).
   - 화면(index.html)은 '인터넷 먼저'라서 새 배포가 바로 반영됩니다.
   - 성경 본문(bible/krv/*.json)은 '캐시 먼저' — 한 번 받은 권은 인터넷이 없어도 읽고 들을 수 있습니다.
   - 읽음 도장·메모(localStorage)는 서비스워커가 건드리지 않습니다.
   - 영상 도서관(videos/data.json)은 '인터넷 먼저' — 늘 새 목록을 보고, 인터넷이 없을 때만
     따로 작은 캐시(warm-videos-v1)에 담아 둔 지난 목록을 씁니다. 썸네일(i.ytimg.com)은
     바깥 주소라 받아 두지 않아 앱 설치 용량을 늘리지 않습니다.
   - 따뜻한 매일 1분 큐티·1분 기도 영상(daily-video/*.mp4)·포스터(media/daily/*)는 캐시에 담지 않고
     네트워크에서 바로 재생합니다 — 앱 설치 용량이 커지지 않도록 서비스워커가 가로채지 않습니다.
   - AI 성우 낭독(media/audio/*.mp3)과 배경음악(media/audio/bgm-felt-piano.mp3),
     그 목록(media/audio/catalog.json · manifest.json)도 /media/ 제외 규칙으로 캐시하지 않습니다(위 참조).
     → 매일 아침 새 장을 catalog.json에 추가해도 앱을 다시 설치할 필요가 없습니다. */
var CACHE = 'warm-bible-v1.5.23';
var BIBLE = 'warm-bible-bible-v1';
var VIDEOS = 'warm-videos-v1';
var ASSETS = [
  './',
  './index.html',
  './daily-video/index.html',
  './privacy.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './favicon.svg',
  './favicon.png',
  './og-image.png',
  './assets/church-logo.png',
  './qr-code.svg',
  './qt-schedule.json',
  './daily-video-schedule.json'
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
      return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== BIBLE && k !== VIDEOS; })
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

  /* 낭독 영상(media/daily/*.mp4·포스터): 서비스워커가 가로채지 않고 네트워크에서 바로 스트리밍
     (Range 요청도 그대로 전달, 앱 설치 용량에 넣지 않음) */
  if (url.pathname.indexOf('/media/') > -1) { return; }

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

  /* 날짜별 일정(qt-schedule.json · daily-video-schedule.json): 인터넷 먼저 — 날짜가 바뀌거나
     새 승인 영상이 등록되면 앱을 다시 깔지 않아도 바로 새 것을 받습니다. 실패하면 지난번 것. */
  if (url.pathname.indexOf('qt-schedule.json') > -1 || url.pathname.indexOf('daily-video-schedule.json') > -1) {
    ev.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy).catch(function () {}); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
        });
      })
    );
    return;
  }

  /* 영상 도서관 목록: 인터넷 먼저, 실패하면 지난번 목록(작은 런타임 캐시) */
  if (url.pathname.indexOf('/videos/data.json') > -1) {
    ev.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(VIDEOS).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.open(VIDEOS).then(function (c) { return c.match(req); }).then(function (hit) {
          return hit || new Response('{"items":[]}', { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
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
          if (hit) { return hit; }
          if (url.pathname.indexOf('/daily-video/') > -1) {
            return caches.match('./daily-video/index.html').then(function (h2) {
              return h2 || caches.match('./index.html');
            });
          }
          return caches.match('./index.html');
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
