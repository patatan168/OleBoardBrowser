/** レスとリンクの操作メニューで、見出しや区切りに用いる配色を共有する。 */
import { StyleSheet } from "react-native";

/** 通常の詳細メニューに適用する基本の表示スタイル。 */
export const threadActionMenuStyles = StyleSheet.create({
  headingDark: { backgroundColor: "#11161f" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  borderDark: { borderTopColor: "#303846" },
  actionPressedDark: { backgroundColor: "#252c38" },
  heading: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, backgroundColor: "#f8fafc" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
});
