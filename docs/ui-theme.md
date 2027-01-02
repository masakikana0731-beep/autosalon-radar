# StopWatch の見た目（テーマ）の変え方

色・文字の大きさ・表示する項目は、ファームを書き込み直さずに変えられる。
既定値は FW 0.3.4 の見た目と同じ（`firmware/src/theme.h` に一覧と既定値がある）。

## 本体のボタンで切り替える

状態・設定画面（B長押しで画面を切り替えて出す）で **A長押し** すると、次の見た目に切り替わる。
選んだ見た目は保存され、電源を切っても残る。

| 番号 | 名前 | 内容 |
|---|---|---|
| 0 | 緑 | 標準（0.3.4 と同じ） |
| 1 | 琥珀 | オレンジ系の色 |
| 2 | 青 | 青系の色 |
| 3 | 見やすさ重視 | 時刻・名前・ビーコンを大きく、目盛り・「近:」・件数を消す |
| 4 | カスタム | スマホやPCから送った見た目（送ったことがあるときだけ出る） |

セットの中身は `firmware/src/theme.cpp` の `THEME_PRESETS`（下の表のキーをJSONで書いたもの）。
足す・直すときはここを書き換えて書き込む。見た目の例は PCプレビューの `out/theme0_radar.ppm` 〜。

## スマホ・PCから送る

スマホ（BLE）でも USBシリアルでも、ほかのデータと同じ形式（`docs/ble-protocol.md`）で送る。

```json
{ "theme": { "sweep": "#ffa020", "sizeName": 28, "showNearest": false } }
```

- 送ると「カスタム」に切り替わる。本体のA長押しで用意したセットにも戻せる。
- 送ったキーだけ既定値から変わる。前回送ったテーマには重ならない（送った内容がそのまま今の見た目になる）。
- 本体の `/theme.json` に保存され、電源を切っても残る。
- `{"theme": null}` でカスタムを消して「緑」に戻る。
- 開発用には `firmware/tools/ble-sender.html` の「見た目を送る」欄に `{...}` の中身を書いて送れる。
- ファームの既定値そのものを変えたいときは `theme.h` の値を直して書き込む。

## キー

色は `"#rrggbb"` か `[r,g,b]`。範囲外の数値は端に丸める。知らないキーは無視する。

| 区分 | キー | 既定 | 内容 |
|---|---|---|---|
| 背景 | bgCenter / bgEdge | #001a09 / #0a0a03 相当 | 円の中心と縁の地の色 |
| | grid / gridDim | #005f1e / #003712 | リング・目盛り（明るい方／暗い方） |
| | north | #82ff96 | 「N」 |
| | ringLabel / ringLabelBg | #3cbe5a / #001206 | 距離の文字と下地 |
| スイープ | sweep / sweepLine | #28ff5a / #aaffbe | 尾の光と走査線 |
| | sweepSec | 4.0 | 1周の秒数（1〜30） |
| | sweepTrail | 60 | 尾の長さ（度、5〜180） |
| | sweepGlow | 0.40 | 尾の明るさ（0〜1） |
| 会場 | hallEdge / hallHere / booth | | ホール枠・今いるホールの塗り・ブース枠 |
| 下地の地図 | mapBuilding / mapBuildingEdge / mapRoad / mapRoadMajor / mapPath / mapRail / mapWater / mapPark / mapParking | | OpenStreetMap の建物（塗り・縁）・道路・幹線・歩道・線路・水辺・公園・駐車場 |
| パネル | panelEdge / panelShade（0〜1） | 0.35 | 上下の情報パネルの縁の線と、下の地図を暗くする割合 |
| | hallLabel / hallLabelHere | | ホール番号（今いるホールは明るく） |
| | boothMaxRange | 100 | このレンジ(m)以下でブース枠を描く |
| ビーコン | fav | ["#969696","#4696ff","#ff6ebe","#ff2d2d"] | Lv0〜3 の色（配列） |
| | seenMark | #5aff78 | 見た済みチェック |
| | blipR | 10 | ビーコンの大きさ（半径px、6〜16） |
| | seenDim | 0.5 | 見た済みの明るさ（0.1〜1） |
| | me / meRing / arrow | | 自分の点・輪、次の出番の方向矢印 |
| 文字 | text / textSub / textDim / where / title | | 本文・2行目・控えめ・現在地・見出し |
| | warn / batOk / batLow / bleOn / bleOff / setting | | 注意・電池・BT・設定行 |
| | popupEdge / popupBg / toastBg / toastText | | ポップアップと通知 |
| | sizeClock / sizeName / sizeLine / sizeSmall | 24 / 24 / 20 / 16 | 文字の大きさ（px） |
| 表示項目 | showNorth / showTicks / showHalls / showHallLabels / showRingLabels | true | N・目盛り・ホール枠・ホール番号・距離 |
| 表示項目 | showMap / showRipple | true | 下地の地図・自分の位置の波紋 |
| ブース | zoneColors | false（カラフルは true） | 公式マップと同じ地区の色（西=赤・中央=緑・東=青・北=橙）でホールとブースを塗る |
| ブース | zoneDeep / zoneLight（4色ずつの配列） | | 地区ごとのブース上面の色と、縁・ホール枠の色 |
| ブース | boothMaxRange / boothTextRange | 200 / 50 | このレンジ(m)以下でブースを描く／社名・ロゴを載せる |
| ブース | boothLift | 2.0 | ブースを立体に見せる高さ（m、0で平ら） |
| | showClock / showStatusRow / showNext / showNearest / showWhere / showCount | true | 時刻・電池とBT・次の出番・「近:」・現在地・件数 |

## 例（琥珀色）

```json
{ "theme": { "grid":"#5a3c00","gridDim":"#332200","bgCenter":"#1e1400","bgEdge":"#080500","north":"#ffc864",
  "ringLabel":"#d09030","ringLabelBg":"#1a1000","sweep":"#ffa020","sweepLine":"#ffe0a0","hallEdge":"#a06a10",
  "hallHere":"#805008","hallLabel":"#a07028","hallLabelHere":"#ffc060","title":"#ffc864","sizeName":28,"showNearest":false } }
```

（「琥珀」のセットとほぼ同じ）

## 注意

- 文字を大きくしすぎると、丸い画面の端で切れたり、ほかの表示と重なったりする（配置はまだ固定）。
- 配置（どこに何を置くか）は今はテーマで変えられない。必要になったら足す。
