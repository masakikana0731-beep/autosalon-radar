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
const gray = await readFile(new URL('../icon-192.png', import.meta.url)), types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webmanifest: 'application/manifest+json' };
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
const tab = async t => { const v = t === 'map' || t === 'real' || t === 'radar'; await page.click(`nav [data-t=${v ? 'home' : t}]`); if (v) await page.click(`#view [data-v=${t}]`); if (t === 'watch') await page.evaluate(() => document.querySelectorAll('.fold').forEach(d => { d.open = true; })); };
const synced = () => page.waitForFunction(() => document.querySelector('#pillText').textContent === 'StopWatch 反映済み', null, { timeout: 15000 });
const seenOnWatch = async re => { const l = await cmd('S 1800000000'); return l.filter(x => re.test(x)); };
let n = 0; const ok = s => console.log(`ok ${++n} ${s}`);

await page.goto(url); await page.waitForSelector('#next li');
await shot('01_first', true);
const site = () => page.evaluate(() => JSON.parse(localStorage['autosalon-radar.v1']).site);
for (let i = 0; i < 40 && !await site(); i++) await page.waitForTimeout(250);
const st = await site(); assert.ok(st && Math.abs(st.up - 48) < .5, JSON.stringify(st)); await shot('01_real', true); ok('3Dの会場が、実際の地図の建物の位置と向きに合う');
await page.click('.m3 >> text="5"'); assert.match(await page.textContent('#homeTitle'), /ホール5/); await page.click('#rail [data-h="5"]'); await page.click('#rail [data-h="3"]'); await page.waitForTimeout(1500); await shot('01_real_near'); await page.click('#rail [data-h="3"]'); await page.click('#m3tilt'); await page.click('#m3ground'); await page.click('#m3all'); await page.waitForTimeout(1500); await shot('01_real_photo'); await page.click('#m3ground'); await page.click('#m3ground'); ok('3D地図の札でホールを選べる・真上と写真に切り替わる');
await page.click('#where'); await shot('02_where'); await page.click('#sheet [data-h="4"]'); await tab('map'); await shot('03_map', true); await page.click('#zoomAll'); await shot('03_all'); await page.click('#zoomMe'); await tab('radar'); await page.click('#ranges [data-i="4"]'); await page.waitForTimeout(3600); await shot('03_radar');
ok('現在地を選べる');
await tab('watch'); await page.click('#connect'); await synced(); await shot('04_watch', true);
assert.equal((await seenOnWatch(/^I/)).length, N); ok('つなぐだけで全員が本体に入る');
await tab('list'); await shot('05_list');
await page.fill('#q', '808'); const c = await page.locator('#list li').count(); assert.equal(c, JSON.parse(await readFile(root + 'data/appearances.json')).appearances.filter(a => JSON.stringify([a.personName, a.boothName, a.boothNumber, a.hall, a.note]).includes('808')).length); await page.fill('#q', '');
await page.click('#pickMode'); const nm = await page.textContent('#card b'); await shot('06_pick');
const bx = await page.locator('#card').boundingBox(); await page.mouse.move(200, bx.y + 200); await page.mouse.down(); await page.mouse.move(200, bx.y + 60, { steps: 4 }); await page.mouse.up();
assert.notEqual(await page.textContent('#card b'), nm); await page.click('#pickBody [data-x]'); await page.waitForTimeout(900); await synced(); ok('お気に入り選び・検索'); await tab('map'); assert.ok(await page.locator('#planDay').isHidden()); await tab('list'); ok('回る順は出ない');
// 時間を直すと本体にも届く
await page.click('#list li >> nth=0 >> .who'); await shot('07_detail');
const name = await page.textContent('#sheet h3'); await page.click('[data-b=edit]');
await page.selectOption('#e-date', '2027-01-15'); await page.fill('#e-start', '11:30'); await page.selectOption('#e-hall', 'ホール5'); await page.fill('#e-no', '555'); await shot('08_edit'); await page.click('#form .main');
await page.waitForTimeout(900); await synced(); assert.ok((await seenOnWatch(/\|中5\|5\|1\|/)).length > 0); ok(`時間・場所を直すと本体に届く（${name}）`);
// ブースの場所を付ける
await page.click('#list li >> nth=0 >> .who'); if (await page.locator('[data-b=place]').count() === 0) { await page.click('[data-x]'); await page.fill('#q', '555'); await page.click('#list .who'); }
await page.click('[data-b=place]'); await page.waitForTimeout(200);
const before = await seenOnWatch(/^I/); await page.locator('#map [data-hall="5"] > rect').click({ position: { x: 30, y: 120 } }); await page.waitForTimeout(900); await synced(); await shot('09_map', true);
assert.notDeepEqual(await seenOnWatch(/^I/), before); ok('ブースの場所を付けると本体の位置が変わる');
await page.click('#rail [data-h="1"]'); await page.waitForTimeout(700); await shot('10_hall', true); await page.click('#rail [data-h="1"]'); await page.waitForTimeout(700); await page.click('#map [data-hall="1"] > rect'); assert.match(await page.textContent('#homeTitle'), /ホール1/); await page.click('#hereBtn'); await page.waitForTimeout(900); await synced();
assert.equal(JSON.parse((await cmd('R'))[0].slice(2)).area, '1'); ok('地図から現在地を変えると本体も変わる');
// 2本の指で拡大、さがす→地図で見る、「見た」の取り消し
const mapW = () => page.evaluate(() => +document.querySelector('#map').getAttribute('width')), w0 = await mapW();
const cdp = await ctx.newCDPSession(page), bb = await page.locator('#mapbox').boundingBox(), ty = bb.y + 200, two = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: d ? [{ x: 195 - d, y: ty, id: 1 }, { x: 195 + d, y: ty, id: 2 }] : [] });
await two('touchStart', 40); for (const d of [50, 65, 80]) await two('touchMove', d); await two('touchEnd', 0); const w1 = await mapW(); assert.ok(w1 > w0 * 1.5, `${w0} → ${w1}`); await shot('10b_zoom'); await page.click('#zoomMe'); ok('2本の指で地図を拡大できる');
await tab('list'); await page.fill('#q', 'AUTOWAY'); await page.click('#list .who >> nth=0'); await page.click('[data-b=map]'); await page.waitForTimeout(800); assert.equal(await page.textContent('#homeTitle'), await page.evaluate(() => 'ホール11' + document.querySelectorAll('#next li').length + '人')); await shot('10c_find');
await page.click('#next .tick >> nth=0'); assert.equal(await page.getAttribute('#next .tick >> nth=0', 'aria-pressed'), 'true'); await page.click('#toast button'); assert.equal(await page.getAttribute('#next .tick >> nth=0', 'aria-pressed'), 'false'); await page.waitForTimeout(900); await synced(); ok('さがした人を地図で見られる・「見た」を取り消せる');
// 切れている間の変更が、つなぎ直しで届く
await tab('list'); await page.fill('#q', ''); await page.evaluate(() => { window.far = true; dropWatch(); }); await page.click('#list .tick >> nth=0'); await page.waitForTimeout(500);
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
for (const l of ['day', 'pink']) { await tab('watch'); await page.selectOption('#look', l); await tab('list'); await shot('13_' + l); }
// 会場の外でGPSを試す。実在の場所は使わず、地図の読み込みは止めて灰色の絵を返す
await ctx.route('https://tile.openstreetmap.org/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="#e8e4da" stroke="#b9b2a0" stroke-width="6" d="M0 0h256v256H0z"/></svg>' }));
const at0 = { latitude: 35.5, longitude: 139.5 }, go = (x, y, accuracy = 8) => ctx.setGeolocation({ latitude: at0.latitude - y / 111320, longitude: at0.longitude + x / (111320 * Math.cos(35.5 * Math.PI / 180)), accuracy });
const area = async () => JSON.parse((await cmd('R'))[0].slice(2)).area, until = async (f, v, m) => { for (let i = 0; i < 40; i++) { if (await f() === v) return; await page.waitForTimeout(250); } assert.equal(await f(), v, m); };
const real0 = await page.evaluate(() => { const s = JSON.parse(localStorage['autosalon-radar.v1']); return JSON.stringify([s.my, s.loc, s.booths, s.added]); });
await tab('watch'); await shot('15_trial_off', true); await page.click('#trialStart'); await page.waitForTimeout(400); assert.match(await page.textContent('#gpsText'), /許可されていません/); await page.click('#trialEnd'); await tab('watch'); ok('位置情報を許可しないと、理由が出て元に戻せる');
await ctx.grantPermissions(['geolocation']); await go(0, 0, 60); const t0 = Date.now(); await page.click('#trialStart'); await until(area, '25', '始めた場所'); assert.ok(Date.now() - t0 > 7000); await synced(); assert.equal((await seenOnWatch(/^I/)).length, 6); ok('粗い位置が1回だけでも、少し待って仮の地図が始まり本体に入る');
await go(-70, 0); await page.waitForTimeout(4200); await go(-90, 25); await until(area, '24', '西へ歩く'); await go(-60, 80); await page.waitForTimeout(4200); await go(-60, 100); await until(area, '27', '南へ歩く'); await synced(); assert.match(await page.textContent('#whereName'), /仮エリア27/); await shot('16_trial', true); ok('歩くと本体の現在地も変わる');
await page.selectOption('#tiles', '1'); await page.waitForTimeout(500); assert.ok(await page.locator('#map image').count() > 0); await shot('17_trial_tiles', true); await tab('radar'); await page.click('#ranges [data-i="3"]'); await page.waitForTimeout(500); await shot('18_trial_radar', true);
await page.reload(); await page.waitForSelector('#next li'); assert.ok(await page.locator('#trialBar').isVisible()); await tab('watch'); await page.click('#connect'); await synced(); ok('お試し中に開き直しても続きから動く');
await page.click('#trialEnd'); await page.waitForTimeout(900); await synced(); assert.equal((await seenOnWatch(/^I/)).length, N); assert.equal(await area(), '1');
assert.equal(await page.evaluate(() => { const s = JSON.parse(localStorage['autosalon-radar.v1']); return JSON.stringify([s.my, s.loc, s.booths, s.added]); }), real0); await tab('list'); ok('終わると本物の全員・現在地・お気に入りに戻る');
// 読み直しても残る・オフライン
const favs = () => page.evaluate(() => JSON.parse(localStorage['autosalon-radar.v1']).my); const f0 = await favs();
const offOk = () => page.waitForFunction(() => /できています/.test(document.querySelector('#offNote').textContent), null, { timeout: 15000 });
await offOk(); await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); }); await page.reload(); await offOk(); ok('保存分を消されても、開き直すと取り直す');
await page.reload(); await page.waitForSelector('#list li'); await ctx.setOffline(true); srv.closeAllConnections(); srv.close();
await page.reload(); await page.waitForSelector('#list li[data-id]'); assert.equal(await page.locator('#list li').count(), N); assert.deepEqual(await favs(), f0); ok('電波なしで開き直しても全員とお気に入りが残る');
await tab('real'); await page.waitForSelector('.m3'); await page.waitForTimeout(1500); assert.equal(await page.locator('.m3').count(), 12); await shot('14_offline_real'); ok('電波なしでも3Dの会場と、一度見た地図が出る');
await page.setViewportSize({ width: 340, height: 640 }); for (const t of ['real', 'radar', 'list', 'map', 'watch']) { await tab(t); await shot('14_small_' + t); } ok('幅340でもはみ出さない');
const real = errs.filter(e => !/ERR_|Failed to (load|fetch)/.test(e)); assert.deepEqual(real, []); ok('画面のエラーなし');
await b.close(); w.stdin.end(); process.exit(0);
