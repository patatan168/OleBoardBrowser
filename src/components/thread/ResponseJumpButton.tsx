import { Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";
import { LINK_COLORS } from "@/constants/theme";

type ResponseJumpButtonProps = {
  isDark: boolean;
  responseNumber: number;
  onPress: () => void;
};

/** 見出し右端で文字幅を消費せず、背景領域全体をレス移動操作にする幅。 */
export const RESPONSE_JUMP_BUTTON_WIDTH = 28;

/** ポップアップを閉じて元一覧のレスへ移動する、見出し背景の矢印ボタン。 */
export function ResponseJumpButton({ isDark, responseNumber, onPress }: ResponseJumpButtonProps) {
  const color = isDark ? LINK_COLORS.dark : "#1d4ed8";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`レス ${responseNumber} へ移動`}
      accessibilityHint="ポップアップを閉じて元のレスを表示します"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && (isDark ? styles.buttonPressedDark : styles.buttonPressed)]}
    >
      <Svg pointerEvents="none" width={20} height={20} viewBox="0 0 24 24">
        <Path
          d="M2 12h17m-6-6 6 6-6 6m9-10v20"
          fill="none"
          stroke={color}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2.4}
        />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    width: RESPONSE_JUMP_BUTTON_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
  },
  buttonPressed: { backgroundColor: "#dbeafe" },
  buttonPressedDark: { backgroundColor: "#243b5a" },
});
