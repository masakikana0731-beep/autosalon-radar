import * as M from './model.js';
import { WatchLink, KIND_STANDBY } from './ble.js';
import { drawRadar, THEMES, DEFAULT_THEME, symbol } from './radar.js';
import { PhotoCrop } from './photo.js';
import { Gps, trialVenue, trialPeople, toXY, rectAt, tiles } from './trial.js';
import { Map3D } from './map3d.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SHOW_PLAN = false;   // 日ごとの「回る順」。まさきの希望で外した。true にすると会場タブに戻る
const DATES = ['2027-01-15', '2027-01-16', '2027-01-17'];
const dayName = d => `${+d.slice(5, 7)}/${+d.slice(8)}（${'日月火水木金土'[new Date(d + 'T00:00:00Z').getUTCDay()]}）`;

// ---------------- 保存 ----------------
const KEY = 'autosalon-radar.v1';
const fresh = { my: {}, added: [], imported: null, booths: [], loc: null, ack: {}, range: 2, look: 'radar', send: { who: 'all', day: '' }, theme: { preset: 0, color: '', size: 0, blip: 10, show: {} }, tab: 'home', view: 'real', ground: 'map', v3: false, clock: true, trial: null };
let S = structuredClone(fresh);
try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 壊れていたら初期値 */ }
if (S.tab === 'radar' || S.tab === 'map') { S.view = S.tab; S.tab = 'home'; }   // 前の版のタブ
// 2027-01-01 に会場の範囲を測り直した。それより前に付けたブースの場所を、ホールと一緒に動かす
if (S.fixed !== 1) {
  const by = { 4: [18, 0], 5: [18, 0], 6: [18, 0], 7: [36, 0], 8: [36, 0], 9: [-368, -139.5], 10: [-464, -187.5], 11: [-464, -283.5], EV: [158.5, 6.5] };
  for (const b of S.booths) { const [x, y] = by[b.hall] || [0, 0]; b.x0 += x; b.x1 += x; b.y0 += y; b.y1 += y; }
  S.fixed = 1;
}
if (!S.v3) { S.v3 = true; S.view = 'real'; }   // 3D地図が入った版を初めて開いたとき
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { toast('スマホの保存領域がいっぱいで、変更を保存できませんでした'); }
}

let base = { version: 1, appearances: [] };   // リポジトリのデータ＋取り込んだファイル
let venueBase = { areas: [], booths: [], northDeg: 0 };
let items = [], venue = venueBase, stale = false;
const filter = { q: '', lv: 'all', hall: '', day: '', sort: 'fav' };
let fix = null, sentFix = null, best = null, bestT = null, sentAt = 0, trail = [], count = 0, walked = 0, gpsErr = '';   // GPSの今の位置と、StopWatchへ送った位置
const gps = new Gps(p => onFix(p), e => { gpsErr = e; log('GPS: ' + e); if (S.tab === 'home') renderTrial(); });
let pinch = null, follow = true;   // follow: GPSの現在地に合わせて地図を動かす。指で地図を動かしたら止める
let placing = null, scale = 0, sel = '', plan = '';   // scale: 地図の縮尺（1mが何px。0は自動）。sel: 地図で選んだホール

// S.trial があるあいだは「お試し」。{geo, at, my, loc, tiles} で、本物の S.my・S.loc・S.booths には触らない
const myData = () => S.trial ? S.trial.my : S.my;
const days = () => S.trial ? [M.dateJst(S.trial.at)] : DATES;
function rebuild() {
  if (S.trial?.geo) {
    items = M.applyMine({ appearances: trialPeople(S.trial.at) }, S.trial.my);
    venue = trialVenue(S.trial.geo);
    return;
  }
  items = M.applyMine({ appearances: [...base.appearances, ...S.added] }, S.my);
  venue = { ...venueBase, booths: [...venueBase.booths.filter(b => !S.booths.some(m => m.id === b.id && m.hall === b.hall)), ...S.booths] };
}
function mine(it, patch) {
  // 編集で名前やブース名が変わっても探せるよう、元の名前を覚えておく
  const my = myData(), k = M.keyOf(it, my), cur = my[k] || { name: it.personName, booth: it.boothName, when: M.whenOf(it) };
  my[k] = { ...cur, ...patch };
  changed();
}
function changed() { save(); rebuild(); render(); queueSync(); }

// ---------------- 表示の部品 ----------------
let toastT;
function toast(s, label, fn) {
  const t = $('toast'); t.textContent = s;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.classList.remove('on'); fn(); }; t.append(b); }
   t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), label ? 6000 : 3500);
}
const myLoc = () => S.trial ? S.trial.loc : S.loc;
function here() {
  if (S.trial?.geo && gps.on && fix) {
    const g = rectAt(venue, fix.xy.x, fix.xy.y) || { name: '仮の地図の外', id: '' };
    return { ...fix.xy, rect: { ...g, name: g.name || '架空のブース' + g.id, kind: 'gps' }, gps: true };
  }
  const l = myLoc(), r = l && M.findRect(venue, l.id);
  return r ? { ...M.center(r), rect: r } : null;
}
const areaName = r => r.kind === 'gps' ? r.name : r.kind === 'booth' ? `ブース${r.id}` : r.name;
function whereText(it) {
  const h = here(), p = M.placeOf(it, venue);
  const place = [it.hall, it.boothNumber && '#' + it.boothNumber].filter(Boolean).join(' ') || '場所未発表';
  if (!h || !p) return place;
  const b = M.bearing(h, p, venue.northDeg);
  return b.dist < 15 ? `${place}・すぐ近く` : `${place}・${M.compass(b.deg)}へ約${M.distText(b.dist)}`;
}
const TICK = '<span><svg viewBox="0 0 24 24"><path d="M4 12.5 10 18 20 6"/></svg></span>';
const HEART = 'M15 26C6 19 3 15 3 10.500A6 6 0 0 1 15 8a6 6 0 0 1 12 2.500C27 15 24 19 15 26Z';
const ZONE = { W: '西', C: '中', E: '東', N: '北', EV: 'イベント' };
function plate(it) {
  const h = M.hallId(it.hall), no = it.boothNumber ? esc(String(it.boothNumber).split(/[・,、]/)[0]) : '';
  if (!h) return no ? `<span class="plate num one">${no}</span>` : '<span class="plate none">場所<br>未発表</span>';
  return `<span class="plate num ${ZONE[h] ? 'one' : ''}" ${h === 'EV' ? 'style="font-size:11.5px;white-space:nowrap"' : ''}>${ZONE[h] || esc(h)}${no ? `<small>${no}</small>` : ''}</span>`;
}
function away(it) {   // 現在地からの方向と距離
  const h = here(), p = M.placeOf(it, venue);
  if (!h || !p) return '';
  const b = M.bearing(h, p, venue.northDeg);
  return b.dist < 15 ? 'すぐ近く' : `${M.compass(b.deg)}へ約${M.distText(b.dist)}`;
}
function row(it, now, tools = true, warn = '') {
  const sh = M.shapeOf(it, now), soon = sh === 'live' || sh === 'soon30', far = away(it);
  return `<li data-id="${it.id}" class="${it.seen ? 'seen' : ''}"><button class="who" data-a="open">${plate(it)}<span class="what"><b>${esc(M.nameOf(it))}</b><small>${esc(it.boothName)}</small><small class="when">${symbol(sh, it.favoriteLevel)}<span><span class="${soon ? 'soon' : ''}">${esc(M.remainText(it, now))}</span>${far ? '・' + far : ''}</span></small>${warn ? `<small class="warn">${esc(warn)}</small>` : ''}</span></button>`
    + (tools ? `<button class="lv" data-a="fav" data-v="${it.favoriteLevel}" aria-label="お気に入り ${M.FAV[it.favoriteLevel]}。押すと変わる"><svg viewBox="0 0 30 30"><path d="${HEART}"/>${it.favoriteLevel ? `<text x="15" y="18.500">${it.favoriteLevel}</text>` : ''}</svg></button>` : '')
    + `<button class="tick" data-a="seen" aria-pressed="${it.seen}" aria-label="見た">${TICK}</button></li>`;
}

// ---------------- 描き直し ----------------
function drawWhere() {
  const h = here(), p = $('wherePlate'), r = h?.rect, t = !r ? '?' : r.id === 'EV' ? 'EV' : r.id || '–';
  $('whereName').textContent = r ? areaName(r) : '選んでください';
  $('whereLabel').textContent = h?.gps ? '現在地（GPS）' : '現在地';
  p.textContent = t; p.classList.toggle('word', t.length > 2);
}
function render() {
  const now = M.nowSec();
  drawWhere();
  document.documentElement.dataset.look = S.look;
  $('trialBar').hidden = !S.trial;
  for (const b of $('tabs').children) { const on = b.dataset.t === S.tab; on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); $('t-' + b.dataset.t).hidden = !on; }
  ({ home: renderHome, list: renderList, watch: renderWatch })[S.tab](now);
}
const viewNow = () => S.view === 'real' && S.trial ? 'map' : S.view;   // お試し中は実際の会場の地図を使わない
const inHall = id => items.filter(i => M.hallId(i.hall) === id);
function renderHome(now) {
  const v = viewNow();
  for (const b of $('view').children) { b.hidden = b.dataset.v === 'real' && !!S.trial; b.setAttribute('aria-pressed', b.dataset.v === v); $('v-' + b.dataset.v).hidden = b.dataset.v !== v; }
  if (v === 'real') render3d(now);
  else if (v === 'map') renderMap(now);
  else $('ranges').innerHTML = M.RANGES.map((r, i) => `<button data-i="${i}" aria-pressed="${i === S.range}">${r}m</button>`).join('');
  const at = here()?.rect;
  $('rail').innerHTML = venue.areas.filter(a => a.kind === 'hall').map(a => {
    const f = inHall(a.id).filter(i => i.favoriteLevel > 0 && !i.seen), top = Math.max(0, ...f.map(i => i.favoriteLevel));
    return `<button data-h="${esc(a.id)}" class="${ZONE[a.id] ? 'word' : ''} ${at?.id === a.id || at?.hall === a.id ? 'here' : ''}" aria-pressed="${sel === a.id}" aria-label="${esc(a.name)}、まだ見てないお気に入り${f.length}人">${ZONE[a.id] || esc(a.id)}${f.length ? `<small style="background:var(--f${top})">${f.length}</small>` : ''}</button>`;
  }).join('');
  renderTrial();
  $('placing').hidden = !placing;
  if (placing) $('placing').firstElementChild.textContent = `ブース${placing.boothNumber}がある所をタップ`;
  renderNext(now);
}
function renderNext(now) {
  const a = sel && venue.areas.find(x => x.id === sel);
  $('hereBtn').hidden = !a || a.kind !== 'hall' || here()?.rect.id === sel;
  $('planDay').hidden = !SHOW_PLAN || !!a;
  if (a) {
    const l = inHall(sel).sort((x, y) => y.favoriteLevel - x.favoriteLevel || M.byTurn(now)(x, y));
    $('homeTitle').innerHTML = `${esc(a.name)}<small>${a.kind === 'group' ? 'ホール番号が未発表の人 ' : ''}${l.length}人</small>`;
    $('next').innerHTML = l.map(i => row(i, now)).join('') || '<li class="empty">このホールと発表されている人は、まだいません。</li>';
    return;
  }
  $('homeTitle').textContent = plan ? '回る順' : '次の出番';
  if (SHOW_PLAN) $('planDay').innerHTML = [['', '出番順'], ...days().map(d => [d, +d.slice(8) + '日'])].map(([v, t]) => `<button data-v="${v}" aria-pressed="${plan === v}">${t}</button>`).join('');
  if (plan) {
    const p = M.planDay(items, venue, here(), plan, now), part = (t, s, l) => l.length ? `<li class="head">${t}<small>${s}</small></li>` + l.join('') : '';
    $('next').innerHTML = part('時間が決まっている人', '出番の早い順', p.timed.map(x => row(x.it, now, false, x.warn)))
      + part('時間未発表の人', `${here() ? '現在地' : '最初の人'}から近い順`, p.route.map(i => row(i, now, false)))
      + part('場所が分からない人', '', p.lost.map(i => row(i, now, false)))
      || '<li class="empty">この日に回るお気に入りはありません。</li>';
    return;
  }
  const next = items.filter(i => i.favoriteLevel > 0 && !i.seen && M.shapeOf(i, now) !== 'ended').sort(M.byTurn(now));
  $('next').innerHTML = next.map(i => row(i, now, false)).join('') || '<li class="empty">まだお気に入りがありません。「さがす」でハートを押すと、ここと地図に出ます。</li>';
}
function shown(now) {
  const q = filter.q.trim().toLowerCase(), group = { W: [1, 3], C: [4, 6], E: [7, 8], N: [9, 11] }[filter.hall];
  const out = items.filter(i => {
    if (q && ![i.personName, i.boothName, i.boothNumber, i.hall, i.eventTitle].some(v => String(v ?? '').toLowerCase().includes(q))) return false;
    if (filter.lv === 'any' ? !i.favoriteLevel : filter.lv === 'rest' ? i.seen || !i.favoriteLevel : filter.lv !== 'all' && i.favoriteLevel !== +filter.lv) return false;
    if (filter.day === 'none' ? i.eventDate : filter.day && i.eventDate !== filter.day) return false;
    if (!filter.hall) return true;
    const id = M.hallId(i.hall);
    return filter.hall === 'none' ? !id : id === filter.hall || (group && +id >= group[0] && +id <= group[1]);
  });
  const ja = (a, b) => M.nameOf(a).localeCompare(M.nameOf(b), 'ja');
  const no = i => { const id = M.hallId(i.hall); return id ? ({ W: 1, C: 4, E: 7, N: 9, EV: 12 }[id] ?? +id) : 99; };
  return out.sort({ fav: (a, b) => b.favoriteLevel - a.favoriteLevel || ja(a, b), turn: M.byTurn(now), name: ja, hall: (a, b) => no(a) - no(b) || String(a.boothNumber ?? '~').localeCompare(String(b.boothNumber ?? '~'), 'ja', { numeric: true }) || ja(a, b) }[filter.sort]);
}
function renderList(now) {
  const n = l => items.filter(i => i.favoriteLevel === l).length;
  const chips = [['all', `全員 ${items.length}`], ['any', 'お気に入り'], ['rest', 'まだ見てない'], ['3', `本命 ${n(3)}`], ['2', `好き ${n(2)}`], ['1', `気になる ${n(1)}`]];
  $('favChips').innerHTML = chips.map(([v, t]) => `<button data-v="${v}" aria-pressed="${filter.lv === v}">${t}</button>`).join('');
  const l = shown(now);
  $('count').textContent = `${l.length}人を表示${stale ? '（保存してあるデータ）' : ''}`;
  let last = null;
  const head = i => { const h = M.hallId(i.hall); if (filter.sort !== 'hall' || h === last) return ''; last = h; return `<li class="head">${esc(h ? venue.areas.find(a => a.id === h)?.name || i.hall : '場所未発表')}<small>${l.filter(x => M.hallId(x.hall) === h).length}人</small></li>`; };
  $('list').innerHTML = l.map(i => head(i) + row(i, now)).join('') || '<li class="empty">条件に合う人がいません。絞り込みをゆるめてください。</li>';
}
// 地図はpxで描く。文字と記号の大きさは縮尺によらず同じで、広げるほど多くの名前が出る
const PAD = 40, TOP = 64;
let box0 = { x0: 0, y0: 0, w: 1, h: 1 };
const boxW = () => $('mapbox').clientWidth || 360;
const allScale = () => Math.min((boxW() - PAD * 2 + 24) / box0.w, Math.max(200, $('mapbox').clientHeight - TOP - 24) / box0.h);
const K = () => scale || (S.trial ? allScale() : Math.max(allScale(), boxW() / 172));      // ふだんは、3ホールほどが入る大きさ
// 全体を出すときは横に細長くて読めないので、縦だけ伸ばす（会場の略図だけ。GPSの地図は伸ばさない）
const KY = () => K() * (S.trial ? 1 : Math.min(2.4, Math.max(1, ($('mapbox').clientHeight - TOP - 24) / (box0.h * K()))));
const maxScale = () => venue.booths.length || placing ? 9 : 4;   // ブースの位置がないうちは、広げすぎても何も出ない
const px = x => (x - box0.x0) * K() + PAD - 12, py = y => (y - box0.y0) * KY() + TOP;
const cut = (s, w, size) => { const n = Math.max(1, Math.floor(w / size)); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; };
function renderMap(now) {
  const all = venue.areas.filter(a => a.kind === 'hall'), me = here();
  if (!all.length) return;
  const pts = [...all, ...(me ? [{ x0: me.x, y0: me.y, x1: me.x, y1: me.y }] : [])], lo = k => Math.min(...pts.map(a => a[k])), hi = k => Math.max(...pts.map(a => a[k]));
  box0 = { x0: lo('x0'), y0: lo('y0'), w: hi('x1') - lo('x0'), h: hi('y1') - lo('y0') };
  const k = K(), ky = KY(), W = box0.w * k + PAD * 2 - 24, H = box0.h * ky + TOP + 20, real = !!S.trial?.tiles, svg = $('map');
  svg.classList.toggle('real', real); $('osm').hidden = !real;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
  svg.style.marginTop = Math.max(0, ($('mapbox').clientHeight - H) / 2) + 'px';
  const favs = items.filter(i => i.favoriteLevel > 0 && M.shapeOf(i, now) !== 'ended').sort((a, b) => a.seen - b.seen || M.byTurn(now)(a, b));
  const mark = (i, x, y, s) => `<g transform="translate(${x - s / 2} ${y - s / 2}) scale(${s / 28})">${symbol(M.shapeOf(i, now), i.favoriteLevel, true)}</g>`;
  const person = (i, x, y, w) => `<g ${i.seen ? 'opacity=".45" text-decoration="line-through"' : i.favoriteLevel ? '' : 'opacity=".7"'}>${mark(i, x + 8, y, 16)}<text x="${x + 21}" y="${y + 5}" font-size="14" font-weight="${i.favoriteLevel ? 700 : 400}">${esc(cut(M.nameOf(i), w - 21, 14))}</text></g>`;
  const rest = items.filter(i => !i.favoriteLevel && M.shapeOf(i, now) !== 'ended').sort(M.byTurn(now));
  const halls = all.map(a => {
    const x = px(a.x0), y = py(a.y0), w = (a.x1 - a.x0) * k - 3, h = (a.y1 - a.y0) * ky - 3;
    const isHere = me && (me.rect.id === a.id || me.rect.hall === a.id || (me.x > a.x0 && me.x < a.x1 && me.y > a.y0 && me.y < a.y1));
    const who = favs.filter(i => M.hallId(i.hall) === a.id && !M.placeOf(i, venue)?.booth), more = rest.filter(i => M.hallId(i.hall) === a.id && !M.placeOf(i, venue)?.booth), list = [...who, ...more], left = who.filter(i => !i.seen).length, total = inHall(a.id).length, word = ZONE[a.id];
    let inside;
    if (w < 84 || h < 56) {   // 小さいとき: 番号と、まだ見ていないお気に入りの人数だけ
      const s = word ? Math.min(13, w / 4) : Math.min(w * .8, h * .5, 40), side = left && h < 56 && (!word || h < 40), tx = side ? x + w * .32 : x + w / 2, bx = side ? x + w - 13 : tx, by = side ? y + h / 2 : y + h - 16;
      inside = `<text class="num" x="${tx}" y="${y + (left && !side ? (h - 24) / 2 : h / 2) + s * .35}" text-anchor="middle" font-size="${s}">${word || esc(a.id)}</text>` + (left ? `<circle cx="${bx}" cy="${by}" r="10" fill="var(--f${Math.max(...who.filter(i => !i.seen).map(i => i.favoriteLevel))})"/><text class="num" x="${bx}" y="${by + 5}" text-anchor="middle" font-size="15" fill="#fff">${left}</text>` : '');
    } else {
      const flat = !word && w > h * 1.5, lx = flat ? x + 58 : x + 9, top = flat ? y + 20 : y + (word ? 50 : 66), fit = Math.max(0, Math.floor((y + h - 4 - top) / 24 + .5)), n = list.length > fit ? Math.max(0, fit - 1) : list.length;
      inside = `<text class="num" x="${x + 9}" y="${y + (word ? 28 : 42)}" font-size="${word ? 20 : 44}">${word || esc(a.id)}</text>${flat ? '' : `<text class="more" x="${x + w - 8}" y="${y + 20}" text-anchor="end">${total}人</text>`}`
        + list.slice(0, n).map((i, j) => person(i, lx, top + j * 24, x + w - lx - 4)).join('') + (list.length > n ? `<text class="more" x="${lx}" y="${top + n * 24 + 5}">ほか${list.length - n}人</text>` : '');
    }
    return `<g class="hall ${isHere ? 'here' : ''} ${a.tentative ? 'temp' : ''} ${sel === a.id ? 'sel' : ''}" data-hall="${esc(a.id)}" role="button" tabindex="0" aria-label="${esc(a.name)} お気に入り${who.length}人"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/>${inside}</g>`;
  }).join('');
  // 西・中・東・北の見出し。ホール番号が未発表の人はここに数える
  const zones = venue.areas.filter(a => a.kind === 'group').map(a => { const n = inHall(a.id).length, w = (a.x1 - a.x0) * k; return `<g class="zone ${sel === a.id ? 'sel' : ''}" data-hall="${esc(a.id)}" role="button" tabindex="0"><text x="${px(a.x0) + 2}" y="${py(a.y0) - 10}">${w > 190 ? esc(a.name) + (n ? `（番号未発表 ${n}人）` : '') : ZONE[a.id] || ''}</text></g>`; }).join('');
  svg.innerHTML = (real ? tiles(S.trial.geo, box0.x0 - PAD / k, box0.y0 - TOP / k, box0.x0 + box0.w + PAD / k, box0.y0 + box0.h + PAD / k).map(t => `<image href="${t.url}" x="${px(t.x)}" y="${py(t.y)}" width="${t.w * k + .5}" height="${t.h * k + .5}" preserveAspectRatio="none"/>`).join('') : '')
    + halls + zones
    + venue.booths.map(b => `<rect class="booth" x="${px(b.x0)}" y="${py(b.y0)}" width="${(b.x1 - b.x0) * k}" height="${(b.y1 - b.y0) * ky}" rx="2" pointer-events="none"/>`).join('')
    + favs.map(i => { const p = M.placeOf(i, venue); return p?.booth ? `<g pointer-events="none" fill="var(--bayInk)">${k > 1 ? person(i, px(p.x) - 8, py(p.y), 110) : mark(i, px(p.x), py(p.y), 14)}</g>` : ''; }).join('')
    + (me?.gps ? `<g pointer-events="none">${trail.length > 1 ? `<polyline class="trail" points="${trail.map(p => px(p.x).toFixed(1) + ',' + py(p.y).toFixed(1)).join(' ')}"/>` : ''}<circle class="acc" cx="${px(me.x)}" cy="${py(me.y)}" r="${Math.min(400, fix.acc) * k}"/></g>` : '')
    + (me && me.rect.kind !== 'hall' ? `<circle class="dot" cx="${px(me.x)}" cy="${py(me.y)}" r="9" pointer-events="none"/>` : '');
}
// ---------------- 実際の地図と3Dの会場 ----------------
let m3 = null, m3look = '', d3 = null;
function data3d(now) {
  const me = here(), favs = items.filter(i => i.favoriteLevel > 0 && !i.seen && M.shapeOf(i, now) !== 'ended').sort((a, b) => b.favoriteLevel - a.favoriteLevel || M.byTurn(now)(a, b));
  return {
    halls: venue.areas.filter(a => a.kind === 'hall').map(a => {
      const f = favs.filter(i => M.hallId(i.hall) === a.id);
      return { id: a.id, r: a, name: a.name, label: ZONE[a.id] || a.id, temp: !!a.tentative, here: me?.rect.id === a.id || me?.rect.hall === a.id, sel: sel === a.id, count: f.length, top: f[0]?.favoriteLevel || 0, names: f.slice(0, f.length > 3 ? 2 : 3).map(i => ({ t: M.nameOf(i), lv: i.favoriteLevel })) };
    }),
    booths: venue.booths.map(b => ({ hall: b.hall, r: b, color: '--f' + Math.max(0, ...favs.filter(i => M.placeOf(i, venue)?.booth && String(i.boothNumber) === b.id).map(i => i.favoriteLevel)) })),
  };
}
function render3d(now) {
  if (!venue.areas.length) return;
  d3 = data3d(now);
  $('m3ground').textContent = { map: '写真', photo: '下地なし', '': '地図' }[S.ground];
  if (m3 && m3look !== S.look) { m3.close(); m3 = null; }
  if (!m3) {
    const me = m3 = new Map3D($('map3d'), { pick: id => pick(id, false), note: toast });
    m3look = S.look; m3.ground(S.ground); $('m3tilt').textContent = '真上'; $('m3msg').hidden = false; $('m3msg').textContent = '地図を準備しています';
    m3.open(S.look).then(() => { if (m3 === me) $('m3msg').hidden = true; }).catch(e => {   // 3Dを描けないスマホでは略図を使う
      if (m3 !== me) return;
      log('3D地図: ' + e.message); m3.close(); m3 = null; S.view = 'map'; toast('このスマホでは3D地図を出せないので、略図にしました'); render(); centerMap();
    });
  }
  m3.update(d3); m3.resize();
}
$('m3tilt').onclick = () => { $('m3tilt').textContent = m3.tilt() ? '斜め' : '真上'; };
$('m3ground').onclick = () => { S.ground = { map: 'photo', photo: '', '': 'map' }[S.ground]; save(); m3.ground(S.ground); render(); };
$('m3all').onclick = () => m3.all();

$('legend').innerHTML = [['live', '出演中'], ['soon30', '30分以内'], ['soon60', '1時間以内'], ['later', 'それより先'], ['unknown', '時間未発表']].map(([s, t]) => `<li>${symbol(s, 3)}${t}</li>`).join('') + [1, 2, 3].map(l => `<li>${symbol('soon60', l)}${M.FAV[l]}</li>`).join('');

// ---------------- StopWatch ----------------
const link = new WatchLink();
const why = WatchLink.supported() ? '' : /iPhone|iPad/.test(navigator.userAgent)
  ? 'iPhoneのブラウザからはStopWatchへ送れません。AndroidのChromeで開いてください。レーダーや一覧はこのまま使えます。'
  : 'このブラウザからはStopWatchへ送れません。AndroidのChromeで、公開されたページ（https）を開いてください。';
let pct = 0, full = true, trouble = '', lastSpeed = 0, timer = null, wakeLock = null, sending = false;
const logs = [];
function log(s) { logs.unshift(`${M.clockJst(M.nowSec())} ${s}`); logs.length = Math.min(logs.length, 60); $('log').textContent = logs.join('\n'); }

const sig = v => { const s = JSON.stringify(v); let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h + ':' + s.length; };
const locMsg = () => { if (S.trial && gps.on) return sentFix && { lat: sentFix.lat, lng: sentFix.lng, acc: Math.round(sentFix.acc) }; const l = myLoc(), r = l && M.findRect(venue, l.id); return r ? (r.kind === 'booth' ? { booth: r.id } : { area: r.id }) : null; };
const locAt = () => S.trial && gps.on ? S.trial.geo : myLoc()?.at;   // 真ん中を置き直したら、同じ位置でも送り直す
const toSend = () => S.trial ? M.watchItems(items) : M.watchItems(items, { favOnly: S.send.who === 'fav', day: S.send.day });
const venueSig = () => sig([venue.booths, venue.geo ?? null, venue.areas, venue.northDeg || 0]);
// まだStopWatchへ反映されていないもの
function pending() {
  if (S.trial && !S.trial.geo) return [];   // 真ん中が決まるまでは、何も送らない
  const app = toSend(), loc = locMsg(), v = [];
  if (items.length && S.ack.app !== sig(app)) v.push('app');
  if (loc && S.ack.loc !== sig([loc, locAt()])) v.push('loc');
  if (S.ack.venue !== venueSig() && venue.areas.length) v.push('venue');
  return v;
}
function queueSync(ms = 700) { renderPill(); if (link.state === 'connected') { clearTimeout(timer); timer = setTimeout(sync, ms); } }

async function transfer(job) {
  sending = true; pct = 0; renderPill();
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* 画面が消えてもよい */ }
  const t = performance.now();
  try { const r = await job(); lastSpeed = performance.now() - t; trouble = ''; return r; }
  catch (e) { trouble = e.message; log('失敗: ' + e.message); throw e; }
  finally { sending = false; wakeLock?.release().catch(() => {}); wakeLock = null; renderPill(); }
}
async function sync() {
  if (link.state !== 'connected' || (S.trial && !S.trial.geo)) return;
  if (sending) { queueSync(400); return; }
  const need = pending(), msg = { clock: M.nowSec() }, ack = {};
  const app = toSend(), loc = locMsg();
  if ((full || need.includes('app')) && items.length) { Object.assign(msg, { version: 1, updatedAt: base.updatedAt ?? null, appearances: app }); ack.app = sig(app); }
  if (need.includes('venue') || (full && venue.booths.length)) { msg.venue = { northDeg: venue.northDeg || 0, geo: venue.geo ?? null, areas: venue.areas, booths: venue.booths }; ack.venue = venueSig(); }
  if (need.includes('loc')) { msg.location = loc; ack.loc = sig([loc, locAt()]); }
  if (!full && !need.length) return;
  try {
    const r = await transfer(() => link.sendJson(msg));
    // 返事の中身と突き合わせる。「届いた」ではなく「同じ数・同じ場所になった」まで見る
    if (ack.app && r.items !== app.length) throw new Error(`件数が合いません（送った${app.length}件、StopWatch ${r.items}件）`);
    if (ack.loc && (r.msg || '').includes('現在地不明')) throw new Error('StopWatchがこの現在地を知りません');
    if ((r.msg || '').includes('保存失敗')) throw new Error('StopWatchに保存できませんでした。電源を切ると消えます');
    Object.assign(S.ack, ack);
    full = false;
    S.lastSync = M.nowSec();
    save();
    log(`反映: ${r.msg}（${(lastSpeed / 1000).toFixed(1)}秒）`);
    if (pending().length) queueSync();
  } catch (e) {
    trouble = e.message;
    toast(e.message);
  }
  renderPill();
  if (S.tab === 'watch') renderWatch();
}
function renderPill() {
  const p = $('pill'), t = $('pillText'), n = pending().length;
  let s = 'idle', text = 'StopWatch 未接続';
  if (sending) { s = 'work'; text = `送信中 ${Math.round(pct * 100)}%`; }
  else if (link.state === 'connecting') { s = 'work'; text = '接続中'; }
  else if (link.state === 'lost') { s = 'lost'; text = 'つなぎ直し中'; }
  else if (link.state === 'connected') { s = trouble ? 'err' : n ? 'work' : 'ok'; text = trouble ? '送れていません' : n ? 'まもなく送信' : 'StopWatch 反映済み'; }
  else if (n) text = '未送信の変更あり';
  p.dataset.s = s; t.textContent = text;
  $('bar').hidden = !sending; $('bar').firstElementChild.style.width = pct * 100 + '%';
}
link.addEventListener('progress', e => { pct = e.detail; renderPill(); });
// 本体で選んだ現在地に合わせる。スマホで選んだ時刻より新しいときだけ（古い通知で戻さない）
function takeLoc(s) {
  const now = M.nowSec();
  if (s.locSrc !== 'watch' || !s.area || !(s.locAt > (myLoc()?.at || 0)) || s.locAt > now + 60) return;   // 時計が合っていない本体の値も使わない
  if (S.trial && (gps.on || !S.trial.geo)) return;   // お試し中はGPSが優先
  const r = M.findRect(venue, s.area);
  if (!r) return;
  const l = { id: s.area, at: s.locAt };
  if (S.trial) S.trial.loc = l; else S.loc = l;
  S.ack.loc = sig([locMsg(), locAt()]);              // 本体はもう知っているので、送り返さない
  changed(); toast(`StopWatchで現在地を${areaName(r)}にしました`);
}
link.addEventListener('status', e => { const s = e.detail; log('StopWatch: ' + (s.st === 'loc' ? '現在地 ' + s.area : s.msg || s.st)); takeLoc(s); });
link.addEventListener('state', e => {
  log({ idle: '切断', connecting: '接続中', connected: '接続しました ' + link.name, lost: '切れました。StopWatchは最後のデータで動き続けます' }[e.detail]);
  if (e.detail === 'connected') {
    // 本体のデータが消えていたら、送信済みの記録があっても全部送る
    if (S.watch !== link.device.id || link.info.items === 0) { S.ack = {}; full = true; S.watch = link.device.id; }
    if (!S.trial && S.loc && link.info.area === '') delete S.ack.loc;
    takeLoc(link.info);     // 切れている間に本体で選んだ分
    trouble = '';
    full = true;            // 時計合わせも兼ねて、つないだときは必ず出演を送る
    queueSync(100);
  }
  renderPill();
  if (S.tab === 'watch') renderWatch();
});

const can = c => (link.info.caps || []).includes(c);
function renderWatch() {
  const st = link.state, on = st === 'connected';
  $('wTitle').textContent = on ? link.name + ' とつながっています' : st === 'lost' ? 'つなぎ直しています' : 'StopWatchとつなぐ';
  $('wText').textContent = why || (trouble && on ? `うまく送れませんでした: ${trouble}` : on ? 'お気に入り・見た・現在地を変えると、自動で送ります。' : st === 'lost' ? '近づくと自動でつながります。StopWatchは最後のデータで動き続けます。' : 'StopWatchの電源を入れて近くに置き、下のボタンから「AS-Radar-…」を選びます。時計もスマホに合わせます。');
  $('connect').hidden = on || !!why;
  $('connect').disabled = st === 'connecting';
  $('connect').textContent = st === 'connecting' ? '接続中' : 'StopWatchを探してつなぐ';
  $('resend').hidden = !on; $('disconnect').hidden = !on && st !== 'lost';
  const i = link.info, f = [];
  if (i.fw) f.push(['ファーム', i.fw]);
  if (i.items !== undefined && on) f.push(['本体の出演', i.items + '件']);
  if (S.lastSync) f.push(['最後の反映', `${dayName(M.dateJst(S.lastSync))} ${M.clockJst(S.lastSync)}`]);
  $('facts').innerHTML = f.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('');
  $('sWho').value = S.send.who; $('sDay').value = S.send.day;
  const n = toSend(), nt = n.filter(a => M.epochJst(a.eventDate, a.startTime) >= 0).length;
  $('sCount').textContent = `${n.length}件を送ります。うち開始時刻が分かっているのは${nt}件です。日にち未発表の人は、日にちを選んでも一緒に送ります。`;
  $('sendTheme').disabled = !on || sending;
  // 待機画面
  $('sClock').value = S.clock ? '1' : '0';
  $('sendPhoto').disabled = !on || sending || !photo.ready || !can('standby');
  $('clearPhoto').hidden = !(on && i.standby);
  for (const id of ['turn', 'zoom', 'light']) $(id).disabled = !photo.ready;
  $('photoNote').textContent = on && !can('standby') ? 'つながっているStopWatchのファームは、まだ画像を受け取れません。ファームの更新が必要です。'
    : '操作しないと15秒で待機画面になり、自動消灯がONなら30秒で消えます。送った画像は、電源を切っても残ります。';
  $('dataNote').textContent = `出演${items.length}件（データの日付 ${(base.updatedAt || '不明').slice(0, 10)}）。お気に入りはこのスマホの中だけに保存されます。`;
  renderTheme();
}

// 見た目
const SHOW = [['showMap', '下の地図'], ['showNearest', '近い人'], ['showHalls', 'ホールの枠'], ['showTicks', '外周の目盛り'], ['showWhere', '現在地'], ['showStatusRow', '電池とBT'], ['showCount', '人数']];
function themeKeys() {
  const t = S.theme, o = { ...THEMES[t.preset].keys };
  if (t.color) Object.assign(o, { sweep: t.color });
  if (t.size) Object.assign(o, t.size === 1 ? { sizeClock: 28, sizeName: 28, sizeLine: 22, sizeSmall: 18 } : { sizeClock: 32, sizeName: 32, sizeLine: 24, sizeSmall: 20 });
  if (t.blip !== 10) o.blipR = t.blip;
  for (const [k] of SHOW) if (k in t.show) o[k] = t.show[k];
  return o;
}
function renderTheme() {
  const now = { ...DEFAULT_THEME, ...themeKeys() };
  $('presets').innerHTML = THEMES.map((t, i) => { const c = { ...DEFAULT_THEME, ...t.keys }; return `<button data-i="${i}" aria-pressed="${i === S.theme.preset}"><i style="background:conic-gradient(${c.sweep},${c.bgCenter} 25%,${c.bgCenter});box-shadow:inset 0 0 0 3px ${c.grid}"></i>${t.name}</button>`; }).join('');
  $('tColor').value = now.sweep; $('tSize').value = S.theme.size; $('tBlip').value = S.theme.blip;
  $('tShow').innerHTML = SHOW.map(([k, t]) => `<label><input type="checkbox" id="c-${k}" data-k="${k}" ${now[k] !== false ? 'checked' : ''}>${t}</label>`).join('');
}
$('presets').onclick = e => { const b = e.target.closest('button'); if (b) { S.theme = { preset: +b.dataset.i, color: '', size: 0, blip: 10, show: {} }; save(); renderTheme(); } };
$('tColor').oninput = e => { S.theme.color = e.target.value; save(); };
$('tSize').onchange = e => { S.theme.size = +e.target.value; save(); };
$('tBlip').onchange = e => { S.theme.blip = +e.target.value; save(); };
$('tShow').onchange = e => { S.theme.show[e.target.dataset.k] = e.target.checked; save(); };
$('sendTheme').onclick = () => act(async () => {
  const k = themeKeys();
  await transfer(() => link.sendJson({ clock: M.nowSec(), theme: Object.keys(k).length ? k : null }));
  toast('StopWatchの見た目を変えました');
});

// 待機画面の画像
const photo = new PhotoCrop($('crop'), () => { $('zoom').value = photo.zoom; });
$('choose').onclick = () => $('photo').click();
$('photo').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { await photo.load(f); $('cropHint').hidden = true; $('zoom').value = 1; $('light').value = 1; }
  catch { toast('この画像は開けませんでした。JPEGかPNGの画像を選んでください'); }
  renderWatch();
};
$('turn').onclick = () => photo.turn();
$('zoom').oninput = e => photo.setZoom(+e.target.value);
$('light').oninput = e => photo.setLight(+e.target.value);
$('sendPhoto').onclick = () => act(async () => {
  const bytes = await photo.jpeg();
  log(`画像 ${Math.round(bytes.length / 1024)}KB を送ります`);
  await transfer(() => link.send(bytes, KIND_STANDBY));
  const sec = Math.max(1, Math.round(lastSpeed / 1000));
  await transfer(() => link.sendJson({ standby: { clock: S.clock } }));
  toast(`待機画面に入れました（${sec}秒）`);
});
$('sClock').onchange = e => { S.clock = e.target.value === '1'; save(); if (link.state === 'connected' && can('standby')) act(async () => { await transfer(() => link.sendJson({ standby: { clock: S.clock } })); toast('時計の出し方を変えました'); }); };
$('clearPhoto').onclick = () => act(async () => { await transfer(() => link.sendJson({ standby: null })); toast('待機画面の画像を消しました'); });

async function act(fn) {
  if (sending) { toast('いま送っている途中です'); return; }
  try { const p = fn(); renderWatch(); await p; } catch (e) { toast(e.message); }
  renderWatch(); queueSync();
}
$('connect').onclick = async () => {
  try { await link.pick(); }
  catch (e) { if (e.name !== 'NotFoundError') { trouble = e.message; toast('つながりませんでした: ' + e.message); log('接続失敗: ' + e.message); } }
  renderWatch();
};
$('disconnect').onclick = () => link.close();
$('resend').onclick = () => { S.ack = {}; full = true; queueSync(0); };
$('sWho').onchange = e => { S.send.who = e.target.value; changed(); };
$('sDay').onchange = e => { S.send.day = e.target.value; changed(); };
$('look').value = S.look; $('look').onchange = e => { S.look = e.target.value; save(); render(); };

// ---------------- 操作 ----------------
function go(t) { S.tab = t; if (t !== 'home') placing = null; save(); render(); scrollTo(0, 0); if (t === 'home') centerMap(); }
function show(v) { S.view = v; save(); render(); centerMap(); }
$('view').onclick = e => { const b = e.target.closest('button'); if (b) { placing = null; show(b.dataset.v); } };
function pick(id, move = true) { sel = sel === id ? '' : id; render(); if (sel && move && viewNow() === 'real') m3?.to(sel, d3); else if (sel && move) centerMap(venue.areas.find(a => a.id === sel)); }
$('rail').onclick = e => { const b = e.target.closest('button'); if (b) pick(b.dataset.h); };
$('hereBtn').onclick = () => setHere(sel);
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.t); };
$('pill').onclick = () => go('watch');
$('planDay').onclick = e => { const b = e.target.closest('button'); if (b) { plan = b.dataset.v; renderNext(M.nowSec()); } };
$('ranges').onclick = e => { const b = e.target.closest('button'); if (b) { S.range = +b.dataset.i; save(); render(); } };
function seenIt(it) {
  mine(it, { seen: !it.seen });
  const id = it.id, undo = it.seen;
  toast(undo ? `${M.nameOf(it)}を「まだ」に戻しました` : `${M.nameOf(it)}を「見た」にしました`, '元に戻す', () => { const n = items.find(i => i.id === id); if (n) mine(n, { seen: undo }); });
}
function rowClick(e) {
  const b = e.target.closest('button'), li = e.target.closest('li[data-id]');
  if (!b || !li) return;
  const it = items.find(i => i.id === +li.dataset.id);
  if (b.dataset.a === 'open') openItem(it.id);
  else if (b.dataset.a === 'fav') mine(it, { fav: (it.favoriteLevel + 1) % 4 });
  else seenIt(it);
}
$('next').onclick = $('list').onclick = rowClick;
$('q').oninput = e => { filter.q = e.target.value; renderList(M.nowSec()); };
$('favChips').onclick = e => { const b = e.target.closest('button'); if (b) { filter.lv = b.dataset.v; renderList(M.nowSec()); } };
const opt = (v, t) => `<option value="${v}">${t}</option>`;
$('fHall').innerHTML = opt('', 'すべて') + opt('W', '西 1〜3') + opt('C', '中 4〜6') + opt('E', '東 7〜8') + opt('N', '北 9〜11') + opt('EV', 'イベント') + opt('none', '未発表');
$('fDay').innerHTML = opt('', 'すべて') + DATES.map(d => opt(d, dayName(d))).join('') + opt('none', '未発表');
$('sDay').innerHTML = opt('', '3日とも') + DATES.map(d => opt(d, dayName(d))).join('');
for (const [id, k] of [['fHall', 'hall'], ['fDay', 'day'], ['fSort', 'sort']]) $(id).onchange = e => { filter[k] = e.target.value; renderList(M.nowSec()); };

function sheet(html) { const d = $('sheet'); $('sheetBody').innerHTML = '<button class="x" data-x aria-label="閉じる">×</button>' + html; if (!d.open) d.showModal(); d.scrollTop = 0; }
$('sheet').onclick = e => { if (e.target === $('sheet') || e.target.closest('[data-x]')) $('sheet').close(); };
function setHere(id) { const l = { id, at: M.nowSec() }; if (S.trial) { gps.stop(); S.trial.loc = l; } else S.loc = l; $('sheet').close(); changed(); const r = M.findRect(venue, id); if (S.tab === 'home') centerMap(r); toast(`現在地を${areaName(r)}にしました`); }

$('where').onclick = () => {
  const halls = venue.areas.filter(a => a.kind === 'hall');
  sheet('<h3>いまどこにいますか</h3><div class="halls num">' + halls.map(a => `<button data-h="${esc(a.id)}" class="${a.id === 'EV' ? 'long' : ''}" aria-pressed="${myLoc()?.id === a.id}">${a.id === 'EV' ? 'イベントホール' : esc(a.id)}</button>`).join('') + '</div>'
    + (venue.booths.length ? '<p class="quiet">場所を付けたブース</p><div class="halls num">' + venue.booths.map(b => `<button data-h="${esc(b.id)}" aria-pressed="${myLoc()?.id === b.id}">#${esc(b.id)}</button>`).join('') + '</div>' : '')
    + '<p class="quiet">選んだホールの真ん中を現在地として、方向と距離を計算します（目安）。屋内のGPSは大きくずれるため、会場では使っていません。</p>' + (S.trial ? '' : '<button class="btn wide" data-trial>会場の外でGPSを試す</button>'));
  $('sheetBody').onclick = e => { const b = e.target.closest('[data-h]'); if (b) setHere(b.dataset.h); else if (e.target.closest('[data-trial]')) { $('sheet').close(); startTrial(); } };
};
function openItem(id) {
  const it = items.find(i => i.id === id), now = M.nowSec();
  if (!it) return;
  const when = it.eventDate ? dayName(it.eventDate) + (it.startTime ? ` ${it.startTime}${it.endTime ? '〜' + it.endTime : ''}` : ' 時間未発表') : '日にち・時間未発表';
  const src = /^https:\/\//.test(it.sourceUrl || '') ? `<a href="${esc(it.sourceUrl)}" target="_blank" rel="noopener noreferrer">出典を開く</a>` : 'なし';
  const placed = it.boothNumber && venue.booths.some(b => b.id === String(it.boothNumber));
  sheet(`<h3>${esc(M.nameOf(it))}</h3><p>${esc(it.boothName)}${it.eventTitle ? '・' + esc(it.eventTitle) : ''}</p>
    <div class="seg" role="group" aria-label="お気に入り">${M.FAV.map((t, l) => `<button data-l="${l}" style="--c:var(--f${l})" aria-pressed="${it.favoriteLevel === l}">${t}</button>`).join('')}</div>
    <dl><dt>出番</dt><dd>${esc(when)}（${esc(M.remainText(it, now))}）</dd><dt>場所</dt><dd>${esc(whereText(it))}</dd><dt>情報</dt><dd>${S.trial ? '架空' : it.mine || it.id >= 900000 ? '自分で入力' : it.status === 'confirmed' ? '確認済み' : '未確認'}</dd><dt>出典</dt><dd>${src}</dd>${it.note ? `<dt>メモ</dt><dd>${esc(it.note)}</dd>` : ''}</dl>
    <div class="two"><button class="btn main" data-b="seen">${it.seen ? 'まだ見てないに戻す' : '見た'}</button>${M.hallId(it.hall) ? '<button class="btn" data-b="map">地図で見る</button>' : ''}</div>
    ${S.trial ? '' : `<div class="two"><button class="btn" data-b="edit">時間・場所を直す</button>${it.boothNumber ? `<button class="btn" data-b="place">${placed ? 'ブースの場所を付け直す' : 'ブースの場所を地図に付ける'}</button>` : ''}</div>`}`);
  $('sheetBody').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.l) { mine(it, { fav: +b.dataset.l }); openItem(id); }
    else if (b.dataset.b === 'seen') { $('sheet').close(); seenIt(it); }
    else if (b.dataset.b === 'map') { $('sheet').close(); sel = M.hallId(it.hall); if (S.view === 'radar') S.view = 'real'; if (viewNow() === 'real') { go('home'); m3?.to(sel, d3); return; } if (boxW() / K() > 300) scale = 0; go('home'); centerMap(M.placeOf(it, venue)?.booth ? { ...M.placeOf(it, venue) } : venue.areas.find(a => a.id === sel)); }
    else if (b.dataset.b === 'edit') editItem(it);
    else if (b.dataset.b === 'place') { $('sheet').close(); placing = it; S.view = 'map'; go('home'); centerMap(venue.areas.find(a => a.id === M.hallId(it.hall))); }
  };
}
function editItem(it) {
  const neu = !it, v = it || {}, own = it && it.id >= 900000;
  const halls = ['', ...venue.areas.filter(a => a.kind === 'hall').map(a => a.name)];
  const cur = halls.find(h => h && M.hallId(h) === M.hallId(v.hall)) || v.hall || '';
  if (!halls.includes(cur)) halls.push(cur);
  sheet(`<h3>${neu ? '出演をひとつ足す' : esc(M.nameOf(it)) + 'を直す'}</h3><form class="form" id="form">
    ${neu ? '<label class="all">名前<input id="e-name" required></label><label class="all">ブース名<input id="e-booth" required></label>' : ''}
    <label class="all">日にち<select id="e-date">${opt('', '未発表')}${DATES.map(d => `<option value="${d}" ${d === v.eventDate ? 'selected' : ''}>${dayName(d)}</option>`).join('')}</select></label>
    <label>開始<input id="e-start" type="time" value="${esc(v.startTime)}"></label><label>終了<input id="e-end" type="time" value="${esc(v.endTime)}"></label>
    <label>ホール<select id="e-hall">${halls.map(h => `<option value="${esc(h)}" ${h === cur ? 'selected' : ''}>${esc(h) || '未発表'}</option>`).join('')}</select></label><label>ブース番号<input id="e-no" value="${esc(v.boothNumber)}" autocomplete="off"></label>
    <button class="btn main all">保存する</button>${!neu && (v.mine || own) ? `<button type="button" class="btn all" id="e-undo">${own ? 'この人を消す' : '元のデータに戻す'}</button>` : ''}</form>
    <p class="quiet">ここで入れた内容は、このスマホとStopWatchだけで使います。分からない所は空のままにしてください。</p>`);
  $('sheetBody').onclick = null;
  $('form').onsubmit = e => {
    e.preventDefault();
    const val = i => $(i).value.trim() || null;
    const p = { eventDate: val('e-date'), startTime: val('e-start'), endTime: val('e-end'), hall: val('e-hall'), boothNumber: val('e-no') };
    if (p.startTime && !p.eventDate) { toast('時間を入れるときは、日にちも選んでください'); return; }
    if (neu) {
      S.added.push({ id: Math.max(899999, ...S.added.map(a => a.id)) + 1, personName: val('e-name'), boothName: val('e-booth'), ...p, favoriteLevel: 1, status: 'unconfirmed', sourceUrl: null });
      changed();
    } else mine(it, { edit: p });
    $('sheet').close(); toast('保存しました');
  };
  if ($('e-undo')) $('e-undo').onclick = () => {
    const k = M.keyOf(it, S.my);
    if (own) { S.added = S.added.filter(a => a.id !== it.id); delete S.my[k]; } else if (S.my[k]) delete S.my[k].edit;
    $('sheet').close(); changed();
  };
}
$('add').onclick = () => S.trial ? toast('お試し中は足せません。「終わる」を押してからにしてください') : editItem(null);

// ---------------- 会場の外でGPSを試す ----------------
function onFix(p) {
  gpsErr = '';
  if (S.trial && !S.trial.geo) {           // 始めた直後。粗い位置で真ん中を決めないよう、少し待っていちばん良いものを使う
    if (!best || p.acc < best.acc) best = p;
    clearTimeout(bestT); bestT = setTimeout(() => { if (best) onFix(best); }, Math.max(0, S.trial.wait + 8100 - Date.now()));   // 1回しか届かないこともある
    if (best.acc > 30 && Date.now() - S.trial.wait < 8000) return;
    S.trial.geo = { lat0: best.lat, lng0: best.lng }; delete S.trial.wait;
    clearTimeout(bestT); trail = [{ x: 0, y: 0 }]; walked = 0; count = 1; p = best; best = null;
    fix = { ...p, xy: { x: 0, y: 0 } }; sentFix = fix; sentAt = Date.now();
    changed(); toast('仮の地図を置きました。歩いてみてください'); return;
  }
  if (!S.trial) return;
  const xy = toXY(S.trial.geo, p.lat, p.lng), last = trail.at(-1);
  fix = { ...p, xy }; count++;
  // 止まっていてもGPSは数m揺れるので、3m以上動いたときだけ跡に足す
  const d = last ? Math.hypot(xy.x - last.x, xy.y - last.y) : 0;
  if (!last || d >= 3) { trail.push(xy); walked += d; if (trail.length > 400) trail.shift(); }
  const s = sentFix && toXY(S.trial.geo, sentFix.lat, sentFix.lng), gap = Date.now() - sentAt;
  if (!s || (gap >= 4000 && Math.hypot(xy.x - s.x, xy.y - s.y) >= 4) || gap >= 60000) { sentFix = fix; sentAt = Date.now(); queueSync(0); }
  drawWhere();
  if (S.tab === 'home' && !$('sheet').open && !pinch) { renderHome(M.nowSec()); if (follow) centerMap(); }
}
function startTrial() {
  S.trial = { geo: null, wait: Date.now(), at: M.nowSec(), my: {}, loc: null, tiles: S.trial?.tiles || '' };
  clearTimeout(bestT); fix = sentFix = best = placing = null; gpsErr = ''; plan = sel = ''; scale = 0; follow = true;
  gps.stop(); gps.start(); if (S.view === 'radar') S.view = 'map'; go('home');
}
function endTrial() { clearTimeout(bestT); gps.stop(); S.trial = null; fix = sentFix = best = placing = null; trail = []; plan = sel = ''; scale = 0; changed(); centerMap(); toast(S.loc ? '元のデータに戻しました' : '元のデータに戻しました。上の「現在地」を選んでください'); }
function renderTrial() {
  const t = S.trial;
  $('trialFold').hidden = !!t; $('trialOn').hidden = !t;
  if (!t) return;
  $('gpsText').textContent = gpsErr || (!t.geo ? '今いる場所を調べています。空の見える所だと早く決まります。' : !gps.on ? 'GPSは止まっています。' : fix ? `GPSが動いています。誤差は約${Math.round(fix.acc)}mです。` : 'GPSの返事を待っています。');
  const f = fix && gps.on && t.geo ? [['届いた回数', count + '回'], ['最後に届いた', `${Math.max(0, Math.round((Date.now() - fix.at) / 1000))}秒前`], ['歩いた長さ', `約${Math.round(walked)}m`], ['進む向き', fix.heading !== null && !Number.isNaN(fix.heading) && fix.speed > .5 ? `${M.compass(fix.heading)}（${Math.round(fix.heading)}度）` : '歩くと出ます']] : [];
  $('gpsFacts').innerHTML = f.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('gpsBtn').textContent = gps.on ? 'GPSを止める' : 'GPSを動かす';
  $('trialHere').disabled = !gps.on || !t.geo;
  $('tiles').value = t.tiles;
}
$('trialStart').onclick = startTrial; $('trialHere').onclick = startTrial; $('trialEnd').onclick = endTrial;
$('gpsBtn').onclick = () => { if (gps.on) gps.stop(); else { gpsErr = ''; gps.start(); } render(); };
$('tiles').onchange = e => { S.trial.tiles = e.target.value; save(); render(); };

// 地図
function centerMap(to) {
  if (viewNow() !== 'map') return;
  const h = here(), b = $('mapbox'), all = venue.areas.filter(a => a.kind === 'hall');
  const r = to || (h && { x0: h.x, x1: h.x, y0: h.y, y1: h.y }) || all.find(a => inHall(a.id).some(i => i.favoriteLevel === 3)) || all[0];
  if (!r) return;
  const c = r.x === undefined ? M.center(r) : r;
  b.scrollTo({ left: px(c.x) - b.clientWidth / 2, top: py(c.y) - (b.clientHeight + 48) / 2, behavior: to && !still.matches ? 'smooth' : 'auto' });
}
$('zoomAll').onclick = () => { scale = allScale(); renderMap(M.nowSec()); centerMap(); };
$('zoomMe').onclick = () => { if (!here()) { $('where').onclick(); return; } scale = 0; follow = true; renderMap(M.nowSec()); centerMap(); };
// 2本の指で拡大・縮小。指の間の場所が動かないようにする
const span = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
function zoomAt(k, cx, cy) {
  const b = $('mapbox'), q = b.getBoundingClientRect(), old = K(), oldY = KY(), top = parseFloat($('map').style.marginTop) || 0;
  const mx = (b.scrollLeft + cx - q.left - PAD + 12) / old, my = (b.scrollTop + cy - q.top - top - TOP) / oldY;
  scale = Math.min(maxScale(), Math.max(allScale(), k));
  renderMap(M.nowSec());
  b.scrollLeft = mx * K() + PAD - 12 - (cx - q.left); b.scrollTop = my * KY() + TOP + (parseFloat($('map').style.marginTop) || 0) - (cy - q.top);
}
// つまんでいる間は絵を引き伸ばすだけにする（途中で描き直すと、指が触れていた部品が消えて操作が途切れる）
$('mapbox').addEventListener('touchstart', e => {
  follow = false;
  const t = e.touches, q = $('map').getBoundingClientRect();
  if (t.length !== 2) return;
  const x = (t[0].clientX + t[1].clientX) / 2, y = (t[0].clientY + t[1].clientY) / 2;
  pinch = { d: span(t), x, y, r: 1 };
  $('map').style.transformOrigin = `${x - q.left}px ${y - q.top}px`;
}, { passive: true });
$('mapbox').addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  pinch.r = Math.min(maxScale() / K(), Math.max(allScale() / K(), span(e.touches) / pinch.d));
  $('map').style.transform = `scale(${pinch.r})`;
}, { passive: false });
for (const n of ['touchend', 'touchcancel']) $('mapbox').addEventListener(n, () => {
  if (!pinch) return;
  const p = pinch; pinch = null;
  $('map').style.transform = '';
  if (p.r !== 1) zoomAt(K() * p.r, p.x, p.y);
});
$('mapbox').addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); zoomAt(K() * Math.exp(-e.deltaY / 200), e.clientX, e.clientY); }, { passive: false });
$('placeCancel').onclick = () => { placing = null; render(); };
function mapHit(e) {
  const g = e.target.closest('[data-hall]'); if (!g) return;
  if (!placing) { pick(g.dataset.hall, false); return; }
  if (ZONE[g.dataset.hall] && g.dataset.hall !== 'EV') return;
  const svg = $('map'), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  p.x = (p.x - PAD + 12) / K() + box0.x0; p.y = (p.y - TOP) / KY() + box0.y0;
  const id = String(placing.boothNumber), hall = g.dataset.hall, r = n => Math.round(n);
  S.booths = [...S.booths.filter(b => b.id !== id), { id, kind: 'booth', hall, x0: r(p.x - 5), y0: r(p.y - 5), x1: r(p.x + 5), y1: r(p.y + 5) }];
  placing = null; changed(); toast(`ブース${id}の場所を付けました（目安）`);
}
$('map').onclick = mapHit;
$('map').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !placing) { e.preventDefault(); mapHit(e); } };

// お気に入り選び（1人ずつ）
let deck = [], at = 0;
$('pickMode').onclick = () => { deck = shown(M.nowSec()).map(i => i.id); at = 0; $('picker').showModal(); drawPick(); };
function drawPick() {
  const it = items.find(i => i.id === deck[at]), done = !it;
  $('pickBody').innerHTML = `<button class="x" data-x aria-label="閉じる">×</button><h3>お気に入り選び</h3><span class="quiet">${done ? 'おわり' : `${at + 1} / ${deck.length}人`}</span>`
    + (done ? '<div class="card"><b>全員おわりました</b><p>閉じると一覧に戻ります</p></div>' : `<div class="card" id="card"><b>${esc(M.nameOf(it))}</b><p>${esc(it.boothName)}</p><p>${esc(whereText(it))}</p><p>今は「${M.FAV[it.favoriteLevel]}」</p></div><p class="quiet">左へ払う＝なし、下＝気になる、右＝好き、上＝本命</p><div class="seg">${M.FAV.map((t, l) => `<button data-l="${l}" style="--c:var(--f${l})">${t}</button>`).join('')}</div>`)
    + `<button class="btn wide" data-back ${at ? '' : 'disabled'}>ひとつ前に戻る</button>`;
  const c = $('card'); if (!c) return;
  let s = null;
  c.onpointerdown = e => { s = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); };
  c.onpointermove = e => { if (s) c.style.transform = `translate(${e.clientX - s[0]}px,${e.clientY - s[1]}px)`; };
  c.onpointercancel = () => { s = null; c.style.transform = ''; };
  c.onpointerup = e => {
    if (!s) return;
    const dx = e.clientX - s[0], dy = e.clientY - s[1]; s = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 70) { c.style.transform = ''; return; }
    choose(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 0 : 2) : (dy < 0 ? 3 : 1));
  };
}
function choose(l) { const it = items.find(i => i.id === deck[at]); at++; mine(it, { fav: l }); drawPick(); }
$('pickBody').onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('x' in b.dataset) $('picker').close(); else if ('back' in b.dataset) { at--; drawPick(); } else if (b.dataset.l) choose(+b.dataset.l); };

// ---------------- 取り込み・書き出し ----------------
function download(name, obj) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('export').onclick = () => S.trial ? toast('お試し中は書き出せません。「終わる」を押してからにしてください') : download(`appearances-${M.dateJst(M.nowSec())}.json`, { ...base, updatedAt: new Date().toISOString(), appearances: items.map(({ mine, key, ...a }) => a) });
$('exportVenue').onclick = () => S.booths.length ? download('booths.json', { note: 'スマホツールで地図をタップして付けた目安の位置（10m四方）', approx: true, booths: S.booths }) : toast('まだブースの場所を付けていません');
$('import').onclick = () => S.trial ? toast('お試し中は取り込めません。「終わる」を押してからにしてください') : $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = M.checkData(JSON.parse(await f.text()));
    const { data, added, updated } = M.mergeData(S.imported || { version: 1, appearances: [] }, j), before = base.appearances.length;
    S.imported = data; combine(); rebuild();
    // 自分の設定が先に効くので、ファイル側のお気に入り・見たの方が高ければ引き上げる
    for (const n of j.appearances) {
      const it = items.find(i => (i.personName || '') === (n.personName || '') && i.boothName === n.boothName && (!n.eventDate || i.eventDate === n.eventDate));
      const m = it && S.my[M.keyOf(it, S.my)]; if (!m) continue;
      if (m.fav !== undefined) m.fav = Math.max(m.fav, n.favoriteLevel | 0);
      if (n.seen) m.seen = true;
    }
    changed(); toast(`取り込みました（ファイル${j.appearances.length}件、新しい人${base.appearances.length - before}件）`); log(`取り込み: 追加${added} 更新${updated}`);
  } catch (err) { toast('取り込めませんでした: ' + (err instanceof SyntaxError ? 'JSONファイルではありません' : err.message)); }
};
let repo = null;
function combine() {
  const a = repo, b = S.imported;
  if (!a || !b) { base = a || b || base; return; }
  const t = d => Date.parse(d.updatedAt) || 0;
  base = (t(a) >= t(b) ? M.mergeData(b, a) : M.mergeData(a, b)).data;
}
async function load() {
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); stale ||= r.headers.get('x-from-cache') === '1'; return r.json(); };
  const [a, v] = await Promise.allSettled([get('../data/appearances.json'), get('../data/venue.json')]);
  if (v.status === 'fulfilled') venueBase = { booths: [], ...v.value };
  if (a.status === 'fulfilled') repo = M.checkData(a.value);
  if (a.status === 'rejected' || v.status === 'rejected') { log('データを読めませんでした'); toast('出演データを読めませんでした。電波のある所で一度開いてください'); }
  combine(); rebuild(); render(); renderPill(); if (S.tab === 'home') centerMap();
}

// ---------------- 時計とレーダー ----------------
let drawn = 0, basemap = null;
fetch('../data/basemap.json').then(r => r.json()).then(j => { basemap = j; }).catch(() => log('下地の地図を読めませんでした'));
function frame(t) {
  requestAnimationFrame(frame);
  if (S.tab !== 'home' || S.view !== 'radar' || document.hidden || t - drawn < (still.matches ? 1000 : 45)) return;
  drawn = t;
  drawRadar($('radar'), { items, venue, here: here(), range: M.RANGES[S.range], theme: { ...DEFAULT_THEME, ...themeKeys() }, now: M.nowSec(), t: still.matches ? 0 : t, base: S.trial ? null : basemap });
}
requestAnimationFrame(frame);
setInterval(() => { if (!document.hidden && !$('sheet').open && !$('picker').open && S.tab === 'home' && !placing && !pinch) render(); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); renderPill(); } });
addEventListener('resize', () => { if (S.tab === 'home') { if (viewNow() === 'map') renderMap(M.nowSec()); else if (viewNow() === 'real') m3?.resize(); } });

if (S.trial?.geo) gps.start(); else S.trial = null;
load();
navigator.storage?.persist?.().catch(() => {});
// 電波なしで開けるかを、開くたびに確かめて画面に出す
async function checkOffline() {
  const say = s => { $('offNote').textContent = '電波なしで開く準備: ' + s; };
  say('確認中');
  try {
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('新しい版が届きました', '開き直す', () => location.reload()), { once: true });
    await navigator.serviceWorker.register('sw.js');
    const sw = (await navigator.serviceWorker.ready).active, ch = new MessageChannel();
    const ok = await new Promise((yes, no) => { ch.port1.onmessage = e => yes(e.data.ready); setTimeout(() => no(new Error('返事がありません')), 20000); sw.postMessage('offline?', [ch.port2]); });
    say(ok ? 'できています' : 'まだです。電波のある所で開き直してください');
  } catch (e) { say('できませんでした。電波のある所で開き直してください'); log('オフラインの準備に失敗: ' + e.message); }
}
checkOffline();
