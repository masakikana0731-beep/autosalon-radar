# web — スマホ版（静的ページ）

`index.html` が `../data/appearances.json` を読んで一覧・検索・日付/お気に入り絞り込みを表示する。
ローカル確認: リポジトリ直下で `python3 -m http.server` を実行し、`/web/` を開く。

スマホ版の本運用は Muse スペース「【車】オートサロン当日ナビ」（作戦タブ・レーダーモード・GPS等）で、こちらはリポジトリ単体で動く移植版の土台。設計は `docs/design.md`、データ操作アクション一覧は `tools/README.md` を参照。
