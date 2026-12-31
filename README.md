# seatingplan_makoto

就労支援などの事業所で、日付・時間ごとの座席と作業場所を記録するウェブアプリ（座席表）です。紙の座席表と表計算シートの代わりに使います。

出席している人の名前を、フロア図の座席や作業場所へドラッグ（またはタップ）して配置します。初期の座席表は紙と同じ1〜24席です。座席番号ごとに施設内の作業を割り当てられ、作業は席に残ります。記録はサーバーに保存され、ログインしたアカウントのあいだで共有されます。初めて使うときは、ログイン画面の「初めて使う」に初期設定コード、管理者のユーザー名、パスワード、確認用のパスワードを入力します。コードが違うとき、確認用パスワードが違うとき、試行が多すぎるときは、それぞれ別のメッセージになります。アプリの所有者は「管理者リセット」から管理者のユーザー名とパスワードを設定し直せます。2回目からはユーザー名とパスワードだけでログインします。アカウントの追加と、ほかの人のパスワードの再設定は管理者だけができます。

拠点は「このはな」「本町」「城北」「松前」です。名簿、曜日（月〜金）の利用者出勤と職員勤務、座席の記録、卓の配置は拠点ごとに分かれます。名簿の「曜日別スケジュール」では、利用者と職員をそれぞれ曜日と時間帯の表から選べます。初期データは架空の見本で、松前に入っています。実在の氏名は入れないでください。名簿は名簿画面から、その場で取り込みます。利用者の名簿に加え、「職員勤務」シートの曜日ごとの勤務状況・開始・終了も取り込めます。Google スプレッドシートや xlsx は実行時に取り込み、このリポジトリには含めません。

Microsoft Teams に載せるためのアプリ包は `teams/zaseki-hyo-teams.zip` です。公開先のホストが他のサイトからの埋め込みを拒否する場合、Teams のタブには表示されません。

A web app (座席表) for recording who sits where, and which work area they are in, for each date and time slot. Staff sign in with a username and password, then drag or tap a name onto a floor-plan seat or a work area. Records are stored on the server and shared among signed-in accounts. The first admin is created with a setup code; only an admin adds accounts or resets someone else's password, and the app owner can reset the admin. Locations are このはな, 本町, 城北, and 松前, each with its own roster, weekday (Mon–Fri) user and staff schedules, seating records, and layout. The roster weekday tab has separate grids for users and staff. The built-in names are fictional samples on 松前. Import a roster at runtime from the roster screen (Google Sheet or xlsx), including a 「職員勤務」 workbook of staff weekday status and start/end times. Do not commit spreadsheets, uploads, or real personal names. The Teams app package is `teams/zaseki-hyo-teams.zip`.

## ローカルで起動する / Run locally

Node.js 20 以降が必要です。`DATABASE_URL` を設定しない場合、開発用のデータベース（PGlite）が `.pglite` に作られます。このフォルダは Git の対象外です。

Requires Node.js 20 or newer. When `DATABASE_URL` is unset, the app creates a local PGlite database in `.pglite`, which is gitignored.

```bash
npm install
npm run dev
```

ブラウザで http://localhost:3000 を開きます。テストは `npm test` です。

## 座席の作業

配置画面の座席表の上で、座席番号を複数選び、作業を指定して「座席表に反映」します。作業名は設定画面の「座席の作業」で拠点ごとに変えられます。施設外の作業場所（就労・支援）とは別のデータです。卓名の右に作業名を横並びで出し、席の記号と色でも見分けます。印刷でも作業名と利用者名を出します。席のない場所には自由配置の枠を置き、松前の15:00-15:30には施設内掃除の枠だけを出します。画面と印刷の氏名は苗字だけにし、同姓のときだけ名前の先頭1文字を足します。

Open http://localhost:3000. Run the tests with `npm test`.
