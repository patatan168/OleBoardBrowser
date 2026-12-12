import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";

type Props = {
  value: string;
  options: string[];
  placeholder: string;
  accessibilityLabel: string;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  onChangeText: (value: string) => void;
};

/**
 * 直接入力と保存済み候補の選択を一つの入力欄で提供する。
 * @param props 現在値、候補、入力設定、変更処理。
 * @returns 右端のボタンから候補を展開できる入力欄。
 */
export function EditableSelectInput({
  value,
  options,
  placeholder,
  accessibilityLabel,
  autoCapitalize,
  onChangeText,
}: Props) {
  const { isDark } = useAppTheme();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (options.length === 0) setExpanded(false);
  }, [options.length]);

  return (
    <View>
      <View style={[styles.field, isDark && styles.fieldDark, expanded && styles.expandedField]}>
        <TextInput
          accessibilityLabel={accessibilityLabel}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
          autoCapitalize={autoCapitalize}
          style={[styles.input, isDark && styles.textDark]}
        />
        {options.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${accessibilityLabel}の保存済み候補を${expanded ? "閉じる" : "開く"}`}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((current) => !current)}
            style={styles.toggle}
          >
            <Text style={[styles.toggleText, isDark && styles.toggleTextDark]}>{expanded ? "▲" : "▼"}</Text>
          </Pressable>
        )}
      </View>
      {expanded && options.length > 0 && (
        <View style={[styles.options, isDark && styles.fieldDark]}>
          {options.map((option) => (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected: option === value }}
              onPress={() => {
                onChangeText(option);
                setExpanded(false);
              }}
              style={[
                styles.option,
                isDark && styles.optionDark,
                option === value && styles.selectedOption,
                isDark && option === value && styles.selectedOptionDark,
              ]}
            >
              <Text
                style={[
                  styles.optionText,
                  isDark && styles.textDark,
                  option === value && styles.selectedOptionText,
                  isDark && option === value && styles.selectedOptionTextDark,
                ]}
              >
                {option}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "stretch",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  fieldDark: { borderColor: "#475569", backgroundColor: "#202631" },
  textDark: { color: "#f1f5f9" },
  expandedField: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, color: "#0f172a" },
  toggle: {
    width: 48,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#cbd5e1",
  },
  toggleText: { color: "#475569", fontSize: 12 },
  toggleTextDark: { color: "#cbd5e1" },
  options: {
    overflow: "hidden",
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: "#cbd5e1",
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: "#fff",
  },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  optionDark: { borderTopColor: "#303846" },
  selectedOption: { backgroundColor: "#eff6ff" },
  selectedOptionDark: { backgroundColor: "#172554" },
  optionText: { color: "#1e293b" },
  selectedOptionText: { color: "#1d4ed8", fontWeight: "700" },
  selectedOptionTextDark: { color: "#dbeafe" },
});
