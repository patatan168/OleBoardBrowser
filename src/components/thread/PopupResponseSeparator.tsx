import { StyleSheet, View } from "react-native";

type Props = {
  isDark: boolean;
};

/** ポップアップのレス背景や強調色より前面へ、セル高に影響しない区切り線を描画する。 */
export function PopupResponseSeparator({ isDark }: Props) {
  return <View pointerEvents="none" style={[styles.separator, isDark && styles.separatorDark]} />;
}

const styles = StyleSheet.create({
  separator: {
    position: "absolute",
    zIndex: 1,
    right: 0,
    bottom: StyleSheet.hairlineWidth,
    left: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#cbd5e1",
  },
  separatorDark: { backgroundColor: "#3c4758" },
});
