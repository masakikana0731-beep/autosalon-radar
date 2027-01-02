---
id: auto-salon-2027-collect
title: オートサロン2027情報収集
enabled: true
owner: goal:2027
mode: task
schedule:
  kind: daily
  timezone: '@user.current'
  time: 21:22:27
metadata:
  tags: [cron:timing-window-start:21:00:00, cron:timing-window:3600s]
  presentation_locale: ja-JP
---
東京オートサロン2027（2027年1月15日〜17日、幕張メッセ）のコンパニオン・モデル出演情報を収集する。ウェブ検索とSNS検索で「東京オートサロン2027 出演」「オートサロン2027 コンパニオン ブース」等の角度を複数回し、新しく発表された出演者・ブース名・ホール・ブース番号・出演日・登場時間・イベント時間を拾う。出典URLが確認できたものだけを、スペース「【車】オートサロン当日ナビ」（slug: che-otosaron2027-konpanionguan-li）のデータ投入用アクション（artifact.list_actionsで確認）へ追加・更新する。既存データと重複させず、登場時間が未発表なら推測で埋めず未発表のままにする。

収集のたびに、スペースの全件（listappearances）を ~/workspace/autosalon-radar/data/appearances.json の既存形式（version/event/updatedAt/note/appearances、各項目 id/personName/boothName/boothNumber/hall/eventDate/startTime/endTime/eventTitle/favoriteLevel/status/sourceUrl/note/lat/lng）へ変換して書き出し、GitHubリポジトリ masakikana0731-beep/autosalon-radar の main ブランチへ data/appearances.json だけを push する（/opt/hatch/bin/github push-files、paths-fileはNUL区切りで data/appearances.json のみ）。push後はGitHub側でファイルが更新されたことを確認する。pushできない場合は理由とエビデンスを報告に含める。勝手に更新を止めない。

あわせて、まさきが投票で応援している木村楓さんを含む「1アカウント レースアンバサダーアワード2026表彰式」（2027年1月16日、東京オートサロン2027メインステージ。公式出典 https://www.galsparadise.com/news/26raa_finalist20 ）の開始・終了時刻とメインステージのタイムテーブルが公式に発表されていないか毎回確認する。時刻が発表されたら、木村楓さん／メインステージ／2027-01-16としてアプリへ追加・更新し、その時刻を報告する。未発表の間は時刻を推測しない。

チケットは公式サイトでオンライン販売のみ・会場販売なし（1月15日14:00〜19:00 ¥4,000、1月16日9:00〜19:00 ¥3,000、1月17日9:00〜18:00 ¥3,000。公式出典 https://www.tokyoautosalon.jp/2027/ticket-en/ ）。公式チケットページで完売や販売終了などの変化を確認したら報告する。変化がなければチケットについては報告しない。

新しい情報があった日だけ、追加した人数と主な名前、GitHubへpushした件数を短く報告する。新着がなければ報告しない。2027年1月18日以降は収集を終了し、このジョブを無効化してその旨を報告する。
