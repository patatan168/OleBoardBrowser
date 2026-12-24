/** 本文URLの候補抽出、日本語・絵文字・括弧の分離、スキーム省略の補正を共有する。 */
const SCHEMELESS_HTTP_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "imgur.com",
  "www.imgur.com",
  "m.imgur.com",
  "i.imgur.com",
  "gyazo.com",
  "www.gyazo.com",
  "i.gyazo.com",
  "pbs.twimg.com",
  "video.twimg.com",
  "i.ytimg.com",
];
const SCHEMELESS_HOST_SOURCE = SCHEMELESS_HTTP_HOSTS.map((host) => host.replaceAll(".", "\\.")).join("|");
const URL_PROSE_CHARACTERS = String.raw`\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0E\uFE0F\u20E3`;
const URL_KEYCAP_SOURCE = String.raw`[0-9#*]\uFE0F?\u20E3`;
const URL_PROSE_BOUNDARY_SOURCE = `(?:${URL_KEYCAP_SOURCE}|[${URL_PROSE_CHARACTERS}])`;
const URL_PROSE_BOUNDARY_PATTERN = new RegExp(URL_PROSE_BOUNDARY_SOURCE, "u");
// 日本語を区切りとして何件もURLが続いても、後続本文を毎回末尾まで読み直さない。
const URL_CHARACTER_SOURCE = String.raw`(?:(?!${URL_KEYCAP_SOURCE})[^\s<>"'${URL_PROSE_CHARACTERS}])`;
// メール・別ホスト・既存URLのパスの途中を、既知サービスの省略URLとして取り出さない。
const SCHEMELESS_HTTP_URL_SOURCE = String.raw`(?<![a-z0-9_@./:%+\-])(?://)?(?:${SCHEMELESS_HOST_SOURCE})(?![a-z0-9_@:%+\-]|\.[a-z0-9_-])(?:[/?#]${URL_CHARACTER_SOURCE}*)?`;
const SCHEMELESS_HTTP_URL_PATTERN = new RegExp(SCHEMELESS_HTTP_URL_SOURCE, "iuy");
const SCHEMELESS_HOST_MAX_LENGTH = Math.max(...SCHEMELESS_HTTP_HOSTS.map((host) => host.length));
const hostSuffixes = new Set(SCHEMELESS_HTTP_HOSTS.map((host) => host.slice(host.lastIndexOf(".") + 1)));
const SCHEMELESS_HOST_SUFFIX_PATTERN = new RegExp(`\\.(?:${[...hostSuffixes].join("|")})`, "giu");
const EXACT_SCHEMELESS_HTTP_URL_PATTERN = new RegExp(`^(?:${SCHEMELESS_HTTP_URL_SOURCE})$`, "iu");
/** スキーム付きURLとh省略URLだけの候補パターン。 */
export const EXPLICIT_HTTP_URL_SOURCE = String.raw`h?ttps?:\/\/${URL_CHARACTER_SOURCE}+`;

/** HTTP(S)・h省略・既知ホストのスキーム省略に共通のURL候補パターン。 */
export const HTTP_URL_PATTERN_SOURCE = `(?:${EXPLICIT_HTTP_URL_SOURCE}|${SCHEMELESS_HTTP_URL_SOURCE})`;
const HTTP_URL_PATTERN = new RegExp(HTTP_URL_PATTERN_SOURCE, "giu");
const EXPLICIT_HTTP_SCHEME_PATTERN = /h?ttps?:\/\//giu;
const EXPLICIT_HTTP_URL_PATTERN = new RegExp(EXPLICIT_HTTP_URL_SOURCE, "iuy");
// ASCIIの印字文字から引用符と山括弧を除く。既知の区切りで終わる場合だけ簡易照合を使う。
const ASCII_HTTP_URL_PATTERN = /h?ttps?:\/\/[!#-&(-;=?-~]+(?=[\s<>"']|$)/iuy;

/** スキーム省略が許可されたサービスのURL候補を含むか判定する。 */
export function containsSchemeLessHttpUrl(text: string) {
  if (!text.includes(".")) return false;
  SCHEMELESS_HOST_SUFFIX_PATTERN.lastIndex = 0;
  for (
    let suffix = SCHEMELESS_HOST_SUFFIX_PATTERN.exec(text);
    suffix;
    suffix = SCHEMELESS_HOST_SUFFIX_PATTERN.exec(text)
  ) {
    // 末尾に続くホスト名だけを取り出し、長い本文全体は小文字化しない。
    const prefix = text.slice(Math.max(0, suffix.index - SCHEMELESS_HOST_MAX_LENGTH), suffix.index);
    const hostPart = /[a-z0-9.-]+$/iu.exec(prefix);
    if (!hostPart) continue;
    let start = suffix.index - hostPart[0].length;
    if (start >= 2 && text.startsWith("//", start - 2)) start -= 2;
    SCHEMELESS_HTTP_URL_PATTERN.lastIndex = start;
    if (SCHEMELESS_HTTP_URL_PATTERN.test(text)) return true;
  }
  return false;
}

const URL_REQUIRES_PROSE_OR_BRACKET_SCAN = /[()[\]{}]|[^!-~]/u;
const URL_BRACKET_PATTERN = /[\p{Ps}\p{Pe}]/gu;
const ASCII_BRACKET_PAIRS = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
]);
const TRAILING_PUNCTUATION_PATTERN = /[,.、。!！?？]+$/u;

/**
 * URL候補から日本語・絵文字・周囲の括弧と文末記号を分離する。
 * @param rawUrl スキーム付き、h省略、または許可ホストのURL候補。
 * @returns 表示・遷移用URLと、それ以降の元の文字列。URL内で対応する半角括弧は保持する。
 */
export function splitHttpUrlSuffix(rawUrl: string) {
  if (!URL_REQUIRES_PROSE_OR_BRACKET_SCAN.test(rawUrl)) {
    const url = rawUrl.replace(TRAILING_PUNCTUATION_PATTERN, "");
    return { url, suffix: rawUrl.slice(url.length) };
  }
  const closers: { closer: string; index: number }[] = [];
  const proseStart = URL_PROSE_BOUNDARY_PATTERN.exec(rawUrl)?.index;
  let end = proseStart ?? rawUrl.length;
  for (const match of rawUrl.matchAll(URL_BRACKET_PATTERN)) {
    if (match.index >= end) break;
    const bracket = match[0];
    const closer = ASCII_BRACKET_PAIRS.get(bracket);
    if (closer) closers.push({ closer, index: match.index });
    else if (bracket !== closers.pop()?.closer) {
      end = match.index;
      break;
    }
  }
  // 対応する閉じ括弧まで含められなかった半角括弧は、URLの一部にしない。
  if (closers[0]) end = Math.min(end, closers[0].index);
  const url = rawUrl.slice(0, end).replace(TRAILING_PUNCTUATION_PATTERN, "");
  return { url, suffix: rawUrl.slice(url.length) };
}

/** スキーム位置を先に探し、本文の地の文へUnicodeのURL文字判定を繰り返さない。 */
function findExplicitHttpUrl(text: string, offset: number): RegExpExecArray | null {
  EXPLICIT_HTTP_SCHEME_PATTERN.lastIndex = offset;
  for (let scheme = EXPLICIT_HTTP_SCHEME_PATTERN.exec(text); scheme; scheme = EXPLICIT_HTTP_SCHEME_PATTERN.exec(text)) {
    ASCII_HTTP_URL_PATTERN.lastIndex = scheme.index;
    const asciiMatch = ASCII_HTTP_URL_PATTERN.exec(text);
    if (asciiMatch) return asciiMatch;
    EXPLICIT_HTTP_URL_PATTERN.lastIndex = scheme.index;
    const unicodeMatch = EXPLICIT_HTTP_URL_PATTERN.exec(text);
    if (unicodeMatch) return unicodeMatch;
  }
  return null;
}

/** URLの有無だけが必要な場合、候補列の生成や末尾の整形を省く。 */
export function containsHttpUrl(text: string) {
  return findExplicitHttpUrl(text, 0) !== null || containsSchemeLessHttpUrl(text);
}

/**
 * 本文中のURLを、日本語・絵文字・周囲の括弧を含めず出現順に走査する。
 * @param text URLを含む本文。
 * @returns 元の本文上のUTF-16 indexを保持するURLのマッチ列。許可ホストのスキーム省略も含む。
 */
export function* matchHttpUrls(text: string) {
  const hasSchemeLess = containsSchemeLessHttpUrl(text);
  if (!hasSchemeLess && !text.includes("://")) return;
  let offset = 0;
  for (;;) {
    // コンパイル済みパターンを使い、別の走査をyield中に挟んでも位置を共有しない。
    HTTP_URL_PATTERN.lastIndex = offset;
    const match = hasSchemeLess ? HTTP_URL_PATTERN.exec(text) : findExplicitHttpUrl(text, offset);
    if (!match) return;
    const { url } = splitHttpUrlSuffix(match[0]);
    match[0] = url;
    offset = match.index + url.length;
    yield match;
  }
}

/**
 * h省略と許可ホストのスキーム省略を、通信・遷移に使えるURLへ補正する。
 * @param url 本文から抽出したURL。
 * @returns ttp/ttpsにはh、許可ホストにはhttps://を補う。それ以外は入力値。
 */
export function normalizeIncompleteHttpUrl(url: string) {
  if (/^ttps?:\/\//i.test(url)) return `h${url}`;
  if (/^https?:\/\//i.test(url)) return url;
  if (!EXACT_SCHEMELESS_HTTP_URL_PATTERN.test(url)) return url;
  return url.startsWith("//") ? `https:${url}` : `https://${url}`;
}
