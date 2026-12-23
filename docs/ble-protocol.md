# スマホ → StopWatch BLE転送の形式

スマホ版（あゆみん担当）から StopWatch ファームへデータを送るときの決まりです。ファーム側の実装は `firmware/src/ble_link.cpp` と `firmware/src/main.cpp` の `handleMessage()`、動作確認用の送信ページは `firmware/tools/ble-sender.html`。

## 前提

- AndroidのChrome（Web Bluetooth）から送れます。iPhoneのSafariは Web Bluetooth に対応していないため送れません。
- 当日は完全オフライン。サーバーを使いません。スマホとStopWatchが直接つながります。
- 通信が切れても、StopWatchは最後に受け取ったデータ（本体のLittleFSに保存）で表示を続けます。途中で切れた受信は捨て、前のデータを残します。

## 接続

| 項目 | 値 |
|---|---|
| 機器名 | `AS-Radar-XXXX`（XXXXは本体ごとに違う） |
| サービスUUID | `6a1f0001-8e2b-4c1a-9a57-2e0a5ad0a1e7` |
| 受信（write） | `6a1f0002-8e2b-4c1a-9a57-2e0a5ad0a1e7` |
| 状態（read / notify） | `6a1f0003-8e2b-4c1a-9a57-2e0a5ad0a1e7` |

```js
const device = await navigator.bluetooth.requestDevice({ filters: [{ services: ['6a1f0001-8e2b-4c1a-9a57-2e0a5ad0a1e7'] }] });
```

## 送り方（分割）

1つのJSON（UTF-8）か画像を、受信キャラクタリスティックに次の順で `writeValueWithResponse` します。数値はすべてリトルエンディアン。

| 先頭1バイト | 続き | 意味 |
|---|---|---|
| `0x01` | 全体の長さ（u32）＋種類（u8、省略可） | 開始。最大256KB。種類: 省略か `0`=JSON、`1`=待機画面の画像（FW 0.5.0〜） |
| `0x02` | 位置（u32）＋本文 | 本文の一部。位置は0から順番に。1回180バイト程度 |
| `0x03` | CRC32（u32、zlibと同じ方式） | 終わり。長さとCRCが合えば反映して保存 |
| `0x10` | なし | 生存確認（状態に `ping` が返る） |

**1件ずつ送る**: `st` が `ok` か `err` の通知を待ってから次を送る。前の受信を反映し終える前に次の終わり（`0x03`）が届くと、後から来た方を捨てて `{"st":"err","msg":"処理中（…）"}` を返す（FW 0.5.0〜。それより前は前の方が捨てられていた）。

反映すると状態キャラクタリスティックに `{"st":"ok","msg":"時計 出演81件 現在地 ","items":81,"area":"4","fw":"0.1.0"}` のような通知が来ます。エラーは `{"st":"err","msg":"CRC不一致"}` など。

## JSONの中身

どの項目も省略できます。入っている項目だけ反映します。

```json
{
  "clock": 1768455600,
  "location": { "area": "4" },
  "version": 1,
  "updatedAt": "2027-01-15T09:00:00+09:00",
  "appearances": [
    {
      "id": 1, "personName": "名前", "boothName": "ブース名", "boothNumber": "808",
      "hall": "東ホール8", "eventDate": "2027-01-15", "startTime": "15:00", "endTime": null,
      "favoriteLevel": 3, "seen": false, "status": "confirmed"
    }
  ],
  "venue": { "...": "data/venue.json と同じ形式（省略時は本体に入っている既定値）" }
}
```

- `clock`: 今のUTC秒（`Math.floor(Date.now()/1000)`）。毎回入れてください。StopWatchの時計（RTC）をこれで合わせます。
- `appearances`: 共通JSON（`data/appearances.json`）と同じ項目名。送ると**全件置き換え**。`sourceUrl` と `note` は表示に使わないので省いて送ってかまいません（容量が減って速い）。
  - `favoriteLevel`: 0なし / 1青 / 2ピンク / 3赤
  - `seen`: 見た済みなら `true`（共通JSONに追加した項目。`data/schema.json` 参照）
  - 未発表の `startTime` / `boothNumber` / `hall` は `null` のまま送る。推測で埋めない。
- `location`: 現在地。どれか1つ。
  - `{"area":"4"}` … ホール・エリアのid（`data/venue.json` の `areas[].id`）。**基本はこれ**（スマホでホール・エリアをタップして決める）
  - `{"booth":"808"}` … ブースid（`venue.json` の `booths[].id`。ブース範囲が入ってから使える）
  - `{"x":210,"y":60}` … 会場座標（m）
  - `{"lat":35.64,"lng":140.03,"acc":25}` … GPS（補助。`venue.json` の `geo` が未設定のあいだは無視される）
- `venue`: 会場の範囲データを差し替えるとき（ブース範囲を足したときなど）。
- `theme`: 見た目（色・文字の大きさ・表示項目）を変えるとき。`null` で既定に戻す。キーは `docs/ui-theme.md`。

## 接続直後の状態（FW 0.5.0〜）

接続直後に状態キャラクタリスティックを read すると、そのファームで使える機能が返る。

```json
{"st":"idle","fw":"0.6.0","caps":["theme","standby","watchLocation"],"standby":false,"items":81,"area":"4","locAt":1768456800,"locSrc":"watch"}
```

- `caps` に `standby` が無い（または `caps` 自体が無い）古いファームには、画像を送らない。
- `standby`: 待機画面の画像が入っているか。
- 一度何か送ったあとは、最後の通知の内容が読める（`ok`/`err` の通知にも `standby` が入る）。

## 本体で現在地を変えたときの通知（FW 0.6.0〜、caps に `watchLocation`）

本体の操作（A長押しのホール手動選択、吹き出し中のA長押し「ここに着いた」）で現在地を変えると、状態キャラクタリスティックに次の通知が来る。
送信の返事（`st:"ok"`/`"err"`）と区別するため `st` は `"loc"`。

```json
{"st":"loc","area":"4","locAt":1768456800,"locSrc":"watch","x":210,"y":56}
```

- `area`: 今いる範囲のid（ブースの中ならブースid、なければホールid）。`x`,`y` は `venue.json` の座標（m）。
- `locAt`: 現在地を決めた時刻（UTC秒）。本体の時計が未設定（スマホと一度も接続していない）ときは信用できない値になる。
- `locSrc`: 決めた元。`"watch"`（本体の操作）／`"phone"`（スマホから受けた `location`）／`"none"`（未設定）。
- 同じ3項目（`area`・`locAt`・`locSrc`）は、接続直後の `idle` と送信の返事（`ok`/`err`）にも入る。切れている間に本体で変えた場合は、接続直後の `idle` で分かる。
- スマホ側は「`locSrc` が `watch` で、自分が選んだ時刻より `locAt` が新しいときだけ合わせる」と、古い通知で現在地が戻らない。

## 待機画面の画像（FW 0.5.0〜）

しばらく操作しないと（15秒で暗くなるとき）、レーダーの代わりにこの画像を出す。時刻と次の出番を下に重ねる。
自動消灯がONなら、これまでどおり30秒か腕を下げたら消える。

- 形式: **468×468 のベースラインJPEG**（プログレッシブは読めない）、200KB以下を推奨。PNGも読めるが重い。
  丸い画面なので四隅は見えない。正方形でない画像は短い辺に合わせて縮小し、中央に置く（余白は黒）。
- 送り方: 上の分割方式で、開始 `0x01` の種類を `1` にして JPEG のバイナリをそのまま送る（JSONやbase64にしない）。
- 返事: 読めて保存できたら `{"st":"ok","msg":"待機画面","standby":true,...}`。読めないときは `{"st":"err","msg":"待機画面: JPEGを読めない（プログレッシブ形式は不可）"}` など。
- 消す: JSONで `{"standby": null}`。
- 時刻を重ねるか: JSONで `{"standby": {"clock": false}}`（既定は `true`）。
- 本体の `/standby.img` に保存され、電源を切っても残る。

## 位置と方向の計算（StopWatch側）

- 会場は `data/venue.json` の長方形（ホール・エリア・ブース）で持つ。座標は公式マップを見て手で付けたおおよその値（目安）。
- 現在地がどの長方形に入るかで「今いるエリア」を決める（ブース＞ホール＞まとまりの順に小さい範囲を優先）。
- 出演の位置は、`boothNumber` に合うブース範囲があればその中心、なければ `hall` から決めたホール範囲の中心。どちらもなければレーダーには出さない（リストには出る）。
- 方向と距離は範囲の中心どうしで計算。レーダーは北が上で固定（StopWatchに方位センサーはない）。

## 送るタイミング（スマホ版への提案）

- 現在地を変えたとき: `{"clock":…, "location":{…}}` だけ（小さいのですぐ終わる）
- お気に入り・見た済みを変えたとき／データ更新時: `clock` + `location` + `appearances`
- 81件全部で約20KB。お気に入りだけに絞ると数KB。
