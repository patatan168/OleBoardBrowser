import { Pressable, StyleSheet, Text } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

/** 半角スペース区切りの検索条件をANDとORで切り替える小型ボタン。 */
export function SearchOrModeToggle({
  enabled,
  disabled = false,
  onChange,
}: {
  enabled: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const { isDark } = useAppTheme();
  return (
    <Pressable
      accessibilityLabel={`検索条件を${enabled ? "AND" : "OR"}に切り替える`}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => onChange(!enabled)}
      style={({ pressed }) => [
        styles.button,
        isDark && styles.buttonDark,
        disabled && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text allowFontScaling={false} style={[styles.label, isDark && styles.labelDark]}>
        {enabled ? "OR" : "AND"}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 66,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  buttonDark: { backgroundColor: "#303846" },
  buttonPressed: { opacity: 0.72 },
  buttonDisabled: { opacity: 0.45 },
  label: { color: "#475569", fontSize: 11, fontWeight: "700" },
  labelDark: { color: "#e2e8f0" },
});
