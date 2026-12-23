/* Service worker (docs/02 §4.4, docs/08 §5.3): offline shell, graph caching, and network-only safety writes. */
'use strict';

const APP_VERSION = '3.0.0';
const SHELL_CACHE = 'bw-shell-v' + APP_VERSION;
const DATA_CACHE = 'bw-data';
const NETWORK_TIMEOUT_MS = 3000;

const SHELL = [
  '/',
  '/index.html',
  '/navigator.html',
  '/qr-plaques.html',
  '/dashboard.html',
  '/admin.html',
  '/manifest.json',
  '/tokens.css',
  '/landing.css',
  '/navigator.css',
  '/qr-plaques.css',
  '/dashboard.css',
  '/admin.css',
  '/common.js',
  '/landing.js',
  '/navigator.js',
  '/voice.js',
  '/cctv.js',
  '/qr-plaques.js',
  '/dashboard.js',
  '/admin.js',
  '/studio.js',
  '/lib/router.js',
  '/fonts/PublicSans-Variable.woff2',
  '/fonts/NotoSansKannada-Variable.woff2',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/media/hero-poster.svg'
];

// Admin reads and writes, Studio and underlay uploads, live control and SOS never touch a cache (docs/02 §4.4).
const NEVER_CACHED = ['/api/admin/', '/api/admin', '/api/underlays/', '/api/rescue-alerts', '/api/hazards', '/api/cctv/'];
const NETWORK_FIRST = ['/api/status', '/api/knowledge', '/api/staff', '/api/room-overrides', '/api/timetable', '/api/announcements', '/api/safety-assets', '/api/dashboard'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bw-shell-v') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// GET /api/graph: answer from the cache at once and refresh it in the background.
function staleWhileRevalidate(event) {
  const req = event.request;
  return caches.open(DATA_CACHE).then((cache) => cache.match(req, { ignoreVary: true }).then((cached) => {
    const refresh = fetch(req).then((res) => {
      if (res && res.status === 200) { cache.put(req, res.clone()); }
      return res;
    });
    if (cached) {
      event.waitUntil(refresh.catch(() => null));
      return cached;
    }
    return refresh;
  }));
}

// GET /api/status, /api/knowledge and the v3 public reads: the network within 3 s, else the last stored answer.
function networkFirst(req) {
  return caches.open(DATA_CACHE).then((cache) => withTimeout(fetch(req), NETWORK_TIMEOUT_MS).then((res) => {
    if (res && res.status === 200) { cache.put(req, res.clone()); }
    return res;
  }).catch(() => cache.match(req, { ignoreVary: true }).then((cached) => cached || Response.error())));
}

// HTML: the network first so a release takes effect on the next load; the shell copy when offline.
function networkFirstPage(req) {
  return fetch(req).catch(() => caches.open(SHELL_CACHE).then((cache) => {
    const url = new URL(req.url);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    return cache.match(path, { ignoreSearch: true }).then((hit) => hit || cache.match('/index.html'));
  }).then((hit) => hit || Response.error()));
}

function cacheFirst(req) {
  return caches.open(SHELL_CACHE).then((cache) => cache.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') { return; }
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) { return; }
  if (req.headers.has('range')) { return; }
  const path = url.pathname;
  if (NEVER_CACHED.some((p) => path.startsWith(p))) { return; }
  if (path === '/api/graph') { event.respondWith(staleWhileRevalidate(event)); return; }
  if (NETWORK_FIRST.includes(path)) { event.respondWith(networkFirst(req)); return; }
  if (path.startsWith('/api/')) { return; }
  if (req.mode === 'navigate' || path === '/' || path.endsWith('.html')) { event.respondWith(networkFirstPage(req)); return; }
  event.respondWith(cacheFirst(req));
});
