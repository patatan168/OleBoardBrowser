# 開発と検証

各機能の仕様とアルゴリズムは[機能別の目次](README.md)を参照してください。

## 自動検証

```bash
mise exec -- npm ci
mise exec -- npm run check
```

`check`はNodeテスト、TypeScript、依存構造、Biome、ライセンス情報の整合性を順に実行し、失敗時に止まります。`scripts/run-tests.mjs`が`plugins`・`scripts`・`src`以下の`.test.mjs`を再帰的に収集します。板一覧の解析を変更した場合は、該当するテストだけを次のように実行できます。複数のファイルを空白区切りで指定することもできます。

```bash
mise exec -- npm run test:file -- src/functions/board/fetchBoards.test.mjs
```

プルリクエストの [開発チェック](../.github/workflows/check.yml) も、新しい環境で依存関係を導入して同じ `check` を実行します。失敗したらログで最初に失敗したコマンドを探し、次の表の手順で再確認できます。

| ログに出るコマンド | 手元での調べ方 |
| --- | --- |
| `test` | 失敗したファイルを上記の `test:file` に渡し、入力・期待値・実際の結果を比較する |
| `typecheck` | `mise exec -- npm run typecheck` で報告されたファイルと行を確認する |
| `architecture:check` | 報告されたファイル間の参照を [依存構造と責務の境界](#依存構造と責務の境界) と照らし合わせる |
| `lint` | `mise exec -- npm run lint` で指摘された規則と修正候補を確認する |
| `licenses:check` | 依存を更新したときは `mise exec -- npm ci` の後に `mise exec -- npm run licenses:generate` を実行し、[生成された一覧](../src/constants/thirdPartyLicenses.ts) の差分を確認する |

画像キャッシュの既定容量を変えるときは [共通の定義](../src/constants/mediaCachePolicy.json) を編集し、`mise exec -- npm run cache-policy:generate` でAndroid用の規則を更新します。[ポリシーのテスト](../plugins/mediaCachePolicy.test.mjs) で両者の一致を確認できます。

テストでは実際の関数・フック・画面操作を実行し、戻り値、状態遷移、外部へ渡す引数、保存後の読み戻し、中断・失敗時の結果を確かめます。特定の変数名・関数呼び出しの書き方・コメントの有無を動作の証拠にしません。出力形式・設定値・生成するAndroid設定など、外部へ渡す契約そのものは値を確認します。

React・OS・通信・保存を置換するテストでは、代替実装の境界を各fixtureで明示します。ソースをTypeScriptから変換して実行することと、ソースの文字列を検査することは別です。フックの代替ランナーはReact本体の同時描画を再現せず、OSの代替実装はAndroidの動作を証明しません。

テスト用の投稿・本文・メニュー・AAは架空データや自作の幾何学模様を使います。実サイトの応答全文、記事、歌詞、既存キャラクターのAAを保存しません。実サービスのホスト名などはURL判定に必要な場合に限り使います。第三者ライブラリ・フォント等のライセンス文は検証データとは別に維持します。

## ライブラリの更新

`mise exec -- npm run lib-upd` は、メジャーをまたいでExpo SDKをnpmの `latest` が指す正式版へ更新します。更新先のSDKに合わせてReact、React Native、Expo管理の依存をまとめて解決します。プレビュー版を検出した場合は停止します。Expo管理外のnpm依存と[Androidの固定版](../plugins/androidLibraries.json)は同一メジャー内で更新します。

Node.jsとnpmもメジャーをまたいで更新します。Node.jsは[公式の配布一覧](https://nodejs.org/dist/index.json)と[サポート期間](https://github.com/nodejs/Release/blob/main/schedule.json)から、サポート中のLTSをメジャーごとに最新版まで絞ります。npmは `latest` を上限に、各Node.jsに対応する正式版を選びます。プレリリースと非推奨のnpmは除外します。

版が変わる場合は、候補のNode.jsとnpmでAndroid向けのExpoバンドルを一時ディレクトリに生成します。生成に失敗した場合は、同じlockfileから `npm ci` で依存を入れ直し、一つ下のLTS系列の最新版を試します。対応するLTSがすべて失敗したら、npmもメジャーを一つ下げて新しいLTSから試します。npmの候補は更新前のメジャーまで、同一メジャー内の更新なら一つ前までです。

ビルドとその後の検証を通過した組み合わせだけを `mise.toml` に固定します。通信エラーによる版情報の取得失敗、型エラー、テスト失敗では別の版を試さず停止します。失敗時も依存定義やlockfileには更新差分が残ることがあります。

実行前に `mise.toml` と依存定義の差分を確認してください。既存の変更に重ねる場合は `mise exec -- npm run lib-upd -- --allow-dirty` を使えます。SDKのメジャーが変わった場合は、移行ガイドを確認し、ネイティブモジュールのビルドも検証してください。

- Emoji2、Cronet、ONNX Runtime Android、AppCompat、JUnit、AndroidX TestはGoogle MavenとMaven Centralから同一メジャーの安定版を選びます。Cronet更新時は配布元のSHA-256を照合し、`unzip` でAARからライセンス本文を取り出します。
- Expoの通信処理と共有するOkio・Zstd・Brotliは導入済みExpoに、Glide・OkHttp・APNG4AndroidはExpo Imageに合わせます。Androidテストもアプリと同じExpo Imageプロジェクトを参照します。
- ONNX Runtime と APNG4Android の更新時は、対象版のライセンス本文と第三者の告知（libavif を含む）も取得します。[画像判定モデル](../modules/image-safety/README.md)と再生成用の Python 依存は固定です。
- ONNX Runtime の版が変わると、[画像判定専用ランタイム](../modules/image-safety/BUILD.md#画像判定専用ランタイム)を 4 ABI 分再生成します。Linux x86_64、JDK 17、Android SDK と React Native 指定の NDK が必要です。通常のアプリビルドでは同梱の AAR を使います。
- 更新前と最終確定後でNode.js、npm、npmの直接・間接依存とAndroidの版がすべて同じ場合は、`npm test` を省略します。ライセンス再生成、Expoの互換性確認、Expo Doctor、型チェックは毎回実行します。

Androidの固定版を更新した場合は、[Androidのビルド](#android)でも確認してください。`lib-upd` 自体はGradleを実行しません。

## 依存構造と責務の境界

`npm run architecture:check`はAndroid・iOS・Webごとに、実行時importの循環を検査します。型だけの参照は循環へ数えず、platform専用・native・共通実装の優先順と文字列による遅延importを扱います。`src/functions`から画面部品・ルートへの参照は、型だけでも検出します。外部パッケージや画像・JSON資産の内部は対象外で、実際のモジュール解決は各ビルドでも確認します。

本文トークンの解析は`responseBodyTokens.ts`、描画は`RenderBody.tsx`、検索位置の復帰は`useThreadSearchRestore.ts`へ分けています。投稿の先行読込・送信確認は`browserPostController.ts`、公式フレームと一時フォームは`BrowserPostPanels.tsx`が担当します。ホームのバックアップ反映は`restoreHomeSettingsBackup.ts`で、保存キューと読み戻した実値を同期します。

Webの画面寸法は`useWindowDimensions.web.ts`でSSRと初回復元を一致させ、その後に実寸へ追従します。nativeは標準フックをそのまま使用します。

Androidアニメーション画像は公開登録・WebView表示・通信と保存・形式判定を分離しています。形式判定のJVMテストはGIF/APNG/WebP/AVIFのバイト列、切断、偽の巨大サイズ、先頭データ記録の境界を実行します。先読みのテストでは4形式を1バイトずつ渡し、未完成のフレーム、開始条件、低速時に残す6フレーム分の推定量を確認します。実際のデコードと表示は端末確認の対象です。

## Web

```bash
mise exec -- npm run web
```

ブラウザーで、起動時に表示されたURLを開きます。[app.json](../app.json) の `web.output` は `server` です。掲示板取得やアップロードの中継を含めて確認する場合は、[src/app](../src/app) の `+api.ts` も動く起動方法を使います。配布用に書き出した場合も、これらの機能にはAPIを実行するサーバーが必要です。

## Android

### 開発用ビルド

Android SDKとJDKを準備し、配布版の入っていない開発用エミュレーターを起動します。依存関係の導入後、リポジトリのルートで次を実行し、対象を選びます。

```sh
mise exec -- npx expo run:android --device
```

Expo CLIがAndroidプロジェクトを生成してデバッグ版をビルド・インストールし、開発サーバーを起動します。この手順はローカルのデバッグ署名を使います。生成した `android/` はGit管理外です。ネイティブ機能の変更は [modules](../modules) や [plugins](../plugins) に反映してください。

### Releaseビルド

Android SDK・NDK・JDK（CIでは17）・Python 3と、署名に使うEASプロジェクトへのアクセスが必要です。`ANDROID_HOME` でSDKの場所を指定できます。未指定時は `$HOME/Android/Sdk` を使います。対象のSDK・Build Tools・NDKのバージョンは、依存関係を導入した後にReact Nativeの定義からビルドスクリプトが読み取ります。

| 用途 | コマンド | 既定の出力 |
| --- | --- | --- |
| Androidに直接インストール | `mise exec -- npm run build:android:local` | `ole-board-browser.apk` |
| Google Playへ提出 | `mise exec -- npm run build:android:aab` | `ole-board-browser.aab` |

GitHub Releasesと同じCPU別APKをローカルで作るには、次を実行します。共通APKとCPU別APKをGradleの1回の実行で生成します。共通APKと署名が一致し、指定したABIだけが含まれることを確認した4ファイルが `builds/abi/` に出力されます。[端末に合うAPKの選び方](../README.md#githubでapkを取得する)

```bash
ORE_ANDROID_ABI_APK_DIRECTORY=builds/abi mise exec -- npm run build:android:local
```

APK・AABのビルドには同梱の画像判定用AARを使います。ビルド前にモデルとAARの対応を確認し、生成後に各成果物のモデルと対象CPU向けのライブラリを照合します。AARが欠けている場合は同じ版のソースから復元するか、[再生成手順](../modules/image-safety/BUILD.md)を参照してください。

AABの生成時は、署名とバンドル形式を検証し、R8のマッピングとビルド情報を隣に出力します。Google Playへの提出は別途行います。

### GitHub Releasesへの配布

`app.json` の `expo.version` と同じ版番号に `v` を付けたタグ（例 `v2.10.6`）をpushすると、GitHub Actionsの「Android APK」がタグのコミットから4種類のAPKをビルドします。署名とABIを検証し、同じタグのGitHub Releaseに掲載します。対応するソースは同じReleaseの「Source code」から取得できます。ビルド済みAPKはActionsの「Artifacts」からもまとめて取得できます。

バージョンコミットの件名と本文を空行で区切り、本文に利用者向けの変更点を書きます。

```text
バージョン 2.10.6

- 〇〇を修正
- 〇〇の機能を追加
```

このコミットにタグを付けてpushすると、Releaseの「更新内容」に本文の箇条書きがそのまま表示され、その下にAPKの選び方が続きます。タグを新規作成したときと、既存タグの参照先を更新したときに配布が始まります。タグの削除時は配布をスキップします。

タグを付け直した場合は、Actionsで新しいコミットの実行結果を確認してください。古い実行を「Re-run jobs」で再実行しても対象コミットは変わりません。再配布に成功すると、同じReleaseのAPKと説明が更新されます。

```bash
git tag v2.10.6
git push origin v2.10.6
```

この配布を設定するメンテナーは、既存のEASプロジェクトとAndroid署名情報にアクセスできるアカウントで [Expoアクセストークン](https://docs.expo.dev/accounts/programmatic-access/) を作成します。GitHubリポジトリの「Settings」→「Secrets and variables」→「Actions」→「New repository secret」で、名前を `EXPO_TOKEN` として登録してください。ビルドはGitHubのUbuntuランナー上で実行し、署名にはEASの `preview` を継承した `preview-abi` プロファイルを使います。 設定の詳細は [Android APKワークフロー](../.github/workflows/android-apk.yml) にあります。

### Kotlinテスト

Releaseビルドで生成したAndroidプロジェクトを使います。ネイティブソースと生成済みプロジェクトが一致しない旨のエラーが出たら、APKを再ビルドしてからテストを実行します。

```bash
mise exec -- npm run test:android
```

### 別パッケージでの検証

本体のデータを残して別パッケージで確認する例:

```bash
mise exec -- bash scripts/build-android-validation.sh com.patatan168.oreboardbrowser.settingscheck .expo/validation/candidate.apk
```

検証用APKは通常版と同じく同梱コードで起動し、ソースとAPKのハッシュ、Gitの状態をAPKと同じ場所のJSONへ記録します。

## 実機確認

1. `adb devices -l`で対象を確認し、以後は`adb -s <serial>`を指定します。
2. `adb -s <serial> install -r <apk>`でインストールし、パッケージのバージョンを確認します。署名不一致の解決に本体アプリのデータ削除を使いません。
3. 必要なら`python3 scripts/device/prepare.py --serial <serial> --output .expo/device-tools`で階層取得ツールを準備します。
4. 操作スクリプトは [`AndroidDevice`](../scripts/device/android_device.py) を使い、シリアル・検証用パッケージ・記録先を指定します。`with device.batch():`の終了時は画面保護へ戻ります。対象アプリ以外が前面に出た場合は停止します。検証の最後に端末が「画面保護中」へ戻ったことを確認します。ビルドや長い分析中は画面を表示し続けません。

保存系は追加・編集・削除・再起動、バックアップは実ファイルの書き出しと読み戻しを確認します。スクロール比較は同じ端末・レス数・本文・操作・Release条件で行います。計測ログの欠落や条件の違いを隠して速度を比較しません。端末固有の過去の数値を現行版の性能保証として掲載しません。

検証ログや一時成果物は`.expo/`などのGit管理外へ保存します。公開文書には現在の手順と再現条件を記載します。

### 通信なしで再現できる画面操作

レスツリーポップアップの並びは、開発者設定の「レス表示検証」でヘッダーを「通常」、本文を「返信のまとまり」、繰り返しを20回にすると通信なしで確認できます。1番のレス番号をタップした場合は、1 → 2 → 3・5 → 4 → 7 → 6の順になり、2の枝を読み切ってから4の枝へ進みます。4への返信7が4の直後にあり、2への返信3・5に混ざらないことを確認します。8番から始まる別の話題はこのポップアップへ混ぜません。この専用条件は「全パターン」の既定件数には含めません。

投稿者検索の前方移動は「投稿後の既読線検証」で2件投稿を再現し、25番を短く、26番を長くすると確認できます。26番のIDから一覧を開き、26番が強調された状態から上へ戻って25番を表示できること、往復時に空白や位置の跳びが出ないことを確認します。

### 性能計測

`scripts/device/build_validation.py`はJSバンドルを明示的に再生成します。計測用の環境変数だけを切り替えた場合も、以前のバンドルが残ったAPKを比較へ混ぜないためです。APK内のフラグと各試行中の詳細ログの有無も確認します。

ATDでは`debug.hwui.drawing_enabled=0`のままだと、階層とレイアウトの通知が得られても実画像は全面黒になります。描画を有効にしてアプリを再起動し、画像・動画の内容を先に確認してください。`scripts/device/measure_thread_open.py`は描画無効時に停止し、非debuggable・同梱コードで起動する検証APKで4000レスまたは保存アーカイブの表示を繰り返し測定する入口です。

## どの動作をどこで確認するか

| 対象 | 実行テストで観測すること | テストの入口 |
| --- | --- | --- |
| 操作設定 | 範囲制限、依存する行高、必須の投稿操作、保存後の復元 | [`scripts/thread-interaction-architecture.test.mjs`](../scripts/thread-interaction-architecture.test.mjs) |
| NG・検索・勢い | 範囲と一致方法、索引の再利用と変更・解放、過去安価の連鎖、500件での打ち切り、中断と部分失敗、時刻の境界 | [`ngRules.test.mjs`](../src/functions/ng/ngRules.test.mjs)・[`ngMatcher.test.mjs`](../src/functions/ng/ngMatcher.test.mjs)・[`ngMatcherCache.test.mjs`](../src/functions/ng/ngMatcherCache.test.mjs)・[`boardResponseSearch.test.mjs`](../src/functions/thread/boardResponseSearch.test.mjs)・[`threadMomentum.test.mjs`](../src/functions/thread/threadMomentum.test.mjs) |
| DATとツリーの連結 | DATから安価を解析して並べ替え、検索後も番号を保持 | [`scripts/thread-interaction-architecture-navigation.test.mjs`](../scripts/thread-interaction-architecture-navigation.test.mjs) |
| キャッシュ | 同内容の再利用、上限超過、解放、別入力との区別 | [`scripts/thread-interaction-architecture-runtime.test.mjs`](../scripts/thread-interaction-architecture-runtime.test.mjs)など |
| 暗号化保存への移行 | 保存前に旧値を消さない、失敗時に旧値を残す、先読みの共有と解放 | [`src/functions/common/sensitiveStorage.test.mjs`](../src/functions/common/sensitiveStorage.test.mjs) |
| ファイル取り込み | 読込前後の容量、UTF-8バイト数、例外時の一時ファイル削除、キャンセル | [`src/functions/common/importFileTransferArchitecture.test.mjs`](../src/functions/common/importFileTransferArchitecture.test.mjs) |
| DAT解析 | native要求IDの対応、中断、壊れた応答のfallback、JSのバッチ中断 | [`src/functions/dat/datParseLifecycle.test.mjs`](../src/functions/dat/datParseLifecycle.test.mjs) |
| アップロード画面 | 連打、選択順、途中失敗、成功URL、履歴保存だけの失敗、貼付ファイル削除 | [`src/components/post/ImageUploadPanel.test.mjs`](../src/components/post/ImageUploadPanel.test.mjs) |
| アップロード通信 | 容量超過の送信防止、期限中断、自動切替、Web要求の拒否 | [`src/functions/upload/imageUploadBatch.test.mjs`](../src/functions/upload/imageUploadBatch.test.mjs) |
| ポップアップ本文 | 呼出元の文字サイズ・行高・色を実際に本文部品へ渡す | [`src/components/thread/popupBodyStyle.test.mjs`](../src/components/thread/popupBodyStyle.test.mjs) |
| 利用ルール同意 | 現行版の保存値、異なる版・不正値・保存失敗を同意とみなさない | [`src/functions/policy/userPolicy.test.mjs`](../src/functions/policy/userPolicy.test.mjs) |
| メニュー解析 | 自作の36カテゴリ347板、HTML属性・相対URL・文字参照・中断 | [`src/functions/board/fetchBoards.test.mjs`](../src/functions/board/fetchBoards.test.mjs) |

このほか、履歴画面、検索、NG、名付け、DATのRange、閲覧位置、描画範囲、バー、画像選択などには機能ごとの既存実行テストがあります。生成したGradle・Kotlin設定の文字列を確認するテストは、ソース実装の書き方ではなく生成物の契約を確認するものとして残します。

ソースの正規表現照合だけで保証していた部品名、スタイル宣言、コメント、実装上の呼出順の検査は整理しています。削除したソース検査すべてと実行テストが一対一で対応する、という意味ではありません。ネイティブの描画、タッチ競合、OS権限は、Nodeテストの通過だけで確認済みとしません。
