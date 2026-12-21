# StopWatchファームウェア ビルド・書き込み手順書

PC側で実装・書き込みを担当する人（Claude）向けの手順です。設計は `design.md`、画面と操作は `firmware/README.md`、転送形式は `ble-protocol.md` を参照してください。

## 前提

- M5Stack StopWatch（C152、ESP32-S3R8、Flash 16MB、PSRAM 8MB、1.75" 丸型AMOLED 466×466 CO5300、タッチ CST820B、ボタン2個、バイブ、IMU BMI270、RTC RX8130、電源IC M5PM1、IO拡張 M5IOE1、450mAh）
- 公式ドキュメント: https://docs.m5stack.com/en/core/StopWatch
- **注意（v1.0基板）**: 背面の「BAT」と印刷されたピンは実際は5V入力。リチウム電池を直接つながない（v1.0.1は「*BAT」表記で正しくBAT）。
- 電池は内蔵450mAhで固定。ファームで変えられるのは充電電流だけ（M5PM1 G3: LOW=425mA / ハイインピーダンス=185mA）。

## 開発環境（PlatformIO）

`firmware/platformio.ini` は公式ドキュメントのPlatformIO例（`espressif32 @ 6.12.0`、`board = esp32s3box`、`qio_opi`、16MB）に合わせています。M5Unified / M5GFX は StopWatch 対応が入った 0.3.1 に固定。ほかに ArduinoJson 7、NimBLE-Arduino 1.4。

```sh
cd firmware
pio run                 # ビルド（data/venue.json がファームに埋め込まれる）
pio device list         # COMポートの確認
pio device monitor      # シリアル確認（115200）
```

書き込めないときはダウンロードモード: USB-Cでつなぎ、電源ボタンを緑LEDが点滅するまで長押しして離す。

## 書き込み前のバックアップ（必須）

今入っているファーム（工場出荷の全部盛りファーム）をFlash全体（16MB）で読み出し、戻せるbinを残してから書き込む。esptool は PlatformIO に同梱（`~/.platformio/packages/tool-esptoolpy`）か `pip install esptool`。

```sh
# 読み出し（COM番号は pio device list で確認）
python -m esptool --chip esp32s3 --port COM5 --baud 921600 read_flash 0 0x1000000 backup/stopwatch_factory_full_YYYYMMDD.bin
# 読み出した内容がFlashと一致するか確認（一致しなければ書き込みに進まない）
python -m esptool --chip esp32s3 --port COM5 --baud 921600 verify_flash 0 backup/stopwatch_factory_full_YYYYMMDD.bin
# SHA256を控える
certutil -hashfile backup/stopwatch_factory_full_YYYYMMDD.bin SHA256    # Windows
```

- バックアップbinは個人の機器の中身なのでリポジトリに入れない（PCに保管）。保管場所とSHA256は `docs/handoff.md` に書く。

### 元に戻す

```sh
python -m esptool --chip esp32s3 --port COM5 --baud 921600 write_flash 0 backup/stopwatch_factory_full_YYYYMMDD.bin
```

## 書き込み

```sh
cd firmware
pio run -t upload
pio device monitor      # 起動ログ「autosalon-radar 0.1.0 board=30 display=...」を確認
```

- 書き込み直後のリセットでダウンロードモードのまま止まることがある（画面が暗いまま、ROMログに `waiting for download`）。電源ボタンで再起動するか、`python -m esptool --chip esp32s3 --port COM5 --after watchdog-reset chip_id` で起動する（Flashには書き込まない）。
- 初回起動時、LittleFS領域が未フォーマットならフォーマットする（元のファームのその領域の中身は消える。戻すときはバックアップを書き戻す）。
- データを受け取るまでは「デモ表示」（架空データ）。

## 動作確認の順番（小さく試してから広げる）

1. 起動してデモのレーダーが出る（スイープ、色、形、見た済みチェック）
2. ボタン: Aでレンジ、Bでフィルタ、A長押しで現在地、B長押しで画面切替
3. USBシリアルに1行JSONを送って反映される（`{"clock":…,"location":{"area":"1"},"appearances":[…]}`）
4. `firmware/tools/ble-sender.html` から BLE で送る（AndroidのChrome、またはPCのChrome）。切断後も表示が続く。再起動後も最後のデータで表示される
5. 時計: BLE接続で合う。電源を切って入れ直しても合っている（RTC）
6. 省電力: 暗転・消灯・腕を上げて点灯（シリアルの `acc` 値で軸の向きを確認）
7. 充電電流の切替（状態・設定画面のB）と、モバイルバッテリー給電（USB-C / Grove 5V）で動くか
8. 9時間運用の電池実測

## PCで画面を確認する（任意）

`firmware/tools/preview/`（Linux/macOS、SDL2開発ヘッダが必要）で、実機と同じ描画コードを画像にできる。

```sh
cd firmware/tools/preview
make M5GFX=<M5GFXのフォルダ> ARDUINOJSON=<ArduinoJsonのフォルダ>
mkdir -p out && ./preview ../../../data/appearances.json out/
```

## 確認項目

- 466×466丸画面で文字が欠けないか（四隅は表示されない）
- 黒背景で点だけ光る省電力デザインになっているか
- 通信なしで起動し、レーダーとカウントダウンが動くか
- バイブ通知のタイミング（30分前/10分前/開始）
- 9時間運用のバッテリー実測
