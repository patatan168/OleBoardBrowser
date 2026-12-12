/** DAT先頭行のタイトル欄を画面・履歴用に取り出す。 */
import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";
import { isNumberedDatText } from "./datLineFields.ts";

/** 通常DATと番号付きrawのタイトルを復元し、タイトルがない場合はnullを返す。 */
export function getDatTitle(datText: string): string | null {
  const newline = datText.indexOf("\n");
  const firstLine = newline < 0 ? datText : datText.slice(0, newline);
  const fields = firstLine.split("<>");
  const title = fields[isNumberedDatText(firstLine) ? 5 : 4];
  return decodeHtmlEntities((title ?? "").replace(/<[^>]*>/gu, "")).trim() || null;
}
