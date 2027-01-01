---
id: autosalon-git-sync-check
title: オートサロンGitHub同期チェック
enabled: true
owner: goal:2027
mode: task
schedule:
  kind: daily
  timezone: '@user.current'
  time: 22:08:48
metadata:
  tags: [cron:timing-window-start:22:05:00, cron:timing-window:1800s]
  presentation_locale: ja-JP
---
オートサロン出演データのGitHub同期が止まっていないか、独立チェックとして毎晩確認する。

1. スペース「【車】オートサロン当日ナビ」（slug: che-otosaron2027-konpanionguan-li）の listappearances で全件数を取得する。
2. GitHubリポジトリ masakikana0731-beep/autosalon-radar の data/appearances.json を読み、appearances の件数と updatedAt を確認する。
3. 件数が一致し updatedAt が当日前後なら、報告せず終了する。
4. 不一致・古い場合は、スペース全件を ~/workspace/autosalon-radar/data/appearances.json の既存形式へ変換して書き出し、/opt/hatch/bin/github push-files で data/appearances.json だけを main へpushし、push後にGitHub側で再確認する。直したら「スペース○件／GitHub○件→○件に同期、コミット○○」と短く報告する。
5. pushできない・確認できない場合は、理由と具体的なエビデンス（エラー文言・画面表示・件数）を必ず報告する。「保留のまま」で終わらせない。
6. 2027年1月18日以降はこのチェックを終了し、このジョブを無効化してその旨を報告する。
