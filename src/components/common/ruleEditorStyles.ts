/** NG・名前付け画面で共通の入力フォームと一覧の配色・配置。 */
import { StyleSheet } from "react-native";

/** ルール種別によらず同じ操作で編集できる画面の基本スタイル。 */
export const ruleEditorStyles = StyleSheet.create({
  surfaceDark: { borderColor: "#303846", backgroundColor: "#171c26" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  inputDark: { color: "#f1f5f9", borderColor: "#475569", backgroundColor: "#202631" },
  content: { width: "100%", maxWidth: 760, alignSelf: "center", padding: 14, gap: 14 },
  section: { padding: 16, borderRadius: 14, backgroundColor: "#fff", borderWidth: 1, borderColor: "#dbe3ec" },
  sectionTitle: { marginBottom: 12, color: "#0f172a", fontSize: 17, fontWeight: "700" },
  label: { marginTop: 12, marginBottom: 7, color: "#334155", fontSize: 13, fontWeight: "700" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
