# Ole Board Browser

Ole Board Browserは、5ch互換の掲示板を読むためのAndroid向けブラウザーです。板のお気に入り、レス検索・返信ツリー、NGルール、画像・動画ビューアー、DATのオフライン閲覧を利用できます。したらば・まちBBS・open2chなどの専用形式と、Web向けの実装もあります。

| やりたいこと | 参照先 |
| --- | --- |
| Androidにインストールする | [端末に合うAPKを選ぶ](#githubでapkを取得する) |
| 最初の掲示板を登録して読む | [はじめて使うとき](docs/boards-and-threads.md#はじめて使うとき) |
| 設定を別の端末へ移す | [設定の書き出しと復元](docs/storage-and-backup.md#設定の書き出しと復元) |
| スレッドを手元に保存する | [DATアーカイブの使い方](docs/storage-and-backup.md#datアーカイブの使い方) |
| 検索・投稿・表示設定などを調べる | [機能別ドキュメント](docs/README.md) |
| 投稿・画像表示・返信通知で困ったとき | [症状から確認する](docs/README.md#困ったとき) |
| 手元で起動して変更を試す | [開発環境を準備する](#開発)・[変更箇所とテストを探す](docs/specification.md#変更箇所とテストを探す) |
| ソースの構成や処理の流れを調べる | [仕様の概要](docs/specification.md)・[アルゴリズム索引](docs/algorithms.md) |

## GitHubでAPKを取得する

GitHubリポジトリの「Releases」から対象のリリースを開き、「Assets」にあるAPKを **1つだけ** ダウンロードしてインストールしてください。多くのAndroidスマートフォン・タブレットでは **`ole-board-browser-arm64-v8a.apk`** を使います。

| Androidが対応するCPU（ABI） | ダウンロードするAPK |
| --- | --- |
| 64ビットARM | `ole-board-browser-arm64-v8a.apk` |
| 32ビットARM | `ole-board-browser-armeabi-v7a.apk` |
| 64ビットx86（主にエミュレーター） | `ole-board-browser-x86_64.apk` |
| 32ビットx86 | `ole-board-browser-x86.apk` |

PCで端末のABIを調べるには、`adb devices -l` で対象のシリアルを確認し、`adb -s <serial> shell getprop ro.product.cpu.abilist` を実行します。表示順に見て、表にある最初のABIを選んでください。各APKにはそのCPU用のネイティブライブラリだけが入り、単体でインストールできます。

## 開発

使用するNode.jsとnpmは [mise.toml](mise.toml) に、依存関係は `package-lock.json` に固定しています。[mise](https://mise.jdx.dev/) をインストールし、リポジトリのルートで次を実行します。初回に設定の信頼を求められた場合は、上記の `mise.toml` の内容を確認し、同じ場所で `mise trust` を実行してください。

```bash
mise install
mise exec -- npm ci
mise exec -- npm run web
```

ブラウザーでターミナルに表示されたURLを開きます。初回の画面操作は [はじめて使うとき](docs/boards-and-threads.md#はじめて使うとき) を参照してください。起動中にソースを保存すると変更が反映されます。終了は `Ctrl+C` です。

`mise exec -- npm start` はExpoの開発サーバーを起動します。Androidには独自ネイティブモジュールがあるため、端末でアプリ全体を確認する場合は、このプロジェクトから生成したAPKを使います。

ExpoのAPIや設定は [Expo SDK 57 リファレンス](https://docs.expo.dev/versions/v57.0.0/) を参照してください。

## 自動検証

```bash
mise exec -- npm run check
```

Nodeテスト、TypeScript、依存構造、Biome、ライセンス情報を順に確認します。個別テストの実行方法は [開発と検証](docs/testing.md#自動検証) を参照してください。

## Androidで検証・配布する

署名済みAPK・AABを作るためのツール、EAS認証、CPU別APKを公開するGitHub Actionsの設定は [Androidビルド](docs/testing.md#android) にあります。実機でのデータの扱いや操作記録は [実機確認](docs/testing.md#実機確認) を参照してください。

## アプリの更新

アプリはAPKやAABに同梱したコードで起動します。新しいAPKの上書きインストール、またはGoogle Play経由で更新します。起動時のOTA更新は廃止しました。

## ライセンス

Copyright © 2026 patatan。Ole Board Browserのコードと本プロジェクトが作成したドキュメントは、GNU General Public License 第3版（`GPL-3.0-only`）で配布します。条件に従って複製、改変、再配布できます。適用法令で認められる範囲で無保証です。[ライセンス全文](LICENSE)

アプリではメニューの「ライセンス」→「GPL第3版の全文を読む」から本文を確認できます。同じ画面の「第三者ライセンス」には、依存ライブラリや同梱フォントに適用される条件と著作権表示があります。

### ビルドしたアプリを再配布するとき

APK、AAB、Webビルドをダウンロード配布する場合は、配布ページに、そのビルドに対応する完全なソースを追加料金なしで取得できるリンクを掲載します。リリースごとのタグまたはアーカイブを使い、受け取った人が同じバージョンを特定できるようにしてください。対応するソースには、自分で加えた変更、ネイティブモジュール、パッチ、依存関係の固定情報、ビルドやインストールに必要なスクリプトとソースも含めます。[ビルド手順](docs/testing.md#android)

改変版を配布するときは、アプリ全体を同じGPL第3版で提供します。変更した旨と変更日を明記し、GPL本文、著作権表示、第三者のライセンスと通知を添えてください。同梱するTextar Light、AndroidX Emoji2、Cronetの表示は [assets/licenses](assets/licenses) にあります。配布方法ごとの条件は [GPL第4〜6条](LICENSE) を参照してください。
