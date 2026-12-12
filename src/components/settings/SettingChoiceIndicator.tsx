/** 既存の設定行と共通の選択マークをiOS・Webへ提供する。 */
import { StyleSheet, View } from "react-native";

/** 親のラジオ行が持つ選択状態を視覚表示する。 */
export function SettingChoiceIndicator({ selected, isDark }: { selected: boolean; isDark: boolean }) {
  return (
    <View style={[styles.radio, isDark && styles.dark, selected && styles.selected]}>
      {selected ? <View style={styles.dot} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#64748b",
    alignItems: "center",
    justifyContent: "center",
  },
  dark: { borderColor: "#94a3b8" },
  selected: { borderColor: "#2563eb" },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#2563eb" },
});
