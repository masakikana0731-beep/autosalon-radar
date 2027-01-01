// 会場を実際の地球の上に置くための計算。画面には触らない（test.mjs で確かめる）。
// 会場の座標: a = ホール1→8の向き(m)、f = 国際会議場やイベントホールのある側(m)。原点はホール1〜8の建物の真ん中。
const M_LAT = 111320, R = Math.PI / 180;
// 建物の中心（目安）。1〜8: mapcarta W374815914、ほか: 地図マピオン。向き45度は、イベントホールと国際会議場が
// 通りに平行に並ぶと考えて2点の中心から出した推定。実際の地図の建物が読めたら fitHalls で合わせ直す。
export const SITE = { lat: 35.647038, lng: 140.034226, up: 45 };
const CENTER = { N: [35.649919, 140.036330], EV: [35.648204, 140.034707] };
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
// 略図(venue.json)の点を会場の座標へ。ホール3と4、6と7の間には18mの通路がある（全長516m = 60m×8 + 18m×2）
export function place(hall, x, y, venue) {
  if (+hall >= 1 && +hall <= 8) return [x + (+hall > 3 ? 18 : 0) + (+hall > 6 ? 18 : 0) - 258, 56.25 - y];
  const ev = hall === 'EV', g = venue.areas.find(v => v.id === (ev ? 'EV' : 'N'));
  const [a, f] = toAF([CENTER[ev ? 'EV' : 'N'][1], CENTER[ev ? 'EV' : 'N'][0]]);
  return [a + x - (g.x0 + g.x1) / 2, f - y + (g.y0 + g.y1) / 2];
}
export function ring(hall, r, venue, site, gap = 0) {
  const p = [[r.x0 + gap, r.y0 + gap], [r.x1 - gap, r.y0 + gap], [r.x1 - gap, r.y1 - gap], [r.x0 + gap, r.y1 - gap]];
  return [...p, p[0]].map(([x, y]) => toLngLat(...place(hall, x, y, venue), site));
}

// 実際の地図の建物（外周の配列）から、ホール1〜8の中心と向きを求める。形が合わなければ null（推定のまま使う）
export function fitHalls(rings) {
  const pts = [];
  for (const r of rings) {
    const q = r.map(p => toAF(p)), n = q.length, m = [0, 1].map(k => (Math.min(...q.map(p => p[k])) + Math.max(...q.map(p => p[k]))) / 2);
    let area = 0; for (let i = 0; i < n; i++) { const a = q[i], b = q[(i + 1) % n]; area += a[0] * b[1] - a[1] * b[0]; }
    if (Math.abs(area) / 2 > 1500 && Math.abs(m[0]) < 250 && Math.abs(m[1]) < 50) pts.push(...q);
  }
  if (pts.length < 4) return null;
  let best = null;
  for (let d = -20; d <= 20; d += .25) {                 // 推定の向きの前後20度で、いちばん小さく囲める長方形
    const c = Math.cos(d * R), s = Math.sin(d * R), A = pts.map(p => p[0] * c - p[1] * s), F = pts.map(p => p[0] * s + p[1] * c);
    const a0 = Math.min(...A), a1 = Math.max(...A), f0 = Math.min(...F), f1 = Math.max(...F), v = (a1 - a0) * (f1 - f0);
    if (!best || v < best.v) best = { v, d, w: a1 - a0, h: f1 - f0, a: (a0 + a1) / 2, f: (f0 + f1) / 2 };
  }
  if (best.w < 480 || best.w > 580 || best.h < 95 || best.h > 200 || Math.abs(best.d) > 19) return null;
  const c = Math.cos(best.d * R), s = Math.sin(best.d * R), a = best.a * c + best.f * s, f = -best.a * s + best.f * c;
  if (Math.hypot(a, f) > 70) return null;
  const [lng, lat] = toLngLat(a, f);
  return { lat, lng, up: SITE.up + best.d };
}
