# StopWatchファームウェア ビルド・書き込み手順書

PC側で実装・書き込みを担当する人（Claude）向けの手順です。設計は `design.md` を参照してください。

## 前提

- M5Stack StopWatch（ESP32-S3R8、1.75" 丸型AMOLED 466×466、タッチ、ボタン2個、バイブ、IMU BMI270、RTC、450mAh）
- 公式ドキュメント: https://docs.m5stack.com/en/core/StopWatch
- 注意: 一部ロットで背面端子のシルク印刷「BAT」が実際は5V INの場合があります。バッテリーを接続しないでください（公式ドキュメントの注意書き参照）。

## 開発環境

PlatformIO（推奨）またはArduino IDE。

### PlatformIO
```ini
; firmware/platformio.ini
[env:m5stack-stopwatch]
platform = espressif32
board = esp32-s3-devkitc-1
framework = arduino
board_build.flash_size = 16MB
board_build.partitions = default_16MB.csv
lib_deps =
  m5stack/M5Unified
  m5stack/M5GFX
  bblanchon/ArduinoJson
monitor_speed = 115200
```

- ディスプレイ（CO5300、QSPI）とタッチ（CST820B）はM5Unified/M5GFXの対応状況を公式ドキュメントで確認し、未対応なら公式サンプル／LVGL構成を参照すること。
- BLE転送を使う場合は NimBLE-Arduino を追加。WiFi APアップロードは ESPAsyncWebServer 等。

### ビルドと書き込み
```sh
cd firmware
pio run                # ビルド
pio run -t upload      # USB接続して書き込み
pio device monitor     # シリアル確認
```

書き込み前に、既存ファームウェアのバックアップ取得可否を確認すること。ブートループ等で起動しない場合は、公式の復旧手順（ダウンロードモード）に従う。

## 実装の順番（推奨）

1. ダミーデータでレーダー画面（円・リング・点・スイープ・色と形の凡例）
2. ボタン操作（ズーム、フィルタ、フォーカス）とタッチ詳細
3. JSON読み込み（LittleFSに `appearances.json` を置く。USBシリアル転送から始める）
4. 時刻（RTC）と出番カウントダウン、バイブ通知
5. 手動ホール選択による現在地
6. スマホ連携（BLEで現在地と差分JSON受信）またはWiFi APアップロード
7. 省電力（暗転・消灯・IMUで点灯）とバッテリー実測

## データ

- 形式は `data/schema.json` と `data/appearances.json` を参照。未発表はnull。
- ホール中心座標テーブルはスマホ版の概算値を使う。ブース位置は概算表示。
- ダミーテスト用データは実データと分離し、実データを上書きしない。

## 確認項目

- 466×466丸画面で文字が欠けないか（四隅は表示されない）
- 黒背景で点だけ光る省電力デザインになっているか
- 通信なしで起動し、レーダーとカウントダウンが動くか
- バイブ通知のタイミング（30分前/10分前/開始）とクールダウン
- 9時間運用のバッテリー実測
