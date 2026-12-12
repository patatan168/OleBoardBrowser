/** 初回投稿時の利用ルールを、画面の高さに収まる同意画面として表示する。 */
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { UserPolicyContent } from "@/components/policy/UserPolicyContent";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  accepting: boolean;
  error: string | null;
  loading: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

/** 投稿・アップロード前に現行利用ルールへの明示同意を取得する。 */
export function UserPolicyConsent({ accepting, error, loading, onAccept, onDecline }: Props) {
  const { isDark } = useAppTheme();
  return (
    <View style={[styles.root, isDark && styles.rootDark]}>
      <View style={[styles.header, isDark && styles.headerDark]}>
        <Text style={[styles.heading, isDark && styles.textDark]}>利用ルールの確認</Text>
      </View>
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator />
          <Text style={[styles.loadingText, isDark && styles.secondaryTextDark]}>同意状態を確認しています…</Text>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} style={styles.scroller}>
            <Text style={[styles.lead, isDark && styles.textDark]}>
              投稿と画像・動画のアップロードを行うには、以下を確認して同意してください。
            </Text>
            <UserPolicyContent />
            {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
          </ScrollView>
          <View style={[styles.actions, isDark && styles.headerDark]}>
            <Pressable
              accessibilityRole="button"
              disabled={accepting}
              onPress={onDecline}
              style={[styles.secondaryButton, isDark && styles.secondaryButtonDark, accepting && styles.disabled]}
            >
              <Text style={[styles.secondaryButtonText, isDark && styles.textDark]}>同意しない</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={accepting}
              onPress={onAccept}
              style={[styles.primaryButton, accepting && styles.disabled]}
            >
              {accepting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.primaryButtonText}>同意して続ける</Text>
              )}
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: "#f8fafc" },
  rootDark: { backgroundColor: "#0b0f16" },
  header: {
    flexShrink: 0,
    minHeight: 60,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  headerDark: { borderColor: "#303846", backgroundColor: "#171c26" },
  heading: { color: "#0f172a", fontSize: 18, fontWeight: "700" },
  scroller: { flex: 1, minHeight: 0 },
  content: { padding: 20, paddingBottom: 28, gap: 20 },
  lead: { color: "#0f172a", fontSize: 15, fontWeight: "600", lineHeight: 23 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  loadingText: { color: "#64748b" },
  error: { color: "#b91c1c", backgroundColor: "#fee2e2", borderRadius: 8, padding: 10 },
  errorDark: { color: "#fecaca", backgroundColor: "#450a0a" },
  actions: {
    flexShrink: 0,
    flexDirection: "row",
    gap: 12,
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  secondaryButton: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#94a3b8",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  secondaryButtonDark: { borderColor: "#475569", backgroundColor: "#202631" },
  secondaryButtonText: { color: "#334155", fontWeight: "700" },
  primaryButton: {
    flex: 1.5,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700" },
  disabled: { opacity: 0.55 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
});
