/* ============================================================
   Service worker — Scope
   القاعدة: ارفع VERSION مع كل نشر، وإلا النسخة القديمة تفضل معلّقة.
   ============================================================ */
const VERSION = 'scope-v102-2026-12-31';
const SHELL_CACHE = 'shell-' + VERSION;
const DATA_CACHE = 'data-' + VERSION;

/* الملفات اللي الصفحة محتاجاها عشان تفتح من غير نت */
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './offline.html',
  './favicon.ico',
  './icons/favicon-16.png',
  './icons/favicon-32.png',
  './icons/favicon-48.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png'
];

/* مصادر البيانات اللي بتتحدث باستمرار */
const DATA_HOSTS = ['api.gramaty.app'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL_CACHE);
    /* كل ملف لوحده: لو واحد فشل مش بنفشّل التثبيت كله */
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function isData(url) {
  if (DATA_HOSTS.indexOf(url.hostname) >= 0) return true;
  return /\.(json)$/i.test(url.pathname) || /prices\.json$/i.test(url.pathname);
}

/* cache-first للملفات الثابتة */
async function cacheFirst(req, cacheName) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req, { ignoreSearch: true });
  if (hit) {
    /* تحديث هادي في الخلفية */
    fetch(req).then((r) => { if (r && r.ok) c.put(req, r.clone()); }).catch(() => {});
    return hit;
  }
  const res = await fetch(req);
  if (res && res.ok) c.put(req, res.clone());
  return res;
}

/* stale-while-revalidate للداتا */
async function staleWhileRevalidate(req) {
  const c = await caches.open(DATA_CACHE);
  const hit = await c.match(req);
  const net = fetch(req).then((r) => {
    if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone());
    return r;
  }).catch(() => null);
  return hit || (await net) || new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* تنقّل: جذر التطبيق → الهيكل من الكاش. أي مسار تاني → النت، ولو مفيش → صفحة الأوفلاين */
  if (req.mode === 'navigate') {
    const isRoot = /\/(index\.html)?$/.test(url.pathname);
    e.respondWith((async () => {
      const c = await caches.open(SHELL_CACHE);
      if (isRoot) {
        try {
          const net = await fetch(req);
          if (net && net.ok) { c.put('./index.html', net.clone()); return net; }
        } catch (err) {}
        const hit = await c.match('./index.html', { ignoreSearch: true });
        if (hit) return hit;
        return (await c.match('./offline.html')) || new Response('مفيش اتصال', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      try {
        return await fetch(req);
      } catch (err) {
        const off = await c.match('./offline.html');
        return off || new Response('مفيش اتصال', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  if (isData(url)) { e.respondWith(staleWhileRevalidate(req)); return; }

  if (url.origin === self.location.origin) {
    e.respondWith(cacheFirst(req, SHELL_CACHE).catch(() => fetch(req)));
  }
});
