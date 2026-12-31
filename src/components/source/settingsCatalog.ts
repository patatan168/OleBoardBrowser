/** 設定カテゴリと検索項目の定義を、画面描画から独立して管理する。 */
export type SettingsSection =
  | "theme"
  | "sources"
  | "favorites"
  | "identities"
  | "wordMarkers"
  | "autoFetchNotification"
  | "donguri"
  | "media"
  | "responseDisplay"
  | "interaction"
  | "footer"
  | "gestureFlick"
  | "upload"
  | "kakikomi"
  | "backup"
  | "developer";

export const SETTINGS_SECTIONS: { id: SettingsSection; label: string; description: string; icon: string }[] = [
  { id: "theme", label: "テーマ", description: "画面の向き、配色、背景画像、フルスクリーン", icon: "色" },
  { id: "sources", label: "板", description: "掲示板の追加・編集・削除", icon: "板" },
  { id: "favorites", label: "お気に入り板", description: "表示順、削除、起動時のTOP設定", icon: "☆" },
  {
    id: "identities",
    label: "名前・メール・検索",
    description: "板別の入力候補とお気に入り検索",
    icon: "名",
  },
  { id: "media", label: "画像・動画", description: "サムネイル、保存先、キャッシュ", icon: "画" },
  { id: "upload", label: "アップロード", description: "画像のアップロード先と認証情報", icon: "送" },
  { id: "kakikomi", label: "書き込み履歴", description: "kakikomi.txtの書き出し", icon: "書" },
  { id: "responseDisplay", label: "レス表示", description: "シンプル表示、文字、行間、余白", icon: "文" },
  { id: "interaction", label: "操作", description: "スクロール、更新、レスの強調", icon: "操" },
  { id: "wordMarkers", label: "キーワードマーカー", description: "レス本文の登録語にマーカーを引く", icon: "印" },
  { id: "footer", label: "フッター設定", description: "項目、並び順、横幅、文字・アイコン", icon: "下" },
  {
    id: "gestureFlick",
    label: "ジェスチャー・フリック",
    description: "左右スワイプ、曲げジェスチャー、レス長押しフリック",
    icon: "指",
  },
  {
    id: "autoFetchNotification",
    label: "自動取得・通知",
    description: "動作モード、返信通知、DAT取得条件",
    icon: "取",
  },
  { id: "donguri", label: "どんぐり", description: "ログイン状態、メール認証、ログアウト", icon: "栗" },
  { id: "backup", label: "バックアップ", description: "設定の書き出しとインポート", icon: "保" },
  { id: "developer", label: "開発者モード", description: "エラー詳細などの開発者向け設定", icon: "開" },
];

type SettingsSearchItem = {
  section: SettingsSection;
  title: string;
  description: string;
  keywords: string;
};

const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  {
    section: "wordMarkers",
    title: "キーワードマーカー",
    description: "レス本文の登録語にマーカーを引く",
    keywords: "キーワードの色付け フィルタ強調 ハイライト 強調 ワード マーカー 色 板別 絞り込まない",
  },
  {
    section: "theme",
    title: "画面の向き",
    description: "縦固定・横固定・自動回転、横画面のフッター位置とボタンの高さ",
    keywords:
      "横画面 縦画面 回転 ロック 左 右 下 フッター 高さ 縦幅 上部 ヘッダー ボタン 横画面の上部ボタンの高さ 左右フッターボタンの高さ orientation landscape portrait",
  },
  {
    section: "interaction",
    title: "板更新時の新着スレッド音",
    description: "新着スレッドの通知音・音源選択・試聴",
    keywords: "効果音 音楽 サウンド 新着 通知 sound music audio",
  },
  {
    section: "theme",
    title: "表示テーマ",
    description: "自動・ライト・ダークと自由配色を設定",
    keywords: "外観 appearance color scheme 端末 背景 文字 リンク カスタム",
  },
  {
    section: "theme",
    title: "背景画像・透明度",
    description: "背景画像を選び、画像の濃さを調整",
    keywords: "壁紙 wallpaper image opacity 不透明度 透過 薄く 濃く",
  },
  {
    section: "theme",
    title: "フルスクリーン",
    description: "ステータスバーとナビゲーションバーを隠す",
    keywords: "全画面 fullscreen immersive フル画面",
  },
  {
    section: "theme",
    title: "外周・システムバー",
    description: "ステータスバーの背景と文字色を設定",
    keywords: "外側 セーフエリア アイコン status bar",
  },
  { section: "sources", title: "板の管理", description: "掲示板の追加・編集・削除", keywords: "bbs menu url 掲示板" },
  {
    section: "favorites",
    title: "お気に入り板をTOPにする",
    description: "起動時に掲示板を横断したお気に入り板一覧を表示",
    keywords: "ホーム 最初 起動 トップ favorite",
  },
  {
    section: "favorites",
    title: "お気に入り板の並び順・削除",
    description: "お気に入り板を上下に並べ替えるか、一覧から削除",
    keywords: "順番 移動 ソート 解除 消す favorite order delete",
  },
  {
    section: "identities",
    title: "板別の名前・メール・お気に入り検索",
    description: "板を選んで入力候補を追加、並べ替え、削除",
    keywords: "投稿者 identity mail sage 検索 favorite 順序",
  },
  {
    section: "autoFetchNotification",
    title: "バックグラウンドDAT取得",
    description: "スレタイ条件に一致するDATを定期取得",
    keywords: "板別 正規表現 interval 間隔 一括 オフ 閲覧履歴 キャッシュ",
  },
  {
    section: "autoFetchNotification",
    title: "自分のレスへの返信通知",
    description: "定期取得で見つけた新しい返信を通知",
    keywords: "通知 自分のレス 返信 アンカー notification",
  },
  {
    section: "donguri",
    title: "どんぐりシステム",
    description: "ログイン状態の確認、メール認証、ログアウト",
    keywords: "acorn 警備員 ハンター cookie アカウント password",
  },
  { section: "media", title: "サムネイルの大きさ", description: "画像・動画の表示サイズ", keywords: "幅 小 中 大" },
  {
    section: "media",
    title: "画像取得サイズを制限",
    description: "1〜50MB・無制限とサイズ不明時の扱い",
    keywords: "画像 容量 サイズ MB 無制限 Content-Length",
  },
  {
    section: "developer",
    title: "開発者モード",
    description: "通信・処理エラーの詳細とレス表示検証",
    keywords: "警告 バッジ debug developer ネットワーク 検証 ヘッダー AA どんぐり 名付け NG レイアウト",
  },
  {
    section: "media",
    title: "メディアを即時保存",
    description: "保存時のフォルダ選択と保存先",
    keywords: "画像 動画 ディレクトリ",
  },
  {
    section: "media",
    title: "画像プレビューキャッシュ",
    description: "ネイティブキャッシュと一括削除",
    keywords: "一時保存 MB",
  },
  {
    section: "media",
    title: "サムネイルを自動取得しない",
    description: "回線を問わず画像・動画のサムネイルをタップして取得",
    keywords: "画像 動画 非表示 隠す Wi-Fi WiFi 通信量 手動",
  },
  {
    section: "media",
    title: "携帯回線では取得しない",
    description: "モバイル通信時のサムネイル取得",
    keywords: "通信量 セルラー",
  },
  {
    section: "media",
    title: "注意画像を隠す",
    description: "注意返信が付いた画像の表示としきい値",
    keywords: "グロ 閲覧注意 モザイク AI画像フィルター アダルト 判定履歴",
  },
  {
    section: "interaction",
    title: "勢いグラフ付きスクロールバー",
    description: "投稿速度・安価集中位置の表示、幅、静止ジャンプ判定",
    keywords: "つまみ グラフ レス 安価 返信 タップ 指ぶれ 感度",
  },
  {
    section: "interaction",
    title: "返信先が多いレスの安価を無視",
    description: "返信数やツリー、ポップアップに反映する1レスあたりの返信先の上限を変更",
    keywords: "アンカー 範囲指定 大量 連続 複数 しきい値 閾値 制限 解除",
  },
  {
    section: "interaction",
    title: "自動スクロールの速度",
    description: "レスを自動で読む速さを調整。フッターの「自動スクロール」長押しでも変更できます。",
    keywords: "オートスクロール スピード ショートカット スライダー",
  },
  {
    section: "interaction",
    title: "自動スクロールのレス取得間隔",
    description: "末尾で新着レスを確認する間隔を5〜300秒で調整。フッターの「自動スクロール」長押しでも変更できます。",
    keywords: "オートスクロール 自動更新 更新間隔 新着確認 待機 リロード",
  },
  {
    section: "interaction",
    title: "リンクの位置を表示",
    description: "レスのスクロールバーにリンクの丸印を表示",
    keywords: "マッピング X YouTube 画像 URL カスタムスクロールバー",
  },
  {
    section: "footer",
    title: "フッターの表示とショートカット",
    description: "スレッド・スレッド一覧の項目、並び順、横幅、文字・アイコン表示",
    keywords: "下部 ボタン アイコン プレビュー 検索 先頭 末尾 書き込み",
  },
  {
    section: "responseDisplay",
    title: "シンプル表示",
    description: "レス番号と本文だけを表示します。",
    keywords: "本文のみ ツリー表示 通常表示 長押し フッター 名前 日付 ID 非表示",
  },
  {
    section: "responseDisplay",
    title: "レス表示の大きさ・余白",
    description: "名無しの省略、本文・名前欄の文字と行間、レス内の余白を調整",
    keywords: "フォント サイズ 行高 行間 名前 ヘッダー 日時 ID マージン padding 密度",
  },
  {
    section: "responseDisplay",
    title: "レス本文の空白",
    description: "連続空行、末尾の空行、行末空白の表示を設定",
    keywords: "スペース 改行 AA トリム whitespace blank line",
  },
  {
    section: "gestureFlick",
    title: "左右スワイプで戻る・進む",
    description: "左右の操作割り当てとスワイプ感度",
    keywords: "横 左 右 スワイプ 戻る 進む 履歴 感度 距離",
  },
  {
    section: "gestureFlick",
    title: "曲げジェスチャーで先頭・末尾へ移動",
    description: "右へ進んでから上下へ曲げるジェスチャーと感度",
    keywords: "スワイプ 右 上 下 L字",
  },
  {
    section: "interaction",
    title: "レス・URLの長押し時間",
    description: "操作メニューが開くまでの時間",
    keywords: "長押し コピー NG 共有 ms 感度",
  },
  {
    section: "gestureFlick",
    title: "レス長押しのフリック操作",
    description: "上下左右へ割り当てるレス操作",
    keywords: "長押し パレット 上 下 左 右 コピー NG 共有 名前 フリック",
  },
  {
    section: "interaction",
    title: "レス更新後の位置",
    description: "更新後の表示位置と引っ張り距離",
    keywords: "更新ボタン 引っ張り更新 末尾 その場 感度 距離",
  },
  { section: "interaction", title: "検索ワードのマーカー", description: "検索結果の強調色", keywords: "ハイライト 色" },
  {
    section: "interaction",
    title: "安価がついたレスの強調",
    description: "返信数による強調段階と色",
    keywords: "返信 アンカー しきい値",
  },
  {
    section: "upload",
    title: "画像アップロード先",
    description: "自動切替・Catbox・Litterbox・Uguu",
    keywords: "サービス 保存先",
  },
  { section: "upload", title: "Gyazo Access Token", description: "Gyazoの認証情報", keywords: "アクセストークン" },
  { section: "upload", title: "ImgBB APIキー", description: "ImgBBの認証情報", keywords: "api key" },
  {
    section: "kakikomi",
    title: "kakikomi.txtを書き出す",
    description: "成功したレス投稿と新規スレッド作成の履歴を保存",
    keywords: "書き込み 投稿 履歴 export Jane Xeno",
  },
  {
    section: "backup",
    title: "設定のバックアップとインポート",
    description: "設定一式をJSONファイルへ書き出し、別の端末へ移行",
    keywords: "保存 復元 移行 export import json",
  },
];

/** 項目名・説明・別名を対象に、大文字小文字と前後の空白を無視して検索する。 */
export function searchSettings(query: string) {
  const normalizedSettingsQuery = query.trim().toLocaleLowerCase();
  if (!normalizedSettingsQuery) return [];
  return SETTINGS_SEARCH_ITEMS.filter((item) => {
    const searchableText = `${item.title} ${item.description} ${item.keywords}`.toLocaleLowerCase();
    return searchableText.includes(normalizedSettingsQuery);
  });
}
