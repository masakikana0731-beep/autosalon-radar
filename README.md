# autosalon-radar

> **作業する人・AIへ**: 作業を始める前に、まず [`AGENTS.md`](AGENTS.md) を読んでください。読む順番、変更履歴（[`CHANGELOG.md`](CHANGELOG.md)）への追記ルール、引き継ぎメモ（[`docs/handoff.md`](docs/handoff.md)）の場所が書いてあります。

東京オートサロンのコンパニオン出演情報を、スマホと M5Stack StopWatch で「ドラゴンレーダー」みたいに探せるようにするプロジェクトです。

- スマホ用: 出演一覧・検索・お気に入り・会場マップのビーコン・スケジュール・GPS現在地
- StopWatch用: 丸い画面にレーダー円を描き、お気に入りの子がいるブースの方角と距離感を点で表示。出番が近づくと記号とバイブで知らせる
- データは共通JSON（`data/appearances.json`）。スマホで編集してJSONを書き出し、StopWatchへ転送する

## 状態

スマホ版は Muse のスペースで運用中（116件登録、2027-01-01時点）。静的版は `web/index.html`、収集・同期・検証ツールは `tools/` に全部入っている。StopWatch版ファームウェアはこれから実装します。書き込み手順は `docs/firmware-build.md` を参照してください。

## セットアップ（使う人向け）

1. スマホ版: `web/` の静的ページを開くか、公開URLを開く。データは `data/appearances.json` を読み込む。
2. お気に入りレベル（0なし/1気になる/2好き/3本命）を付ける。
3. StopWatch版: `docs/firmware-build.md` の手順でビルド・書き込みし、スマホからJSONを転送する（BLEまたはWiFi AP）。

## データについて

- 出演情報は公式発表・ブランド公式SNS・本人SNSなど公開情報のみ。出典URLを各レコードに付けます。
- 未発表の日時・ブース番号は推測せず `null`（未発表表示）にします。
- 未確認情報は `status: "unconfirmed"` として区別します。
- 個人情報は含みません。お気に入りレベルは利用者個人の設定なので、共有データでは0にリセットするのが原則です（このリポジトリのサンプルデータは作成者の設定を含みます）。

## ライセンス

MIT License（`LICENSE` 参照）。データの出典は各レコードの `sourceUrl` を参照してください。会場マップ画像は公式サイトのものを使う場合は出典明記と利用条件確認が必要です。このリポジトリには公式マップ画像を含めません。

## ドキュメント

- `docs/design.md` — 全体設計（スマホ／StopWatch／データ形式／同期）
- `docs/firmware-build.md` — StopWatchファームウェアのビルド・書き込み手順
- `data/schema.json` — appearances JSONスキーマ
- `tools/README.md` — 収集・同期・検証ツールと定時ジョブ定義の一覧
