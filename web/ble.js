// StopWatchとのBLE通信。形式は docs/ble-protocol.md、受ける側は firmware/src/ble_link.cpp。
// 大事な点: 書き込みが成功しても「届いた」だけで「反映された」ではない。StopWatchの返事（st:"ok"）を待ってから
// 次を送る。待たずに続けて送ると、StopWatch側の受け皿は1件分なので前のデータが捨てられる。

export const SERVICE = '6a1f0001-8e2b-4c1a-9a57-2e0a5ad0a1e7';
export const RX = '6a1f0002-8e2b-4c1a-9a57-2e0a5ad0a1e7';
export const STATUS = '6a1f0003-8e2b-4c1a-9a57-2e0a5ad0a1e7';
export const CHUNK = 180;
export const MAX_MESSAGE = 256 * 1024;
export const KIND_JSON = 0, KIND_STANDBY = 1;

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
const u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

export function* packets(bytes, kind = KIND_JSON) {
  if (!bytes.length || bytes.length > MAX_MESSAGE) throw new Error('送るデータが大きすぎます');
  // 種類0(JSON)のときは種類バイトを付けない（FW 0.4.0以前と同じ形のまま）
  yield new Uint8Array([1, ...u32(bytes.length), ...(kind ? [kind] : [])]);
  for (let off = 0; off < bytes.length; off += CHUNK) {
    const part = bytes.subarray(off, off + CHUNK);
    const p = new Uint8Array(5 + part.length);
    p.set([2, ...u32(off)]);
    p.set(part, 5);
    yield p;
  }
  yield new Uint8Array([3, ...u32(crc32(bytes))]);
}

const limit = (promise, ms, text) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(text)), ms); })]).finally(() => clearTimeout(t));
};
const parse = v => { try { return JSON.parse(new TextDecoder().decode(v)); } catch { return null; } };

// 出来事: 'state'（idle/connecting/connected/lost）, 'progress'（0〜1）, 'status'（StopWatchの返事）
export class WatchLink extends EventTarget {
  state = 'idle';
  device = null;
  info = {};
  #rx = null;
  #waiter = null;
  #busy = false;
  #wanted = false;
  #looping = false;
  #reread = false;
  replyMs = 20000;

  static supported() { return typeof navigator !== 'undefined' && !!navigator.bluetooth; }
  get busy() { return this.#busy; }
  get name() { return this.device?.name || 'StopWatch'; }
  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  #set(s) { if (this.state !== s) { this.state = s; this.#emit('state', s); } }

  // 選ぶ画面を出して接続（ボタンを押した直後にしか呼べない）
  async pick() {
    const d = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    if (this.device !== d) {
      this.device = d;
      d.addEventListener('gattserverdisconnected', () => this.#dropped());
    }
    await this.#open();
  }
  async #open() {
    this.#wanted = true;
    this.#set('connecting');
    try {
      const gatt = await limit(this.device.gatt.connect(), 15000, '接続の返事がありません。StopWatchを近づけてください');
      const svc = await gatt.getPrimaryService(SERVICE);
      const rx = await svc.getCharacteristic(RX);
      const st = await svc.getCharacteristic(STATUS);
      st.addEventListener('characteristicvaluechanged', this.#onStatus);
      await st.startNotifications();
      this.info = parse(await st.readValue()) || {};
      this.#rx = rx;
      this.#set('connected');
    } catch (e) {
      this.device.gatt.disconnect();
      this.#set('lost');
      throw e;
    }
  }
  #onStatus = ev => {
    const s = parse(ev.target.value);
    if (!s) {
      // 通信の1回分に収まらず途中で切れた通知。全文を読み直す（読むと同じイベントがもう一度来る）
      if (!this.#reread) { this.#reread = true; ev.target.readValue().catch(() => {}).finally(() => { this.#reread = false; }); }
      return;
    }
    this.#emit('status', s);
    if (s.st === 'recv' || s.msg === 'ping') return;   // 受信しただけ。反映はまだ
    if (s.st === 'loc') { const { area, locAt, locSrc } = s; this.info = { ...this.info, area, locAt, locSrc }; return; }   // 本体の操作で現在地が変わった。送信の返事ではない
    if (s.st === 'ok') this.info = { ...this.info, ...s };
    this.#waiter?.(s);
  };
  #dropped() {
    this.#rx = null;
    this.#waiter?.({ st: 'err', msg: '途中で切れました' });
    this.#set('lost');
    if (this.#wanted) this.#again();
  }
  // 切れたら同じStopWatchへ自動でつなぎ直す（間隔を広げながら。電池のため最長1分）
  async #again() {
    if (this.#looping) return;
    this.#looping = true;
    try { await this.#retry(); } finally { this.#looping = false; }
  }
  async #retry() {
    for (let wait = 2000; this.#wanted && this.state === 'lost'; wait = Math.min(wait * 2, 60000)) {
      await new Promise(r => setTimeout(r, wait));
      if (!this.#wanted || this.state !== 'lost') return;
      try { await this.#open(); return; } catch { /* 次の回へ */ }
    }
  }
  close() {
    this.#wanted = false;
    this.device?.gatt.disconnect();
    this.#rx = null;
    this.#set('idle');
  }

  // 1件送り、StopWatchが反映したと返すまで待つ。返り値はその返事
  async send(bytes, kind = KIND_JSON) {
    if (!this.#rx) throw new Error('StopWatchにつながっていません');
    if (this.#busy) throw new Error('前の送信が終わっていません');
    this.#busy = true;
    const rx = this.#rx;
    let early = null, settle;
    const reply = new Promise(r => { settle = r; });
    this.#waiter = s => { early = s; settle(s); };
    try {
      const total = Math.ceil(bytes.length / CHUNK) + 2;
      let n = 0;
      for (const p of packets(bytes, kind)) {
        if (early) break;                                // 途中でエラーが返ったら続けない
        await limit(rx.writeValueWithResponse(p), 10000, '送信が止まりました');
        this.#emit('progress', ++n / total);
      }
      const s = early || await limit(reply, this.replyMs, 'StopWatchから反映の返事がありません');
      if (s.st !== 'ok') throw new Error('StopWatchの返事: ' + (s.msg || 'エラー'));
      return s;
    } finally {
      this.#waiter = null;
      this.#busy = false;
    }
  }
  sendJson(obj) { return this.send(new TextEncoder().encode(JSON.stringify(obj))); }
}
