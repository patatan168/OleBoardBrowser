/** 操作を妨げず、短いエラーや操作結果を画面上へ一時表示する。 */
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";

type Props = {
  message: string;
  onDismiss: () => void;
  durationMs?: number;
  tone?: "error" | "neutral" | "warning";
};

const DEFAULT_DURATION_MS = 4_500;

/**
 * 通常利用者向けの短い操作結果通知を画面下部へ一時表示する。
 * @param props 表示文、終了処理、表示時間、配色。
 * @returns 自動的に消える通知バッジ。
 */
export function TransientErrorBadge({ message, onDismiss, durationMs = DEFAULT_DURATION_MS, tone = "error" }: Props) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, message, onDismiss]);

  if (!message) return null;

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      pointerEvents="none"
      style={[
        styles.badge,
        tone === "error" ? styles.badgeError : tone === "warning" ? styles.badgeWarning : styles.badgeNeutral,
      ]}
    >
      <Text numberOfLines={2} style={[styles.text, tone === "warning" && styles.textWarning]}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    bottom: 84,
    zIndex: 20_000,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 8,
  },
  badgeError: {
    alignSelf: "center",
    maxWidth: "90%",
    backgroundColor: "rgba(185, 28, 28, 0.96)",
  },
  badgeNeutral: {
    alignSelf: "center",
    maxWidth: "90%",
    backgroundColor: "rgba(55, 65, 81, 0.62)",
  },
  badgeWarning: {
    alignSelf: "center",
    maxWidth: "90%",
    backgroundColor: "rgba(245, 158, 11, 0.96)",
  },
  text: { color: "#fff", fontSize: 13, fontWeight: "700", lineHeight: 18, textAlign: "center" },
  textWarning: { color: "#422006" },
});
