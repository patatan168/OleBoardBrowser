/** DAT本文からタグと区切りの空白を取り除き、表示用の改行へ変換する。 */
import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";

const DAT_BREAK_PATTERN = / <br\s*\/?> |<br\s*\/?>/gi;
const DAT_HORIZONTAL_RULE_PATTERN = /\s*<hr\s*\/?>\s*/gi;
const DAT_HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9:-]*(?:\s[^<>]*)?\s*\/?>/gi;

/**
 * datのレス本文を、AAの行頭空白を保った表示文字列へ変換する。
 * datが各本文と改行タグの外側へ付ける空白1文字だけを除去する。
 * @param rawBody datに格納された未加工の本文。
 * @returns HTML文字参照と改行を復元した本文。
 */
export function formatDatBody(rawBody: string) {
  const start = rawBody.startsWith(" ") ? 1 : 0;
  const end = rawBody.endsWith(" ") ? -1 : rawBody.length;
  let body = rawBody.slice(start, end);
  if (body.includes("<")) {
    body = body.replace(DAT_BREAK_PATTERN, "\n");
    if (body.includes("<")) {
      if (/<hr/i.test(body)) body = body.replace(DAT_HORIZONTAL_RULE_PATTERN, "\n");
      body = body.replace(/<a[^>]*>(.*?)<\/a>/gi, "$1").replace(DAT_HTML_TAG_PATTERN, "");
    }
  }
  body = decodeHtmlEntities(body);
  return body.includes("\r") ? body.replace(/\r\n?/g, "\n") : body;
}
