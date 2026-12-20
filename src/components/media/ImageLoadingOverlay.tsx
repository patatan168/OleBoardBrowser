/** ビューアーの形式判定と再生準備で共用する読み込み表示。 */
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

/** 操作を遮らず、静止画の上に読み込み状況を表示する。 */
export function ImageLoadingOverlay() {
  return (
    <View
      accessibilityLabel="画像を読み込み中"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.loadingOverlay]}
    >
      <View style={styles.loadingBadge}>
        <ActivityIndicator color="#fff" />
        <Text style={styles.loadingText}>画像を読み込み中…</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingOverlay: {
    alignItems: "center",
    justifyContent: "center",
  },
  loadingBadge: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.68)",
    borderRadius: 12,
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 16,
  },
  loadingText: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "600",
  },
});
