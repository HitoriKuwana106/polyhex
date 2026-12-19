/* PolyHex — offline shell. Network first so a fresh build always wins, with the
   last good copy as the fallback when the device is offline. */
const VERSION = 'polyhex-v31';
/* Absolute URLs so Android can fetch the artwork even when the app was closed
   when the notification fired. A relative path resolves against the worker, but
   the icon loader is not the worker and a miss falls back to the blue bell. */
const ICON_URL = new URL('assets/icon-192-v3.png', self.location.href).href;
const BADGE_URL = new URL('assets/badge-96.png', self.location.href).href;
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
  './js/core/config.js',
  './js/core/media.js',
  './js/core/storage.js',
  './js/core/native.js',
  './js/core/state.js',
  './js/core/data.js',
  './js/core/scoring.js',
  './js/core/hours.js',
  './js/core/summary.js',
  './js/core/ui.js',
  './js/core/charts.js',
  './js/features/editor.js',
  './js/features/quote-rotate.js',
  './js/features/dashboard.js',
  './js/features/challenges.js',
  './js/features/history.js',
  './js/features/summary.js',
  './js/features/calendar.js',
  './js/features/notes.js',
  './js/features/hologram.js',
  './js/features/analysis.js',
  './js/features/cashflow.js',
  './js/features/settings.js',
  './js/features/push.js',
  './js/features/webpush.js',
  './js/main.js',
  './vendor/three.module.js',
  './vendor/three/examples/jsm/loaders/FBXLoader.js',
  './vendor/three/examples/jsm/utils/BufferGeometryUtils.js',
  './vendor/three/examples/jsm/libs/fflate.module.js',
  './vendor/three/examples/jsm/curves/NURBSCurve.js',
  './vendor/three/examples/jsm/curves/NURBSUtils.js',
  './assets/models/male body.fbx',
  './assets/models/Female_Base.fbx',
  './assets/mark.svg',
  './assets/icon-192-v3.png',
  './assets/icon-512-v3.png',
  './assets/icon-maskable-512-v3.png',
  './assets/badge-96.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION)
      /* cache: 'reload' fetches past the HTTP cache, so a new worker always
         seeds itself with the build it was installed for. */
      .then(function (cache) {
        return cache.addAll(CORE.map(function (path) { return new Request(path, { cache: 'reload' }); }));
      })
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

/* -------------------------------- web push -------------------------------- */
/* Cloudflare sends a JSON payload: { title, body, icon, data }. `data` is the
   notification's own payload; a `url` (or `link`) in it is where a tap lands. */
self.addEventListener('push', function (event) {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (e) { payload = { body: event.data ? event.data.text() : '' }; }
  const extra = (payload.data && typeof payload.data === 'object') ? payload.data : {};
  const target = extra.url || extra.link || payload.url || './#/home';
  event.waitUntil(
    self.registration.showNotification(payload.title || 'PolyHex', {
      body: payload.body || '',
      tag: payload.tag || extra.tag || 'polyhex',
      icon: payload.icon || ICON_URL,
      badge: BADGE_URL,
      data: Object.assign({}, extra, { url: target }),
      renotify: false,
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const payload = event.notification.data || {};
  const target = payload.url || payload.link || './#/home';
  event.waitUntil((async function () {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        try { client.postMessage({ type: 'polyhex-notification-click', url: target }); } catch (e) { /* old client */ }
        return client.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    return undefined;
  })());
});

/* ------------------------- background reminders --------------------------- */
/* The app writes the next few days of reminders into this cache. Chrome or the
   OS wakes the worker (periodic sync) and anything due is shown, even with no
   tab open. Browsers decide the timing; this never runs on iOS Safari. */
const REMINDER_CACHE = 'polyhex-reminders';
const REMINDER_URL = '/schedule.json';

async function runReminderSchedule() {
  try {
    const cache = await caches.open(REMINDER_CACHE);
    const stored = await cache.match(REMINDER_URL);
    if (!stored) return 0;
    let list = [];
    try { list = await stored.json(); } catch (e) { return 0; }
    if (!Array.isArray(list)) return 0;
    const now = Date.now();
    const fresh = list.filter(function (item) { return new Date(item.at).getTime() > now - 2 * 3600 * 1000; });
    const due = fresh.filter(function (item) { return new Date(item.at).getTime() <= now; });
    await cache.put(REMINDER_URL, new Response(JSON.stringify(fresh), { headers: { 'content-type': 'application/json' } }));
    await Promise.all(due.map(function (item) {
      return self.registration.showNotification(item.title || 'PolyHex', {
        body: item.body || '',
        tag: item.tag || 'polyhex-background',
        icon: ICON_URL,
        badge: BADGE_URL,
        data: { url: item.url || './#/home' },
      });
    }));
    return due.length;
  } catch (e) { return 0; }
}

self.addEventListener('periodicsync', function (event) {
  if (event.tag === 'polyhex-reminders') event.waitUntil(runReminderSchedule());
});

self.addEventListener('sync', function (event) {
  if (event.tag === 'polyhex-reminders') event.waitUntil(runReminderSchedule());
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'polyhex-run-reminders') event.waitUntil(runReminderSchedule());
});

/* The push service can rotate a subscription; the page re-subscribes and the
   Worker gets the new endpoint on the next sync. */
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil((async function () {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    windows.forEach(function (client) {
      try { client.postMessage({ type: 'polyhex-push-resubscribe' }); } catch (e) { /* ignore */ }
    });
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* Shell files are asked for with no-store: a browser copy from an earlier
     build (or a device that installed it months ago) must never win over the
     deployment. Pictures, fonts and models keep their normal cache. */
  const shell = request.mode === 'navigate'
    || request.destination === 'document'
    || request.destination === 'script'
    || request.destination === 'style'
    || request.destination === 'worker'
    || url.pathname.endsWith('/manifest.webmanifest');

  event.respondWith(
    fetch(request, shell ? { cache: 'no-store' } : undefined)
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
