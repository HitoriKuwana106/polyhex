/* PolyHex — offline shell. Network first so a fresh build always wins, with the
   last good copy as the fallback when the device is offline. */
const VERSION = 'polyhex-v2';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/base.css',
  './styles/shell.css',
  './styles/pages.css',
  './js/core/format.js',
  './js/core/icons.js',
  './js/core/theme.js',
  './js/core/media.js',
  './js/core/storage.js',
  './js/core/state.js',
  './js/core/scoring.js',
  './js/core/ui.js',
  './js/core/charts.js',
  './js/features/editor.js',
  './js/features/dashboard.js',
  './js/features/challenges.js',
  './js/features/history.js',
  './js/features/calendar.js',
  './js/features/notes.js',
  './js/features/hologram.js',
  './js/features/analysis.js',
  './js/features/cashflow.js',
  './js/features/settings.js',
  './js/main.js',
  './vendor/three.module.js',
  './vendor/three/examples/jsm/loaders/FBXLoader.js',
  './vendor/three/examples/jsm/utils/BufferGeometryUtils.js',
  './vendor/three/examples/jsm/libs/fflate.module.js',
  './vendor/three/examples/jsm/curves/NURBSCurve.js',
  './vendor/three/examples/jsm/curves/NURBSUtils.js',
  './assets/models/male body.fbx',
  './assets/mark.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION)
      .then(function (cache) { return cache.addAll(CORE); })
      .catch(function () { /* a missing file must not block install */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== VERSION; }).map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      })
      .catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (hit) {
          if (hit) return hit;
          if (request.mode === 'navigate') return caches.match('./index.html');
          return new Response('', { status: 504, statusText: 'Offline' });
        });
      })
  );
});
