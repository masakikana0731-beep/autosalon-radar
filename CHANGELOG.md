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

- 担当: あゆみん
- 変更: `stopwatch-declaration.md` に「あゆみんとの開発連携」節を追加し、`docs/handoff.md` の現在の状態を2026-12-21へ更新（リポジトリのデータ81件がスペース側87件より古いこと、作戦タブ／レーダーモード追加、BLE仕様の確定手順を明記）。
- 理由: まさきの指摘どおり、宣言文がスマホ↔StopWatchの連携中心で、あゆみん↔PC側Claudeの開発連携（触る場所の分担、受け渡しの置き場、質問の書き方、監視スクリプト禁止）が具体的に書かれていなかったため。
