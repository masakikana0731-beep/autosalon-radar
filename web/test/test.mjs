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
// 3Dの会場: 実際の地図の建物に位置と向きを合わせる。形が違う建物には合わせない
const V = await import('../venue3d.js'), want = { lat: V.SITE.lat + .0002, lng: V.SITE.lng - .0001, up: 39 }, bld = (a, f, w, h) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => V.toLngLat(a + i * w / 2, f + j * h / 2, want));
const far = (a, b) => Math.hypot(...V.toAF([a.lng, a.lat]).map((v, k) => v - V.toAF([b.lng, b.lat])[k]));
for (const r of [[bld(0, 0, 516, 130)], [bld(-169, 0, 178, 130), bld(0, 0, 160, 130), bld(169, 0, 178, 130), bld(-61, 122, 90, 90)]]) { const g = V.fitHalls(r); assert.ok(g && Math.abs(g.up - 39) < .5 && far(g, want) < 3, JSON.stringify(g)); }
assert.equal(V.fitHalls([bld(0, 0, 300, 130)]), null); assert.equal(V.fitHalls([]), null);
const ven = JSON.parse(readFileSync(new URL('../../data/venue.json', import.meta.url))); for (const a of ven.areas.filter(a => a.kind === 'hall')) assert.ok(V.ring(a.id, a, ven).flat().every(Number.isFinite)); ok('3Dの会場を実際の建物に合わせ、形が違えば合わせない');
p.stdin.end(); console.log('全部通りました');
