// 実際の地図と、その上に立てた3Dの会場。描くのは MapLibre GL（vendor/ に同梱、BSD-3-Clause）。
// 会場の形は手元のデータだけで作るので、電波がなくても出る。下に敷く地図は読めたときだけ。
import { SITE, toLngLat, place, ring, heightOf, baseToGeo } from './venue3d.js';
const OFM = 'https://tiles.openfreemap.org/', GSI = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg';
const STORE = 'autosalon-map-1', KEEP = 500;
const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fc = features => ({ type: 'FeatureCollection', features });

let lib;
function engine() {
  return lib ||= new Promise((yes, no) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/maplibre-gl.css'; document.head.prepend(l);
    const s = document.createElement('script'); s.src = 'vendor/maplibre-gl.js'; s.onerror = () => { lib = null; no(new Error('地図の部品を読めませんでした')); };
    s.onload = () => { maplibregl.addProtocol('keep', keep); yes(maplibregl); }; document.head.append(s);
  });
}
// 一度見た範囲の地図をスマホに残す。タイルは中身が変わらないので保存分を先に、一覧(planet)は新しいものを先に使う
async function keep({ url, type }, ctl) {
  const u = url.replace('keep://', 'https://'), list = /\/planet$/.test(u), c = await caches.open(STORE).catch(() => null);
  const net = async () => {
    const r = await fetch(u, { signal: ctl.signal }); if (!r.ok) throw new Error(`地図 ${r.status}`);
    c?.put(u, r.clone()).then(async () => { const k = await c.keys(); if (k.length > KEEP) await Promise.all(k.slice(0, k.length - KEEP + 50).filter(q => !/\/planet$/.test(q.url)).map(q => c.delete(q))); }).catch(() => {});
    return r;
  };
  const old = () => c?.match(u);
  let r = list ? await net().catch(async e => { const o = await old(); if (!o) throw e; return o; }) : await old() || await net();
  if (type !== 'json') return { data: await r.arrayBuffer() };
  const j = await r.json(); if (j.tiles) j.tiles = j.tiles.map(t => t.replace('https://', 'keep://'));
  return { data: j };
}

const LAND = ['#eceae3', '#262a31'];
const FONT = ['Noto Sans Regular'], NAME = ['coalesce', ['get', 'name:ja'], ['get', 'name']];
const tone = dark => dark ? { green: '#2c3b2d', water: '#1b4a63', road: '#4d5460', big: '#7d8492', rail: '#8f96a4', bld: '#4a505b', text: '#e6e8ec', halo: '#1a1d22' }
    : { green: '#d3dfc6', water: '#a9cfe0', road: '#ffffff', big: '#ffe08a', rail: '#8a8f96', bld: '#d8d5cc', text: '#3a3f46', halo: '#ffffff' };
function groundLayers(dark) {
  const c = tone(dark);
  const L = (id, type, layer, paint, more = {}) => ({ id: 'g-' + id, type, source: 'osm', 'source-layer': layer, paint, ...more });
  const wide = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 13, a, 19, b], is = l => ['match', ['get', 'class'], l, true, false];
  const text = { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 };
  return [
    L('green', 'fill', 'landcover', { 'fill-color': c.green }, { filter: is(['grass', 'wood']) }), L('park', 'fill', 'park', { 'fill-color': c.green }),
    L('sand', 'fill', 'landcover', { 'fill-color': dark ? '#4a4536' : '#f0e6c8' }, { filter: is(['sand']) }),
    L('water', 'fill', 'water', { 'fill-color': c.water }),
    L('path', 'line', 'transportation', { 'line-color': c.road, 'line-width': wide(.5, 6) }, { filter: is(['path', 'service', 'track']), minzoom: 15 }),
    L('road', 'line', 'transportation', { 'line-color': c.road, 'line-width': wide(1.5, 26) }, { filter: is(['minor', 'tertiary', 'secondary']), layout: { 'line-cap': 'round', 'line-join': 'round' } }),
    L('big', 'line', 'transportation', { 'line-color': c.big, 'line-width': wide(2.5, 40) }, { filter: is(['motorway', 'trunk', 'primary']), layout: { 'line-cap': 'round', 'line-join': 'round' } }),
    L('rail', 'line', 'transportation', { 'line-color': c.rail, 'line-width': wide(1.5, 6), 'line-dasharray': [3, 1.5] }, { filter: is(['rail', 'transit']) }),
    L('bld', 'fill-extrusion', 'building', { 'fill-extrusion-color': c.bld, 'fill-extrusion-height': ['min', ['coalesce', ['get', 'render_height'], 6], 90], 'fill-extrusion-opacity': .8 }, { minzoom: 14 }),
    L('roadname', 'symbol', 'transportation_name', text, { minzoom: 15, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': FONT, 'text-size': 12 } }),
    L('station', 'symbol', 'poi', text, { minzoom: 13, filter: is(['railway']), layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 14 } }),
  ];
}

function baseLayers(dark) {
  const c = tone(dark), L = (id, type, k, paint) => ({ id: 'g-b-' + id, type, source: 'base', filter: ['==', ['get', 'k'], k], paint }), wide = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 13, a, 19, b];
  return [L('park', 'fill', 'park', { 'fill-color': c.green }), L('water', 'fill', 'water', { 'fill-color': c.water }), L('shore', 'line', 'water', { 'line-color': c.water, 'line-width': wide(2, 10) }), L('path', 'line', 'path', { 'line-color': c.road, 'line-width': wide(.5, 5) }),
    L('road', 'line', 'road', { 'line-color': c.road, 'line-width': wide(1.5, 24) }), L('big', 'line', 'road_major', { 'line-color': c.big, 'line-width': wide(2.5, 36) }), L('rail', 'line', 'rail', { 'line-color': c.rail, 'line-width': wide(1.5, 6), 'line-dasharray': [3, 1.5] }),
    L('bld', 'fill-extrusion', 'building', { 'fill-extrusion-color': c.bld, 'fill-extrusion-height': 9, 'fill-extrusion-opacity': .8 })];
}

export class Map3D {
  #m = null; #marks = new Map(); #sig = ''; #pins = new Map(); #pinList = []; #ground = ''; #data = null; #flat = false; #dead = false;
  // on: { pick(ホールID), note(お知らせ) }
  constructor(box, on) { this.box = box; this.on = on; }
  get flat() { return this.#flat; }
  async open(look) {
    const gl = await engine(); if (this.#dead) return;
    const bg = css('--ground');
    this.#m = new gl.Map({
      container: this.box, center: toLngLat(-20, 90), zoom: 14.9, pitch: 55, bearing: SITE.up, minZoom: 12, maxZoom: 19.5, maxPitch: 70, attributionControl: false,
      localIdeographFontFamily: 'system-ui, "Noto Sans JP", sans-serif',
      locale: { 'GeolocateControl.FindMyLocation': '実際の現在地（GPS）を出す', 'GeolocateControl.LocationNotAvailable': '現在地が分かりません' },
      style: { version: 8, glyphs: 'keep://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', light: { anchor: 'viewport', position: [1.3, 210, 40], intensity: .35 }, sources: { halls: { type: 'geojson', data: fc([]) }, booths: { type: 'geojson', data: fc([]) } },
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': bg } },
          { id: 'halls', type: 'fill-extrusion', source: 'halls', paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': .93 } },
          { id: 'booths', type: 'fill-extrusion', source: 'booths', paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'] } }] },
    });
    const m = this.#m; this.dark = look === 'd';
    m.addControl(new gl.AttributionControl({ compact: false }), 'bottom-left');
    const geo = new gl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, fitBoundsOptions: { maxZoom: 17 } });
    geo.on('error', e => this.on.note(e.code === 1 ? '位置情報が許可されていません。Chromeのサイトの設定で許可してください' : '現在地が分かりません。空の見える所で試してください'));
    m.addControl(geo, 'bottom-right');
    m.on('error', e => { if (e.sourceId === 'osm' || e.sourceId === 'photo') this.#lost(); });
    m.on('click', 'halls', e => this.on.pick(e.features[0].properties.id));
    m.on('move', () => this.#lift());
    m.on('sourcedata', e => { if (e.sourceId === 'osm' && e.tile && e.isSourceLoaded) this.#base(false); });
    await new Promise(r => m.once('style.load', r)); if (this.#dead) return;
    this.ready = true; const g = this.#ground; this.#ground = ''; this.ground(g);
    if (this.#data) { const d = this.#data; this.#sig = ''; this.update(d); this.pins(this.#pinList); }
    this.all(false);
  }
  #told = false; #basemap = null;
  // 細かい地図を読めないときは、持ち歩き用の地図を出したままにする
  #lost() {
    if (this.#ground === 'map') this.#base(true);
    if (!this.#told) { this.#told = true; this.on.note(this.#ground === 'map' ? '電波がないので、スマホに入れてある地図を出しています' : '航空写真を読めませんでした。電波のある所で試してください'); }
  }
  #base(on) { for (const l of this.#m.getStyle().layers) if (l.id.startsWith('g-b-')) this.#m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none'); }
  close() { this.#dead = true; this.#m?.remove(); this.#m = null; }
  resize() { this.#m?.resize(); }
  // 下に敷くもの: map=地図、photo=航空写真、''=なし
  ground(g) {
    if (!this.ready) { this.#ground = g; return; }
    if (g === this.#ground) return;
    const m = this.#m; this.#told = false;
    for (const l of m.getStyle().layers) if (/^(g-|photo)/.test(l.id)) m.removeLayer(l.id);
    for (const s of ['osm', 'base', 'photo']) if (m.getSource(s)) m.removeSource(s);
    this.#ground = g;
    m.setPaintProperty('bg', 'background-color', g === 'map' ? LAND[+this.dark] : css('--ground'));
    if (g === 'photo') {
      m.addSource('photo', { type: 'raster', tiles: [GSI.replace('https', 'keep')], tileSize: 256, maxzoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>' });
      m.addLayer({ id: 'photo', type: 'raster', source: 'photo' }, 'halls');
    } else if (g === 'map') {
      m.addSource('base', { type: 'geojson', data: fc([]), attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
      for (const l of baseLayers(this.dark)) m.addLayer(l, 'halls');
      (this.#basemap ||= fetch('../data/basemap.json').then(r => r.json()).then(baseToGeo)).then(d => m.getSource('base')?.setData(d)).catch(() => { this.#basemap = null; });
      m.addSource('osm', { type: 'vector', url: OFM.replace('https', 'keep') + 'planet', attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
      for (const l of groundLayers(this.dark)) m.addLayer(l, 'halls');
    }
  }
  // halls: [{id, r, label, here, sel, temp, count, top, names, total}]  booths: [{hall, r, color}]
  update(d) {
    this.#data = d; if (!this.ready) return;
    const sig = JSON.stringify([d.halls, d.booths]); if (sig === this.#sig) return; this.#sig = sig;
    const gl = maplibregl, color = h => css(h.here ? '--here' : h.sel ? '--sel3' : h.temp ? '--temp3' : '--bay');
    const poly = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [c] } });
    this.#m.getSource('halls').setData(fc(d.halls.map(h => poly(ring(h.r, 1), { id: h.id, c: color(h), h: heightOf(h.id) + (h.sel ? 8 : 0) }))));
    this.#m.getSource('booths').setData(fc(d.booths.map(b => poly(ring(b.r), { c: css(b.color), b: heightOf(b.hall), h: heightOf(b.hall) + 14 }))));
    for (const h of d.halls) {
      let k = this.#marks.get(h.id);
      if (!k) {
        const el = document.createElement('button'); el.onclick = e => { e.stopPropagation(); this.on.pick(h.id); };
        k = { el, mk: new gl.Marker({ element: el }).setLngLat([0, 0]).addTo(this.#m) }; this.#marks.set(h.id, k);
      }
      k.h = heightOf(h.id) + (h.sel ? 8 : 0);
      k.mk.setLngLat(toLngLat(...place((h.r.x0 + h.r.x1) / 2 + (h.id === '10' ? 45 : 0),   /* 斜めに見ると9・11の札と重なるので横へずらす */ (h.r.y0 + h.r.y1) / 2)));
      for (const [c, v] of [['m3', true], ['here', h.here], ['sel', h.sel]]) k.el.classList.toggle(c, v);
      k.el.setAttribute('aria-label', `${h.name}、まだ見てないお気に入り${h.count}人`);
      k.el.innerHTML = `<b class="num ${h.label.length > 2 ? 'word' : ''}">${esc(h.label)}${h.count ? `<i style="background:var(--f${h.top})">${h.count}</i>` : ''}</b>`;
    }
    this.#lift();
  }
  // ブースごとのビーコン（元版のマップと同じ人の集まり）。近づくと屋根の上に出る
  // l: [{key, x, y, hall, lv, svg, name, label, sel}]  x・y は venue.json の座標
  pins(l) {
    this.#pinList = l; if (!this.ready || l === this.#pinsDone) return; this.#pinsDone = l;
    const left = new Set(this.#pins.keys());
    for (const p of l) {
      left.delete(p.key); let k = this.#pins.get(p.key);
      if (!k) { const el = document.createElement('button'); el.onclick = e => { e.stopPropagation(); this.on.pin(p.key); }; k = { el, mk: new maplibregl.Marker({ element: el }).setLngLat([0, 0]).addTo(this.#m) }; this.#pins.set(p.key, k); }
      const sig = JSON.stringify(p); if (sig === k.sig) continue; k.sig = sig;
      k.h = heightOf(p.hall); k.mk.setLngLat(toLngLat(...place(p.x, p.y)));
      k.el.classList.add('m3pin'); k.el.classList.toggle('sel', !!p.sel); k.el.dataset.lv = p.lv; k.el.setAttribute('aria-label', p.label);
      k.el.innerHTML = p.svg + `<em>${esc(p.name)}</em>`;
    }
    for (const key of left) { this.#pins.get(key).mk.remove(); this.#pins.delete(key); }
    this.#lift();
  }
  #pinsDone = null;
  // 札を屋根の高さまで持ち上げる
  #lift() {
    const m = this.#m, mpp = 78271.517 * Math.cos(SITE.lat * Math.PI / 180) / 2 ** m.getZoom(), up = Math.sin(m.getPitch() * Math.PI / 180) / mpp;
    for (const k of [...this.#marks.values(), ...(m.getZoom() >= 16.5 ? this.#pins.values() : [])]) k.mk.setOffset([0, -k.h * up]);
    this.box.classList.toggle('near', m.getZoom() >= 16.7); this.box.classList.toggle('close', m.getZoom() >= 18); this.box.classList.toggle('far', m.getZoom() < 15.7);
  }
  #go(o, smooth) { if (this.ready) this.#m[smooth ? 'easeTo' : 'jumpTo']({ duration: 700, ...o }); }
  all(smooth = true) {
    if (!this.ready) return;
    const b = new maplibregl.LngLatBounds(); for (const p of [[-258, -60], [258, -60], [258, 180], [-258, 180], [-106, 452], [-10, 452]]) b.extend(toLngLat(...p));
    const c = this.#m.cameraForBounds(b, { padding: { top: 70, bottom: 30, left: 14, right: 14 }, bearing: SITE.up });
    this.#go({ center: c.center, zoom: c.zoom + .25, bearing: SITE.up, pitch: this.#flat ? 0 : 55 }, smooth);
  }
  to(id, d) { const h = d.halls.find(x => x.id === id); if (h) this.#go({ center: toLngLat(...place((h.r.x0 + h.r.x1) / 2, (h.r.y0 + h.r.y1) / 2)), zoom: Math.max(17, this.#m?.getZoom() || 0) }, true); }
  tilt() { this.#flat = !this.#flat; this.#go({ pitch: this.#flat ? 0 : 55 }, true); return this.#flat; }
}
