import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { BOARD_ENCODINGS, type EncodingHint } from "@/functions/common/boardEncoding";

/** 投稿・DAT取り込みの文字コードを自動判定または明示指定に切り替える。 */
export function BoardEncodingPicker({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: EncodingHint;
  onChange: (value: EncodingHint) => void;
  disabled?: boolean;
}) {
  const { isDark } = useAppTheme();
  const [open, setOpen] = useState(false);
  const color = isDark ? "#93c5fd" : "#174c8a";
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(!open)}
        style={styles.button}
      >
        <Text style={{ color }}>
          {label}　{value === "auto" ? "自動" : value} ▾
        </Text>
      </Pressable>
      {open && (
        <View style={styles.choices}>
          {(["auto", ...BOARD_ENCODINGS] as const).map((option) => (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === option }}
              disabled={disabled}
              style={styles.button}
              onPress={() => {
                onChange(option);
                setOpen(false);
              }}
            >
              <Text style={{ color }}>{option === "auto" ? "自動" : option}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  button: { paddingHorizontal: 8, paddingVertical: 8 },
  choices: { flexDirection: "row", flexWrap: "wrap" },
});
