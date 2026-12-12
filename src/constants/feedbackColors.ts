/** 成否や警告を、ライト・ダーク双方で読み取れる共通文字色。 */
export const FEEDBACK_COLORS = {
  light: {
    success: "#166534",
    warning: "#92400e",
    error: "#b91c1c",
    danger: "#dc2626",
  },
  dark: {
    success: "#86efac",
    warning: "#fcd34d",
    error: "#fca5a5",
    danger: "#fca5a5",
  },
} as const;
