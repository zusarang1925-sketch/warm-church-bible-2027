/* 따뜻한 주보함(따뜻한교회 주보 스튜디오) v4.1 — 서비스워커(오프라인 캐시 + 자동 업데이트)
   · 범위: /jubo-editor/ 폴더 안에서만 동작합니다 (다른 앱 캐시는 건드리지 않음).
   · 화면(index.html·'/')은 '인터넷 먼저(network-first)' — 인터넷이 있으면 HTTP 캐시를 건너뛰고
     항상 새 index.html 을 확인해 새 버전이 바로 반영되고, 인터넷이 없으면 캐시로 엽니다.
   · 그림·아이콘·글꼴·manifest 는 '캐시 먼저 + 뒤에서 새 파일로 갱신(stale-while-revalidate)' —
     한 번 받은 것은 오프라인에서도 그대로 보이고, 다음에 열 때 최신 파일로 바뀝니다.
   · 새 버전은 install 에서 곧바로 활성화하지 않고 waiting 으로 기다립니다.
     화면이 [지금 업데이트]를 누르면 SKIP_WAITING 메시지로 새 버전으로 바꿉니다.
   · 캐시 이름은 모두 'jubo-studio-' 로 시작 — activate 때 이 접두사만 골라 지웁니다.
     localStorage(주보 편집본 warmjubo-studio-v1 · 보관함 warmjubo-archive-v1)는 절대 건드리지 않습니다. */
var CACHE = 'jubo-studio-v4.1';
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
    })
    /* skipWaiting() 를 부르지 않는다 — 새 버전은 waiting 에서 기다리고,
       열려 있는 화면이 [지금 업데이트]를 누를 때만 SKIP_WAITING 메시지로 활성화된다 */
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

/* 화면(HTML) 요청인지 — '/', '/index.html', '?query' 포함 이동 요청 모두 */
function isHTMLRequest(req, url) {
  if (req.mode === 'navigate' || req.destination === 'document') return true;
  var p = url.pathname;
  return /\/$/.test(p) || /\.html?$/i.test(p);
}

/* 성공한 응답만 캐시에 복사 저장 */
function putCache(key, res) {
  try {
    if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(key, copy).catch(function () {}); });
    }
  } catch (e) { /* 캐시 저장 실패는 응답에 영향 없음 */ }
}

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET') { return; }
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== location.origin) { return; }                       /* 폰트 CDN·바깥 주소는 그대로 */
  if (url.pathname.indexOf('/jubo-editor/') < 0) { return; }           /* 이 앱 범위 밖은 건드리지 않음 */
  if (req.headers.get('range')) { return; }

  /* ── 화면(HTML): 인터넷 먼저 ──────────────────────────────────────────
     cache:'no-cache' → 브라우저 HTTP 캐시에 기다리지 않고 서버에 새 파일을 매번 확인.
     GitHub Pages 가 잠시 캐시한 옛 index.html 을 보여 주는 일을 막는다. */
  if (isHTMLRequest(req, url)) {
    ev.respondWith(
      fetch(req, { cache: 'no-cache' }).then(function (res) {
        if (res && res.ok) { putCache('./index.html', res); }
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (hit) {
          if (hit) { return hit; }
          return caches.match(req, { ignoreSearch: true }).then(function (h2) {
            return h2 || caches.match('./').then(function (h3) {
              return h3 || new Response('<h1>오프라인</h1><p>인터넷에 연결되면 다시 열어 주세요.</p>',
                { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
            });
          });
        });
      })
    );
    return;
  }

  /* ── 그림·아이콘·글꼴·manifest: 캐시 먼저(stale) → 뒤에서 새 파일 받아 갱신(while-revalidate) ── */
  var net = fetch(req, { cache: 'no-cache' }).then(function (res) {
    if (res && res.ok) { putCache(req, res); }
    return res;
  });
  ev.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) {
        ev.waitUntil(net.then(function () {}, function () {}));   /* 뒤에서 조용히 최신 파일로 갱신 */
        return hit;
      }
      return net.catch(function () {
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
