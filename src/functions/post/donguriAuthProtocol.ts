/** どんぐり公式画面が未ログイン用フォームか判定する。 */
export function isDonguriLoginPage(body: string): boolean {
  return /<form\b[^>]*action=["']\/login["'][\s\S]*name=["']email["'][\s\S]*name=["']password["']/iu.test(body);
}

/** どんぐり基地のHTMLから警備員・ハンターの表示名を取得する。 */
export function parseDonguriAccountLabel(body: string): string | null {
  const text = body
    .replace(/<script[\s\S]*?<\/script>/giu, " ")
    .replace(/<style[\s\S]*?<\/style>/giu, " ")
    .replace(/<[^>]+>/gu, "\n")
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/[ \t]+/gu, " ");
  return text.match(/(?:警備員|ハンター)[^\n]{0,100}/u)?.[0].trim() || null;
}

/** どんぐり認証応答から利用者向けの短いエラー文を取得する。 */
export function parseDonguriAuthError(body: string): string {
  const message = body
    .replace(/^NG<>/u, "")
    .replace(/<br\s*\/?>/giu, "\n")
    .replace(/<[^>]+>/gu, " ")
    .replace(/[ \t]+/gu, " ")
    .trim();
  return message.slice(0, 500) || "どんぐりシステムへログインできませんでした";
}
