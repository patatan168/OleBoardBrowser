/** 既読境界を表示し、自分の投稿一覧を開く入口を提供する。 */
import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import { CellBottomSeparator } from "./ResponseCellSeparator";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";

export type ReadBoundaryMarkerProps = {
  ownPostCount: number;
  onLayout?: (height: number) => void;
  onPress: () => void;
};

/**
 * 既読位置の境界線を表示し、自分のレスがあればタップで一覧を開く。
 * @param props 自分の投稿数、境界線の高さ（dp）の通知先、一覧を開く操作。
 */
export const ReadBoundaryMarker = memo(function ReadBoundaryMarker({
  ownPostCount,
  onLayout,
  onPress,
}: ReadBoundaryMarkerProps) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const { responseSurfaceOpacity } = useAppThemeSurfaceSettings();
  const markerSurfaceColor = backgroundImageVisible
    ? withColorOpacity(palette.surface, responseSurfaceOpacity)
    : customColorsEnabled
      ? palette.surface
      : undefined;
  return (
    <Pressable
      accessibilityLabel={
        ownPostCount > 0 ? `ここまで読んだ。タップで自分のレス${ownPostCount}件を表示` : "ここまで読んだ"
      }
      accessibilityRole={ownPostCount > 0 ? "button" : undefined}
      disabled={ownPostCount === 0}
      onLayout={(event) => onLayout?.(event.nativeEvent.layout.height)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.readBoundaryMarker,
        isDark && styles.readBoundaryMarkerDark,
        markerSurfaceColor !== undefined && { backgroundColor: markerSurfaceColor },
        pressed && styles.readBoundaryMarkerPressed,
      ]}
    >
      <View style={[styles.readBoundaryLine, isDark && styles.readBoundaryLineDark]} />
      <Text style={[styles.readBoundaryLabel, isDark && styles.readBoundaryLabelDark]}>ここまで読んだ</Text>
      <View style={[styles.readBoundaryLine, isDark && styles.readBoundaryLineDark]} />
      <CellBottomSeparator isDark={isDark} />
    </Pressable>
  );
});
