/** NGと名前付けの一致条件を選ぶボタン。 */
import { Pressable, StyleSheet, Text } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  label: string;
  selected: boolean;
  disabled?: boolean;
  compact?: boolean;
  onPress: () => void;
};

/** 選択状態と無効状態を外観・アクセシビリティの両方へ反映する。 */
export function RuleOptionButton({ label, selected, disabled, compact = false, onPress }: Props) {
  const { isDark } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        compact && styles.compact,
        isDark && styles.optionDark,
        selected && styles.selected,
        isDark && selected && styles.selectedDark,
        pressed && (compact ? styles.compactPressed : styles.pressed),
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.text,
          isDark && styles.textDark,
          selected && styles.selectedText,
          isDark && selected && (compact ? styles.compactSelectedTextDark : styles.selectedTextDark),
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  option: {
    minHeight: 42,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  compact: { paddingHorizontal: 13 },
  optionDark: { borderColor: "#303846", backgroundColor: "#171c26" },
  selected: { borderColor: "#2563eb", backgroundColor: "#dbeafe" },
  selectedDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  text: { color: "#334155", fontWeight: "600" },
  textDark: { color: "#f1f5f9" },
  selectedText: { color: "#1d4ed8" },
  selectedTextDark: { color: "#dbeafe" },
  compactSelectedTextDark: { color: "#bfdbfe" },
  pressed: { opacity: 0.65 },
  compactPressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
});
