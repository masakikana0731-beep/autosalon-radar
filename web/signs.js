// 会場図と3D地図のブースに貼る看板。ロゴがある会社はロゴ、ない会社は社名を文字で組む（ロゴに似せて描かない）。
const LOGO = { 718: 'subaru.svg', 709: 'suzuki.svg', 712: 'bmw.svg', 707: 'brabus.png', 715: 'caterham.svg', 807: 'volkswagen.svg', 633: 'mazda.svg', 517: 'autobacs.png', 432: 'honda.svg', 338: 'isuzu.svg', 216: 'nissan.svg', 111: 'mitsubishi.svg', 1031: 'daihatsu.svg' };
export const logoFiles = [...new Set(Object.values(LOGO))].map(f => 'logos/' + f);
// 公式の会場マップと同じ、ゾーンごとの色
export const zone = hall => +hall >= 9 ? ['#b45f00', '#ffb347'] : +hall >= 7 ? ['#0b4fa8', '#7db6ff'] : +hall >= 4 ? ['#0c7a52', '#62d8a6'] : ['#c0202b', '#ff8d8d'];
const ready = new Map(); let loading;
export const loadLogos = () => loading ||= Promise.all(Object.values(LOGO).map(f => new Promise(done => {
  const i = new Image(); i.onload = () => { ready.set(f, i); done(); }; i.onerror = () => { loading = null; done(); }; i.src = 'logos/' + f;
})));

const short = s => s.replace(/株式会社|有限会社|\(株\)|\(一社\)|,?\s*Co\.,\s*Ltd\.?| co\.,?ltd\.?| Inc\.?$/gi, '').trim() || s;
// 切ってよい所: 空白、/ × & ・ の後ろ、英数字と日本語の境目。続きの文字の後ろの空白は残し、行の終わりで落とす
const pieces = s => s.split(/(?<=\s)|(?<=[/×&・★])|(?<=[A-Za-z0-9.'])(?=[ぁ-んァ-ヶ一-龠])/).filter(t => t.trim());
function wrap(words, n) {
  const len = words.join('').length, lines = []; let cur = '';
  for (const w of words) {
    if (cur && (cur + w).trim().length > len / n * 1.15 && lines.length < n - 1) { lines.push(cur.trim()); cur = w; } else cur += w;
  }
  return [...lines, cur.trim()];
}
// 切れ目のない長い社名は、ほぼ同じ長さに折る
const even = (s, n) => Array.from({ length: n }, (_, i) => s.slice(Math.round(i * s.length / n), Math.round((i + 1) * s.length / n)));
const jp = s => /[ぁ-んァ-ヶ一-龠]/.test(s);
const font = (s, px) => jp(s) ? `800 ${px}px "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif` : `italic 900 ${px}px "Arial Black", "Roboto", system-ui, sans-serif`;
function layout(x, name, w, h) {
  const words = pieces(name); const tries = [];
  for (let n = 1; n <= Math.min(5, words.length); n++) tries.push(wrap(words, n));
  if (jp(name) && words.length === 1 && name.length > 5) { tries.push(even(name, 2)); if (name.length > 8) tries.push(even(name, 3)); }
  let best = null;
  for (const lines of tries) {
    let px = Math.min(h / (lines.length * 1.12), h * .62);
    for (const l of lines) { x.font = font(l, 100); px = Math.min(px, w / (x.measureText(l).width * 1.05) * 100); }
    if (!best || px > best.px * 1.04) best = { lines, px };
  }
  return best;
}
// b: {id, hall, name, r}  返り値: 絵と、1pxが何mか
export function sign(b, dark) {
  const gap = .3, wm = b.r.x1 - b.r.x0 - gap * 2, hm = b.r.y1 - b.r.y0 - gap * 2, long = Math.max(wm, hm), k = Math.min(36, (long > 20 ? 420 : 260) / long);
  const W = Math.max(8, Math.round(wm * k)), H = Math.max(8, Math.round(hm * k)), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
  const img = ready.get(LOGO[b.id]), [deep, light] = zone(b.hall), big = wm * hm > 190, fill = !img && big, r = Math.min(W, H) * .05;
  x.beginPath(); x.roundRect(0, 0, W, H, r); x.fillStyle = img ? '#fff' : fill ? deep : dark ? '#20242c' : '#fff'; x.fill();
  const ink = fill ? '#fff' : dark && !img ? light : deep;
  const turn = !img && H > W * 1.7, w = turn ? H : W, h = turn ? W : H;
  if (turn) { x.translate(0, H); x.rotate(-Math.PI / 2); }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const pad = Math.min(w, h) * .09, foot = h > 60 && Math.min(wm, hm) > 5 ? Math.min(h * .14, 26) : 0;
  const name = short(b.name);
  if (img) {
    const r = img.naturalWidth / img.naturalHeight, ih = h - pad * 2 - foot, iw = w - pad * 2, s = Math.min(iw / r, ih * .92);
    x.drawImage(img, (w - s * r) / 2, pad + (ih - s) / 2, s * r, s);
  } else {
    const t = layout(x, name, w - pad * 2, h - pad * (foot ? 1.5 : 2) - foot), y = pad * .6 + (h - pad * .6 - foot - pad * .6) / 2; x.fillStyle = ink;
    t.lines.forEach((l, i) => { x.font = font(l, t.px); x.fillText(l, w / 2, y + (i - (t.lines.length - 1) / 2) * t.px * 1.12 + t.px * .04); });
  }
  if (foot) {
    x.fillStyle = fill ? light : deep; if (!fill) { x.globalAlpha = .12; x.fillRect(0, h - foot * 1.15, w, foot * 1.15); x.globalAlpha = 1; x.fillStyle = dark && !img ? light : deep; }
    x.font = `700 ${foot * .78}px system-ui, sans-serif`; x.fillText(img ? `${b.id}　${name}` : b.id, w / 2, h - foot * .55, w - pad);
  }
  return { data: x.getImageData(0, 0, W, H), q: wm / W };
}
