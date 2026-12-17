import { StyleSheet, View } from "react-native";

/** 最小サイズまで広げたつまみは、可視範囲の外側の色を薄くする。 */
export function getScrollbarThumbStyle(isDark: boolean, expanded: boolean) {
  return [styles.thumb, isDark && styles.dark, expanded && (isDark ? styles.expandedDark : styles.expanded)];
}

/** 画面に収まる割合を、つまみ中央の半透明の帯で示す。 */
export function ScrollbarVisibleRange({ height, isDark }: { height: number; isDark: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={[styles.range, isDark && styles.rangeDark, { height: Math.max(StyleSheet.hairlineWidth, height) }]}
    />
  );
}

const styles = StyleSheet.create({
  thumb: {
    justifyContent: "center",
    borderWidth: 2,
    borderRadius: 8,
    borderColor: "#1d4ed8",
    backgroundColor: "rgba(59, 130, 246, 0.32)",
  },
  dark: { borderColor: "#557fad", backgroundColor: "rgba(85, 127, 173, 0.28)" },
  expanded: { borderColor: "rgba(29, 78, 216, 0.65)", backgroundColor: "rgba(59, 130, 246, 0.20)" },
  expandedDark: { borderColor: "rgba(85, 127, 173, 0.65)", backgroundColor: "rgba(85, 127, 173, 0.17)" },
  range: { flexShrink: 1, borderRadius: 5, backgroundColor: "rgba(59, 130, 246, 0.24)" },
  rangeDark: { backgroundColor: "rgba(85, 127, 173, 0.22)" },
});
