---
id: auto-salon-2027-eventday-hourly
title: オートサロン2027当日1時間ごと収集
enabled: true
owner: goal:2027
mode: task
schedule:
  kind: interval
  timezone: Asia/Tokyo
  at: 2026-12-17T10:35:49
  every: 1h
metadata:
  tags: [cron:automatic-interval-anchor]
  presentation_locale: ja-JP
---
東京オートサロン2027当日の情報収集。実行日が2027年1月15日・16日・17日のいずれでもない場合は、何もせず静かに終了する（報告しない）。

当日の場合は、ウェブ検索とSNS検索で当日のコンパニオン・モデル登場時間、イベント時間、タイムテーブル変更を拾い、出典URLが確認できたものだけをスペース「【車】オートサロン2027 コンパニオン管理」（slug: che-otosaron2027-konpanionguan-li）のデータ投入用アクション（artifact.list_actionsで確認）へ追加・更新する。既存データと重複させず、未発表の時間は推測で埋めない。木村楓さんを含むレースアンバサダーアワード表彰式（2027年1月16日メインステージ）の時刻発表・変更も確認する。

新しい情報があったときだけ、追加・変更した人数と主な名前・時刻を短く報告する。新着がなければ報告しない。2027年1月18日以降はこのジョブを無効化してその旨を報告する。
