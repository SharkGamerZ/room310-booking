/* Room 310 service worker: the app opens offline and shows the last week it
   loaded, read-only. Nothing here changes data: only GET requests are kept.
   - page: network first, the saved copy when offline
   - /assets/*: hashed files, saved on first use
   - /api/week, /api/me, /api/insights: network first, the saved copy when
     offline (marked with X-Room310-Offline so the app says "Offline")
   The saved API answers are private to this device and are deleted on sign-out
   (message "clear-api") or when the server answers 401. */
const VERSION = 'v1';
const SHELL = `room310-shell-${VERSION}`;
const ASSETS = `room310-assets-${VERSION}`;
const API = `room310-api-${VERSION}`;
const KEPT_API = ['/api/week', '/api/me', '/api/insights'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(['/', '/manifest.webmanifest', '/icons/icon.svg']))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => ![SHELL, ASSETS, API].includes(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'clear-api') {
    event.waitUntil(caches.delete(API));
  } else if (data && data.type === 'precache' && Array.isArray(data.urls)) {
    const urls = data.urls.filter((url) => typeof url === 'string' && url.startsWith('/assets/'));
    event.waitUntil(
      caches.open(ASSETS).then((cache) =>
        Promise.all(
          urls.map((url) =>
            cache.match(url).then((hit) => hit || cache.add(url).catch(() => undefined))
          )
        )
      )
    );
  }
});

function offlineCopy(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Room310-Offline', '1');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function apiFirst(request) {
  const cache = await caches.open(API);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    else if (response.status === 401) await caches.delete(API);
    return response;
  } catch (error) {
    const hit = await cache.match(request);
    if (hit) return offlineCopy(hit);
    throw error;
  }
}

async function pageFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request);
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      await cache.put('/', response.clone());
    }
    return response;
  } catch (error) {
    const hit = await cache.match('/');
    if (hit) return hit;
    throw error;
  }
}

async function assetFirst(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The office display (/tv) is a separate page that must always be live: never cached here.
  if (url.pathname === '/tv' || url.pathname.startsWith('/tv/')) return;
  // The static help page is plain HTML: it must not replace the cached app shell.
  if (url.pathname === '/help.html') return;
  if (request.mode === 'navigate') {
    event.respondWith(pageFirst(request));
  } else if (KEPT_API.includes(url.pathname)) {
    event.respondWith(apiFirst(request));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(assetFirst(request, ASSETS));
  } else if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(assetFirst(request, SHELL));
  }
});
