# スマホツール（オートサロンレーダー）

出演の一覧・お気に入り・現在地をスマホで選び、M5Stack StopWatchへBLEで送る静的ページです。ビルドは要りません。

## 開き方

- **AndroidのChromeで、https のページとして開く**（Web Bluetoothの条件）。iPhoneでは送信だけ使えません。
- GitHub Pages で公開する場合: リポジトリの Settings → Pages → Deploy from a branch で、ブランチと `/ (root)` を選ぶ。URLは `https://<ユーザー名>.github.io/autosalon-radar/web/`。`data/` も読むので、`web/` だけを切り出して置かないこと。
- PCで試す: リポジトリの一番上で `npx http-server` を動かし、`http://localhost:8080/web/` を開く。
- 一度開けば、次からは電波なしで開けます（`sw.js`）。ファイルを足したら `sw.js` の `SHELL` に入れ、`CACHE` の番号を上げること。

## ファイル

| ファイル | 中身 |
|---|---|
| `model.js` | ホール判定・出番の形・方向と距離・取り込み・回る順。**ファームの `model.cpp`・`ui.cpp` と同じ規則**。片方を直したら両方直す |
| `ble.js` | BLEの分割送信、返事待ち、自動のつなぎ直し（`docs/ble-protocol.md`） |
| `radar.js` | レーダーの絵と記号。色はファームの `theme.h`・`theme.cpp` と同じ |
| `photo.js` | 待機画面の画像の切り抜きとJPEG化（468×468、100KBまで） |
| `trial.js` | 会場の外で試すモード。仮の地図・架空の6人・GPS・実際の地図の読み込み |
| `app.js` | 画面と操作、送るものの管理 |

## 送り方の決まり

- 書き込めただけでは成功にしない。StopWatchの `st:"ok"` を待ち、件数も合ってから「反映済み」にする。
- 1件ずつ送る。つなぐたびに時計と出演を送り、あとは変わったものだけ自動で送る。
- 現在地は、スマホで変えたときだけ送る（本体のボタンで選んだ現在地を勝手に戻さない）。

## 会場の外で試す

マップタブの「今いる場所で試す」で、今いる場所を真ん中に約300m四方の仮の地図と架空の6人を置きます。StopWatchへは `venue.geo` 付きの仮の地図と `location {"lat","lng","acc"}` を送ります（4秒以上あけて、4m以上動いたときだけ。止まっていても60秒ごと）。「終わる」で本物のデータを送り直します。画面が消えるとGPSも送信も止まります。「実際の地図」を敷いたときだけ、OpenStreetMapから今いるあたりの地図を読み込みます。

## 保存

お気に入り・見た・直した時間・付けたブースの場所は、このブラウザの中だけ（localStorage）に入ります。`data/appearances.json` は書き換えません。別のスマホへは「書き出す」「ファイルを取り込む」で移せます。

## 確認

```sh
cd web/test
make ARDUINOJSON=<ArduinoJson 7 の場所>   # ファームの受信部分をPC用に作る
node test.mjs                              # 判定と受信の突き合わせ
node browser.mjs <スクショの保存先>        # 画面の通し確認（playwright が必要）
```

BLEの電波そのものと実機の動きは、これでは確かめられません。
