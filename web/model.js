// データの計算だけを集めたファイル（画面にもBLEにも触らない）。
// ホール判定・出番の形・方向と距離は、StopWatch側の firmware/src/model.cpp・ui.cpp と同じ規則にそろえる。
// 片方を直したらもう片方も直すこと。web/test/ で両方の答えが同じか確かめられる。

export const JST = 9 * 3600;
export const FAV = ['なし', '気になる', '好き', '本命'];
export const RANGES = [50, 100, 200, 400, 800];

export const nowSec = () => Math.floor(Date.now() / 1000);

export function dayNumber(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : -1;
}
export function epochJst(date, hhmm) {
  const day = dayNumber(date);
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  return day < 0 || !m ? -1 : day * 86400 + m[1] * 3600 + m[2] * 60 - JST;
}
export const todayJst = now => Math.floor((now + JST) / 86400);
export const clockJst = now => new Date((now + JST) * 1000).toISOString().slice(11, 16);
export const dateJst = now => new Date((now + JST) * 1000).toISOString().slice(0, 10);

export function hallId(hall) {
  if (!hall) return '';
  if (hall.includes('イベント')) return 'EV';
  const d = /[0-9]+/.exec(hall);
  if (d) return d[0];
  for (const [k, id] of [['西', 'W'], ['中', 'C'], ['東', 'E'], ['北', 'N']]) if (hall.includes(k)) return id;
  return '';
}
export function shortHall(it) {
  const h = hallId(it.hall);
  if (!h) return it.boothNumber ? '#' + it.boothNumber : '場所未発表';
  const named = { EV: 'イベントH', W: '西', C: '中', E: '東', N: '北' };
  if (named[h]) return named[h];
  const n = +h;
  return (n >= 1 && n <= 3 ? '西' : n <= 6 ? '中' : n <= 8 ? '東' : n <= 11 ? '北' : 'H') + h;
}

// live=出演中 / soon30 / soon60 / later / unknown=時間未発表 / ended
export const RANK = { live: 0, soon30: 1, soon60: 2, later: 3, unknown: 4, ended: 5 };
export function shapeOf(it, now) {
  const s = epochJst(it.eventDate, it.startTime);
  if (s < 0) {
    const d = dayNumber(it.eventDate);
    return d >= 0 && d < todayJst(now) ? 'ended' : 'unknown';
  }
  const e = epochJst(it.eventDate, it.endTime);
  const end = e > s ? e : s + 1800;
  if (now >= end) return 'ended';
  if (now >= s) return 'live';
  return s - now <= 1800 ? 'soon30' : s - now <= 3600 ? 'soon60' : 'later';
}
export function remainText(it, now) {
  const sh = shapeOf(it, now);
  if (sh === 'live') return '出演中';
  if (sh === 'ended') return '終了';
  if (sh === 'unknown') return '時間未発表';
  const m = Math.floor((epochJst(it.eventDate, it.startTime) - now + 59) / 60);
  if (m < 60) return `あと${m}分`;
  if (m < 720) return `あと${Math.floor(m / 60)}時間${m % 60}分`;
  return `${+it.eventDate.slice(5, 7)}/${+it.eventDate.slice(8, 10)} ${it.startTime}`;
}
export function byTurn(now) {
  return (a, b) => {
    const r = RANK[shapeOf(a, now)] - RANK[shapeOf(b, now)];
    if (r) return r;
    const sa = epochJst(a.eventDate, a.startTime), sb = epochJst(b.eventDate, b.startTime);
    return (sa - sb) || (b.favoriteLevel - a.favoriteLevel) || nameOf(a).localeCompare(nameOf(b), 'ja');
  };
}
export const nameOf = it => it.personName || it.boothName || '名前未発表';

// ---- 会場 ----
export const center = r => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
export function findRect(venue, id) {
  return venue.booths.find(b => b.id === id) || venue.areas.find(a => a.id === id) || null;
}
export function placeOf(it, venue) {
  const h = hallId(it.hall);
  const same = it.boothNumber ? venue.booths.filter(b => b.id === String(it.boothNumber)) : [];
  const booth = same.find(b => h && b.hall === h) || same[0];
  const r = booth || (h && venue.areas.find(a => a.id === h));
  return r ? { ...center(r), booth: !!booth } : null;
}
export function bearing(from, to, northDeg = 0) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const deg = dist ? (Math.atan2(dx, -dy) * 180 / Math.PI + northDeg + 720) % 360 : 0;
  return { dist, deg };
}
export const distText = d => d < 15 ? 'すぐ近く' : Math.round(d / 10) * 10 + 'm';
export const compass = deg => ['北', '北東', '東', '南東', '南', '南西', '西', '北西'][Math.round(deg / 45) % 8];

// ---- 取り込みと個人設定 ----
// ---- 公式の会場マップから測った区画（data/booths.json） ----
// 番号かホールが空いている出演を、社名で区画と結びつける。データのファイルは書き換えない
const ZONES = [[9, '北'], [7, '東'], [4, '中'], [1, '西']];
export const boothIds = no => String(no ?? '').split(/[・,、/\s]+/).filter(Boolean);
export function onMap(it, { booths, alias }) {
  const id = alias[it.boothName], no = id && (!it.boothNumber || it.boothNumber !== id) ? id : it.boothNumber, b = no && booths.find(x => x.id === boothIds(no)[0]);
  if (!b) return it;
  const hall = /\d/.test(it.hall || '') ? it.hall : `${ZONES.find(z => +b.hall >= z[0])[1]}ホール${b.hall}`;
  return no === it.boothNumber && hall === it.hall ? it : { ...it, boothNumber: no, hall };
}
// 出演の登録があるブースだけを、本体にも送れる形で返す。「710・711」のような続きの区画は1つにまとめる
export function usedBooths(items, { booths }) {
  const out = new Map();
  for (const no of new Set(items.map(i => i.boothNumber).filter(Boolean))) {
    const l = boothIds(no).map(id => booths.find(b => b.id === id)).filter(Boolean); if (!l.length) continue;
    out.set(no, { id: String(no), kind: 'booth', hall: l[0].hall, x0: Math.min(...l.map(b => b.x0)), y0: Math.min(...l.map(b => b.y0)), x1: Math.max(...l.map(b => b.x1)), y1: Math.max(...l.map(b => b.y1)) });
  }
  return [...out.values()];
}

const FIELDS = ['personName', 'boothName', 'boothNumber', 'hall', 'eventDate', 'startTime', 'endTime', 'eventTitle', 'status', 'sourceUrl', 'note', 'lat', 'lng'];
const same = (a, b) => (a.personName || '') === (b.personName || '') && (a.boothName || '') === (b.boothName || '');

export function checkData(json) {
  if (!json || !Array.isArray(json.appearances)) throw new Error('出演データ（appearances）が入っていないファイルです');
  return json;
}
// newer を older に重ねる。null は前の値を残し、お気に入りは下げない（docs/design.md のマージ規則）
export function mergeData(older, newer) {
  const out = older.appearances.map(a => ({ ...a }));
  const used = new Set();
  let nextId = Math.max(0, ...out.map(a => a.id | 0), ...newer.appearances.map(a => a.id | 0)) + 1;
  let added = 0, updated = 0;
  for (const n of newer.appearances) {
    const cand = out.filter(o => !used.has(o) && same(o, n));
    const hit = cand.find(o => o.eventDate === n.eventDate && o.startTime === n.startTime)
      || cand.find(o => o.id === n.id)
      || cand.find(o => !o.eventDate || !n.eventDate || (o.eventDate === n.eventDate && (!o.startTime || !n.startTime)));
    if (hit) {
      const before = JSON.stringify(hit);
      for (const f of FIELDS) if (n[f] !== null && n[f] !== undefined) hit[f] = n[f];
      hit.favoriteLevel = Math.max(hit.favoriteLevel | 0, n.favoriteLevel | 0);
      if (n.seen) hit.seen = true;
      used.add(hit);
      if (JSON.stringify(hit) !== before) updated++;
    } else {
      const c = { ...n, favoriteLevel: n.favoriteLevel | 0 };
      if (!Number.isInteger(c.id) || out.some(o => o.id === c.id)) c.id = nextId++;
      out.push(c);
      used.add(c);
      added++;
    }
  }
  return { data: { ...older, ...newer, appearances: out }, added, updated };
}
// my: { [番号]: {name, booth, when?, fav?, seen?, edit?} } を重ねた一覧を返す。
// データの番号は振り直されることがあるので、番号だけでは決めず、名前とブース名が同じ人に付ける。
// 同じ人が何回も出るときは、日時も同じものを先に選ぶ。
export const whenOf = it => `${it.eventDate || ''} ${it.startTime || ''}`;
export function applyMine(data, my) {
  const src = data.appearances, owner = new Map(), left = new Map(Object.entries(my));
  const rules = [(a, m, id) => String(a.id) === id && (m.when === undefined || m.when === whenOf(a)), (a, m) => m.when === whenOf(a), (a, m, id) => String(a.id) === id, () => true];
  for (const rule of rules) for (const [id, m] of left) {
    const a = src.find(a => !owner.has(a) && same(a, { personName: m.name, boothName: m.booth }) && rule(a, m, id));
    if (a) { owner.set(a, id); left.delete(id); }
  }
  return src.map(a => {
    const it = { ...a, favoriteLevel: Math.min(3, Math.max(0, a.favoriteLevel | 0)), seen: !!a.seen, mine: false }, id = owner.get(a);
    if (id === undefined) return it;
    const m = my[id];
    if (m.edit) { Object.assign(it, m.edit); it.mine = true; }
    if (m.fav !== undefined) it.favoriteLevel = m.fav;
    if (m.seen !== undefined) it.seen = m.seen;
    if (m.hide) it.hide = true;   // このスマホで消した人
    it.key = id;
    return it;
  });
}
// この人の設定をしまう場所。番号の所に別の人の設定が残っていたら、そこは使わない
export const keyOf = (it, my) => it.key || (my[it.id] ? `${it.id}:${it.personName || ''}|${it.boothName}|${whenOf(it)}` : String(it.id));

// ---- StopWatchへ送る中身（docs/ble-protocol.md） ----
export function watchItems(items, { favOnly = false, day = '' } = {}) {
  return items
    .filter(a => (!favOnly || a.favoriteLevel > 0) && (!day || !a.eventDate || a.eventDate === day))
    .map(a => ({
      id: a.id, personName: a.personName ?? null, boothName: a.boothName, boothNumber: a.boothNumber ?? null,
      hall: a.hall ?? null, eventDate: a.eventDate ?? null, startTime: a.startTime ?? null, endTime: a.endTime ?? null,
      favoriteLevel: a.favoriteLevel, seen: a.seen, status: a.status,
    }));
}

// ---- 回る順（作戦） ----
// 時刻が決まっている人は時刻順。重なりと、歩く時間が足りない組に注意を付ける。
// 時刻未発表の人は、いる場所から近い順にたどる。時刻は推測しない。
export const WALK_M_PER_MIN = 40;   // 混んだ会場でゆっくり歩く仮の速さ
export function planDay(items, venue, here, day, now) {
  const todo = items.filter(i => i.favoriteLevel > 0 && !i.seen && shapeOf(i, now) !== 'ended' && (!i.eventDate || i.eventDate === day));
  const timed = todo.filter(i => i.eventDate && epochJst(i.eventDate, i.startTime) >= 0).sort(byTurn(now)).map(it => {
    const s = epochJst(it.eventDate, it.startTime), e = epochJst(it.eventDate, it.endTime);
    return { it, s, e: e > s ? e : s + 1800, guess: !(e > s), warn: '' };
  });
  timed.forEach((b, k) => {
    const a = timed[k - 1]; if (!a) return;
    if (b.s < a.e) { b.warn = `${nameOf(a.it)}と時間が重なります${a.guess ? '（終了未発表のため30分と仮定）' : ''}`; return; }
    const pa = placeOf(a.it, venue), pb = placeOf(b.it, venue); if (!pa || !pb) return;
    const need = Math.ceil(bearing(pa, pb).dist / WALK_M_PER_MIN), gap = Math.floor((b.s - a.e) / 60);
    if (need > gap) b.warn = `前の人から歩いて約${need}分。間は${gap}分です`;
  });
  const rest = todo.filter(i => epochJst(i.eventDate, i.startTime) < 0), route = [];
  let from = here, left = rest.filter(i => placeOf(i, venue));
  while (left.length) {
    left.sort((a, b) => (from ? bearing(from, placeOf(a, venue)).dist - bearing(from, placeOf(b, venue)).dist : 0) || b.favoriteLevel - a.favoriteLevel || nameOf(a).localeCompare(nameOf(b), 'ja'));
    const n = left.shift(); route.push(n); from = placeOf(n, venue);
  }
  return { timed, route, lost: rest.filter(i => !placeOf(i, venue)) };
}
