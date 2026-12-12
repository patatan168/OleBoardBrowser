# Google Play ストア掲載素材

## 完成画像

- `final/feature-graphic-1024x500.png`: フィーチャー グラフィック（1024×500）
- `final/01-board-list.png`: 板一覧（1080×1920）
- `final/02-settings.png`: 設定一覧（1080×1920）
- `final/03-theme.png`: テーマ設定（1080×1920）
- `final/04-media.png`: 画像・動画設定（1080×1920）
- `final/05-gestures.png`: ジェスチャー設定（1080×1920）

## 再生成

JDKとIPA Pゴシックを用意します。[生成ツール](tools/GenerateStoreAssets.java) は Linux の `/usr/share/fonts/opentype/ipafont-gothic/ipagp.ttf` を読み込みます。リポジトリのルートで次を実行すると、同梱の背景・スクリーンショット・アイコンから [final](final) の6枚を上書きします。

```bash
javac -d store-assets/tools/build store-assets/tools/GenerateStoreAssets.java
java -cp store-assets/tools/build GenerateStoreAssets
```

背景画像は組版前の生成素材、`source-screens`は実機から取得した元画像です。公開掲示板の投稿内容、保存メモ、アップロード履歴など、利用者固有の内容が写る元画像は完成画像に使用していません。

## 背景画像の生成プロンプト

同梱の [背景画像](brand-background.png) を生成した際の指示です。完成画像の再生成には、このPNGをそのまま使えます。

```text
Use case: ads-marketing
Asset type: Google Play feature graphic and mobile screenshot background
Primary request: premium abstract brand background for a Japanese Android bulletin-board reader app, suggesting fast conversation flow and layered message threads without showing any literal interface
Scene/backdrop: deep midnight navy field with smooth flowing ribbons, subtle rounded translucent message-card shapes, and fine connected lines
Style/medium: polished modern 3D-gradient illustration, restrained and professional, crisp enough for an app store campaign
Composition/framing: wide flexible composition with the visual energy concentrated around the outer thirds and generous clean negative space near the center; must also tolerate portrait crops
Lighting/mood: soft luminous glow, calm, trustworthy, fast
Color palette: deep navy #020A37, electric cyan #39C6E8, soft indigo #5965D8, restrained coral #FF6B6B, small white highlights
Materials/textures: frosted glass, soft matte gradients, very subtle grain
Constraints: no text, no letters, no numbers, no logos, no trademarks, no phone mockups, no screenshots, no watermark, no human figures
Avoid: busy cyberpunk look, neon overload, chat app logos, speech bubbles with symbols, illegible glyphs
```

## 代替テキスト案

- フィーチャー グラフィック: Ole Board Browserのロゴ、板一覧画面、掲示板をもっと見やすくというメッセージ
- 板一覧: 複数の掲示板を一覧表示し、星ボタンでお気に入り登録できる画面
- 設定一覧: テーマ、板、お気に入り、画像・動画などをまとめて設定できる画面
- テーマ: ライト、ダーク、自由配色から表示テーマを選べる画面
- 画像・動画: サムネイルサイズ、保存先、取得サイズを設定できる画面
- ジェスチャー: 画面移動やレス操作へ割り当てるジェスチャーを設定できる画面
