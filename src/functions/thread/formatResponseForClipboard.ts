import type { typeParseDat } from "@/functions/dat/parseDat";

type ClipboardResponse = Pick<
  typeParseDat,
  "index" | "name" | "donguri" | "wacchoi" | "date" | "id" | "secondaryId" | "body"
>;

export type ResponseCopyTarget = "id" | "secondaryId" | "wacchoi" | "url" | "all";

/** レス番号と投稿者情報を、本文を含まない1行のヘッダーへ整形する。 */
export function formatResponseHeaderForClipboard(response: ClipboardResponse): string {
  const identity = [
    response.name || "名無しさん",
    response.donguri,
    response.wacchoi ? `(${response.wacchoi})` : "",
    response.secondaryId ? `ID:${response.secondaryId}` : "",
    response.date,
    response.id ? `ID:${response.id}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return `${response.index} ${identity}`;
}

/**
 * レスの表示情報を、他のアプリへ貼り付けやすいプレーンテキストへ整形する。
 *
 * @param response - コピー対象のレス。
 * @returns レス番号、投稿者情報、本文を含む文字列。
 */
export function formatResponseForClipboard(response: ClipboardResponse): string {
  return `${formatResponseHeaderForClipboard(response)}\n${response.body}`;
}

/**
 * レス操作メニューで選んだ対象だけをコピー用文字列へ変換する。
 *
 * @param response コピー対象のレス。
 * @param target コピーする項目。
 * @param responseUrl 指定レスを直接開くURL。レスURLを選んだ場合だけ使用する。
 * @returns コピーする文字列。対象項目がない場合はnull。
 */
export function getResponseCopyText(
  response: ClipboardResponse,
  target: ResponseCopyTarget,
  responseUrl?: string,
): string | null {
  if (target === "id") return response.id || null;
  if (target === "secondaryId") return response.secondaryId || null;
  if (target === "wacchoi") return response.wacchoi || null;
  if (target === "url") return responseUrl || null;
  return formatResponseForClipboard(response);
}
