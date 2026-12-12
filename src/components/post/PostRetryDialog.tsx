/** 投稿先の規約や再試行案内を全文表示し、閉じる操作と明示的な再投稿を提供する。 */
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  children: ReactNode;
  onClose: () => void;
  onRetry: () => void;
};

/** 長い規約でもボタンを画面内へ残し、本文だけをスクロールさせる。 */
export function PostRetryDialog({ children, onClose, onRetry }: Props) {
  const { isDark } = useAppTheme();
  const layout = usePopupLayout();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.overlay, layout.overlayStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="投稿の確認を閉じる"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            role="dialog"
            accessibilityLabel="投稿先からの確認"
            style={[styles.dialog, isDark && styles.dialogDark, layout.panelStyle]}
          >
            <Text accessibilityRole="header" style={[styles.title, isDark && styles.textDark]}>
              投稿先からの確認
            </Text>
            <ScrollView style={styles.scroller} contentContainerStyle={styles.body}>
              <Text selectable style={[styles.message, isDark && styles.textDark]}>
                {children}
              </Text>
            </ScrollView>
            <Text style={[styles.notice, isDark && styles.secondaryDark]}>
              内容を確認し、同意が必要な場合は同意のうえでリトライしてください。
            </Text>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
                <Text style={[styles.closeText, isDark && styles.textDark]}>閉じる</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
                <Text style={styles.retryText}>リトライして投稿</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  overlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  dialog: {
    width: "100%",
    maxWidth: 600,
    maxHeight: "90%",
    borderRadius: 16,
    backgroundColor: "#fff",
    overflow: "hidden",
  },
  dialogDark: { backgroundColor: "#171c26" },
  title: { padding: 16, color: "#0f172a", fontSize: 18, fontWeight: "700" },
  scroller: { flexShrink: 1 },
  body: { paddingHorizontal: 16, paddingBottom: 16 },
  message: { color: "#0f172a", fontSize: 14, lineHeight: 22 },
  notice: { paddingHorizontal: 16, color: "#475569", fontSize: 12, lineHeight: 18 },
  textDark: { color: "#f1f5f9" },
  secondaryDark: { color: "#a8b3c4" },
  actions: { flexDirection: "row", flexWrap: "wrap", padding: 16, gap: 12 },
  close: { flexGrow: 1, minHeight: 48, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  closeText: { color: "#334155", fontWeight: "600" },
  retry: {
    flexGrow: 1,
    minHeight: 48,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#2563eb",
  },
  retryText: { color: "#fff", fontWeight: "700" },
});
