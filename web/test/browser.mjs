// ブラウザで通しの確認。BLEの代わりに、PCで動かしたStopWatchの受信プログラム（./watch）へつなぐ。
// 使い方: node browser.mjs [スクショの保存先]   （playwright が必要）
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const out = process.argv[2], root = new URL('../../', import.meta.url).pathname;
const gray = await readFile(new URL('../icon-192.png', import.meta.url)), types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
const srv = createServer(async (q, r) => { let f = decodeURI(q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; try { const b = await readFile(root + f); r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'text/plain' }).end(b); } catch { r.writeHead(404).end(); } });
await new Promise(r => srv.listen(0, r));
const N = JSON.parse(await readFile(root + 'data/appearances.json')).appearances.length;
const url = `http://localhost:${srv.address().port}/web/`;

const w = spawn(new URL('./watch', import.meta.url).pathname, [root + 'data/venue.json']);
const rl = createInterface({ input: w.stdout })[Symbol.asyncIterator]();
let chain = Promise.resolve();
const cmd = s => chain = chain.then(async () => { w.stdin.write(s + '\n'); const o = []; for (;;) { const l = (await rl.next()).value; if (l === '.') return o; o.push(l); } });

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], executablePath: process.env.CHROME });
const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
await ctx.exposeFunction('watchCmd', cmd);
await ctx.addInitScript(() => {
  const st = new EventTarget(), dv = new EventTarget(); let on = false;
  const view = s => new DataView(new TextEncoder().encode(s).buffer);
  const fire = l => { for (const x of l) if (x[0] === 'N' && on) { st.value = view(x.slice(2)); st.dispatchEvent(new Event('characteristicvaluechanged')); } };
  st.startNotifications = async () => {}; st.readValue = async () => view((await watchCmd('R'))[0].slice(2));
  const rx = { writeValueWithResponse: async p => { if (!on) throw new Error('切断'); fire(await watchCmd('W ' + [...p].map(x => x.toString(16).padStart(2, '0')).join(''))); if (p[0] === 3) setTimeout(async () => fire(await watchCmd('L')), 60); } };
  const gatt = { connect: async () => { if (window.far) throw new Error('届かない'); on = true; await watchCmd('C'); return { getPrimaryService: async () => ({ getCharacteristic: async u => u.includes('0002') ? rx : st }) }; }, disconnect: () => { if (on) { on = false; watchCmd('D'); dv.dispatchEvent(new Event('gattserverdisconnected')); } } };
  Object.assign(dv, { id: 'w1', name: 'AS-Radar-TEST', gatt }); window.dropWatch = () => gatt.disconnect(); window.press = async s => fire(await watchCmd(s));
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => dv } });
});
// 実際の地図の代わりに、手で作った建物と道路のタイル1枚を返す（fixture/tile-14.pbf。本物の地図のデータではない）
const tile = await readFile(new URL('./fixture/tile-14.pbf', import.meta.url)), cors = { 'access-control-allow-origin': '*' };
await ctx.route(/tiles\.openfreemap\.org|cyberjapandata/, r => { const u = r.request().url(); return r.fulfill(u.endsWith('/planet') ? { headers: cors, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/v1/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) } : u.endsWith('.jpg') ? { headers: cors, contentType: 'image/png', body: gray } : { headers: cors, body: u.includes('/14/14565/6453') ? tile : '' }); });
const page = await ctx.newPage(), errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
const shot = async (n, full) => { await page.waitForTimeout(250); const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${n} 横にはみ出し ${over}`); if (out) await page.screenshot({ path: `${out}/${n}.png`, fullPage: !!full }); };
const tab = async t => { const v = ['real', 'venue', 'radar'].includes(t); await page.click(`nav [data-t=${v ? 'map' : t}]`); if (v) await page.click(`[aria-label="マップの種類"] [data-v=${t}]`); if (t === 'watch') await page.evaluate(() => document.querySelectorAll('.fold').forEach(d => { d.open = true; })); };
const rows = '[data-row]', find = s => page.fill('[aria-label="名前・ブース検索"]', s);
const synced = () => page.waitForFunction(() => document.querySelector('#pillText').textContent === '反映済み', null, { timeout: 15000 });
const seenOnWatch = async re => { const l = await cmd('S 1800000000'); return l.filter(x => re.test(x)); };
const nav = t => page.click(`nav [data-t=${t}]`), favs0 = () => page.evaluate(() => Object.values(JSON.parse(localStorage['autosalon-radar.v1']).my).filter(m => m.fav).length);
let n = 0; const ok = s => console.log(`ok ${++n} ${s}`);

await page.goto(url); await page.waitForSelector(rows); assert.equal(await page.locator(rows).count(), N);
await shot('01_list'); await tab('plan'); await shot('01_plan_empty'); ok('元版のリストに全員が出る');
await tab('real'); await page.waitForSelector('.m3'); await page.waitForTimeout(2500); await shot('01_real', true); ok('3D地図が出る');
await page.click('.m3 >> text="5"'); assert.match(await page.textContent('#homeTitle'), /ホール5/); await page.click('#rail [data-h="5"]'); await page.click('#m3tilt'); await page.click('#m3ground'); await page.click('#m3all'); await page.waitForTimeout(1500); await shot('01_real_photo'); await page.click('#m3ground'); await page.click('#m3ground'); await page.click('#m3tilt'); ok('3D地図の札でホールを選べる・真上と写真に切り替わる');
await page.click('#where'); await shot('02_where'); await page.click('#sheet [data-h="4"]'); await tab('venue'); await page.waitForSelector('#plan button'); await page.waitForTimeout(1500); await shot('03_venue', true);
await page.click('[data-g=photo]'); await page.click('text=ホール1〜8'); await page.waitForTimeout(1200); await shot('03_venue_photo'); await page.click('[data-g=map]');
{ const b = await page.locator('#plan').boundingBox(); await page.touchscreen.tap(b.x + b.width * .5 + 4, b.y + b.height * .58 ); await page.waitForTimeout(1500); await page.locator('#plan button').first().evaluate(e => e.click()); await page.waitForSelector('text=詳しく'); await shot('03_venue_hall'); await page.click('text=全体'); }
await page.click('[aria-label="ダミー時間テストモード"]'); await shot('03_venue_dummy', true); await page.click('[aria-label="ダミー時間テストモード"]'); await tab('radar'); await page.click('#ranges [data-i="4"]'); await page.waitForTimeout(3600); await shot('03_radar'); ok('会場図・レーダー・現在地選び');
await tab('watch'); await page.click('#connect'); await synced(); await shot('04_watch', true);
assert.equal((await seenOnWatch(/^I/)).length, N); ok('つなぐだけで全員が本体に入る');
await tab('list');
await find('808'); const c = await page.locator(rows).count(); assert.equal(c, JSON.parse(await readFile(root + 'data/appearances.json')).appearances.filter(a => [a.personName, a.boothName, a.hall, a.boothNumber, a.eventTitle, a.note].join('').includes('808')).length); await find('');
await page.click('[aria-label="お気に入り選択モードを開く"]'); await shot('06_pick'); for (const l of ['本命', '好き', '気になる', '本命']) { await page.click(`[role=dialog] button:has-text("${l}") >> nth=0`); await page.waitForTimeout(450); } await page.keyboard.press('Escape'); await page.locator('[aria-label*="選択モードを閉じる"], [role=dialog] [aria-label*="閉じる"]').first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(900); await synced();
assert.equal((await favs0()), 4); ok('推しを選ぶ・検索（お気に入りが保存され、本体にも届く）');
await tab('plan'); await shot('06_plan', true); await tab('schedule'); await shot('06_schedule', true); ok('作戦とスケジュールが出る');
// 時間・場所を直すと本体にも届く
await tab('list'); await page.click(`${rows} > button >> nth=0`); await shot('07_detail'); await page.click(`${rows} [aria-label$="を編集"] >> nth=0`);
await page.selectOption('[aria-label="出演日"]', '2027-01-15'); await page.fill('[aria-label="登場・開始時刻"]', '11:30'); await page.fill('[aria-label="ホール"]', 'ホール5'); await page.fill('[aria-label="ブース番号"]', '599'); await shot('08_edit'); await page.click('button:has-text("更新する")');
await page.waitForTimeout(900); await synced(); assert.ok((await seenOnWatch(/\|中5\|5\|1\|/)).length > 0); ok('時間・場所を直すと本体に届く');
// ブースの場所を付ける
await find('599'); if (!await page.locator('button:has-text("場所を付ける")').count()) await page.click(`${rows} > button >> nth=0`); await page.click('button:has-text("場所を付ける")'); await page.waitForTimeout(400); await shot('09_place');
const before = await seenOnWatch(/^I/); await page.locator('#map [data-hall="5"] > rect').click({ position: { x: 30, y: 120 } }); await page.waitForTimeout(900); await synced(); assert.notDeepEqual(await seenOnWatch(/^I/), before); ok('ブースの場所を付けると本体の位置が変わる');
await nav('list'); await find(''); await tab('real'); await page.click('#rail [data-h="1"]'); assert.match(await page.textContent('#homeTitle'), /ホール1/); await page.waitForTimeout(700); await shot('10_hall', true); await page.click('#hereBtn'); await page.waitForTimeout(900); await synced(); assert.equal(JSON.parse((await cmd('R'))[0].slice(2)).area, '1'); await page.click('#rail [data-h="1"]'); ok('地図から現在地を変えると本体も変わる');
await tab('list'); await find('AUTOWAY'); await page.click(`${rows} > button >> nth=0`); await page.click('button:has-text("3Dで見る")'); await page.waitForTimeout(1800); assert.match(await page.textContent('#homeTitle'), /ホール11/); await shot('10c_find'); await page.evaluate(() => [...document.querySelectorAll('.m3pin')].find(e => /AUTOWAY/.test(e.getAttribute('aria-label'))).click()); assert.match(await page.textContent('[aria-label$="詳細ポップアップ"]'), /AUTOWAY/); await page.click('button:has-text("詳しく")'); await shot('10d_sheet'); await page.click('[aria-label="詳しい詳細を閉じる"]'); await page.click('[aria-label="ポップアップを閉じる"]'); ok('3Dの上のビーコンから、その人の詳細が開く');
// 追加と削除
await tab('list'); await find(''); await page.click('button:has-text("追加")'); await page.fill('[aria-label="名前"]', 'テスト花子'); await page.fill('[aria-label="ブース名・場所名"]', 'テスト店'); await page.click('button:has-text("追加する")'); await page.waitForTimeout(900); await synced(); assert.equal((await seenOnWatch(/^I/)).length, N + 1); await find('テスト花子');
const del = async () => { if (!await page.locator('[aria-label$="を削除"]').count()) await page.click(`${rows} > button >> nth=0`); await page.click('[aria-label$="を削除"]'); await page.click('[role=alertdialog] button:has-text("削除")'); await page.waitForTimeout(900); await synced(); };
await del(); assert.equal((await seenOnWatch(/^I/)).length, N); await find('AUTOWAY'); await del(); assert.equal((await seenOnWatch(/^I/)).length, N - 1); await tab('watch'); await page.click('#unhide'); await page.waitForTimeout(900); await synced(); assert.equal((await seenOnWatch(/^I/)).length, N); ok('追加・削除・消した人を戻す、が本体にも届く');
// 切れている間の変更が、つなぎ直しで届く
await tab('list'); await find(''); await page.evaluate(() => { window.far = true; dropWatch(); }); await page.click(`${rows} > button >> nth=0`); await page.click('[aria-label$="を見たことにする"]'); await page.waitForTimeout(500);
assert.equal(await page.textContent('#pillText'), 'つなぎ直し中'); await page.evaluate(() => { window.far = false; }); await synced(); ok('切れても自動でつなぎ直して、間の変更を送る');
// 本体の「ここに着いた」がスマホの現在地になる。送り返さない・古い通知では戻さない
const whereIs = () => page.textContent('#whereName'), press = (t, id) => page.evaluate(s => window.press(s), `H ${t} ${id}`), sec = () => Math.floor(Date.now() / 1000), src = async () => JSON.parse((await cmd('R'))[0].slice(2));
await page.waitForTimeout(1100); await press(sec(), '6'); await page.waitForTimeout(1200); assert.equal(await whereIs(), 'ホール6'); await synced(); assert.equal((await src()).locSrc, 'watch'); ok('本体で現在地を変えるとスマホも変わり、送り返さない');
await page.waitForTimeout(1100); await page.click('#where'); await page.click('#sheet [data-h="2"]'); await press(sec() - 30, '7'); await page.waitForTimeout(1200); assert.equal(await whereIs(), 'ホール2'); await press(sec() + 9999, '7'); await page.waitForTimeout(300); assert.equal(await whereIs(), 'ホール2'); ok('古い通知や時計の合っていない通知では、スマホの現在地が戻らない');
await page.waitForTimeout(1100); await page.evaluate(() => { window.far = true; dropWatch(); }); await press(sec(), '1'); await page.evaluate(() => { window.far = false; }); await synced(); assert.equal(await whereIs(), 'ホール1'); assert.equal((await src()).area, '1'); ok('切れている間に本体で変えた現在地も、つなぎ直すと合う');
// 送っている最中に本体で押しても、送信は失敗にならない
await page.waitForTimeout(1100); await tab('watch'); await page.click('#resend'); await press(sec(), '3'); await synced(); await page.waitForTimeout(300); assert.equal(await whereIs(), 'ホール3'); await press(sec() + 2, '1'); await page.waitForTimeout(300); await synced(); ok('送信と重なっても取り違えない');
// 待機画面
const jpg = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1000; const g = c.getContext('2d'), s = g.createLinearGradient(0, 0, 0, 1000); s.addColorStop(0, '#1b2a5a'); s.addColorStop(.6, '#ff8a4a'); s.addColorStop(1, '#ffd38a'); g.fillStyle = s; g.fillRect(0, 0, 1600, 1000); g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(800, 560, 130, 0, 7); g.fill(); g.fillStyle = '#1a1626'; g.beginPath(); g.moveTo(0, 1000); g.lineTo(0, 760); g.lineTo(500, 560); g.lineTo(900, 780); g.lineTo(1300, 600); g.lineTo(1600, 740); g.lineTo(1600, 1000); g.fill(); return c.toDataURL('image/png').split(',')[1]; });
await tab('watch'); await page.setInputFiles('#photo', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(jpg, 'base64') });
await page.locator('.crop').scrollIntoViewIfNeeded(); await page.fill('#zoom', '1.4'); await page.click('#sendPhoto'); await page.waitForFunction(() => /待機画面に入れました/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
await page.evaluate(() => document.querySelector('.crop').scrollIntoView({ block: 'center' })); await shot('11_photo'); assert.equal(JSON.parse((await cmd('R'))[0].slice(2)).standby, true); ok('画像を切り抜いて送れる');
await page.click('#clearPhoto'); await page.waitForTimeout(600); assert.equal(JSON.parse((await cmd('R'))[0].slice(2)).standby, false); ok('画像を消せる');
await page.click('#presets [data-i="1"]'); await page.click('#sendTheme'); await page.waitForTimeout(500); await tab('radar'); await page.click('#ranges [data-i="4"]'); await page.waitForTimeout(3000); await shot('12_amber');
for (const l of ['B', 'C', 'D', 'A']) { await page.click(`[aria-label^="カラー${l}"]`); await tab('real'); await page.waitForTimeout(1500); await shot('13_' + l); await tab('watch'); await shot('13_watch_' + l); }
// 会場の外でGPSを試す。実在の場所は使わず、地図の読み込みは止めて灰色の絵を返す
await ctx.route('https://tile.openstreetmap.org/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="#e8e4da" stroke="#b9b2a0" stroke-width="6" d="M0 0h256v256H0z"/></svg>' }));
const at0 = { latitude: 35.5, longitude: 139.5 }, go = (x, y, accuracy = 8) => ctx.setGeolocation({ latitude: at0.latitude - y / 111320, longitude: at0.longitude + x / (111320 * Math.cos(35.5 * Math.PI / 180)), accuracy });
const area = async () => JSON.parse((await cmd('R'))[0].slice(2)).area, until = async (f, v, m) => { for (let i = 0; i < 40; i++) { if (await f() === v) return; await page.waitForTimeout(250); } assert.equal(await f(), v, m); };
const real0 = await page.evaluate(() => { const s = JSON.parse(localStorage['autosalon-radar.v1']); return JSON.stringify([s.my, s.loc, s.booths, s.added]); });
await tab('watch'); await shot('15_trial_off', true); await page.click('#trialStart'); await page.waitForTimeout(400); assert.match(await page.textContent('#gpsText'), /許可されていません/); await page.click('button:visible:has-text("終わる")'); await tab('watch'); ok('位置情報を許可しないと、理由が出て元に戻せる');
await ctx.grantPermissions(['geolocation']); await go(0, 0, 60); const t0 = Date.now(); await page.click('#trialStart'); await until(area, '25', '始めた場所'); assert.ok(Date.now() - t0 > 7000); await synced(); assert.equal((await seenOnWatch(/^I/)).length, 6); ok('粗い位置が1回だけでも、少し待って仮の地図が始まり本体に入る');
await go(-70, 0); await page.waitForTimeout(4200); await go(-90, 25); await until(area, '24', '西へ歩く'); await go(-60, 80); await page.waitForTimeout(4200); await go(-60, 100); await until(area, '27', '南へ歩く'); await synced(); assert.match(await page.textContent('#whereName'), /仮エリア27/); await shot('16_trial', true); ok('歩くと本体の現在地も変わる');
await page.selectOption('#tiles', '1'); await page.waitForTimeout(500); assert.ok(await page.locator('#map image').count() > 0); await shot('17_trial_tiles', true); await tab('radar'); await page.click('#ranges [data-i="3"]'); await page.waitForTimeout(500); await shot('18_trial_radar', true);
await page.reload(); await page.waitForSelector('#trialBar', { state: 'visible' }); await tab('watch'); await page.click('#connect'); await synced(); ok('お試し中に開き直しても続きから動く');
await page.click('button:visible:has-text("終わる")'); await page.waitForTimeout(900); await synced(); assert.equal((await seenOnWatch(/^I/)).length, N); assert.equal(await area(), '1');
assert.equal(await page.evaluate(() => { const s = JSON.parse(localStorage['autosalon-radar.v1']); return JSON.stringify([s.my, s.loc, s.booths, s.added]); }), real0); await tab('list'); ok('終わると本物の全員・現在地・お気に入りに戻る');
// 読み直しても残る・オフライン
const favs = () => page.evaluate(() => JSON.parse(localStorage['autosalon-radar.v1']).my); const f0 = await favs();
const offOk = () => page.waitForFunction(() => /できています/.test(document.querySelector('#offNote').textContent), null, { timeout: 15000 });
await offOk(); await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); }); await page.reload(); await offOk(); ok('保存分を消されても、開き直すと取り直す');
await tab('list'); await page.reload(); await page.waitForSelector(rows); await ctx.setOffline(true); srv.closeAllConnections(); srv.close();
await page.reload(); await page.waitForSelector(rows); assert.equal(await page.locator(rows).count(), N); assert.deepEqual(await favs(), f0); ok('電波なしで開き直しても全員とお気に入りが残る');
await page.evaluate(() => caches.delete('autosalon-map-1')); await ctx.unroute(/tiles\.openfreemap\.org|cyberjapandata/); await tab('real'); await page.waitForSelector('.m3'); await page.waitForTimeout(2500); assert.match(await page.textContent('#toast'), /入れてある地図/); assert.equal(await page.locator('.m3').count(), 12); await shot('14_offline_real'); ok('電波なしでも3Dの会場と、スマホに入れた地図が出る');
await page.setViewportSize({ width: 340, height: 640 }); for (const t of ['real', 'radar', 'venue', 'list', 'plan', 'schedule', 'watch']) { await tab(t); await shot('14_small_' + t); } ok('幅340でもはみ出さない');
const real = errs.filter(e => !/ERR_|Failed to (load|fetch)/.test(e)); assert.deepEqual(real, []); ok('画面のエラーなし');
await b.close(); w.stdin.end(); process.exit(0);
