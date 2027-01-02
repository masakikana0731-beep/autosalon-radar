// 会場を実際の地球の上に置くための計算。画面には触らない（test.mjs で確かめる）。
// 会場の座標: a = ホール1→8の向き(m)、f = 国際会議場やイベントホールのある側(m)。原点はホール1〜8の建物の真ん中。
const M_LAT = 111320, R = Math.PI / 180;
// OpenStreetMap のホール1〜8の建物の中心と向き。data/venue.json の geo・northDeg と同じ場所を指す（test.mjs で確かめる）
export const SITE = { lat: 35.647010, lng: 140.034263, up: 41 };
const HEIGHT = { 9: 36, 10: 26, 11: 26, EV: 30 };      // 天井の高さ（公式）に屋根の分を少し足した見た目用の値
export const heightOf = id => HEIGHT[id] || 32;

export function toLngLat(a, f, site = SITE) {
  const u = site.up * R, e = a * Math.cos(u) + f * Math.sin(u), n = -a * Math.sin(u) + f * Math.cos(u);
  return [site.lng + e / (M_LAT * Math.cos(site.lat * R)), site.lat + n / M_LAT];
}
export function toAF([lng, lat], site = SITE) {
  const u = site.up * R, e = (lng - site.lng) * M_LAT * Math.cos(site.lat * R), n = (lat - site.lat) * M_LAT;
  return [e * Math.cos(u) - n * Math.sin(u), e * Math.sin(u) + n * Math.cos(u)];
}
// venue.json の点を会場の座標へ（1〜8の全長516m×奥行き112.5mの真ん中が原点）
export const place = (x, y) => [x - 258, 56.25 - y];
export function ring(r, gap = 0) {
  const p = [[r.x0 + gap, r.y0 + gap], [r.x1 - gap, r.y0 + gap], [r.x1 - gap, r.y1 - gap], [r.x0 + gap, r.y1 - gap]];
  return [...p, p[0]].map(([x, y]) => toLngLat(...place(x, y)));
}

// 持ち歩き用の地図（data/basemap.json）を GeoJSON にする
const AREA = new Set(['building', 'parking', 'park', 'water']);
export function baseToGeo(base) {
  const out = [];
  for (const [k, l] of Object.entries(base.layers)) for (const p of l) {
    const c = []; for (let i = 0; i < p.length; i += 2) c.push(toLngLat(...place(p[i], p[i + 1])));
    const shut = AREA.has(k) && c.length > 3 && p[0] === p.at(-2) && p[1] === p.at(-1);
    out.push({ type: 'Feature', properties: { k }, geometry: shut ? { type: 'Polygon', coordinates: [c] } : { type: 'LineString', coordinates: c } });
  }
  return { type: 'FeatureCollection', features: out };
}
