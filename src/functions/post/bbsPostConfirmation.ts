const COOKIE_CONFIRMATION_MARKER_PATTERN = /<!--\s*(?:2ch_)?_?X:cookie\s*-->/iu;
const INPUT_TAG_PATTERN = /<input\b[^>]*>/giu;
const ATTRIBUTE_PATTERN = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gu;
const DEFAULT_CONFIRMATION_SUBMIT = "上記全てを承諾して書き込む";

/** 数値文字参照を範囲検証してUnicode文字へ戻す。 */
function decodeNumericEntity(code: string, radix: 10 | 16) {
  const codePoint = Number.parseInt(code, radix);
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return "�";
  return String.fromCodePoint(codePoint);
}

/** HTML属性で使われる基本文字参照を、フォーム値へ戻す。 */
function decodeHtmlAttribute(value: string) {
  return value
    .replace(/&quot;/giu, '"')
    .replace(/&apos;|&#39;/giu, "'")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&#x([0-9a-f]+);/giu, (_, code: string) => decodeNumericEntity(code, 16))
    .replace(/&#(\d+);/gu, (_, code: string) => decodeNumericEntity(code, 10))
    .replace(/&amp;/giu, "&");
}

/** inputタグから属性名とデコード済みの値を取り出す。 */
function parseInputAttributes(tag: string) {
  const attributes = new Map<string, string>();
  for (const match of tag.matchAll(ATTRIBUTE_PATTERN)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    attributes.set(name, decodeHtmlAttribute(match[2] ?? match[3] ?? match[4] ?? ""));
  }
  return attributes;
}

/**
 * 5chのCookie確認HTMLから、同じ投稿を承諾付きで再送するフィールドを生成する。
 * 応答に確認用マーカーがない場合は再送せず、任意HTMLによる二重投稿を防ぐ。
 * @param html bbs.cgiから返されたデコード済みHTML。
 * @param originalFields 最初に送信した投稿フィールド。
 * @returns 確認再送用フィールド。確認応答でなければnull。
 */
export function createBbsCookieConfirmationFields(
  html: string,
  originalFields: Readonly<Record<string, string>>,
): Record<string, string> | null {
  if (!COOKIE_CONFIRMATION_MARKER_PATTERN.test(html)) return null;

  const confirmationFields: Record<string, string> = { ...originalFields };
  let submitValue: string | undefined;
  for (const tag of html.match(INPUT_TAG_PATTERN) ?? []) {
    const attributes = parseInputAttributes(tag);
    const name = attributes.get("name");
    if (!name) continue;
    const type = attributes.get("type")?.toLowerCase() ?? "text";
    const value = attributes.get("value") ?? "";
    if (type === "hidden") confirmationFields[name] = value;
    if (type === "submit") submitValue = value || submitValue;
  }

  confirmationFields.suka ??= "pontan";
  confirmationFields.submit = submitValue ?? DEFAULT_CONFIRMATION_SUBMIT;
  return confirmationFields;
}
