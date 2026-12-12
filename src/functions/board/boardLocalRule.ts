import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";

const HIDDEN_ELEMENT_PATTERN = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;
const ANCHOR_PATTERN = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const BLOCK_END_PATTERN = /<\/(?:address|blockquote|center|div|h[1-6]|li|ol|p|pre|table|td|th|tr|ul)\s*>/gi;
const HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9:-]*(?:\s[^<>]*)?\s*\/?>/gi;

/** 板URLからローカルルール本文の標準URLを作る。 */
export function getBoardLocalRuleUrl(boardUrl: string) {
  const directoryUrl = new URL(boardUrl);
  if (!directoryUrl.pathname.endsWith("/")) directoryUrl.pathname += "/";
  directoryUrl.search = "";
  directoryUrl.hash = "";
  return new URL("head.txt", directoryUrl).toString();
}

/** アンカーのリンク先を安全なHTTP(S) URLへ解決する。 */
function resolveRuleLink(attributes: string, boardUrl: string) {
  const match = attributes.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const rawHref = match?.[1] ?? match?.[2] ?? match?.[3];
  if (!rawHref) return null;
  try {
    const url = new URL(decodeHtmlEntities(rawHref), boardUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** ローカルルール内のHTMLアンカーを、表示名と遷移先が分かる文字列へ変換する。 */
function formatRuleAnchor(attributes: string, body: string, boardUrl: string) {
  const label = decodeHtmlEntities(body.replace(HTML_TAG_PATTERN, "")).trim();
  const url = resolveRuleLink(attributes, boardUrl);
  if (!url) return label;
  return !label || label === url ? url : `${label}（${url}）`;
}

/**
 * head.txtのHTML断片を、リンク先を保った読みやすいプレーンテキストへ変換する。
 * @param html head.txtから取得した未加工のHTML断片。
 * @param boardUrl 相対リンクを解決する板URL。
 * @returns 表示用本文。空またはタグだけの場合は空文字列。
 */
export function formatBoardLocalRule(html: string, boardUrl: string) {
  const text = decodeHtmlEntities(
    html
      .replace(HIDDEN_ELEMENT_PATTERN, "")
      .replace(HTML_COMMENT_PATTERN, "")
      .replace(ANCHOR_PATTERN, (_match, attributes: string, body: string) =>
        formatRuleAnchor(attributes, body, boardUrl),
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<hr\s*\/?>/gi, "\n")
      .replace(/<\/li\s*>\s*<li\b[^>]*>/gi, "\n・")
      .replace(/<li\b[^>]*>/gi, "\n・")
      .replace(BLOCK_END_PATTERN, "\n")
      .replace(HTML_TAG_PATTERN, ""),
  ).replace(/\r\n?/g, "\n");

  const lines = text.split("\n").map((line) => line.replace(/[\t \u00a0]+/g, " ").trim());
  const normalized: string[] = [];
  for (const line of lines) {
    if (line || normalized.at(-1)) normalized.push(line);
  }
  return normalized.join("\n").trim();
}
