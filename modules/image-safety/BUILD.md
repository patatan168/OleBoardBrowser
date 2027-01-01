# 画像判定のビルドと再生成

通常のアプリビルドには同梱のモデルと AAR を使う。以下はライブラリの更新やモデルの再生成に必要な手順。

## 画像判定専用ランタイム

Android は [固定版](../../plugins/androidLibraries.json) に対応する `runtime/onnxruntime-image-<版>.aar` の Java、JNI、CPU 推論ライブラリを使う。通常のアプリビルドでは同梱ファイルを展開する。Maven の汎用 AAR は使わない。

- [生成スクリプト](../../scripts/build_image_runtime.py) は ONNX Runtime の同じ版から Java と JNI を作成し、[公式の演算削減機能](https://onnxruntime.ai/docs/build/custom.html)で CPU 用の登録を絞る。モデルの 18 種類に加え、端末の最適化で生じる NCHWc の Conv、ReorderInput、ReorderOutput を残す。CPU ごとの最適化は有効にし、学習機能、従来型 ML 演算、追加の実行プロバイダー、テレメトリーは無効にする。
- FP16 の重みを保持した ORT 形式でモデルを同梱する。[Expo プラグイン](../../plugins/withAndroidPlatformResources.js) で APK 内の `.ort` を非圧縮にする。先頭が8バイト境界にあり、読み取り専用でマッピングできる場合は APK 内の重みを直接参照する。ページサイズは端末から取得し、セッション終了時にマッピングを解放する。
- 直接参照できない場合や圧縮アセットの場合は、入力領域の後ろにモデルを読み込む。入力用には API 27 以降で共有メモリを使い、確保できないときは直接バッファに切り替える。
- [JNI ライブラリ](android/src/main/cpp/safety_heap.c) はアプリのビルド時に NDK と CMake 3.22.1 で作る。入力変換では Kotlin の正規化表を使い、RGB 各色の値をモデルの入力領域へ直接書き込む。JNI が利用できない場合は Kotlin で変換する。
- Android 14 以降は、セッション解放時に `mallopt(M_PURGE_ALL, 0)` を一度呼び、プロセス内の未使用ヒープページを OS に返す。これはアプリ全体に作用する。判定中は実行しない。
- [配布用告知](../../assets/licenses/) の `onnxruntime-android-<版>.txt` には対応する上流ソース、依存一覧、Eigen のソースと適用パッチ、著作権表示とライセンス本文を収録する。同じ告知を AAR の `META-INF/NOTICE.txt` とアプリの第三者ライセンスに含める。AAR の `META-INF/image-runtime.json` にはビルド元とモデルの SHA-256、NDK の版、演算一覧がある。

同梱の 1.24.3 AAR は統合前の演算セットでコンパイルしたため、現在のモデルが使わない MatMul と ReduceSum も含む。現行モデルの全演算が登録済みであることを確認し、ビルド時のハッシュを `buildModelSha256`、配布対象を `modelSha256` に記録した。再ビルド時は現行モデルから演算一覧を生成する。

推論には、アプリから利用できる論理 CPU が6個以上なら4スレッド、4〜5個なら3スレッド、それ以下なら2スレッドを使う。6個以上で Android の低メモリ端末に該当しない場合、2件の推論が重なるときだけ2組目の入出力テンソルを確保する。セッションと演算用スレッドは共有し、両方の処理が終わってから解放する。モデル準備後は同じ条件で静止画のデコードも最大2件まで並行する。アニメーションと動画の複数場面の展開中は、ほかのデコードを待たせる。同じ画像内の場面は順に判定する。

### 専用 AAR の再生成

Linux x86_64、mise、JDK 17、curl、patch、unzip、Android SDK、React Native の `gradle/libs.versions.toml` が指定する NDK を使用する。SDK は `ANDROID_HOME`、`ANDROID_SDK_ROOT`、`$HOME/Android/Sdk` の順に探す。Python 3.11 は mise が用意する。コンパイル用の一時ディレクトリは実行可能で、数 GB の空きが必要。必要に応じて `TMPDIR` を指定する。

`npm run lib-upd` で ONNX Runtime の版が変わると、対象タグの許諾文を照合して 4 ABI をビルドする。生成に失敗した場合は旧版の固定値・告知・AAR が残る。モデルを交換した場合や、同じ版から作り直す場合はプロジェクトのルートで次を実行する。

```sh
npm run image-safety:runtime
npm run licenses:generate
node --test scripts/image-runtime.test.mjs
```

再配布時は当該リリースのソースと生成スクリプト、依存ソースとパッチの入手先を維持する。更新後はテストに加えて端末上でセッションの初期化、全体・中央の推論、従来版とのスコア比較を行う。

## モデルの再生成

再現のため、モデルの最適化に使う ONNX Runtime は 1.24.3 に固定する。端末側のライブラリを更新しても、この版は変更しない。

作業ディレクトリは `modules/image-safety/`。Python 3.11 を使い、入力ファイルを次のように配置する。

1. [Image Safety Classifier XS](https://huggingface.co/OwenElliott/image-safety-classifier-xs/tree/2b33625727f94d117e9896bec2521d8fa030caa2) の `onnx/image-safety-classifier-xs.onnx` を `original.onnx` として保存する。配布元モデルの SHA-256 は `8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689`。
2. [Md Masudul Islam の下肢・足の創傷データ v3](https://data.mendeley.com/datasets/hsj38fwnvr/3) の `Wound Image Dataset.zip` と、[rupeshsah/wound の固定版](https://huggingface.co/datasets/rupeshsah/wound/tree/540a4df51ee02acc927c9379de98f8c64e434aee) の `metadata.csv` と `images/` を用意する。後者は `clinical/` に配置する。利用条件は [NOTICE](android/src/main/assets/image-safety-NOTICE) に記載。
3. [Rock Paper Scissors の学習用 ZIP](https://storage.googleapis.com/download.tensorflow.org/data/rps.zip) を `rps.zip` として保存する。
4. 下記の `cc0_data.py` は `curl` でアニメ絵の先頭 4 ファイルと美術館の 366 作品を `cc0/` に取得し、SHA-256 を照合する。取得済みのファイルは照合後に再利用する。

| 処理 | 使用データ |
| --- | --- |
| 創傷補正 | 創傷 1,160 枚と正常対照 1,052 枚。既存の重みは固定 |
| 参照ベクトル | [行番号と切り出し範囲](anime_faces.csv) で指定したアニメ顔 128 枚と、ファイル名順に 14 枚おきに選んだ手 180 枚 |
| 一般イラスト補正 | 顔の参照用リストの先頭 16 枚の全体画像と肖像画 32 枚を一般側、人体の裸体習作 48 枚を対照側に使用。[作品番号とハッシュ](museum_art.csv) を固定 |
| 流血補正 | 上記の肖像画 32 枚とアニメ顔の参照元 128 枚を使用。原画 160 枚、合成した飛沫や垂れ跡 448 枚、赤い面を合成した対照例 448 枚の計 1,056 枚。外部の血液素材は使用しない |

追加学習には CC0 の肖像画 32 枚、人体習作 48 枚、アニメ顔の参照元 128 枚、別ファイルから服装のキャプションで選んだ 319 枚を使う。全体と中央の計 1,054 例を着衣・人体習作の判別に使用。染みの判別には同じ 1,054 例に、人体習作を除く 479 枚から作った模様と染みを各 479 例加え、計 2,012 例を使う。元のモデルと追加分では利用条件が異なる。追加分の出典は [NOTICE](android/src/main/assets/image-safety-NOTICE) に記載した。

特徴抽出部分を固定して次の 4,980 例で判別器を追加学習する。

- [自作のアニメ調人物](adult_illustrations.py) の着衣・上半身露出 512 組。外部素材を使わず、25〜45 歳の架空の成人を想定した模式画。評価用 128 組とは人物・構図を決める乱数シードを分ける。画像一式は `python adult_illustrations.py pairs` で生成できる。
- 着衣の説明があるアニメ絵 652 枚。うち 324 枚から赤い染みと対照用の赤い面を各 648 例作る。
- [追加作品](additional_art.csv) の人体習作 26 枚と対照 260 枚。
- 創傷 822 枚と正常対照 900 枚。下肢・足のデータを分類ごとに並べ替え、先頭 1,300 枚を除いた次の 900 枚から 224×224 の画素が重複するものを除く。

下半身の補正には[自作の三つ組](lower_illustrations.py)を使う。同じ成人の正面または背面で、短パン・水着・露出の違いを学習する。下半身を中心とする構図の判別には、上半身の学習用 128 組と着衣の説明がある 319 枚も再利用する。`python lower_illustrations.py lower` で学習 384 組、調整 96 組、評価 128 組を出力できる。学習スクリプトは学習分のみを直接生成する。

美術作品の区分は補正用の代理ラベルであり、成人向けコンテンツの正解ラベルとしては使用しない。

```sh
python -m pip install numpy==2.4.6 pillow==13.0.0 scikit-learn==1.9.1 onnx==1.24.0 onnxruntime==1.32.0 pyarrow==27.0.0
python cc0_data.py
OPENBLAS_NUM_THREADS=1 python train_auxiliary.py original.onnx 'Wound Image Dataset.zip' clinical rebuilt.onnx
python add_references.py rebuilt.onnx cc0 rps.zip references.onnx
OPENBLAS_NUM_THREADS=1 python add_illustration_filter.py references.onnx cc0 unoptimized.onnx
python -m pip install --no-deps --target=runtime124 onnxruntime==1.24.3
PYTHONPATH=runtime124 python optimize_model.py unoptimized.onnx optimized.onnx
OPENBLAS_NUM_THREADS=1 python add_blood_filter.py optimized.onnx cc0 blood.onnx
OPENBLAS_NUM_THREADS=1 python train_cc0_refinement.py blood.onnx cc0 trained.onnx
python fuse_inference.py trained.onnx fused.onnx
OPENBLAS_NUM_THREADS=1 python train_contrasts.py fused.onnx cc0 'Wound Image Dataset.zip' contrasts.onnx
OPENBLAS_NUM_THREADS=1 python train_lower.py contrasts.onnx cc0 image-safety-xs.onnx
PYTHONPATH=runtime124 python export_ort.py
```

統合時に注意機構の加重和を行列積に変換し、同じ入力を使う分類器をまとめる。`semantic` と `texture` は創傷3値・参照2値、`illustration` はイラスト2値・流血・人体習作・染み、追加の露出・創傷・正常皮膚・染み、下半身の露出・構図の計 11 値の順。出力順は Android の `SafetyClassifier` と揃える。

中間出力の `image-safety-xs.onnx` は作業ディレクトリに残し、[変換スクリプト](export_ort.py) で検証した `android/src/main/assets/image-safety-xs.ort` だけを同梱する。変換時は1枚固定の入力に合わせ、4つの注意機構の内部を2次元のまま計算する。転置軸と正規化の軸を合わせて28個の形状変換を省き、変換前後の全出力が一致することを確認する。モデルを置き換えたら [専用 AAR の再生成](#専用-aar-の再生成) を行う。
