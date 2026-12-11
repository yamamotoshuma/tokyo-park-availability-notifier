# Tokyo Park Availability Notifier

都立公園スポーツレクリエーション予約システム、板橋区公共施設予約システムの空き状況検索と、東京スカイツリーグの対戦募集検索を定期実行し、対象が見つかったら Discord に通知するバッチです。

予約・申込操作は行いません。検索結果を読み取り、通知だけを送ります。

## 予約開始ルール

公式案内では、空き施設予約は「利用前月の22日0:00から利用開始時刻まで」の先着順受付です。

このため、デフォルト設定では当月の第1・第3・第5土曜日を対象にし、当日が22日以降の場合だけ翌月の第1・第3・第5土曜日も対象に含めます。第5土曜日が存在しない月は自動で除外します。

参照: https://www.tokyo-park.or.jp/park/sports/h-reserv/index.html

## 板橋区・小豆沢野球場の予約開始ルール

小豆沢野球場は、利用月の2か月前の5日9:00から予約できます。ただし、1月に開始する3月利用分だけは1月6日9:00開始です。

都立公園の22日ルールとは別に判定し、予約開始日時を迎えた月だけ、第1・第3・第5土曜日を検索します。第5土曜日が存在しない月は自動で除外します。A面・B面の空き枠を取得し、デフォルトでは19:00以降に始まる枠を通知しません。

参照: https://www.city.itabashi.tokyo.jp/bunka/1005245/kashikiri/1005273.html

施設が休場・予約停止中の場合、予約画面の「施設を利用できません」を空きとして扱わず、検索自体は次回以降も継続します。

## スカイツリーグ検索ルール

デフォルト設定では、対戦募集掲載済みの「募集中（グランド有り）」から、募集形式 `LG` の当月第1・第3・第5土曜日を対象にします。

当月の対象土曜日の残りが `includeNextMonthWhenRemainingTargetDatesAtMost` 以下になったら、翌月の第1・第3・第5土曜日も対象に含めます。デフォルトは `2` です。第5土曜日がない月は対象土曜日が第1・第3だけになるため、月初から翌月分も検索します。

対象地域は `skytreeLeague.targetAreas` で変更できます。デフォルトは北区、板橋区、練馬区、豊島区、文京区、千代田区、新宿区、中野区、杉並区、埼玉県です。空配列の場合は地域で絞り込みません。

当日から `skytreeLeague.excludeWithinDays` 日以内の募集は通知しません。デフォルトは `7` です。

募集形式は `skytreeLeague.competitionTypes` で変更できます。デフォルトは `["LG"]` です。空配列の場合は募集形式で絞り込みません。

開始時刻が `skytreeLeague.excludeStartingAtOrAfter` 以降の募集は通知しません。デフォルトは `"19:00"` です。`null` の場合は開始時刻で絞り込みません。

募集チームが `skytreeLeague.excludedHostTeams` に含まれる募集は通知しません。デフォルトは `["ORDERMADEBASEBALLclub"]` です。大文字・小文字・空白の違いは無視します。空配列の場合はチーム名で絞り込みません。

`skytreeLeague.excludeDatesWithOwnTeamActivity` が `true` の場合、管理画面の全募集区分から `skytreeLeague.ownTeamNames` がグランド取得チームまたは対戦申込チームになっている日付を検知し、その日のスカイツリーグ募集と都立公園空き枠をすべて通知対象外にします。デフォルトは有効で、自チーム名は `["ORDERMADE BASEBALL CLUB"]` です。大文字・小文字・空白・全角半角の違いは無視します。

「募集終了」に将来日程があり、自チームが対戦申込チームとして表示されている場合も自チーム関与日として除外します。

都立公園も開始時刻が `tokyoParks.excludeStartingAtOrAfter` 以降の空き枠は通知しません。デフォルトは `"19:00"` です。`null` の場合は開始時刻で絞り込みません。

## Setup

```bash
npm install
cp config/availability.config.json.example config/availability.config.json
cp secrets/notifications.local.json.example secrets/notifications.local.json
```

`secrets/notifications.local.json` に Discord webhook URL とスカイツリーグの認証情報を設定します。
都立公園と板橋区のうち `tokyoParks.privateNotificationDates` に `YYYY-MM-DD` で指定した日付の空きを `discordTokyoParks.webhookUrl` に送ります。`notifications.privateParkLatestEndTime` を指定すると、その時刻までに終わる枠だけが個人用になります。個人用Webhookが未設定でも共有先への代替送信はしません。それ以外の空きと試合募集は従来の `discord.webhookUrl` を使います。

板橋区の臨時検索日は `itabashi.extraSearchDates`、日別の主施設は `itabashi.facilityByDate`、同日の追加施設は `itabashi.additionalFacilitiesByDate` に設定します。追加施設は施設選択画面の `facilityName` と `facilityGroupLabel` の組で指定します。

臨時の個人通知は、対象日を両方の検索対象に入れた上で `notifications.focusedParkSearchDate` に設定し、`npm start -- --focused-park-search=YYYY-MM-DD` をスケジューラーから起動します。通常は対象日の日本時間7:00から17:00前だけ動作します。前日から検索する場合は `notifications.focusedParkSearchUntil` にタイムゾーン付きの終了日時を指定します。臨時検索中は通常バッチから同じ枠を送らず、終了後も臨時検索の通知履歴を参照します。

通常の土曜以外も都立公園だけ定期検索したい場合は、`tokyoParks.extraSearchDates` に `YYYY-MM-DD` 形式の日付を追加します。過去日は無視します。
通知や履歴更新なしで都立公園だけをその場で確認するには、ビルド後に `npm start -- --tokyo-parks-search=YYYY-MM-DD` を実行します。

```json
{
  "discord": {
    "webhookUrl": "SET_LOCALLY"
  },
  "discordTokyoParks": {
    "webhookUrl": "SET_LOCALLY"
  },
  "skytreeLeague": {
    "userId": "SET_LOCALLY",
    "password": "SET_LOCALLY"
  }
}
```

## Run

1回だけ実行:

```bash
npm run build
npm start
```

1時間ごとに常駐実行:

```bash
npm run build
npm run watch
```

間隔を変える場合:

```bash
CHECK_INTERVAL_MINUTES=30 npm run watch
```

cron や systemd timer で `npm start` を約20分ごとに起動して運用できます。
実行が重複しないよう、次回起動までに処理が完了することをログで確認してください。

## Duplicate Prevention

通知済みの空き枠は `data/notified.json` に保存します。

同じ都立公園・板橋区施設の `公園 / 施設 / 種目 / 日付 / 時間帯`、または同じスカイツリーグ募集 ID は再通知しません。過去日の通知履歴は次回実行時に自動で整理されます。

## Default Search

- 種目: 野球
- 公園: 浮間公園、城北中央公園、赤塚公園、光が丘公園、石神井公園A/B、大泉中央公園
- 施設: 野球場
- 対象日: 当月の第1・第3・第5土曜日、22日以降は翌月も追加
- 都立公園開始時刻: 19:00以降は対象外
- 板橋区施設: 小豆沢野球場 A面・B面
- 板橋区施設対象日: 予約開始済みの当月から2か月先までの第1・第3・第5土曜日
- 板橋区施設開始時刻: 19:00以降は対象外
- スカイツリーグ: 募集中（グランド有り）
- スカイツリーグ対象日: 当月の第1・第3・第5土曜日、残り対象土曜日が2以下なら翌月も追加
- スカイツリーグ対象地域: 北区、板橋区、練馬区、豊島区、文京区、千代田区、新宿区、中野区、杉並区、埼玉県
- スカイツリーグ募集形式: LG
- スカイツリーグリードタイム: 当日から7日以内は対象外
- スカイツリーグ開始時刻: 19:00以降は対象外
- スカイツリーグ除外チーム: ORDERMADEBASEBALLclub
- 自チーム関与日: 自チームが募集側または申込側の日は、スカイツリーグ募集・都立公園空き枠ともに対象外

## Dry Run

Discord送信せずに結果だけ確認したい場合は、`config/availability.config.json` の `notifications.dryRun` を `true` にしてください。
