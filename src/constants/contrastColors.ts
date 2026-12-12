/** ライトモードで使用する従来の文字・アイコン・アクセント色。 */
export const LIGHT_MODE_CONTRAST_COLORS = {
  secondaryText: "#64748b",
  mutedIcon: "#94a3b8",
  favoriteIcon: "#f59e0b",
  controlBorder: "#94a3b8",
  primaryOrange: "#ea580c",
  responseUrl: {
    x: "#0ea5e9",
    media: "#ea580c",
    board: "#65a30d",
  },
  activityGraph: {
    veryHigh: { color: "#dc2626", opacity: 1 },
    high: { color: "#ea580c", opacity: 0.96 },
    medium: { color: "#d97706", opacity: 0.88 },
    low: { color: "#ca8a04", opacity: 0.66 },
  },
} as const;

/** 通常のダーク背景から浮いて見える、レス系ポップアップの表面色。 */
export const DARK_THREAD_POPUP_SURFACE_COLOR = "#1f2837";

/** 安価・投稿者のどちらのポップアップでも、タップ元レスを示す暖色。 */
export const POPUP_SOURCE_RESPONSE_COLORS = { light: "#fff3dd", dark: "#433622" } as const;
