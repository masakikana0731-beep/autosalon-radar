// スマホツールの部品と、StopWatchの受信プログラム（PCで動かしたもの）を突き合わせる。先に make すること。
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import { packets, KIND_STANDBY } from '../ble.js';
import * as T from '../trial.js';

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const data = json('../../data/appearances.json'), venue = json('../../data/venue.json');
const p = spawn(new URL('./watch', import.meta.url).pathname, [new URL('../../data/venue.json', import.meta.url).pathname]);
const rl = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
async function cmd(s) { p.stdin.write(s + '\n'); const out = []; for (;;) { const l = (await rl.next()).value; if (l === '.') return out; out.push(l); } }
const hex = b => Buffer.from(b).toString('hex');
const push = async (bytes, kind) => { const o = []; for (const k of packets(bytes, kind)) o.push(...await cmd('W ' + hex(k))); return o; };
const enc = o => new TextEncoder().encode(JSON.stringify(o));
const last = o => JSON.parse(o.at(-1).slice(2));
let n = 0; const ok = s => console.log(`ok ${++n} ${s}`);

await cmd('C');
assert.deepEqual(JSON.parse((await cmd('R'))[0].slice(2)).caps, ['theme', 'standby', 'watchLocation']); ok('接続直後に機能一覧が読める');

// 本番データに、時刻あり・日またぎ前後・ブース位置ありの例を足して送る
const extra = [['ホール5', '15:00', '15:45'], ['西ホール', '10:05', null], ['中ホール', '23:50', null], [null, null, null]].map(([hall, startTime, endTime], i) => ({ id: 500 + i, personName: 'テスト' + i, boothName: 'テスト', boothNumber: i ? null : '514', hall, eventDate: '2027-01-15', startTime, endTime, favoriteLevel: i % 4, status: 'unconfirmed' }));
const items = M.applyMine({ appearances: [...data.appearances, ...extra] }, {});
const v2 = { ...venue, booths: [{ id: '514', kind: 'booth', hall: '5', x0: 250, y0: 20, x1: 260, y1: 30 }] };
await push(enc({ clock: 1800000000, venue: v2, appearances: M.watchItems(items), location: { booth: '514' } }));
const r = last(await cmd('L'));
assert.equal(r.items, items.length); assert.equal(r.area, '514'); ok(`${items.length}件・会場・現在地が反映される`);

// 判定が本体と1件ずつ同じか
const SH = ['live', 'soon30', 'soon60', 'later', 'unknown', 'ended']; let c = 0;
for (const t of ['2027-01-14 12:00', '2027-01-15 09:20', '2027-01-15 10:04', '2027-01-15 14:15', '2027-01-15 14:31', '2027-01-15 15:00', '2027-01-15 15:31', '2027-01-15 15:45', '2027-01-16 00:01', '2027-01-16 13:00', '2027-01-18 00:00']) {
  const now = M.epochJst(...t.split(' '));
  for (const l of await cmd('S ' + now)) {
    const [id, sh, rem, hall, hid, has, x, y] = l.slice(2).split('|'), it = items.find(i => i.id === +id), pos = M.placeOf(it, v2);
    assert.deepEqual([M.shapeOf(it, now), M.remainText(it, now), M.shortHall(it), M.hallId(it.hall), !!pos], [SH[sh], rem, hall, hid, has === '1'], `${t} ${it.personName}`);
    if (pos) assert.ok(Math.abs(pos.x - x) <= 1 && Math.abs(pos.y - y) <= 1);
    c++;
  }
}
ok(`出番の形・残り時間・ホール・位置が本体と一致（${c}通り）`);

const img = new Uint8Array(70000).map((_, i) => i * 7); img.set([0xFF, 0xD8, 0xFF]);
await push(img, KIND_STANDBY); const s = last(await cmd('L'));
assert.equal(s.st, 'ok'); assert.equal(s.standby, true); ok('画像70KBが届く');

await push(enc({ clock: 1 })); assert.match((await push(enc({ clock: 2 }))).at(-1), /処理中/); await cmd('L'); ok('返事を待たずに続けて送ると本体が断る（だから待つ）');
const bad = [...packets(enc({ clock: 1 }))]; bad[1][7] ^= 1; let o = []; for (const k of bad) o.push(...await cmd('W ' + hex(k)));
assert.match(o.at(-1), /CRC/); assert.equal((await cmd('L')).length, 0); ok('壊れたデータは反映されない');

// 取り込みの規則
const old = { appearances: [{ id: 1, personName: 'A', boothName: 'X', eventDate: null, startTime: null, favoriteLevel: 2, hall: '西ホール1' }] };
const m = M.mergeData(old, { appearances: [{ id: 9, personName: 'A', boothName: 'X', eventDate: '2027-01-15', startTime: '11:00', favoriteLevel: 0, hall: null }, { id: 1, personName: 'B', boothName: 'Y', favoriteLevel: 1 }] }).data.appearances;
assert.equal(m.length, 2); assert.equal(m[0].startTime, '11:00'); assert.equal(m[0].favoriteLevel, 2); assert.equal(m[0].hall, '西ホール1'); assert.notEqual(m[1].id, 1); ok('取り込み: nullで消えない・お気に入りは下がらない・番号が重ならない');
const mv = M.applyMine({ appearances: [{ id: 7, personName: 'A', boothName: 'X' }, { id: 1, personName: 'C', boothName: 'Z' }] }, { 1: { name: 'A', booth: 'X', fav: 3 } });
assert.deepEqual(mv.map(i => i.favoriteLevel), [3, 0]); ok('データの番号が振り直されても、お気に入りが別の人に移らない');
// 全員に別々の設定を付け、番号を逆順に振り直しても、同じ人・同じ回に残るか
const my = {}; data.appearances.forEach((a, i) => { my[M.keyOf(a, my)] = { name: a.personName, booth: a.boothName, when: M.whenOf(a), fav: i % 4, seen: i % 3 === 0 }; });
const count = data.appearances.length, moved = M.applyMine({ appearances: data.appearances.map((a, i) => ({ ...a, id: count - i })).reverse() }, my).reverse();
moved.forEach((a, i) => assert.deepEqual([a.personName, a.favoriteLevel, a.seen], [data.appearances[i].personName, i % 4, i % 3 === 0])); ok(`番号が全部振り直されても、${count}件の設定が同じ人に残る`);
const nw = M.applyMine({ appearances: [{ id: 1, personName: 'B', boothName: 'Y' }] }, { 1: { name: 'A', booth: 'X', fav: 3 } })[0]; assert.notEqual(M.keyOf(nw, { 1: {} }), '1'); ok('新しい人の設定で、前の人の設定を上書きしない');
const self = M.mergeData(data, data); assert.deepEqual([self.added, self.updated], [0, 0]); ok('同じデータを取り込んでも増えない');
const pl = M.planDay([['A', 'ホール1', '11:00', '11:30'], ['B', 'ホール8', '11:35', null], ['C', 'ホール8', '11:50', null], ['D', 'ホール3', null, null], ['E', 'ホール5', null, null], ['F', null, null, null]].map(([personName, hall, startTime, endTime]) => ({ personName, boothName: '', hall, startTime, endTime, eventDate: '2027-01-15', favoriteLevel: 1 })), venue, { x: 270, y: 56 }, '2027-01-15', M.epochJst('2027-01-15', '10:00'));
assert.match(pl.timed[1].warn, /歩いて/); assert.match(pl.timed[2].warn, /重なります/); assert.deepEqual(pl.route.map(i => i.personName), ['E', 'D']); assert.equal(pl.lost.length, 1); ok('回る順: かぶり・歩く時間の注意と、近い順');
// 会場の外で試すモード。同じ緯度経度を、スマホと本体が同じエリアと判定するか
const geo = { lat0: 35.5, lng0: 139.5 }, tv = T.trialVenue(geo), tp = M.applyMine({ appearances: T.trialPeople(1800000000) }, {}); c = 0;
for (const [x, y] of [[0, 0], [30, -20], [-100, 0], [110, 30], [-90, 100], [15, -95], [100, 120], [65, 0]]) {
  const q = T.toLatLng(geo, x, y), back = T.toXY(geo, q.lat, q.lng); assert.ok(Math.hypot(back.x - x, back.y - y) < .01);
  await push(enc({ clock: 1800000000, venue: tv, appearances: M.watchItems(tp), location: { ...q, acc: 8 } })); const r = last(await cmd('L'));
  assert.equal(r.items, 6); assert.equal(r.area || '', T.rectAt(tv, x, y)?.id || '', `${x},${y}`); c++;
}
assert.ok(tp.every(i => M.placeOf(i, tv))); assert.ok(T.tiles(geo, -160, -160, 160, 160).length <= 36); ok(`GPSの位置が本体と同じエリアになる（${c}か所）`);
// 会場の範囲・下地の地図・3Dが、同じ場所と向きを指しているか。ホール1〜8は実際の建物の中に収まるか
const V = await import('../venue3d.js'), read = f => JSON.parse(readFileSync(new URL('../../data/' + f, import.meta.url))), ven = read('venue.json'), bm = read('basemap.json');
assert.deepEqual([bm.northDeg, bm.geo], [ven.northDeg, ven.geo]); assert.equal(V.SITE.up, ven.northDeg); const org = V.toAF([ven.geo.lng0, ven.geo.lat0]); assert.ok(Math.hypot(org[0] + 258, org[1] - 56.25) < 1, String(org));
const size = p => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[i + 1] * p[j]; } return Math.abs(s / 2); };
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
const big = bm.layers.building.filter(p => size(p) > 9000);
for (const a of ven.areas.filter(a => a.kind === 'hall' && a.id !== 'EV')) for (const [x, y] of [[a.x0 + 3, a.y0 + 3], [a.x1 - 3, a.y0 + 3], [a.x0 + 3, a.y1 - 3], [a.x1 - 3, a.y1 - 3]]) assert.ok(big.some(p => inside(p, x, y)), `ホール${a.id} (${x},${y})`);
assert.ok(V.baseToGeo(bm).features.every(f => f.geometry.coordinates.flat(3).every(Number.isFinite))); ok('ホール1〜11が、実際の地図の建物の中に収まる');
// 公式の会場マップから測ったブース: 重ならず、番号のホールのあたりにあり、出演者と結びつくか
const off = read('booths.json'), zone = Object.fromEntries(ven.areas.map(a => [a.id, a])), over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > .6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > .6;
assert.equal(new Set(off.booths.map(b => b.id)).size, off.booths.length);
for (const [i, b] of off.booths.entries()) {
  const h = zone[b.hall], [x, y] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  assert.ok(x > h.x0 - 3 && x < h.x1 + 3 && y > h.y0 - 3 && y < h.y1 + 3, `${b.id} ${b.name}`); assert.ok(off.booths.slice(0, i).every(o => !over(o, b)), `重なり ${b.id}`);
}
const placed = M.applyMine(data, {}).map(i => M.onMap(i, off)), used = M.usedBooths(placed, off), v3 = { ...ven, booths: used };
for (const [name, id] of Object.entries(off.alias)) for (const i of placed.filter(i => i.boothName === name)) assert.equal(i.boothNumber, id);
assert.ok(placed.filter(i => i.boothNumber).every(i => M.placeOf(i, v3)?.booth));
await push(enc({ venue: v3, appearances: M.watchItems(placed) })); assert.equal(last(await cmd('L')).st, 'ok'); const far = (await cmd('S ' + M.epochJst('2027-01-15', '10:04'))).map(l => l.slice(2).split('|')); c = 0;
for (const [id, , , , , has, x, y] of far) { const p = M.placeOf(placed.find(i => i.id === +id), v3); assert.equal(has === '1', !!p); if (p) { assert.ok(Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1); c++; } }
ok(`公式の区画${off.booths.length}か所: 重なりなし、出演のある${used.length}ブースは本体でも同じ場所（${c}人）`);
p.stdin.end(); console.log('全部通りました');
