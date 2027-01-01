// Personal Budgeting App — service worker
// Enables the app to LAUNCH offline by serving a cached copy of the page when
// there is no connection, and to open INSTANTLY when there is one: the saved page
// is shown at once while a fresh copy is fetched behind it. A new deployment is
// picked up in the background and used the next time the app is opened.
// Fonts and the map library (which rarely change) are served from the cache.

// Bump this version string on each deploy to retire old caches cleanly.
var CACHE = 'pba-cache-v112';

// The core file(s) that make up the app shell.
var APP_SHELL = [
  './',
  './index.html'
];

// On install: pre-cache the app shell so the very first offline launch works.
self.addEventListener('install', function (e) {
  self.skipWaiting(); // activate the new worker immediately
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 'reload' skips the browser's own cache, so we never store an outdated page.
      return cache.addAll(APP_SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); })).catch(function () { /* ignore individual failures */ });
    })
  );
});

// On activate: delete any old version caches.
self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url = new URL(req.url);

  // Only handle GET requests.
  if (req.method !== 'GET') return;

  // Never intercept Google API / auth / sheets calls — these need the live
  // network and must not be served from cache. Let the browser handle them.
  if (!/fonts\.googleapis\.com/.test(url.href) && /googleapis\.com|accounts\.google\.com|apis\.google\.com|sheets\.googleapis/.test(url.href)) {
    return; // default network handling
  }

  // Fonts and map library: cache-first (static; makes the app look right offline).
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com/.test(url.href)) {
    e.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
          return res;
        }).catch(function () { return cached; });
      })
    );
    return;
  }

  // The app page: show the saved copy at once, refresh it in the background.
  if (req.mode === 'navigate') {
    var fresh = fetch(new Request(url.origin + url.pathname, { cache: 'no-cache' })).then(function (res) {
      if (!res.ok) return res;
      var copy = res.clone();
      return caches.open(CACHE).then(function (c) {
        return c.match('./').then(function (old) {
          return Promise.all([old ? old.text() : null, copy.clone().text()]).then(function (t) {
            if (t[0] === t[1]) return;
            return Promise.all([c.put('./', copy.clone()), c.put('./index.html', copy.clone())]).then(function () {
              if (t[0] === null) return;
              return self.clients.matchAll().then(function (cl) {
                cl.forEach(function (w) { w.postMessage('new-version'); });
              });
            });
          });
        });
      }).catch(function () {}).then(function () { return res; });
    });
    e.waitUntil(fresh.catch(function () {}));
    e.respondWith(caches.open(CACHE).then(function (c) { return c.match('./'); }).then(function (cached) {
      return cached || fresh;
    }));
    return;
  }

  // Other files of ours (icons and so on): network first, saved copy if offline.
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return caches.match(req); })
    );
  }
});
