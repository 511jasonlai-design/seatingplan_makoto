# seatingplan_makoto

就労支援などの事業所で、日付・時間ごとの座席と作業場所を記録するウェブアプリ（座席表）です。紙の座席表と表計算シートの代わりに使います。

出席している人の名前を、フロア図の座席や作業場所へドラッグ（またはタップ）して配置します。記録はサーバーに保存され、同じアプリを開ける職員のあいだで共有されます。

初期データは架空の見本です。実在の氏名は入れないでください。名簿は名簿画面から、その場で取り込みます。表計算ファイルやアップロードデータはこのリポジトリに含めません。

A web app (座席表) for recording who sits where, and which work area they are in, for each date and time slot. Staff drag or tap a name onto a floor-plan seat or a work area. Records are stored on the server and shared with anyone who can open the app. The built-in names are fictional samples. Import a roster from the roster screen when you use it. Do not commit spreadsheets, uploads, or real personal names.

## ローカルで起動する / Run locally

Node.js 20 以降が必要です。`DATABASE_URL` を設定しない場合、開発用のデータベース（PGlite）が `.pglite` に作られます。このフォルダは Git の対象外です。

Requires Node.js 20 or newer. When `DATABASE_URL` is unset, the app creates a local PGlite database in `.pglite`, which is gitignored.

```bash
npm install
npm run dev
```

ブラウザで http://localhost:3000 を開きます。テストは `npm test` です。

Open http://localhost:3000. Run the tests with `npm test`.
