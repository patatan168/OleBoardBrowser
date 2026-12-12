/** ルール行の有効化、編集、削除ボタンを表示する。 */
import { Pressable, StyleSheet, Switch, Text } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { LINK_COLORS } from "@/constants/theme";

type Props = {
  compact?: boolean;
  disabled: boolean;
  enabled: boolean;
  accessibilitySubject?: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** 保存中はすべての操作を無効にする。操作名に対象が必要な一覧は読み上げ用の名前を渡す。 */
export function RuleRowActions({
  compact,
  disabled,
  enabled,
  accessibilitySubject,
  onToggle,
  onEdit,
  onDelete,
}: Props) {
  const { isDark } = useAppTheme();
  return (
    <>
      <Switch disabled={disabled} value={enabled} onValueChange={onToggle} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilitySubject === undefined ? undefined : `${accessibilitySubject} を編集`}
        disabled={disabled}
        onPress={onEdit}
        style={compact ? styles.compactEdit : styles.button}
      >
        <Text style={[styles.editText, isDark && styles.editTextDark]}>編集</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilitySubject === undefined ? undefined : `${accessibilitySubject} を削除`}
        disabled={disabled}
        onPress={onDelete}
        style={compact ? styles.compactDelete : styles.button}
      >
        <Text style={[styles.deleteText, compact && styles.compactDeleteText, isDark && styles.deleteTextDark]}>
          削除
        </Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 42, justifyContent: "center", paddingHorizontal: 4 },
  compactEdit: { minHeight: 38, justifyContent: "center", paddingHorizontal: 6 },
  compactDelete: { minHeight: 38, justifyContent: "center", paddingHorizontal: 8 },
  editText: { color: "#2563eb", fontWeight: "700" },
  editTextDark: { color: LINK_COLORS.dark },
  deleteText: { color: FEEDBACK_COLORS.light.danger, fontWeight: "700" },
  compactDeleteText: { color: "#dc2626" },
  deleteTextDark: { color: FEEDBACK_COLORS.dark.danger },
});
