/** 投稿が受理されず、どんぐりの保存・成長後に再操作が必要な応答か判定する。 */
export function isDonguriPostRetryRequired(message: string) {
  return /どんぐり(?:レベルが足りません|が枯れ|[\s\S]{0,120}(?:埋め|植え))/iu.test(message);
}

/**
 * 5chのどんぐり投稿エラーを、入力を保持したまま次の操作が分かる案内へ変換する。
 * @param message bbs.cgiから抽出した応答文。
 * @returns どんぐり固有の応答なら案内文、それ以外なら元の文。
 */
export function formatDonguriPostMessage(message: string) {
  if (/どんぐりCookie[\s\S]{0,80}(?:有効期限|ログイン)/iu.test(message)) {
    return `どんぐりのログイン期限が切れています。「設定」→「どんぐり」から状態確認またはログインを行ってください。\n\n${message}`;
  }
  if (/どんぐりレベルが足りません/iu.test(message)) {
    return `どんぐりを保存しました。表示された必要レベルまで上がってから、もう一度「投稿」を押してください。\n\n${message}`;
  }
  if (/どんぐりが枯れ/iu.test(message)) {
    return `どんぐりを植え直しました。本文は残っています。もう一度「投稿」を押してください。\n\n${message}`;
  }
  if (/どんぐり[\s\S]{0,120}(?:埋め|植え)/iu.test(message)) {
    return `どんぐりを保存しました。本文は残っています。もう一度「投稿」を押してください。\n\n${message}`;
  }
  return message;
}
