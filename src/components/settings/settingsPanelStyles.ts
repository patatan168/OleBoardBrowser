/** 設定画面で共通のカード、見出し、本文、配置を定義する。 */
import { StyleSheet } from "react-native";

/** 各設定画面が同じ見た目で使う余白と配色。 */
export const settingsPanelStyles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  containerDark: { backgroundColor: "#0b0f16" },
  card: { padding: 16, gap: 12, borderRadius: 16, backgroundColor: "#fff" },
  cardDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  label: { color: "#334155", fontSize: 13, fontWeight: "700" },
  settingRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  settingCopy: { flex: 1, minWidth: 0, gap: 5 },
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  screenDark: { backgroundColor: "#0b0f16" },
  content: { padding: 16, gap: 14 },
  notice: { padding: 10, borderRadius: 10, color: "#92400e", backgroundColor: "#fffbeb", lineHeight: 19 },
  noticeDark: { color: "#f6d38a", backgroundColor: "#342b18" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  compactCard: { padding: 16, gap: 10, borderRadius: 14, backgroundColor: "#fff" },
  compactTitle: { color: "#0f172a", fontSize: 15, fontWeight: "800" },
  compactNotice: { color: "#64748b", fontSize: 11, lineHeight: 17 },
  headingTitle: { color: "#0f172a", fontSize: 17, fontWeight: "700" },
  headingDescription: { color: "#475569", lineHeight: 20 },
  headingTextDark: { color: "#e5e7eb" },
});
