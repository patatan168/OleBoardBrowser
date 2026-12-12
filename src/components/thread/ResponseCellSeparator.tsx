/** レスと既読境界に共通する区切り線を重ねる。 */
import { View } from "react-native";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";

/** セル高へ影響させず、レス系セルの下端へ共通の区切り線を重ねる。 */
export function CellBottomSeparator({
  isDark,
  spanResponseShell = false,
}: {
  isDark: boolean;
  spanResponseShell?: boolean;
}) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.cellBottomSeparator,
        spanResponseShell && styles.responseCellBottomSeparator,
        isDark && styles.cellBottomSeparatorDark,
      ]}
    />
  );
}
