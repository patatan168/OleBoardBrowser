# 仕様の概要

Ole Board BrowserはExpo SDK57・React Nativeで作るAndroid向け掲示板ブラウザです。Web向け実装も含みます。独自ネイティブモジュールがあるため、Androidの全機能をExpo Goだけで確認することはできません。

機能ごとの詳細な仕様とアルゴリズムは[機能別の目次](README.md)を参照してください。各ページに既定値・上限・例外・保存内容と失敗時の動作を記載しています。

## 構成

| 場所 | 役割 |
| --- | --- |
| [src/app](../src/app) | 画面の入口、Web用API |
| [src/components](../src/components) | 一覧・スレッド・投稿・設定などの画面と操作 |
| [src/functions](../src/functions) | 通信、DAT解析、検索、保存、設定の検証 |
| [modules](../modules) | Androidの文字コード変換、文字計測、スクロール補助など |
| [plugins](../plugins) | Androidプロジェクト生成時の設定 |
| [scripts](../scripts) | ビルド、自動テスト、実機検証の補助 |

## 変更箇所とテストを探す

起動時のテーマ・フォント・バックグラウンド処理は [_layout.tsx](../src/app/_layout.tsx) が準備します。掲示板・板・スレッドの切り替えは [index.tsx](../src/app/index.tsx) が管理します。ソース内の `@/` は `src/` を指し、`@/assets/` はルートの `assets/` を指します。

| 変更したい動作 | 読み始める場所 | 最初に実行するテスト |
| --- | --- | --- |
| 掲示板を選んだときに表示する板一覧 | [ホームの一覧操作](../src/components/home/useHomeCatalogActions.ts) から [メニューの取得・解析](../src/functions/board/fetchBoards.ts) を呼ぶ | [メニューの入力と期待する板一覧](../src/functions/board/fetchBoards.test.mjs) |
| スレッドを開いたときのレスの読み込み | [useThreadLoader](../src/components/thread/useThreadLoader.ts) が保存済みDATを読み、[更新データの取得](../src/functions/dat/fetchDat.ts) と解析を画面に接続する | [読み込みと画面状態](../src/components/thread/useThreadLoader.test.mjs) |
| 設定画面のカテゴリ・検索語 | [SourceManager](../src/components/source/SourceManager.tsx) が表示するカテゴリ名と検索項目を [settingsCatalog](../src/components/source/settingsCatalog.ts) で定義する | [設定項目の検索](../src/components/source/settingsCatalog.test.mjs) |
| 投稿フォームから掲示板へ送る内容 | [PostComposer](../src/components/post/PostComposer.tsx) が入力を受け取り、[postBbs](../src/functions/post/postBbs.ts) が投稿要求を扱う | [投稿時の通信と応答判定](../src/functions/post/postBbs.test.mjs) |

各行のテストは [ファイルを指定して実行](testing.md#自動検証) できます。表示や端末操作を変えた場合は、続けて [Web](testing.md#web) または [Androidの開発用ビルド](testing.md#開発用ビルド) で同じ操作を試してください。

### 例：設定検索の別名を追加する

1. 設定画面の「設定を検索」に `wallpaper` と入力すると「背景画像・透明度」が見つかります。この表示名で [設定項目の定義](../src/components/source/settingsCatalog.ts) を探すと、検索に使う `keywords` と、選択時に開く `section` が同じ項目にあります。
2. 例えば「背景写真」でも探せるようにするには、まず [既存の検索テスト](../src/components/source/settingsCatalog.test.mjs) に、`searchSettings("背景写真")` で「背景画像・透明度」が返るケースを加えます。
3. `mise exec -- npm run test:file -- src/components/source/settingsCatalog.test.mjs` を実行して追加したケースが失敗することを確認します。項目の `keywords` に「背景写真」を追加して同じテストを再実行します。最後にWebの設定画面で「背景写真」と入力し、表示された「背景画像・透明度」を押してテーマ設定が開くことを確認します。

## 対応範囲

標準DATとBBSMENUに加え、したらば・まちBBS・open2chなどの専用形式とURL処理を備えます。認証、規制、公開範囲、サーバー側の仕様変更によって、実際の接続・投稿が利用できない場合があります。形式への実装対応と実サービスでの成功を同一視しません。

Android・Webでは通信、保存、画像再生、投稿、権限などに違いがあります。各機能ページで条件を区別します。リポジトリの実装、配布済みアプリのバージョン、実機で確認した範囲も別です。

## 更新と開発

アプリは同梱コードで起動し、OTA更新は行いません。更新は新しいAPKのインストール、またはAABのストア配布で行います。ビルド手順は[ルートREADME](../README.md)、検証方法は[開発と検証](testing.md)を参照してください。
