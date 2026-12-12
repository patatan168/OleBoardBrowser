/** 操作対象も検索強調もない本文を、追加コンポーネントなしで表示できるか判定する。 */
import type { ResponseBodyToken } from "./responseBodyTokens";

/** 空本文と単一の通常文だけを返す。操作対象や検索がある場合はnullを返す。 */
export function getPlainResponseBodyText(tokens: readonly ResponseBodyToken[], searchQuery: string): string | null {
  if (searchQuery.trim()) return null;
  if (tokens.length === 0) return "";
  return tokens.length === 1 && tokens[0].type === "text" ? tokens[0].text : null;
}
