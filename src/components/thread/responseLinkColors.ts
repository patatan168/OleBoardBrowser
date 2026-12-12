/** 本文リンクとスクロールバーの丸印で配色を共有する。 */
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { LINK_COLORS } from "@/constants/theme";
import type { ResponseUrlKind } from "@/functions/thread/responseUrl";

const RESPONSE_URL_COLORS: Record<ResponseUrlKind, { light: string; dark: string }> = {
  x: { light: LIGHT_MODE_CONTRAST_COLORS.responseUrl.x, dark: "#7dd3fc" },
  youtube: { light: "#dc2626", dark: "#fca5a5" },
  media: { light: LIGHT_MODE_CONTRAST_COLORS.responseUrl.media, dark: "#fdba74" },
  board: { light: LIGHT_MODE_CONTRAST_COLORS.responseUrl.board, dark: "#bef264" },
  other: LINK_COLORS,
};

/**
 * リンク種別とテーマに対応する本文・丸印の色を返す。
 * @param kind 本文リンクの種別。
 * @param isDark ダークテーマかどうか。
 * @param customLinkColor 自由配色を使用中の通常リンク色。
 * @returns リンク文字と丸印に適用する同じ色。
 */
export function resolveResponseLinkColor(kind: ResponseUrlKind, isDark: boolean, customLinkColor?: string): string {
  return (kind === "other" ? customLinkColor : undefined) ?? RESPONSE_URL_COLORS[kind][isDark ? "dark" : "light"];
}
