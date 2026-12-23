import { StyleSheet, Text, View } from "react-native";

/** 画像と動画の取得失敗を同じ外観で示し、再取得の操作は親のサムネイルに渡す。 */
export function MediaPreviewError({ dark = false, video = false }: { dark?: boolean; video?: boolean }) {
  const title = video ? "動画を表示できません" : "画像を表示できません";
  return (
    <View
      accessibilityLabel={`${title}。削除済み、または取得に失敗しました`}
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={[styles.errorStatus, dark && styles.errorStatusDark]}
    >
      <Text style={[styles.errorIcon, dark && styles.errorTextDark]}>!</Text>
      <Text style={[styles.errorTitle, dark && styles.errorTextDark]}>{title}</Text>
      <Text style={[styles.errorDetail, dark && styles.errorDetailDark]}>削除済み、または取得失敗</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  errorStatus: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
    backgroundColor: "rgba(254, 226, 226, 0.96)",
  },
  errorStatusDark: { backgroundColor: "rgba(69, 10, 10, 0.94)" },
  errorIcon: {
    width: 20,
    height: 20,
    color: "#b91c1c",
    fontSize: 14,
    fontWeight: "900",
    lineHeight: 18,
    textAlign: "center",
    borderWidth: 2,
    borderColor: "#b91c1c",
    borderRadius: 10,
  },
  errorTitle: { color: "#991b1b", fontSize: 10, fontWeight: "800", textAlign: "center" },
  errorDetail: { color: "#b91c1c", fontSize: 9, textAlign: "center" },
  errorTextDark: { color: "#fecaca", borderColor: "#fca5a5" },
  errorDetailDark: { color: "#fca5a5" },
});
