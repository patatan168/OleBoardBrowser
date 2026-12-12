/** メモとアップロード履歴の期間指定欄を、対応する入力方式で表示する。 */
import { DatePickerDialog, Host } from "@expo/ui/jetpack-compose";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { LINK_COLORS } from "@/constants/theme";

import { dateRangeFieldStyles, type UploadHistoryDateRangeFieldsProps } from "./uploadHistoryDateRangeFieldStyles";

export type { UploadHistoryDateRangeFieldsProps } from "./uploadHistoryDateRangeFieldStyles";

type PickerTarget = "from" | "to";

function toPickerDate(value: string) {
  return value ? new Date(`${value}T00:00:00.000Z`) : undefined;
}

function getInitialDate(value: string) {
  if (value) return `${value}T00:00:00.000Z`;
  const today = new Date();
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())).toISOString();
}

function formatSelectedDate(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Android標準のMaterial 3カレンダーでアップロード履歴の開始日と終了日を選択する。 */
export function UploadHistoryDateRangeFields({
  from,
  isDark,
  onFromChange,
  onToChange,
  to,
}: UploadHistoryDateRangeFieldsProps) {
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const pickerValue = pickerTarget === "from" ? from : to;
  const selectableDates = useMemo(
    () => ({
      start: pickerTarget === "to" ? toPickerDate(from) : undefined,
      end: pickerTarget === "from" ? toPickerDate(to) : undefined,
    }),
    [from, pickerTarget, to],
  );

  const changeSelectedDate = (date: Date) => {
    const value = formatSelectedDate(date);
    if (pickerTarget === "from") onFromChange(value);
    if (pickerTarget === "to") onToChange(value);
    setPickerTarget(null);
  };

  return (
    <View style={dateRangeFieldStyles.fields}>
      <DateField
        isDark={isDark}
        label="開始日"
        onChange={onFromChange}
        onOpen={() => setPickerTarget("from")}
        value={from}
      />
      <DateField isDark={isDark} label="終了日" onChange={onToChange} onOpen={() => setPickerTarget("to")} value={to} />
      {pickerTarget ? (
        <Host style={styles.pickerHost}>
          <DatePickerDialog
            color={isDark ? LINK_COLORS.dark : LINK_COLORS.light}
            confirmButtonLabel="設定"
            dismissButtonLabel="キャンセル"
            initialDate={getInitialDate(pickerValue)}
            onDateSelected={changeSelectedDate}
            onDismissRequest={() => setPickerTarget(null)}
            selectableDates={selectableDates}
            variant="picker"
          />
        </Host>
      ) : null}
    </View>
  );
}

type DateFieldProps = {
  isDark: boolean;
  label: string;
  onChange: (value: string) => void;
  onOpen: () => void;
  value: string;
};

function DateField({ isDark, label, onChange, onOpen, value }: DateFieldProps) {
  return (
    <View style={dateRangeFieldStyles.fieldBox}>
      <Text style={[dateRangeFieldStyles.label, isDark && dateRangeFieldStyles.labelDark]}>{label}</Text>
      <View style={styles.inputRow}>
        <Pressable
          accessibilityHint="カレンダーを開きます"
          accessibilityLabel={`期間選択の${label}、${value || "指定なし"}`}
          accessibilityRole="button"
          onPress={onOpen}
          style={({ pressed }) => [styles.input, isDark && styles.inputDark, pressed && styles.pressed]}
        >
          <Text style={[styles.value, !value && styles.placeholder, isDark && styles.valueDark]}>
            {value || "指定なし"}
          </Text>
          <Text allowFontScaling={false} style={[styles.calendarIcon, isDark && styles.calendarIconDark]}>
            ▦
          </Text>
        </Pressable>
        {value ? (
          <Pressable
            accessibilityLabel={`期間選択の${label}を指定なしに戻す`}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => onChange("")}
            style={({ pressed }) => [styles.clearButton, isDark && styles.clearButtonDark, pressed && styles.pressed]}
          >
            <Text allowFontScaling={false} style={[styles.clearText, isDark && styles.clearTextDark]}>
              ×
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  input: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 9,
    backgroundColor: "#fff",
  },
  inputDark: { borderColor: "#475569", backgroundColor: "#202631" },
  value: { flexShrink: 1, color: "#0f172a", fontSize: 13 },
  valueDark: { color: "#f1f5f9" },
  placeholder: { color: "#64748b" },
  calendarIcon: { color: LINK_COLORS.light, fontSize: 18 },
  calendarIconDark: { color: LINK_COLORS.dark },
  clearButton: {
    width: 28,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#e2e8f0",
  },
  clearButtonDark: { backgroundColor: "#303846" },
  clearText: { color: "#475569", fontSize: 20, lineHeight: 22 },
  clearTextDark: { color: "#cbd5e1" },
  pressed: { opacity: 0.6 },
  pickerHost: { width: 1, height: 1 },
});
