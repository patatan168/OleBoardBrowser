/** メモとアップロード履歴の期間指定欄を、対応する入力方式で表示する。 */
import { StyleSheet, Text, TextInput, View } from "react-native";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";

import { dateRangeFieldStyles, type UploadHistoryDateRangeFieldsProps } from "./uploadHistoryDateRangeFieldStyles";

export type { UploadHistoryDateRangeFieldsProps } from "./uploadHistoryDateRangeFieldStyles";

/** Android以外では日付文字列を直接入力する期間指定欄を表示する。 */
export function UploadHistoryDateRangeFields({
  from,
  isDark,
  onFromChange,
  onToChange,
  to,
}: UploadHistoryDateRangeFieldsProps) {
  return (
    <View style={dateRangeFieldStyles.fields}>
      <DateField label="開始日" value={from} onChange={onFromChange} isDark={isDark} />
      <DateField label="終了日" value={to} onChange={onToChange} isDark={isDark} />
    </View>
  );
}

/** カレンダーを使わない環境で、開始日・終了日を同じ形式で直接入力する。 */
function DateField({
  label,
  value,
  onChange,
  isDark,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  isDark: boolean;
}) {
  return (
    <View style={dateRangeFieldStyles.fieldBox}>
      <Text style={[dateRangeFieldStyles.label, isDark && dateRangeFieldStyles.labelDark]}>{label}</Text>
      <TextInput
        accessibilityLabel={`期間選択の${label}`}
        autoCapitalize="none"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        onChangeText={onChange}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
        style={[styles.input, isDark && styles.inputDark]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 48,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 9,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  inputDark: { borderColor: "#475569", color: "#f1f5f9", backgroundColor: "#202631" },
});
