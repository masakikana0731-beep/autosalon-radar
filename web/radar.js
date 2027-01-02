// StopWatchのレーダー画面をスマホでも描く。配置と記号は firmware/src/ui.cpp、色は theme.h・theme.cpp にそろえる。
import * as M from './model.js';

export const DEFAULT_THEME = { bgCenter: '#001a09', bgEdge: '#000a03', grid: '#005f1e', gridDim: '#003712', north: '#82ff96', ringLabel: '#3cbe5a', sweep: '#28ff5a', sweepLine: '#aaffbe', sweepSec: 4, sweepTrail: 60, sweepGlow: .4, hallEdge: '#28dc82', hallHere: '#00783c', hallLabel: '#46be78', hallLabelHere: '#5adc82', fav: ['#969696', '#4696ff', '#ff6ebe', '#ff2d2d'], seenMark: '#5aff78', arrow: '#8cffa0', where: '#aac8aa', blipR: 10, sizeClock: 28, mapBuilding: '#00160f', mapBuildingEdge: '#003422', mapRoad: '#002a1c', mapRoadMajor: '#00422c', mapPath: '#002016', mapRail: '#465f52', mapWater: '#00122a', mapPark: '#001c0c', mapParking: '#001610', sizeName: 24, sizeLine: 20, sizeSmall: 16 };
export const THEMES = [
  { name: '緑', keys: {} },
  { name: '琥珀', keys: { grid: '#5a3c00', gridDim: '#332200', bgCenter: '#1e1400', bgEdge: '#080500', north: '#ffc864', ringLabel: '#d09030', ringLabelBg: '#1a1000', sweep: '#ffa020', sweepLine: '#ffe0a0', hallEdge: '#a06a10', hallHere: '#805008', hallLabel: '#a07028', hallLabelHere: '#ffc060', title: '#ffc864', arrow: '#ffd080', meRing: '#ffe0b0', seenMark: '#ffd060', batOk: '#e0c090', where: '#d0b890', popupEdge: '#ffb040', popupBg: '#201400', mapBuilding: '#221600', mapBuildingEdge: '#5a3c00', mapRoad: '#462e00', mapRoadMajor: '#6e4800', mapPath: '#372400', mapRail: '#645540', mapWater: '#000e1e', mapPark: '#161400', mapParking: '#1a1200' } },
  { name: '青', keys: { grid: '#004a78', gridDim: '#002a46', bgCenter: '#001428', bgEdge: '#00050c', north: '#80d8ff', ringLabel: '#40a8e0', ringLabelBg: '#000e1c', sweep: '#20a0ff', sweepLine: '#b0e4ff', hallEdge: '#1070b0', hallHere: '#0a5890', hallLabel: '#3088c0', hallLabelHere: '#80d0ff', title: '#80d8ff', arrow: '#a0e0ff', meRing: '#c0e8ff', seenMark: '#60e0ff', batOk: '#a0c8e0', where: '#a0c0d8', popupEdge: '#40b0ff', popupBg: '#00142a', mapBuilding: '#001628', mapBuildingEdge: '#14466e', mapRoad: '#0a3255', mapRoadMajor: '#1e5082', mapPath: '#0a2841', mapRail: '#505a6e', mapWater: '#000c32', mapPark: '#001a1e', mapParking: '#00121e' } },
  { name: '見やすさ', keys: { grid: '#00a040', gridDim: '#005020', sweepGlow: .3, hallEdge: '#00c060', hallLabel: '#40d080', blipR: 13, sizeClock: 32, sizeName: 30, sizeLine: 24, showTicks: false, showNearest: false, showCount: false, textSub: '#ffffff', where: '#ffffff' } },
];

const STAR = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 4.2 : 9.5, a = i * Math.PI / 5; return [r * Math.sin(a), -r * Math.cos(a)]; });
const starPath = STAR.map(p => p.map(n => n.toFixed(2)).join(' ')).join('L');
// 一覧・地図で使うSVGの記号。中心14,14
export function symbol(shape, fav, inner = false) {
  const c = `var(--f${fav})`;
  const g = {
    live: `<path d="M${starPath}Z" fill="${c}"/><circle r="13" fill="none" stroke="${c}" stroke-width="2"/>`,
    soon30: `<path d="M0-11 11 9H-11Z" fill="${c}"/>`,
    soon60: `<circle r="9" fill="${c}"/>`,
    later: `<circle r="8" fill="none" stroke="${c}" stroke-width="3"/>`,
    unknown: `<rect x="-9" y="-9" width="18" height="18" rx="3" fill="none" stroke="${c}" stroke-width="2"/><path d="M-3-2.5C-3-6.5 3-6.500 3-2.500 3 0 0 0 0 2.500M0 5.500v.6" fill="none" stroke="${c}" stroke-width="2.200" stroke-linecap="round"/>`,
    ended: `<circle r="4" fill="${c}" opacity=".6"/>`,
  }[shape];
  return inner ? `<g transform="translate(14 14)">${g}</g>` : `<svg viewBox="0 0 28 28" aria-hidden="true"><g transform="translate(14 14)">${g}</g></svg>`;
}
function mark(g, x, y, shape, color, r, ms, checked, th) {
  g.save(); g.translate(x, y); g.fillStyle = g.strokeStyle = color; g.lineWidth = 3;
  const k = r / 10; g.beginPath();
  if (shape === 'live') { STAR.forEach(([a, b]) => g.lineTo(a * k, b * k)); g.closePath(); g.fill(); if (ms % 1000 < 650) { g.lineWidth = 2; for (const q of [1.45, 1.85]) { g.beginPath(); g.arc(0, 0, r * q, 0, 7); g.stroke(); } } }
  else if (shape === 'soon30') { g.moveTo(0, -r); g.lineTo(r, r * .8); g.lineTo(-r, r * .8); g.fill(); }
  else if (shape === 'soon60') { g.arc(0, 0, r * .85, 0, 7); g.fill(); }
  else if (shape === 'later') { g.arc(0, 0, r * .8, 0, 7); g.stroke(); }
  else if (shape === 'unknown') { g.lineWidth = 2; g.strokeRect(-r * .85, -r * .85, r * 1.7, r * 1.7); g.font = `700 ${r * 1.4}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', 0, 1); }
  else { g.arc(0, 0, 4, 0, 7); g.fill(); }
  if (checked) { g.globalAlpha = 1; g.strokeStyle = th.seenMark; g.lineWidth = 3; g.beginPath(); g.moveTo(5, -9); g.lineTo(9, -5); g.lineTo(18, -16); g.stroke(); }
  g.restore();
}

// 下地の地図（data/basemap.json）。位置か範囲が変わったときだけ描き、あとは写す
let under = null, underKey = '';
function ground(base, here, range, north, th, px) {
  const key = [here.x | 0, here.y | 0, range, north, th.mapRoad, px].join();
  if (key === underKey) return under;
  under ||= document.createElement('canvas'); under.width = under.height = px; underKey = key;
  const g = under.getContext('2d'), k = 196 / range, far = range * 1.05; g.setTransform(px / 468, 0, 0, px / 468, 0, 0);
  g.beginPath(); g.arc(234, 234, 196, 0, 7); g.clip(); g.translate(234, 234); g.rotate(north * Math.PI / 180); g.scale(k, k); g.translate(-here.x, -here.y);
  const draw = (name, fill, line, w) => {
    g.beginPath();
    for (const p of base.layers[name] || []) {
      let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
      if (a > here.x + far || c < here.x - far || b > here.y + far || d < here.y - far) continue;
      for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[0], p[1]);
    }
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (line) { g.strokeStyle = line; g.lineWidth = w / k; g.stroke(); }
  };
  draw('park', th.mapPark); draw('parking', th.mapParking); draw('water', null, th.mapWater, 3); draw('building', th.mapBuilding, th.mapBuildingEdge, 1);
  if (k >= .5) draw('path', null, th.mapPath, .8);
  draw('road', null, th.mapRoad, Math.min(3, Math.max(.8, k * 6))); draw('road_major', null, th.mapRoadMajor, Math.min(5, Math.max(1.2, k * 12))); draw('rail', null, th.mapRail, 1);
  return under;
}

export function drawRadar(canvas, { items, venue, here, range, theme: th, now, t, base }) {
  const g = canvas.getContext('2d'), C = 234, R = 196, OUT = 226;
  g.setTransform(canvas.width / 468, 0, 0, canvas.height / 468, 0, 0);
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, 468, 468);
  g.save(); g.beginPath(); g.arc(C, C, OUT, 0, 7); g.clip();
  const bg = g.createRadialGradient(C, C, 0, C, C, OUT); bg.addColorStop(0, th.bgCenter); bg.addColorStop(1, th.bgEdge);
  g.fillStyle = bg; g.fillRect(0, 0, 468, 468);
  const text = (s, x, y, size, color, align = 'center', bold = '') => { g.font = `${bold} ${size}px system-ui,"Noto Sans JP",sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(s, x, y); };
  if (base && here && th.showMap !== false) g.drawImage(ground(base, here, range, venue.northDeg || 0, th, canvas.width), 0, 0, 468, 468);
  g.lineWidth = 1; g.strokeStyle = th.gridDim;
  for (const k of [.25, .5, .75]) { g.beginPath(); g.arc(C, C, R * k, 0, 7); g.stroke(); }
  g.beginPath(); g.moveTo(C, 8); g.lineTo(C, 460); g.moveTo(8, C); g.lineTo(460, C); g.stroke();
  g.strokeStyle = th.grid; g.lineWidth = 2; g.beginPath(); g.arc(C, C, R, 0, 7); g.stroke(); g.beginPath(); g.arc(C, C, OUT - 1, 0, 7); g.stroke();
  if (th.showTicks !== false) { g.beginPath(); for (let a = 0; a < 360; a += 10) { const s = Math.sin(a * Math.PI / 180), c = Math.cos(a * Math.PI / 180), q = a % 30 ? 220 : 214; g.moveTo(C + s * q, C - c * q); g.lineTo(C + s * 225, C - c * 225); } g.lineWidth = 1; g.stroke(); }
  if (here && th.showHalls !== false) {
    g.save(); g.beginPath(); g.arc(C, C, R, 0, 7); g.clip(); g.translate(C, C); g.rotate((venue.northDeg || 0) * Math.PI / 180);
    const k = R / range;
    for (const a of venue.areas) if (a.kind === 'hall') {
      const x = (a.x0 - here.x) * k, y = (a.y0 - here.y) * k, w = (a.x1 - a.x0) * k, h = (a.y1 - a.y0) * k, inside = here.x >= a.x0 && here.x <= a.x1 && here.y >= a.y0 && here.y <= a.y1;
      if (inside) { g.fillStyle = th.hallHere; g.globalAlpha = .4; g.fillRect(x, y, w, h); }
      g.globalAlpha = a.tentative ? .45 : 1; g.strokeStyle = th.hallEdge; g.lineWidth = 1.5; g.strokeRect(x, y, w, h);
      if (w > 24) text(a.id, x + w / 2, y + Math.min(16, h / 3), 16, inside ? th.hallLabelHere : th.hallLabel);
      g.globalAlpha = 1;
    }
    g.restore();
  }
  // スイープ
  const ang = (t / 1000 / th.sweepSec % 1) * 2 * Math.PI, tail = th.sweepTrail / 360;
  const sw = g.createConicGradient(ang - Math.PI / 2 - tail * 2 * Math.PI, C, C);
  const [r, gr, b] = [1, 3, 5].map(i => parseInt(th.sweep.slice(i, i + 2), 16));
  sw.addColorStop(0, `rgba(${r},${gr},${b},0)`); sw.addColorStop(tail, `rgba(${r},${gr},${b},${th.sweepGlow})`); sw.addColorStop(Math.min(1, tail + .0001), `rgba(${r},${gr},${b},0)`); sw.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = sw; g.beginPath(); g.arc(C, C, R, 0, 7); g.fill();
  g.strokeStyle = th.sweepLine; g.lineWidth = 2; g.beginPath(); g.moveTo(C, C); g.lineTo(C + R * Math.sin(ang), C - R * Math.cos(ang)); g.stroke();
  text('N', C, 22, 20, th.north, 'center', 700);
  text(range + 'm', C - R * .71, C - R * .71, 15, th.ringLabel); text(range / 2 + 'm', C - R * .36, C - R * .36, 15, th.ringLabel);

  // ビーコン（同じ位置はひとまとめ。代表は 見ていない＞出番が近い＞お気に入りが高い）
  const blips = [];
  if (here) for (const it of items) {
    if (it.favoriteLevel < 1) continue;
    const p = M.placeOf(it, venue); if (!p) continue;
    const { dist, deg } = M.bearing(here, p, venue.northDeg), edge = dist > range, q = edge ? R + 14 : dist / range * R, a = deg * Math.PI / 180;
    const x = C + q * Math.sin(a), y = C - q * Math.cos(a), s = M.shapeOf(it, now);
    let bl = blips.find(o => Math.abs(o.x - x) < 6 && Math.abs(o.y - y) < 6);
    if (!bl) blips.push(bl = { x, y, a, n: 0, it, s });
    bl.n++;
    if ((bl.it.seen && !it.seen) || (bl.it.seen === it.seen && (M.RANK[s] - M.RANK[bl.s] || bl.it.favoriteLevel - it.favoriteLevel) < 0)) { bl.it = it; bl.s = s; }
  }
  for (const o of blips) {
    const since = ((ang - o.a) / (2 * Math.PI) % 1 + 1) % 1, glow = Math.max(0, 1 - since * 3), color = th.fav[o.it.favoriteLevel];
    if (glow && !o.it.seen) { const h = g.createRadialGradient(o.x, o.y, 2, o.x, o.y, 28); h.addColorStop(0, color); h.addColorStop(1, 'transparent'); g.globalAlpha = glow * .55; g.fillStyle = h; g.fillRect(o.x - 28, o.y - 28, 56, 56); }
    g.globalAlpha = o.it.seen ? .5 : 1;
    mark(g, o.x, o.y, o.s, color, th.blipR, t, o.it.seen, th);
    g.globalAlpha = 1;
    if (o.n > 1 && th.showCount !== false) text('×' + o.n, o.x + th.blipR + 4, o.y + th.blipR + 5, 14, '#fff', 'left');
  }
  g.strokeStyle = '#c8ffc8'; g.lineWidth = 2; g.beginPath(); g.arc(C, C, 9, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(C, C, 4, 0, 7); g.fill();
  text(M.clockJst(now), C, 54, th.sizeClock, '#fff');
  // 下の段: 次の出番、なければ近いお気に入り
  const live = items.filter(i => i.favoriteLevel > 0 && !i.seen && !['ended', 'unknown'].includes(M.shapeOf(i, now))).sort(M.byTurn(now))[0];
  const fit = (s, size, max) => { g.font = `${size}px system-ui,"Noto Sans JP",sans-serif`; while (s.length > 2 && g.measureText(s).width > max) s = s.slice(0, -2) + '…'; return s; };
  if (!here) { text('現在地を選んでください', C, 330, 22, '#ffc800'); }
  else if (live) {
    text(fit(M.nameOf(live), th.sizeName, 280), C, 326, th.sizeName, th.fav[live.favoriteLevel], 'center', 700);
    const p = M.placeOf(live, venue);
    text(M.remainText(live, now) + '  ' + M.shortHall(live) + (p ? ' ' + M.distText(M.bearing(here, p).dist) : ''), C, 356, th.sizeLine, '#fff');
  }
  if (here && th.showNearest !== false) {
    const near = items.filter(i => i !== live && i.favoriteLevel > 0 && !i.seen && M.shapeOf(i, now) !== 'ended').map(i => [i, M.placeOf(i, venue)]).filter(x => x[1]).map(([i, p]) => [i, M.bearing(here, p).dist]).sort((a, b) => a[1] - b[1])[0];
    if (near) text(fit('近: ' + M.nameOf(near[0]), th.sizeSmall, 170) + ' ' + M.distText(near[1]), C, 384, th.sizeSmall, th.fav[near[0].favoriteLevel]);
  }
  if (here && th.showWhere !== false) text('現在地 ' + (here.rect.kind === 'booth' ? '#' + here.rect.id : here.rect.name), C, 432, 15, th.where);
  g.restore();
}
