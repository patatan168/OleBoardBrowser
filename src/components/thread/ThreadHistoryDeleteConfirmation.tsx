/** 閲覧履歴の個別削除と選択削除で、確認と保存中の操作制限を共有する。 */
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";

type Props = {
  selectedCount?: number;
  error?: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 関連するDATも削除されることを表示し、確定後は保存が終わるまでボタンを無効にする。 */
export function ThreadHistoryDeleteConfirmation({ selectedCount, error, busy, onCancel, onConfirm }: Props) {
  const { isDark } = useAppTheme();
  const { overlayStyle } = usePopupLayout();
  const selection = selectedCount !== undefined;

  return (
    <View style={[styles.overlay, overlayStyle]}>
      <View
        accessibilityViewIsModal={selection || undefined}
        style={[
          styles.box,
          isDark && styles.boxDark,
          selection && styles.selectionBox,
          selection && isDark && styles.selectionBoxDark,
        ]}
      >
        <Text style={[styles.title, isDark && styles.textDark]}>
          {selection ? "選択した閲覧履歴を削除しますか？" : "閲覧履歴を削除しますか？"}
        </Text>
        <Text style={[styles.detail, selection && styles.selectionDetail, isDark && styles.secondaryTextDark]}>
          {selection
            ? `${selectedCount}件の履歴と関連する保存済みDATを削除します。元に戻せません。`
            : "関連する保存済みDATも削除されます。元に戻せません。"}
        </Text>
        {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onCancel}
            style={({ pressed }) => [
              styles.button,
              selection && styles.selectionButton,
              selection && pressed && styles.cancelPressed,
            ]}
          >
            <Text style={[styles.cancelText, isDark && (selection ? styles.secondaryTextDark : styles.textDark)]}>
              キャンセル
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={selection ? "選択した閲覧履歴を削除する" : undefined}
            accessibilityRole="button"
            disabled={busy}
            onPress={onConfirm}
            style={({ pressed }) => [
              styles.button,
              selection && styles.selectionButton,
              styles.delete,
              selection && pressed && styles.deletePressed,
              busy && styles.disabled,
            ]}
          >
            {busy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.deleteText}>削除</Text>}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
  },
  box: { width: "100%", maxWidth: 420, padding: 20, borderRadius: 14, backgroundColor: "#fff" },
  boxDark: { backgroundColor: "#171c26" },
  selectionBox: { elevation: 12 },
  selectionBoxDark: { borderWidth: StyleSheet.hairlineWidth, borderColor: "#303846" },
  title: { color: "#0f172a", fontSize: 17, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  detail: { marginTop: 4, color: "#64748b", fontSize: 12, lineHeight: 18 },
  selectionDetail: { marginTop: 8, fontSize: 13, lineHeight: 19 },
  error: { marginTop: 10, color: "#dc2626", fontSize: 12, fontWeight: "600" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 18 },
  button: { minWidth: 100, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  selectionButton: { minWidth: 104, borderRadius: 9 },
  cancelText: { color: "#475569", fontWeight: "700" },
  cancelPressed: { opacity: 0.65 },
  delete: { backgroundColor: "#dc2626" },
  deletePressed: { backgroundColor: "#b91c1c" },
  deleteText: { color: "#fff", fontWeight: "700" },
  disabled: { opacity: 0.55 },
});
