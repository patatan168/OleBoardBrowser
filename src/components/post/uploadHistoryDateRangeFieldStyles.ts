/** 日付欄の入力方式が異なっても、開始日・終了日の見出しと配置を共有する。 */
import { StyleSheet } from "react-native";

/** 各プラットフォームの日付欄に渡す入力値と変更通知。 */
export type UploadHistoryDateRangeFieldsProps = {
  from: string;
  isDark: boolean;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  to: string;
};

/** 日付2欄の共通スタイル。 */
export const dateRangeFieldStyles = StyleSheet.create({
  fields: { flexDirection: "row", gap: 10, marginTop: 14 },
  fieldBox: { flex: 1 },
  label: { marginBottom: 5, color: "#475569", fontSize: 12, fontWeight: "700" },
  labelDark: { color: "#a8b3c4" },
});
