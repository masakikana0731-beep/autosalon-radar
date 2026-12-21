# CHANGELOG — 変更履歴

変更したら必ずここに追記すること（AGENTS.md参照）。
形式: 日付 / 担当（あゆみん・Claude・まさき）/ 変更内容 / 理由

## 2026-12-18

- 担当: あゆみん
- 変更: AGENTS.md、CHANGELOG.md、docs/handoff.md を追加。READMEに「作業する人・AIへ」の案内を追加。
- 理由: PC側Claudeと変更履歴を書き合ってやり取りするため、最初に読むルールと履歴の置き場を作った。

- 担当: あゆみん（リポジトリ作成はまさき）
- 変更: 初回push。README、docs/design.md（全体設計）、docs/firmware-build.md（書き込み手順）、data/appearances.json（81件）、data/schema.json、LICENSE（MIT）、firmware/README.md、web/README.md。
- 理由: オートサロン2027コンパニオン管理をGitHubへ移設し、人にも使ってもらえる形にするため。スマホ版はスペースで試行錯誤し、固まったらここへ反映する。

## 2026-12-21

- 担当: あゆみん
- 変更: stopwatch-plan.md と stopwatch-declaration.md（PC側Claudeへの宣言文）を追加。
- 理由: M5Stack StopWatch用ドラゴンレーダー風ファームウェアをPC側Claudeに作らせるため、役割分担・データ連携・完成条件をリポジトリ内で渡せる形にした。

## 2026-12-21（PC側Claude）

- 担当: Claude
- 変更: 共通JSONに `seen`（見た済み）を追加し `data/schema.json` と `docs/design.md` を更新。会場の範囲データ `data/venue.json` と `data/venue.schema.json` を追加。スマホ→StopWatchの転送形式 `docs/ble-protocol.md` を追加。
- 理由: StopWatchで見た済みチェックを出すため、また地図画像の代わりにホール・エリア・ブースを長方形で持ち、現在地エリアの判定と方向・距離の計算をするため。スマホ版の実装に必要な転送形式を先に固めておくため。venue.json のホール1〜8の寸法は公式施設案内の値、並びとホール9〜11・イベントホールの位置は仮置き（目安）、ブース範囲は未入力。

- 担当: Claude
- 変更: StopWatch用ファームウェア初版（`firmware/`）。緑のレーダー（北が上固定、スイープ、お気に入り色のビーコン、出番までの時間を形で表示、見た済みチェック）、次の出番リスト、状態・設定画面、BLE受信（分割＋CRC）とUSBシリアル受信、LittleFSへの保存と起動時の再読込、手動の現在地選択、本命のバイブ通知、暗転・消灯・腕を上げて点灯、充電電流185/425mA切替。BLE送信テスト用ページ `firmware/tools/ble-sender.html`、PC用画面プレビュー `firmware/tools/preview/`。`docs/firmware-build.md` をバックアップ・復元手順込みで更新。
- 理由: オートサロン当日にStopWatchで近いブース・次の出番・方向を一目で見るため。PlatformIO設定は公式ドキュメントの例に合わせた。ビルド確認はクラウド環境で同じArduinoコア（2.0.17）を使ったコンパイルのみで、実機での動作は未確認。

- 担当: Claude
- 変更: StopWatch実機へ初版を書き込み（書き込み前に16MB全体をバックアップし照合）。handoff.md に結果とバックアップの場所・SHA256、firmware-build.md に書き込み後ダウンロードモードで止まるときの起こし方を追記。
- 理由: まさきが実機で確認できるようにするため。画面表示などは未確認。
