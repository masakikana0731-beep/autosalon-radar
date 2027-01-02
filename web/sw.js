// 会場は電波が当てにならないので、画面もデータもスマホに置いておく。
// 画面: 保存分をすぐ出し、裏で新しい版を取る（次に開いたとき反映）。データ: まず新しいものを取り、だめなら保存分。
const CACHE = 'autosalon-radar-12';
const SHELL = ['./', 'index.html', 'ui.css', 'ui.js', 'num.woff2', 'app.js', 'model.js', 'ble.js', 'radar.js', 'photo.js', 'trial.js', 'map3d.js', 'venue3d.js', 'signs.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', '../data/basemap.json',
  ...['autobacs.png', 'bmw.svg', 'brabus.png', 'caterham.svg', 'daihatsu.svg', 'honda.svg', 'isuzu.svg', 'mazda.svg', 'mitsubishi.svg', 'nissan.svg', 'subaru.svg', 'suzuki.svg', 'volkswagen.svg'].map(f => 'logos/' + f)];
const DATA = ['../data/appearances.json', '../data/venue.json', '../data/booths.json'];
const abs = u => new URL(u, self.registration.scope).href;

const ALL = [...SHELL, ...DATA];
async function fill(urls) { await (await caches.open(CACHE)).addAll(urls.map(u => new Request(abs(u), { cache: 'reload' }))); }

self.addEventListener('install', e => e.waitUntil(fill(ALL).then(() => self.skipWaiting())));
// 画面から「電波なしの準備はできている？」と聞かれたら、足りないものを取り直して答える。
// 同じ github.io にあるほかのアプリが保存分をまとめて消すことがあるため、開くたびに確かめる。
self.addEventListener('message', e => {
  if (e.data !== 'offline?') return;
  e.waitUntil((async () => {
    const c = await caches.open(CACHE), lack = async () => { const r = []; for (const u of ALL) if (!await c.match(abs(u))) r.push(u); return r; };
    let l = await lack();
    if (l.length) { await fill(l).catch(() => {}); l = await lack(); }
    e.ports[0].postMessage({ ready: !l.length });
  })());
});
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
