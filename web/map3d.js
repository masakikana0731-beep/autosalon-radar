// 実際の地図と、その上に立てた3Dの会場。描くのは MapLibre GL（vendor/ に同梱、BSD-3-Clause）。
// 会場の形は手元のデータだけで作るので、電波がなくても出る。下に敷く地図は読めたときだけ。
import { SITE, toLngLat, place, ring, heightOf, baseToGeo } from './venue3d.js';
import { sign, loadLogos, zone } from './signs.js';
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

// 3D地図は、近づくと屋根が下がって中のブースが見える。まわりの建物も一緒に下げる（会場の建物が中を隠すため）。v は離れているときの高さ、low は近づいたときの高さ
const OPEN = [16.5, 17.3], opening = (v, low) => ['interpolate', ['linear'], ['zoom'], OPEN[0], v, OPEN[1], low];
// 看板は床に貼った絵なので、地図と同じ割合で大きくなる。小さいブースの看板は近づいてから出す
const perM = z => 2 ** z / (78271.517 * Math.cos(SITE.lat * Math.PI / 180));
const SIGNS = [['big', 150, 1e9, 14.4], ['mid', 45, 150, 16.2], ['small', 0, 45, 17]];
const signLayers = (from, flat) => SIGNS.map(([id, lo, hi, z]) => ({ id: 'sign' + id, type: 'symbol', source: 'signs', minzoom: Math.max(from, z), filter: ['all', ['>=', ['get', 'a'], lo], ['<', ['get', 'a'], hi]],
  layout: { 'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0, 'icon-size': ['interpolate', ['exponential', 2], ['zoom'], 14, ['*', ['get', 'q'], perM(14)], 22, ['*', ['get', 'q'], perM(22)]], 'icon-rotation-alignment': flat, 'icon-pitch-alignment': flat, 'icon-rotate': flat === 'map' ? SITE.up : 0 } }));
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
    L('bld', 'fill-extrusion', 'building', { 'fill-extrusion-color': c.bld, 'fill-extrusion-height': opening(['min', ['coalesce', ['get', 'render_height'], 6], 90], 0), 'fill-extrusion-opacity': .8 }, { minzoom: 14 }),
    L('roadname', 'symbol', 'transportation_name', text, { minzoom: 15, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': FONT, 'text-size': 12 } }),
    L('station', 'symbol', 'poi', text, { minzoom: 13, filter: is(['railway']), layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 14 } }),
  ];
}

function baseLayers(dark) {
  const c = tone(dark), L = (id, type, k, paint) => ({ id: 'g-b-' + id, type, source: 'base', filter: ['==', ['get', 'k'], k], paint }), wide = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 13, a, 19, b];
  return [L('park', 'fill', 'park', { 'fill-color': c.green }), L('water', 'fill', 'water', { 'fill-color': c.water }), L('shore', 'line', 'water', { 'line-color': c.water, 'line-width': wide(2, 10) }), L('path', 'line', 'path', { 'line-color': c.road, 'line-width': wide(.5, 5) }),
    L('road', 'line', 'road', { 'line-color': c.road, 'line-width': wide(1.5, 24) }), L('big', 'line', 'road_major', { 'line-color': c.big, 'line-width': wide(2.5, 36) }), L('rail', 'line', 'rail', { 'line-color': c.rail, 'line-width': wide(1.5, 6), 'line-dasharray': [3, 1.5] }),
    L('bld', 'fill-extrusion', 'building', { 'fill-extrusion-color': c.bld, 'fill-extrusion-height': opening(9, 0), 'fill-extrusion-opacity': .8 })];
}

const opened = z => Math.min(1, Math.max(0, (z - OPEN[0]) / (OPEN[1] - OPEN[0])));
// 文字は絵にして貼る。地図の書体は通信で読むもので、電波がないと数字が出ないため
function textImage(id, look) {
  const [kind, lv, a, b] = id.split('|'), R = 3, hall = kind === 'hall', c = document.createElement('canvas'), x = c.getContext('2d');
  const size = hall ? (a.length > 2 ? 11 : 34) : 12, f1 = `800 ${size}px system-ui, sans-serif`, f2 = '600 10px system-ui, sans-serif', pad = 4;
  const wide = (t, f) => { x.font = f; return t ? x.measureText(t).width : 0; };
  let name = b || ''; while (wide(name, f2) > 92) name = name.slice(0, -2) + '…';
  const w = Math.ceil(Math.max(wide(a, f1), wide(name, f2))) + pad * 2, h = (a ? size + 3 : 0) + (name ? 13 : 0) + 4;
  c.width = w * R; c.height = h * R; x.scale(R, R); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const draw = (t, f, y) => { if (!t) return; x.font = f; x.lineWidth = 3.5; x.strokeStyle = look.halo; x.strokeText(t, w / 2, y); x.fillStyle = hall && +a ? zone(a)[+look.dark] : lv > 0 ? look['f' + lv] : look.text; x.fillText(t, w / 2, y); };
  draw(a, f1, size / 2 + 3); draw(name, f2, h - 8);
  return [x.getImageData(0, 0, c.width, c.height), { pixelRatio: R }];
}
function circle(lat, lng, m) {
  const c = []; for (let i = 0; i <= 48; i++) { const t = i / 24 * Math.PI; c.push([lng + Math.cos(t) * m / (111320 * Math.cos(lat * Math.PI / 180)), lat + Math.sin(t) * m / 111320]); }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [c] } };
}

export class Map3D {
  #m = null; #marks = new Map(); #sig = ''; #pins = new Map(); #pinList = []; #ground = ''; #data = null; #flat = false; #dead = false;
  // on: { pick(ホールID), note(お知らせ), pin(ビーコン), 会場図だけ: booth(番号, ホール), moved(指で動かした), near(近づいた) }
  // plan: 会場図。真上から見て、屋根のない床とブースを描く
  constructor(box, on, { plan = false } = {}) { this.box = box; this.on = on; this.plan = plan; }
  get flat() { return this.#flat; }
  async open(look) {
    const gl = await engine(); if (this.#dead) return;
    const bg = css('--ground');
    this.#m = new gl.Map({
      container: this.box, center: toLngLat(-20, 90), zoom: 14.9, pitch: this.plan ? 0 : 55, bearing: SITE.up, minZoom: 12, maxZoom: this.plan ? 21.5 : 20.5, maxPitch: this.plan ? 0 : 70, dragRotate: !this.plan, pitchWithRotate: !this.plan, attributionControl: false,
      localIdeographFontFamily: 'system-ui, "Noto Sans JP", sans-serif',
      locale: { 'GeolocateControl.FindMyLocation': '実際の現在地（GPS）を出す', 'GeolocateControl.LocationNotAvailable': '現在地が分かりません' },
      style: { version: 8, glyphs: 'keep://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', light: { anchor: 'viewport', position: [1.3, 210, 40], intensity: .35 }, sources: Object.fromEntries(['halls', 'booths', 'signs', 'names', 'me'].map(k => [k, { type: 'geojson', data: fc([]) }])),
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': bg } },
...(this.plan ? this.#planLayers(look === 'd') : [
          { id: 'halls', type: 'fill-extrusion', source: 'halls', paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': opening(['get', 'h'], .6), 'fill-extrusion-opacity': .93 } },
          { id: 'booths', type: 'fill-extrusion', source: 'booths', minzoom: OPEN[0], paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': .6, 'fill-extrusion-height': opening(.6, ['get', 'h']), 'fill-extrusion-opacity': .9 } },
          { id: 'names', type: 'symbol', source: 'names', minzoom: 18, filter: ['==', ['get', 'k'], 'booth'], layout: { 'icon-image': ['get', 'num'], 'icon-pitch-alignment': 'viewport' } }, ...signLayers(OPEN[1] - .3, 'map')])] },
    });
    const m = this.#m; loadLogos().then(() => { if (!this.#dead && this.#data) { this.#sig = ''; this.#signOf.clear(); this.update(this.#data); } }); this.dark = look === 'd';
    const c = tone(this.dark); this.look = { dark: this.dark, text: c.text, halo: c.halo, f1: css('--f1'), f2: css('--f2'), f3: css('--f3') };
    m.addControl(new gl.AttributionControl({ compact: false }), 'bottom-left');
    m.on('styleimagemissing', e => { if (/^(hall|booth)\|/.test(e.id) && !m.hasImage(e.id)) m.addImage(e.id, ...textImage(e.id, this.look)); });
    if (this.plan) {
      m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation();
      m.on('click', e => {
        const [b] = m.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['booths'] }); if (b) return this.on.booth(b.properties.id, b.properties.hall);
        const [h] = m.queryRenderedFeatures(e.point, { layers: ['halls'] }); this.on.pick(h ? h.properties.id : '');
      });
      m.on('movestart', e => { if (e.originalEvent) this.on.moved(); });
    } else {
    const geo = new gl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, fitBoundsOptions: { maxZoom: 17 } });
    geo.on('error', e => this.on.note(e.code === 1 ? '位置情報が許可されていません。Chromeのサイトの設定で許可してください' : '現在地が分かりません。空の見える所で試してください'));
    m.addControl(geo, 'bottom-right');
    m.on('click', 'halls', e => this.on.pick(e.features[0].properties.id));
    }
    m.on('error', e => { if (e.sourceId === 'osm' || e.sourceId === 'photo') this.#lost(); });
    m.on('move', () => this.#lift());
    m.on('sourcedata', e => { if (e.sourceId === 'osm' && e.tile && e.isSourceLoaded) this.#base(false); });
    await new Promise(r => m.once('style.load', r)); if (this.#dead) return;
    this.ready = true; const g = this.#ground; this.#ground = ''; this.ground(g);
    if (this.#data) { const d = this.#data; this.#sig = ''; this.update(d); this.pins(this.#pinList); }
    if (!this.plan) this.all(false); else this.#lift();
  }
  #planLayers(dark) {
    const line = dark ? '#c9ced8' : '#5b6470', rough = ['==', ['get', 'rough'], true], exact = ['!=', ['get', 'rough'], true];
    const edge = { 'line-color': ['get', 'c'], 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 1, 20, 2.5] };
    return [
      { id: 'halls', type: 'fill', source: 'halls', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': .8 } },
      { id: 'hallsedge', type: 'line', source: 'halls', paint: { 'line-color': line, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 1.2, 20, 5] } },
      { id: 'hallnames', type: 'symbol', source: 'names', filter: ['==', ['get', 'k'], 'hall'], layout: { 'icon-image': ['get', 'num'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, .45, 17, 1.1] } },
      { id: 'booths', type: 'fill', source: 'booths', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['case', rough, .18, .9] } },
      { id: 'boothsedge', type: 'line', source: 'booths', filter: exact, paint: edge },
      { id: 'boothsrough', type: 'line', source: 'booths', filter: rough, paint: { ...edge, 'line-dasharray': [2.5, 1.5] } },
      ...signLayers(0, 'viewport'),
      { id: 'boothsel', type: 'line', source: 'booths', filter: ['in', ['get', 'id'], ['literal', []]], paint: { 'line-color': css('--act'), 'line-width': 4 } },
      { id: 'me', type: 'fill', source: 'me', paint: { 'fill-color': '#1a73e8', 'fill-opacity': .16, 'fill-outline-color': '#1a73e8' } },
      { id: 'names', type: 'symbol', source: 'names', minzoom: 17.3, maxzoom: 18.6, filter: ['==', ['get', 'k'], 'booth'], layout: { 'icon-image': ['get', 'num'], 'icon-anchor': ['get', 'at'], 'icon-offset': ['case', ['==', ['get', 'at'], 'top'], ['literal', [0, 13]], ['literal', [0, 0]]], 'symbol-sort-key': ['get', 'order'] } },
      { id: 'fullnames', type: 'symbol', source: 'names', minzoom: 18.6, filter: ['==', ['get', 'k'], 'booth'], layout: { 'icon-image': ['get', 'full'], 'icon-anchor': ['get', 'at'], 'icon-offset': ['case', ['==', ['get', 'at'], 'top'], ['literal', [0, 13]], ['literal', [0, 0]]], 'symbol-sort-key': ['get', 'order'] } },
    ];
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
  // halls: [{id, r, label, here, sel, temp, count, top, names, total}]
  // booths: [{id, hall, r, lv, people, name, exact: 公式マップから測った区画（看板を貼る）, rough: 番号からの目安（点線）}]
  update(d) {
    this.#data = d; if (!this.ready) return;
    const sig = JSON.stringify([d.halls, d.booths]); if (sig === this.#sig) return; this.#sig = sig;
    const gl = maplibregl, color = h => css(h.here ? '--here' : h.sel ? '--sel3' : h.temp ? '--temp3' : '--bay');
    const poly = (c, properties) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [c] } });
    this.#m.getSource('halls').setData(fc(d.halls.map(h => poly(ring(h.r, 1), { id: h.id, c: color(h), h: heightOf(h.id) + (h.sel ? 8 : 0) }))));
    const paint = b => b.lv ? css('--f' + b.lv) : b.people ? css('--act') : b.exact ? (this.dark ? '#59606d' : '#cfd3da') : this.dark ? '#8d95a3' : '#8a93a0';
    this.#m.getSource('booths').setData(fc(d.booths.map(b => poly(ring(b.r), { id: b.id, hall: b.hall, rough: !!b.rough, c: paint(b), h: b.people ? 2.4 : 1.6 }))));
    const spot = (r, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: toLngLat(...place((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)) } });
    this.#m.getSource('names').setData(fc([...(this.plan ? d.halls.map(h => spot(+h.id >= 9 ? { ...h.r, x0: h.r.x0 - 26, x1: h.r.x0 } : +h.id ? { ...h.r, y0: h.r.y1, y1: h.r.y1 + 26 } : h.r, { k: 'hall', num: `hall|0|${h.label}|` })) : []),
      ...d.booths.filter(b => !b.exact).map(b => spot(b.r, { k: 'booth', num: `booth|${b.lv}|${b.id}|`, full: `booth|${b.lv}|${b.id}|${b.name}`, at: b.people ? 'top' : 'center', order: -(b.people ? 1 + b.lv : 0) }))]));
    this.#m.getSource('signs').setData(fc(d.booths.filter(b => b.exact).map(b => {
      let g = this.#signOf.get(b.id);
      if (!g) { g = sign(b, this.dark); const k = 'sign|' + b.id; if (this.#m.hasImage(k)) this.#m.removeImage(k); this.#m.addImage(k, g.data); g = { q: g.q }; this.#signOf.set(b.id, g); }
      return spot(b.r, { img: 'sign|' + b.id, q: g.q, a: (b.r.x1 - b.r.x0) * (b.r.y1 - b.r.y0) });
    })));
    if (this.plan) return;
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
  #pinsDone = null; #near = null; #signOf = new Map(); #spots = new Map(); #me = null;
  // 会場図のビーコン。中身は画面側が描き、ここでは地図の上の場所だけを決める  l: [{key, x, y, z, el}]
  place(l) {
    const left = new Set(this.#spots.keys());
    for (const p of l) {
      left.delete(p.key); let k = this.#spots.get(p.key);
      if (!k) { p.el.addEventListener('click', e => e.stopPropagation()); k = new maplibregl.Marker({ element: p.el }).setLngLat(toLngLat(...place(p.x, p.y))).addTo(this.#m); this.#spots.set(p.key, k); }
      else if (k.at !== p.x + ',' + p.y) k.setLngLat(toLngLat(...place(p.x, p.y)));
      k.at = p.x + ',' + p.y; p.el.style.zIndex = p.z;
    }
    for (const key of left) { this.#spots.get(key).remove(); this.#spots.delete(key); }
  }
  selectBooth(id) { if (this.ready) this.#m.setFilter('boothsel', ['in', ['get', 'id'], ['literal', id ? id.split('・') : []]]); }
  // 現在地（GPS）の点と、誤差の円
  me(p) {
    if (!this.ready) return;
    this.#m.getSource('me').setData(fc(p ? [circle(p.lat, p.lng, p.accuracy)] : []));
    if (!p) { this.#me?.remove(); this.#me = null; return; }
    if (!this.#me) { const el = document.createElement('i'); el.className = 'planme'; this.#me = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(this.#m); } else this.#me.setLngLat([p.lng, p.lat]);
  }
  fit(x0, y0, x1, y1, smooth = true) {
    if (!this.ready) return;
    const b = new maplibregl.LngLatBounds(); for (const p of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) b.extend(toLngLat(...place(...p)));
    const c = this.#m.cameraForBounds(b, { padding: 8, bearing: SITE.up }), box = this.#m.getContainer(), w = box.clientWidth - 24, h = box.clientHeight - 24;
    // 会場は斜めに建っているので、緯度経度の四角でなく会場の向きの四角に合わせる
    const mpp = Math.max((x1 - x0) / w, (y1 - y0) / h); this.#go({ center: c.center, zoom: Math.log2(78271.517 * Math.cos(SITE.lat * Math.PI / 180) / mpp) }, smooth);
  }
  center(lat, lng, zoom) { this.#go({ center: [lng, lat], zoom: Math.max(zoom || 0, this.#m?.getZoom() || 0) }, true); }
  zoom(d) { this.#go({ zoom: this.#m.getZoom() + d }, true); }
  // 画面の中での位置（左上が0、右下が1）
  at(x, y) { const p = this.#m.project(toLngLat(...place(x, y))), b = this.#m.getContainer(); return { x: p.x / b.clientWidth, y: p.y / b.clientHeight }; }
  // 札を屋根の高さまで持ち上げる
  #lift() {
    if (this.plan) { const n = this.#m.getZoom() >= 16.3; if (n !== this.#near) this.on.near(this.#near = n); return; }
    const low = 1 - opened(this.#m.getZoom()), m = this.#m, mpp = 78271.517 * Math.cos(SITE.lat * Math.PI / 180) / 2 ** m.getZoom(), up = Math.sin(m.getPitch() * Math.PI / 180) / mpp;
    for (const k of [...this.#marks.values(), ...(m.getZoom() >= 16.5 ? this.#pins.values() : [])]) k.mk.setOffset([0, -(k.h * low + 7 * (1 - low)) * up]);
    this.box.classList.toggle('near', m.getZoom() >= 16.7); this.box.classList.toggle('close', m.getZoom() >= 18); this.box.classList.toggle('far', m.getZoom() < 15.7);
  }
  #go(o, smooth) { if (this.ready) this.#m[smooth ? 'easeTo' : 'jumpTo']({ duration: 700, ...o }); }
  all(smooth = true) {
    if (!this.ready) return;
    const b = new maplibregl.LngLatBounds(); for (const p of [[-258, -60], [258, -60], [258, 180], [-258, 180], [-106, 452], [-10, 452]]) b.extend(toLngLat(...p));
    const c = this.#m.cameraForBounds(b, { padding: { top: 70, bottom: 30, left: 14, right: 14 }, bearing: SITE.up });
    this.#go({ center: c.center, zoom: c.zoom + .25, bearing: SITE.up, pitch: this.#flat ? 0 : 55 }, smooth);
  }
  to(id, d) { const h = d.halls.find(x => x.id === id); if (h) this.#go({ center: toLngLat(...place((h.r.x0 + h.r.x1) / 2, (h.r.y0 + h.r.y1) / 2)), zoom: Math.max(17.4, this.#m?.getZoom() || 0) }, true); }
  tilt() { this.#flat = !this.#flat; this.#go({ pitch: this.#flat ? 0 : 55 }, true); return this.#flat; }
}
