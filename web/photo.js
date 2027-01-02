// 待機画面の画像を丸く切り抜いて、StopWatchが読める468x468のベースラインJPEGにする。
const N = 468, MAX = 100 * 1024;   // 送る時間を短くするため100KBまで（受け側の推奨は200KB以下）

export class PhotoCrop {
  img = null; zoom = 1; rot = 0; x = 0; y = 0; light = 1;
  #pts = new Map(); #pinch = 0;
  constructor(canvas, onZoom) {
    this.c = canvas; this.onZoom = onZoom;
    canvas.addEventListener('pointerdown', e => { if (this.img) { canvas.setPointerCapture(e.pointerId); this.#pts.set(e.pointerId, [e.clientX, e.clientY]); this.#pinch = 0; } });
    canvas.addEventListener('pointermove', e => this.#move(e));
    for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { this.#pts.delete(e.pointerId); this.#pinch = 0; });
  }
  get ready() { return !!this.img; }
  async load(file) {
    const img = await createImageBitmap(file);   // 写真の向き（EXIF）はブラウザが直す
    this.img?.close(); this.img = img;
    Object.assign(this, { zoom: 1, rot: 0, x: 0, y: 0, light: 1 });
    this.draw();
  }
  turn() { this.rot = (this.rot + 1) % 4; [this.x, this.y] = [-this.y, this.x]; this.draw(); }
  setZoom(z) { const n = Math.min(5, Math.max(1, z)); this.x *= n / this.zoom; this.y *= n / this.zoom; this.zoom = n; this.draw(); }
  setLight(v) { this.light = v; this.draw(); }
  #move(e) {
    const p = this.#pts.get(e.pointerId); if (!p) return;
    const k = N / this.c.clientWidth / this.#pts.size;
    this.x += (e.clientX - p[0]) * k; this.y += (e.clientY - p[1]) * k;
    this.#pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.#pts.size === 2) {
      const [a, b] = [...this.#pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (this.#pinch) { this.setZoom(this.zoom * d / this.#pinch); this.onZoom(); }
      this.#pinch = d;
    }
    this.draw();
  }
  draw() {
    const { img, c } = this; if (!img) return;
    const s = N / Math.min(img.width, img.height) * this.zoom, side = this.rot % 2;
    const w = (side ? img.height : img.width) * s, h = (side ? img.width : img.height) * s;
    this.x = Math.max(-(w - N) / 2, Math.min((w - N) / 2, this.x)); this.y = Math.max(-(h - N) / 2, Math.min((h - N) / 2, this.y));
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
    g.imageSmoothingQuality = 'high'; g.translate(N / 2 + this.x, N / 2 + this.y); g.rotate(this.rot * Math.PI / 2);
    g.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
    if (this.light !== 1) { // filterに対応しないブラウザでも同じ結果になるよう重ね塗りで調整
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = this.light < 1 ? 'source-over' : 'color-dodge';
      const v = Math.round((1 - 1 / this.light) * 255);
      g.fillStyle = this.light < 1 ? `rgba(0,0,0,${1 - this.light})` : `rgb(${v},${v},${v})`;
      g.fillRect(0, 0, N, N); g.globalCompositeOperation = 'source-over';
    }
  }
  async jpeg() {
    let out;
    for (let q = .9; q >= .4; q -= .1) {
      const blob = await new Promise(r => this.c.toBlob(r, 'image/jpeg', q));
      out = new Uint8Array(await blob.arrayBuffer());
      if (out.length <= MAX) break;
    }
    if (progressive(out)) throw new Error('このブラウザが作るJPEGはStopWatchで読めません');
    return out;
  }
}
// SOF2（FF C2）があればプログレッシブJPEG
export function progressive(b) {
  for (let i = 2; i + 3 < b.length && b[i] === 0xFF;) { if (b[i + 1] === 0xC2) return true; if (b[i + 1] === 0xDA) return false; i += 2 + (b[i + 2] << 8 | b[i + 3]); }
  return false;
}
