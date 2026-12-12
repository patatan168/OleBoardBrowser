/** 設定画面で横並びの選択肢と選択状態を表示する。 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props<Value extends string> = {
  options: readonly { value: Value; label: string; accessibilityLabel?: string }[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean;
};

/** ひとつの設定値を選ぶ。選択中・無効の状態を見た目と読み上げの両方へ反映する。 */
export function SettingsSegmentedControl<Value extends string>({ options, value, onChange, disabled }: Props<Value>) {
  const { isDark } = useAppTheme();
  return (
    <View style={styles.row}>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[
              styles.option,
              isDark && styles.optionDark,
              selected && styles.selected,
              isDark && selected && styles.selectedDark,
              disabled && styles.disabled,
            ]}
          >
            <Text
              style={[
                styles.label,
                isDark && styles.labelDark,
                selected && styles.selectedLabel,
                isDark && selected && styles.selectedLabelDark,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  option: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#f8fafc",
  },
  optionDark: { borderColor: "#475569", backgroundColor: "#202631" },
  selected: { borderColor: "#2563eb", backgroundColor: "#dbeafe" },
  selectedDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  label: { color: "#475569", fontSize: 13, fontWeight: "700" },
  labelDark: { color: "#f1f5f9" },
  selectedLabel: { color: "#1d4ed8" },
  selectedLabelDark: { color: "#dbeafe" },
  disabled: { opacity: 0.4 },
});
