// 会場は電波が当てにならないので、画面もデータもスマホに置いておく。
// 画面: 保存分をすぐ出し、裏で新しい版を取る（次に開いたとき反映）。データ: まず新しいものを取り、だめなら保存分。
const CACHE = 'autosalon-radar-1';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'model.js', 'ble.js', 'radar.js', 'photo.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const DATA = ['../data/appearances.json', '../data/venue.json'];
const abs = u => new URL(u, self.registration.scope).href;

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll([...SHELL, ...DATA].map(u => new Request(abs(u), { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('autosalon-radar-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function refresh(req, ms) {
  const ctl = new AbortController(), t = ms && setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(req.url, { signal: ctl.signal, cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const copy = r.clone();
    await (await caches.open(CACHE)).put(req.url.split(/[?#]/)[0], copy);
    return r;
  } finally { clearTimeout(t); }
}
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0];
  if (e.request.method !== 'GET' || ![...SHELL, ...DATA].some(u => abs(u) === url)) return;
  const saved = () => caches.match(url);
  if (DATA.some(u => abs(u) === url)) {
    e.respondWith(refresh(e.request, 4000).catch(async err => {
      const c = await saved(); if (!c) throw err;
      const h = new Headers(c.headers); h.set('x-from-cache', '1');
      return new Response(await c.blob(), { status: 200, headers: h });
    }));
  } else {
    const net = refresh(e.request);
    e.waitUntil(net.catch(() => {}));
    e.respondWith(saved().then(c => c || net));
  }
});
