# 年収計算表 Web版(iPhone・ブラウザ) セットアップ手順

Windows版と同じ計算(年収見込み・手取り・年末調整・副業の確定申告・手続きガイド・シミュレーター)を、
iPhone の Safari と PC のブラウザで使えるようにしたものです。ビルド不要の HTML/CSS/JS(PWA)。

- 公開URL(公開設定後): `https://yusaka-debug.github.io/annual-income-web/`
- データは端末の中(と、設定した場合は自分の Google スプレッドシート)だけに保存されます。
  公開されるのはアプリのコードだけで、給与のデータは含まれません。
- PDF の読み取りは端末の中で行います(外部に送りません)。初回だけ PDF・文字認識の部品をダウンロードします。

## 1. GitHub Pages で公開

このリポジトリ(annual-income-web、公開)は、非公開リポジトリ annual-income-calc の `web/` フォルダを
そのまま写したものです。開発は annual-income-calc 側で行い、`web/` の中身をここへコピーして push すると、
GitHub Pages(main ブランチの直下)にそのまま公開されます。
(annual-income-calc にはテスト用の個人情報が含まれるため、公開しないこと)

## 2. Google スプレッドシート同期(Apps Script)

のりもの維持費とは **別に** 作ります(同じ URL を使うと記録が混ざるため、アプリ側で弾くようにしています)。

1. Google ドライブで新しいスプレッドシートを作る(例: `年収計算表_DB`)。共有はしない
2. **拡張機能 → Apps Script** を開き、`コード.gs` の中身を [`gas/Code.gs`](gas/Code.gs) に置き換えて保存
3. **プロジェクトの設定 → スクリプト プロパティ** に `TOKEN` = 合言葉(アプリの設定画面のサイコロで作れます)
4. 関数 `setup` を選んで **実行**(初回は権限を承認)→ `records` シートができる
5. **デプロイ → 新しいデプロイ → ウェブアプリ**、実行ユーザー: **自分**、アクセス: **全員**
6. 表示された `https://script.google.com/macros/s/…/exec` を、アプリの **設定 → クラウド同期** に合言葉と一緒に入れて「今すぐ同期」

> Code.gs を直したときは **デプロイを管理 → 編集 → 新バージョン** で更新(URL は変わらない)。

## 3. iPhone のホーム画面に追加

1. iPhone の Safari で公開URLを開く → 共有ボタン → **ホーム画面に追加**
2. PC のアプリで **設定 → QRコードを表示**、iPhone のアプリで **QRコードを読み取って設定** → 自動で同期

## 4. Windows版のデータを移す

PC のブラウザでアプリを開き、**設定 → Windows版のデータを取り込む** で、exe と同じフォルダの
`income_data.json`(明細・副業・本人家族)と `income_calc_settings.json`(料率)を選ぶ(画面へのドラッグ＆ドロップでも可)。
同期すれば iPhone にも反映されます。

逆に **Windows版用に書き出す** で作った 2 つのファイルを exe と同じフォルダに置けば、Windows版でも同じデータを見られます。

## Windows版との違い

- 請求書・領収書は PDF に加えて **写真** も取り込めます(iPhone で撮影 → 文字認識)
- スキャンした PDF・写真の文字認識は Windows の OCR ではなく Tesseract.js(端末内)。読み間違いがあるので確認画面で必ず直してください
- 給与明細は文字が選べる PDF のみ(Windows版と同じ)。iPhone では「ファイル」アプリから選びます

## テスト・更新

- 計算・読み取りのテスト: `node web/tests/calc.test.mjs`(Windows版 tests/Program.cs と同じ期待値)
- 更新時は `web/sw.js` の `VERSION` と `web/js/data.js` の `APP_VERSION` を上げる
