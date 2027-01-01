# original-app — Museスペース本体ソース（verbatimコピー）

## 出典

- スペース名: 【車】オートサロン当日ナビ
- slug: `che-otosaron2027-konpanionguan-li`
- コピー日: 2027-01-01（JST）
- コピー方法: スペース本体のソース一式を、相対パスを保持してそのままコピー。
  簡易版への書き直し・要約・コードの書き換えはしていない。
  作戦タブ、レーダーモード、地図、スケジュール、GPS、詳細カードの
  画面コード（`client/src/App.tsx`、6,277行）とCSS
  （`client/src/theme.css`）もそのまま含まれている。
- コピー元・コピー先の全ファイルについて sha256 照合済み（下記一覧）。
  秘密情報スキャン（APIキー・トークン・パスワード・秘密鍵等のパターン）も
  実施し、ヒットなし。

## 注意: 単体ではビルドできない（読解・移植用）

このアプリは Muse スペースのランタイム前提で作られている。
`@hatch/space-sdk` に依存し、`package.json` には
`file:/opt/hatch/...` や `file:/home/hatch/workspace/space-deps/...` の
ようなローカル file: 参照がそのまま入っているため、
このリポジトリ単体ではビルドできない。
ここにあるのは読解・移植用の原本コピーである。

出演データ自体はここには含まれない（データベースは除外。下記参照）。
データはリポジトリの `data/appearances.json` 側が正。

## icon.webp について（バイナリのため base64 で収録）

`icon.webp`（28,518 bytes、sha256
`c0310da5c5bbd8cf8e60426b49f43c9497dea11b796000817751c64cd01d56c5`）は
バイナリファイルで、GitHub への push 経路（UTF-8 テキストのみ）では
そのまま送れなかった。そのため中身を一切変えずに base64 化した
`icon.webp.base64.txt` として収録している。復元は次のとおり:

```sh
base64 -d icon.webp.base64.txt > icon.webp
sha256sum icon.webp   # 上記 sha256 と一致すること
```

それ以外の24ファイルはすべてテキストで、verbatim のまま収録している。

## 収録ファイル（25ファイル＋このREADME＋iconのbase64）

```
91dcc9f60559d38057b72738fa0e666e8a43f96b522bc50c21065813b32fd194  AGENTS.md (1068 bytes)
6e31cc60d315259266732fa7fe5e9d11d32b15a1080617afff9e6bd4c0d0ed0a  DATA-PLAN.md (12812 bytes)
f83b72c4893adc5f9e41d59948ddb36b297d1640b300e5e6798273c10d5fed9f  bun.lock (19841 bytes)
77c99038fe2cbbdb274e3b324fc20cd0a02a3d3c1db2674d8703e0d2c8b7145e  bunfig.toml (497 bytes)
23bb5b4f8ea05b04f5a170659ef75660bc69e7f42dfa80880120b724bb965b5b  package.json (1195 bytes)
8078200cd49c664335757a579dbda6c6b6421c9e28c89c0dba7a5c4c6ce51bf9  space.json (352 bytes)
1000b5fb48cee172a53a1ad37c821330b3f48b227f4fc580070b393e1d80ba1f  tsconfig.base.json (635 bytes)
c0310da5c5bbd8cf8e60426b49f43c9497dea11b796000817751c64cd01d56c5  icon.webp (28518 bytes)
e828666e5d505cbc481c7ddddd0d16000832fc26faf4177f3e312db2fdf1c4cc  client/build.mjs (361 bytes)
8ec208056ff5b45626a639271a4ab48ed517cf3ca112420e0e74307b476ab719  client/index.html (639 bytes)
d9cc6609a832013b9cdb0d81c0c997a426e20b94c93fee3fa1472916bb42c971  client/tsconfig.json (430 bytes)
784c2f7d56d6401f26e06c8dbf03439900d19c916a34c30b34c63f2b463f738b  client/src/App.tsx (262300 bytes)
b37eff4d0ae161ae983d7fe49eab48f352dd64b832deb93d6298d7e689885f69  client/src/api.ts (935 bytes)
300d8cb852036ce595743f0941fe91a34f16714730d40718ff6712e6d9253b2a  client/src/main.tsx (1151 bytes)
6f445a75eeda201c7053777a048fa1be5662a9c4be9a8ed600aee19b1f215ad3  client/src/theme.css (5815 bytes)
f26e92bb0f122f3a3ac16813a4f58ff787703a2f030aa3a630de4dba0a9d3919  client/src/globals.d.ts (94 bytes)
9d68951aa0af90d3d1dbebca9a328390c8bad8ddeea94be735878fe86724cab8  client/src/assets/makuhari-floormap.svg (522966 bytes)
5698f6c130a85287640ab69e8ea859d49aba21266333a68494afc52e92c335a5  server/tsconfig.json (343 bytes)
be744890e3875959acab646f9d3fbf75da85092608a201703d695b87e4e56d64  server/src/actions.ts (16008 bytes)
bdd13d959d408ea1df4e46a8ef647021f063100013c9eea7fb1839d8d3873ee7  server/src/schema.ts (1661 bytes)
9d0ce3a4104592ad945fa542a9a987544fd27f214e2214f15af1b9d1c38ea8f4  drizzle/0001_initial.sql (265 bytes)
a4d92ab7e389c2089cc86520bea87914d93151f7e42c67a4d48cbb09fdbb8697  drizzle/0002_appearances_table.sql (504 bytes)
583b7a4e98f05840a1b39bf3220283463fa1611ef723dae3a514a31199e16738  drizzle/0003_favorite_level.sql (168 bytes)
b173eddb2c54f3c78a0e0ae289e7d8685aa503929b5452d258efb6b7d49d2af1  drizzle/0004_add_visited_at.sql (55 bytes)
0a2c5365528d38e2d749e2ea5b5c4b2d688487f7a7b2c8d02099ca553fd14fc9  drizzle/meta/_journal.json (627 bytes)
```

## 除外したもの

- `app.db` / `app.db-shm` / `app.db-wal`（ユーザーデータ）
- `node_modules/`
- `audits/`（監査スクリーンショット等）
- `.space-build/`、`.space-build-cvm/`、`client/dist*/`、`server/dist/`
  （ビルド成果物）
- `.harness/`（プラットフォーム側のメタデータ）
