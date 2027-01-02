# tools — 収集・同期・検証ツール一式

データ（`data/appearances.json`）だけでなく、運用に使うツールも全部このリポジトリに入れる方針（2027-01-01 まさき指示）。

## スクリプト

- `validate_appearances.py` — `data/appearances.json` の検証（必須キー・型・重複・出典・時刻形式）。push前に実行する。
  - `python3 tools/validate_appearances.py`
- `export_appearances.py` — スペースの `listappearances` 出力JSONを `data/appearances.json` 形式へ変換して書き出す。
  - `python3 tools/export_appearances.py <出力JSON>`
- `sync_check.py` — 2つの appearances.json の件数・updatedAt を比べる（スペース側 vs GitHub側）。
  - `python3 tools/sync_check.py <A.json> <B.json>`

## 定時ジョブ定義（cron/）

Muse側で動いている収集・同期ジョブの定義コピー。個人識別子（chat_id等）は除去済み。

- `cron/auto-salon-2027-collect.md` — 毎晩21時台の情報収集＋GitHubへ `data/appearances.json` をpush
- `cron/autosalon-git-sync-check.md` — 毎晩22時台の独立チェック（スペース件数とGitHub件数を比べ、ずれていれば同期）
- `cron/auto-salon-2027-eventday-hourly.md` — 当日（1/15〜17）1時間ごとの収集

## 収集ログ

- `collect-log.md` — 毎晩の収集で何を追加したかの記録

## スペース側アクション（スマホ版アプリのデータ操作）

スマホ版は Muse スペース「【車】オートサロン当日ナビ」（slug: `che-otosaron2027-konpanionguan-li`）で運用中。
データ操作はスペースの公開アクション経由（コード本体は Muse プラットフォーム側で、リポジトリへは移植版を `web/` に置く）。

- `listappearances` — 全件取得（日付・登場時間順）
- `importappearances` — 収集結果の一括投入（重複は更新、お気に入りは下げない）
- `createappearance` / `updateappearance` / `deleteappearance` — 1件追加・更新・削除
- `setfavoritelevel` / `togglefavorite` — お気に入りレベル（0なし/1気になる/2好き/3本命）
- `setvisited` — 「見た」チェック
- `seedinitialdata` — 初期データ投入（空のときだけ）

## 同期の流れ

1. 毎晩の収集ジョブがスペースへ追加・更新し、全件を `data/appearances.json` へ書き出してGitHubへpushする。
2. 独立チェックが件数と updatedAt を比べ、ずれていれば同期し直して報告する。
3. ツール類（この `tools/`、`web/`、ジョブ定義）を変えたときも同じリポジトリへpushする。データだけ同期してツールを置き去りにしない。
