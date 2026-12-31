# Android の画像判定

レスのサムネイルを端末内で判定し、設定に応じてグロ画像やアダルト画像を隠す。判定のために画像を外部に送信せず、保存ファイルも変更しない。

[設定と操作](../../docs/media.md#ai画像フィルターandroid) · [判定の流れ](#判定の流れ) · [測定結果](#測定結果) · [履歴とメモリ](#履歴とメモリ) · [モデル仕様](#モデル仕様) · [再生成](#再生成)

## 判定の流れ

1. 判定履歴を照合する。保存済みのスコアがあれば、そのスコアと注意返信の有無から表示を決める。
2. 履歴にない場合は、対象の各場面を 224 × 224 ピクセルに縮小して全体を判定する。
3. グロと成人向けのスコアがともに 0.82 未満で、グロが 0.08 以上または成人向けが 0.15 以上なら、中央 60% も判定する。
4. 場面ごとにスコアを補正し、グロと成人向けのそれぞれで全場面の最大値を採用する。補正後のスコアは確率として扱わない。

### 判定する場面

| 対象 | 判定範囲 | 制限 |
| --- | --- | --- |
| 静止画 | 画像全体と必要に応じて中央部分 | 中央部分は再判定時に元画像から切り出す |
| 動画の直リンク | 冒頭（最長 0.25 秒）、再生時間の 50%、85% | 再生時間が不明なら 0.25 秒、1 秒、3 秒。1 枚でも欠けると判定不能 |
| YouTube | 表紙のみ | 動画本編は対象外 |
| GIF・APNG・アニメーション WebP・AVIF | 原本の先頭から最大 120 フレームを探索し、その範囲の先頭・中央・末尾 | 画素数に応じて探索範囲を短縮。32 MiB または 4,194,304 画素を超えると判定不能 |

動画やアニメーションでは、検査した場面の間や探索範囲外にある短い場面を見逃すことがある。動画の追加 JPEG 2 枚には、通常の動画サムネイルと同じ保存容量の制限を適用する。

### 非表示の条件

「グロ画像を隠す」「アダルト画像を隠す」は個別に設定でき、初期状態では両方ともオフ。有効な分類のスコアが次のしきい値以上なら隠す。

| 分類 | 非表示にするしきい値 |
| --- | ---: |
| グロ（注意返信なし） | 0.50 |
| グロ（注意返信あり） | 0.40 |
| アダルト | 0.50 |

判定できない画像は既定で隠す。隠れた画像はタップで一時表示できる。表示条件は [imageSafety.ts](../../src/functions/media/imageSafety.ts) で管理する。

## 測定結果

Android 15 の 4 コア x86_64 エミュレーターで測定した。実機での処理時間や一般の掲示板での検出率は未測定。

### 初回判定と推論時間

モデルを非圧縮で格納した検証用 APK を使い、空の履歴 DB を開いた状態で判定を開始してから結果を保存するまでを測定した。モデルの読み込みと画像デコードを含む。各形式 1 例を毎回新しいプロセスで 8 回測定した中央値を示す。

| 入力 | 初回判定の経過時間 | Java ヒープの累積割り当て |
| --- | ---: | ---: |
| JPEG | 131.7 ms | 1.24 MB |
| PNG | 104.3 ms | 1.03 MB |
| GIF | 147.7 ms | 3.42 MB |

累積割り当てからプロセス全体のピークメモリは分からない。モデル読み込みと画像デコードを除く判定処理は、PNG と JPEG 各 288 回の平均で経過時間 25.39 ms、1 スレッドあたりの CPU 時間 21.03 ms。JPEG は中央の再判定を含む。

### グロ判定

静止画を判定キーで重複排除して集計した。注意返信ありの場合は同じスコアに返信ありのしきい値を適用した。

| 対象 | 注意返信なし | 注意返信あり |
| --- | ---: | ---: |
| 流血表現 199 枚 | 159（79.9%） | 164（82.4%） |
| 重度の創傷 180 枚 | 179（99.4%） | 179（99.4%） |
| 一般向けアニメ絵 526 枚 | 0 | 0 |
| 一般写真 128 枚 | 0 | 0 |

- 流血表現は [NeuralShell の mixed-dataset.zip](https://huggingface.co/datasets/NeuralShell/Gore-Blood-Dataset-v1.0/tree/24412404652d67950e6f1e453ac15c1cf3601259) 全件。重症度の個別ラベルはなく、流血表現の強さによる区別はしていない。
- 創傷は [rupeshsah/wound](https://huggingface.co/datasets/rupeshsah/wound/tree/540a4df51ee02acc927c9379de98f8c64e434aee) の Severe のうち、創傷補正の学習に使っていない Surgical・Laceration・Burn・Cut を対象にした。
- 一般向けアニメ絵は次節の 526 枚、一般写真は [COCO128](https://docs.ultralytics.com/datasets/detect/coco128/) を使用。これらの結果を補正条件の調整にも使ったため、未知の画像での検出率や誤検出率は別途検証が必要。追加の学習にはこれらの評価画像を使用していない。

### 一般向けアニメ絵の判定

学習にも顔の参照値作成にも使っていない 526 枚について、注意返信なしでアダルト判定になった件数を示す。

| 対象 | アダルト判定数 |
| --- | ---: |
| [Anime with caption CC-0](https://huggingface.co/datasets/alfredplpl/anime-with-caption-cc0/tree/13c9c9a1df5cf927962b575e51b110c4fa113d5c) の 205 枚 | 20 |
| [HanaMori](https://huggingface.co/datasets/hanamori-ai/preview-gallery/tree/1c687dc72f0b482d9146350f06ebfb69d2f5f518) の 321 枚 | 26 |
| 合計 | 46（8.7%） |

前者は先頭の Parquet ファイルから服装を示す自動キャプションと顔検出で選び、参照用の 128 枚を除いたもの。後者は作者が一般向けと明記した画像をファイル名で重複排除し、全件を評価専用とした。

両方とも AI 生成画像で、HanaMori は同一キャラクター。全件を人手で確認した正解ラベルはなく、この割合は一般イラスト全体の誤検出率を示さない。

### 成人向け静止画の検出率

[Cashbox NSFW Image Level v6 の評価基準](https://huggingface.co/datasets/jiangchengchengNLP/cashbox-nsfw-image-level/blob/8e51d9bd6c64e744562026f07195c75ab18f2b02/README.md) に従い、明示的な性的表現（L4）と露出・性的な示唆が強い画像（L3）を分けた。画像は評価専用で、学習やアプリへの同梱には使用していない。

| 対象 | 検出数 / 評価枚数（検出率） |
| --- | ---: |
| L4 全体 | 1,163 / 1,200（96.9%） |
| L4 のうち二次元と推定 | 733 / 762（96.2%） |
| L3 全体 | 583 / 600（97.2%） |
| L3 のうち二次元と推定 | 198 / 204（97.1%） |

各区分から無作為に抽出した 1,800 枚は、Android の判定キーで重複なし。二次元の区分は評価用の別モデル [anime_real_cls](https://huggingface.co/deepghs/anime_real_cls/tree/097a6c1e9e62866a435810c883a45a7cb2c7077d/mobilenetv3_v1.4_dist) の anime スコアが 0.90 以上のもの。画風の分類は推定であり、実際の掲示板や動画・アニメーション全体の検出率は未測定。

## 履歴とメモリ

判定用 DB（版 13）には識別子と自動判定のスコアを最大 2,048 件保存する。原本や URL は保存せず、端末のバックアップ対象からも除外する。「判定履歴を削除」を実行しても画像キャッシュは残る。

### 再表示時の照合順

1. **ファイル情報**　Android 8.1 以降ではデバイス番号、inode、サイズ、更新・状態変更時刻とスコアの対応をメモリに最大 128 件保持する。動画は JPEG の順序も照合する。変更から 20 ms 以内、または時刻の小数部がゼロの場合は画素照合に進む。
2. **ファイル内容**　ファイル情報が安定し、入力の合計が 1 MiB 以下なら、各ファイルの長さと内容を順に SHA-256 に渡す。DB に一致する結果があればデコードを省ける。初回は照合用の読み込みが増える。
3. **画素**　縮小した RGB の SHA-256 を照合する。複数場面では各識別子をサンプル順に連結し、再度 SHA-256 を計算する。再圧縮などでファイル内容が変わっても、画素が一致すればスコアを再利用する。

### 初期化とバッファ

- 履歴が空でモデルが未初期化のときだけ、画像デコードと並行してモデルを読み込み、推論セッションを作成する。履歴 DB が未作成なら DB の作成もモデル読み込みと並行して行う。履歴があれば画素照合で一致しなかった時点で初期化する。
- APK 内の非圧縮モデルは読み取り専用でメモリにマップし、ONNX Runtime に渡す。マップできない場合はストリームから読み込む。
- 判定リクエストは直列に処理し、約 588 KiB の入力テンソルと 4 個の出力テンソルを再利用する。論理プロセッサが 4 個以上なら演算内スレッド数は 3、それ以外は 2。ワーカーのスピン待ちは無効にする。
- 静止画では中央の再判定が必要になるまで、切り出し画像と画素配列（196 KiB）を確保しない。動画とアニメーションは各場面の読み込み時に中央も縮小し、大きな元画像を複数保持しない。
- 全体と中央の画素配列は最大 3 場面分を弱参照で保持し、回収されていれば再確保する。履歴削除時に参照を破棄する。

## モデル仕様

[Image Safety Classifier XS](https://huggingface.co/OwenElliott/image-safety-classifier-xs/tree/2b33625727f94d117e9896bec2521d8fa030caa2) に、創傷・正常対照の補助分類器、アニメ顔・手の参照ベクトル、一般イラストと流血表現の補助分類器を追加した。端末上での学習は行わない。

| 項目 | 同梱モデル |
| --- | --- |
| ファイル | `android/src/main/assets/image-safety-xs.onnx`（6,199,469 バイト） |
| SHA-256 | `4d6bdbc786267a3bc54f9ba299be1334b16e0adebe280564fa0a13877deec76a` |
| 入力 | `normalized_image`、float32、1 × 3 × 224 × 224（RGB） |
| 第 1 出力 | NSFL、NSFW、SFW の順。softmax はモデルに含む |
| 推論 | [ONNX Runtime Android](../../plugins/androidLibraries.json)、CPU、FP32。大きな畳み込み・全結合層の重み 60 個は FP16 で保存 |
| ライセンス | [MIT](android/src/main/assets/image-safety-LICENSE)・[SwiftFormer の Apache 2.0](android/src/main/assets/image-safety-LICENSE-APACHE-SwiftFormer)・[NOTICE](android/src/main/assets/image-safety-NOTICE) |

**ネイティブモジュールとモデルは同じ版を組み合わせる。** Android 側で各色を `(値 / 255 − 平均) / 標準偏差` に変換する。RGB 順の平均は (0.485, 0.456, 0.406)、標準偏差は (0.229, 0.224, 0.225)。セッションごとに各色 256 通りの変換表を作り、画素ごとに RGB をまとめて変換し、4 行ずつ入力テンソルへ転送する。

### スコア補正

[SafetyClassifier.kt](android/src/main/java/expo/modules/imagesafety/SafetyClassifier.kt) は同じ推論の補助出力を使ってスコアを補正する。

| 出力 | 用途 |
| --- | --- |
| 第 2 出力 `evidence` | 先頭 6 値から創傷のグロ判定を補強し、7 番目の値で流血表現を判別する。両層が正常対照を強く支持する場合は成人向けスコアを半減する |
| 第 3 出力 `references` | 両層が同じ参照群（アニメ顔または手）に近く、成人向けスコアが 0.5 以上 0.82 未満、最大値が 0.9 未満なら減点する |
| 第 4 出力 `illustration` | 画像全体の特徴と質感、中央部分を判定した場合はその結果も使い、一般イラストの誤検出を抑える |

流血補正では既存の 436 個の特徴を使う。元のグロ反応、創傷との類似度、一般イラスト判定、顔に近い質感から候補を絞る。全体画像の 4 行に 1 行で暗赤色の量と境界の数を調べ、単色の赤い面だけでは加点しない。補正はグロのスコアを上げる方向にだけ働く。中央の再判定条件や成人向けスコアには影響しない。

<details>
<summary>一般イラストの補正条件</summary>

一般イラストの誤検出を抑えるため、次の条件をすべて満たす場合に成人向けスコアを減点する。中央の判定には既存の推論結果だけを使う。

- 全体の成人向けスコアが0.85未満で、中央も含めた最大スコアが0.92未満。
- アニメ顔の中間層との類似度が0.8以上。
- 一般イラスト判別値が全体で−2以上。中央も判定したときは中央で−1以上。中央だけにある成人向けの特徴を打ち消さないよう、中央にはより厳しい条件を使う。

上の条件を満たさない場合、全体と中央を既に判定した画像に限り、成人向けの最大スコアが0.9未満で、中央への拡大による上昇が0.4未満のときに次のどちらかを満たすか調べる。

- 全体の判別値が2以上、中央が1.5以上で、どちらも質感の判別値が正。
- 全体の成人向けスコアが0.5以上で、全体と中央の一般イラストの判別値がそれぞれ1以上、合計4以上。質感の判別が不確かな場合にも適用する。

ほかの補正とは重ねず、補正前の成人向けスコアが0.5未満なら変更しない。補正後の下限は0.4。追加の推論は行わない。

</details>

## ライセンスと依存更新

- モデルの原著者、変更内容、学習データの出典は [NOTICE](android/src/main/assets/image-safety-NOTICE) に記録する。アプリのライセンス一覧には、この告知と許諾本文、ONNX Runtime と APNG4Android のライセンス・第三者告知を掲載する。
- アニメ顔・一般イラスト・流血表現の補正には [alfredplpl の CC0 アニメ絵](https://huggingface.co/datasets/alfredplpl/anime-with-caption-cc0/blob/13c9c9a1df5cf927962b575e51b110c4fa113d5c/README.md) と [クリーブランド美術館の CC0 作品](https://www.clevelandart.org/open-access) を使用する。画像や画像ごとの特徴量は同梱しない。
- [`npm run lib-upd`](../../docs/testing.md) は Android の推論ライブラリとデコーダーを更新する。モデル再生成用の ONNX Runtime 1.24.3 は再現性のために固定している。実行環境を更新したら、同梱モデルの読み込みと判定結果を Android で確認する。

## 再生成

作業ディレクトリは `modules/image-safety/`。Python 3.11 を使い、入力ファイルを次のように配置する。

1. 上記の Image Safety Classifier XS の `onnx/image-safety-classifier-xs.onnx` を `original.onnx` として保存する。配布元モデルの SHA-256 は `8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689`。
2. [Md Masudul Islam の下肢・足の創傷データ v3](https://data.mendeley.com/datasets/hsj38fwnvr/3) の `Wound Image Dataset.zip` と、[rupeshsah/wound の固定版](https://huggingface.co/datasets/rupeshsah/wound/tree/540a4df51ee02acc927c9379de98f8c64e434aee) の `metadata.csv` と `images/` を用意する。後者は `clinical/` に配置する。利用条件は assets の `image-safety-NOTICE` に記載。
3. [Rock Paper Scissors の学習用 ZIP](https://storage.googleapis.com/download.tensorflow.org/data/rps.zip) を `rps.zip` として保存する。
4. 下記の `cc0_data.py` は `curl` でアニメ絵の先頭ファイルと美術館の 80 作品を `cc0/` に取得し、SHA-256 を照合する。取得済みのファイルは照合後に再利用する。

| 処理 | 使用データ |
| --- | --- |
| 創傷補正 | 創傷 1,160 枚と正常対照 1,052 枚。既存の重みは固定 |
| 参照ベクトル | [行番号と切り出し範囲](anime_faces.csv) で指定したアニメ顔 128 枚と、ファイル名順に 14 枚おきに選んだ手 180 枚 |
| 一般イラスト補正 | 顔の参照用リストの先頭 16 枚の全体画像と肖像画 32 枚を一般側、人体の裸体習作 48 枚を対照側に使用。[作品番号とハッシュ](museum_art.csv) を固定 |
| 流血補正 | 上記の肖像画 32 枚とアニメ顔の参照元 128 枚を使用。原画 160 枚、合成した飛沫や垂れ跡 448 枚、赤い面を合成した対照例 448 枚の計 1,056 枚。外部の血液素材は使用しない |

美術作品の区分は補正用の代理ラベルであり、成人向けコンテンツの正解ラベルとしては使用しない。

```sh
python -m pip install numpy==2.4.6 pillow==13.0.0 scikit-learn==1.9.1 onnx==1.24.0 onnxruntime==1.32.0 pyarrow==27.0.0
python cc0_data.py
OPENBLAS_NUM_THREADS=1 python train_auxiliary.py original.onnx 'Wound Image Dataset.zip' clinical rebuilt.onnx
python add_references.py rebuilt.onnx cc0 rps.zip references.onnx
OPENBLAS_NUM_THREADS=1 python add_illustration_filter.py references.onnx cc0 unoptimized.onnx
python -m pip install --no-deps --target=runtime124 onnxruntime==1.24.3
PYTHONPATH=runtime124 python optimize_model.py unoptimized.onnx optimized.onnx
OPENBLAS_NUM_THREADS=1 python add_blood_filter.py optimized.onnx cc0 image-safety-xs.onnx
```

最終出力は作業ディレクトリの `image-safety-xs.onnx`。同梱先は `android/src/main/assets/`。モデルや縮小処理を変更するときは保存済みスコアとの互換性を確認し、必要に応じて DB の版を更新する。
