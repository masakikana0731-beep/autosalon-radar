// 会場の外でGPSとレーダーを試すための、仮の地図と架空の出演者。本物のデータには触らない。
import { dateJst, clockJst } from './model.js';

const M_PER_DEG = 111320;   // firmware/src/main.cpp の location(lat,lng) と同じ換算
export function toXY(geo, lat, lng) {
  return { x: (lng - geo.lng0) * M_PER_DEG * Math.cos(geo.lat0 * Math.PI / 180), y: -(lat - geo.lat0) * M_PER_DEG };
}
export function toLatLng(geo, x, y) {
  return { lat: geo.lat0 - y / M_PER_DEG, lng: geo.lng0 + x / (M_PER_DEG * Math.cos(geo.lat0 * Math.PI / 180)) };
}
export function rectAt(venue, x, y) {
  const area = r => (r.x1 - r.x0) * (r.y1 - r.y0);
  const hit = l => l.filter(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1).sort((a, b) => area(a) - area(b))[0];
  return hit(venue.booths) || hit(venue.areas) || null;
}

// 真ん中(0,0)が、始めたときにいた場所。番号を21からにして、幕張のホール1〜11と混ざらないようにする
const AREAS = [[21, -150, -150, -45, -60], [22, -35, -150, 60, -45], [23, 70, -150, 150, -20], [24, -150, -50, -60, 45], [25, -50, -35, 60, 40], [26, 70, -10, 150, 70], [27, -150, 55, -20, 150], [28, -10, 50, 60, 150], [29, 70, 80, 150, 150]];
// 名前, エリア, x, y, お気に入り, 何分後に始まるか（nullは未発表）
const PEOPLE = [['お試しA', 25, 30, -20, 3, -5], ['お試しB', 22, 15, -95, 2, 20], ['お試しC', 26, 110, 30, 1, 50], ['お試しD', 27, -85, 100, 3, 150], ['お試しE', 24, -105, 0, 2, null], ['お試しF', 23, 110, -85, 1, null]];

export const trialVenue = geo => ({
  northDeg: 0, geo,
  areas: AREAS.map(([id, x0, y0, x1, y1]) => ({ id: String(id), kind: 'hall', name: '仮エリア' + id, x0, y0, x1, y1 })),
  booths: PEOPLE.map(([, hall, x, y], i) => ({ id: 'T' + (i + 1), kind: 'booth', hall: String(hall), x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5 })),
});
export const trialPeople = now => PEOPLE.map(([personName, hall, , , favoriteLevel, min], i) => ({
  id: 990001 + i, personName, boothName: '架空のブース', boothNumber: 'T' + (i + 1), hall: '仮エリア' + hall,
  eventDate: dateJst(min === null ? now : now + min * 60), startTime: min === null ? null : clockJst(now + min * 60), endTime: null,
  eventTitle: null, favoriteLevel, seen: false, status: 'unconfirmed', sourceUrl: null, note: '動作を試すための架空の人です',
}));

// 背景に敷く実際の地図（OpenStreetMap）のタイル。範囲(m)を覆う分だけ返す
export function tiles(geo, x0, y0, x1, y1, z = 17) {
  const n = 2 ** z, rad = Math.PI / 180;
  const tx = lng => (lng + 180) / 360 * n, ty = lat => (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2 * n;
  const lng = t => t / n * 360 - 180, lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / n))) / rad;
  const a = toLatLng(geo, x0, y0), b = toLatLng(geo, x1, y1), out = [];
  for (let i = Math.floor(tx(a.lng)); i <= Math.floor(tx(b.lng)); i++) for (let j = Math.floor(ty(a.lat)); j <= Math.floor(ty(b.lat)); j++) {
    const p = toXY(geo, lat(j), lng(i)), q = toXY(geo, lat(j + 1), lng(i + 1));
    out.push({ url: `https://tile.openstreetmap.org/${z}/${i}/${j}.png`, x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y });
  }
  return out.length > 36 && z > 13 ? tiles(geo, x0, y0, x1, y1, z - 1) : out;
}

// GPS。位置が変わるたび onPos を呼ぶ。止めるまで動き続ける
export class Gps {
  #id = null; #lock = null;
  constructor(onPos, onErr) { this.onPos = onPos; this.onErr = onErr; document.addEventListener('visibilitychange', () => { if (!document.hidden && this.on) this.#awake(); }); }
  get on() { return this.#id !== null; }
  start() {
    if (this.on) return;
    if (!navigator.geolocation) { this.onErr('このブラウザではGPSを使えません'); return; }
    this.#id = navigator.geolocation.watchPosition(p => this.onPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, at: p.timestamp }),
      e => { if (e.code === 1) this.stop(); this.onErr(e.code === 1 ? '位置情報が許可されていません。Chromeのサイトの設定で「位置情報」を許可してください' : e.code === 2 ? '位置が分かりません。スマホの位置情報をONにして、空の見える所で試してください' : 'GPSの返事を待っています。空の見える所だと早くなります'); },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    this.#awake();
  }
  // 画面が消えるとページごと止まりGPSも届かなくなるので、試している間は消さない
  async #awake() { try { this.#lock = await navigator.wakeLock?.request('screen'); if (!this.on) this.#free(); } catch { /* 省電力中などは諦める */ } }
  #free() { this.#lock?.release().catch(() => {}); this.#lock = null; }
  stop() { if (this.on) navigator.geolocation.clearWatch(this.#id); this.#id = null; this.#free(); }
}
