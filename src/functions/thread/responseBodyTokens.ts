/** UIに依存せず、レス本文を文字列・安価・URL・識別子のトークンへ解析する。 */

import { containsSchemeLessHttpUrl, EXPLICIT_HTTP_URL_SOURCE, HTTP_URL_PATTERN_SOURCE } from "../url/httpUrl";
import {
  extractResponseAnchorTargets,
  RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE,
  shouldIgnoreResponseAnchors,
} from "./responseAnchor";
import { splitResponseTextByKnownWacchois } from "./responseBodyIdentity";
import { classifyResponseUrl, type ResponseUrl } from "./responseUrl";

const RESPONSE_ID_PATTERN_SOURCE = String.raw`\bID:[A-Z0-9+./_-]+`;
// 安価には >>、HTTP(S)・IDには :、スキーム省略の既知ホストには . が必ずある。
const BODY_TOKEN_CANDIDATE = /[.:]|>>/u;
/** URL候補だけを差し替え、安価・URL・IDの出現順と優先順を共有する。 */
function createBodyTokenPattern(urlSource: string) {
  return new RegExp(`(${RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE})|(${urlSource})|(${RESPONSE_ID_PATTERN_SOURCE})`, "giu");
}

const BODY_TOKEN_PATTERN = createBodyTokenPattern(HTTP_URL_PATTERN_SOURCE);
const BODY_TOKEN_PATTERN_WITH_EXPLICIT_URLS = createBodyTokenPattern(EXPLICIT_HTTP_URL_SOURCE);
export type ResponseBodyToken =
  | { type: "text"; text: string }
  | { type: "anchor"; text: string; targets: readonly number[] }
  | { type: "url"; link: ResponseUrl }
  | { type: "identity"; identityKind: "id" | "wacchoi"; text: string; value: string };

/** レス本文を、セル再利用時にも再解析しない表示用トークンへ変換する。 */
export function tokenizeResponseBody(
  body: string,
  knownBoardUrls: ReadonlySet<string>,
  knownWacchois: ReadonlySet<string>,
  targetLimit?: number,
  ignoreAnchors = shouldIgnoreResponseAnchors(body, targetLimit),
): ResponseBodyToken[] {
  const tokens: ResponseBodyToken[] = [];
  if (!BODY_TOKEN_CANDIDATE.test(body)) {
    appendPlainBodyTokens(tokens, body, knownWacchois);
    return tokens;
  }
  const tokenPattern = containsSchemeLessHttpUrl(body) ? BODY_TOKEN_PATTERN : BODY_TOKEN_PATTERN_WITH_EXPLICIT_URLS;
  let offset = 0;
  // 種別を同じ走査で確定し、通常文やURLをアンカーとして再解析しない。
  for (;;) {
    // 解析中に別の本文を処理しても、次回の検索位置はこの本文のoffsetから復元する。
    tokenPattern.lastIndex = offset;
    const match = tokenPattern.exec(body);
    if (!match) break;
    appendPlainBodyTokens(tokens, body.slice(offset, match.index), knownWacchois);
    const text = match[0];
    if (match[1] !== undefined) {
      const targets = ignoreAnchors ? [] : extractResponseAnchorTargets(text, targetLimit);
      if (targets.length > 0) tokens.push({ type: "anchor", text, targets });
      else appendPlainBodyTokens(tokens, text, knownWacchois);
    } else if (match[2] !== undefined) {
      const link = classifyResponseUrl(text, knownBoardUrls);
      tokens.push({ type: "url", link: link.suffix ? { ...link, suffix: "" } : link });
      // 分離した括弧以降は通常文として再走査し、別URLや安価も取りこぼさない。
      offset = match.index + link.url.length;
      continue;
    } else {
      tokens.push({ type: "identity", identityKind: "id", text, value: text.slice(3) });
    }
    offset = match.index + text.length;
  }
  appendPlainBodyTokens(tokens, body.slice(offset), knownWacchois);
  return tokens;
}

/** 通常文はワッチョイだけ照合し、一時的なトークン配列を作らず末尾へ追加する。 */
function appendPlainBodyTokens(tokens: ResponseBodyToken[], text: string, knownWacchois: ReadonlySet<string>): void {
  if (!text) return;
  if (knownWacchois.size === 0) {
    tokens.push({ type: "text", text });
    return;
  }
  for (const segment of splitResponseTextByKnownWacchois(text, knownWacchois)) {
    tokens.push(
      segment.wacchoi
        ? { type: "identity", identityKind: "wacchoi", text: segment.text, value: segment.wacchoi }
        : { type: "text", text: segment.text },
    );
  }
}
