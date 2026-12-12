/** 外周の配色と、フルスクリーン設定に応じた安全領域を画面へ適用する。 */
import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView, type SafeAreaViewProps } from "react-native-safe-area-context";
import { useAppTheme, useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { APP_BACKGROUND_COLORS } from "@/constants/theme";

type Props = Omit<SafeAreaViewProps, "children"> & {
  children: ReactNode;
  allowBackgroundImage?: boolean;
};

/** セーフエリアと画面内容を選択中のアプリテーマへ合わせる。 */
export function OuterThemedSafeAreaView({ allowBackgroundImage = false, children, style, ...props }: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, isOuterDark, palette } = useAppTheme();
  const { settings } = useAppThemeSettings();
  const fullscreenEnabled = Platform.OS === "android" && settings.fullscreenEnabled;
  const edges = props.edges;
  // 非表示のシステムバーとカメラ領域の上下余白を外し、左右の指定は維持する。
  const fullscreenEdges: SafeAreaViewProps["edges"] = Array.isArray(edges)
    ? edges.filter((edge) => edge === "left" || edge === "right")
    : { left: "additive", right: "additive", ...edges, top: "off", bottom: "off" };
  const showBackgroundImage = allowBackgroundImage && backgroundImageVisible;
  const outerBackgroundColor = isOuterDark ? APP_BACKGROUND_COLORS.dark : APP_BACKGROUND_COLORS.light;
  const standardContentBackgroundColor = isDark ? APP_BACKGROUND_COLORS.dark : APP_BACKGROUND_COLORS.light;
  const contentBackgroundColor = customColorsEnabled ? palette.background : standardContentBackgroundColor;
  const needsContentBackground =
    !showBackgroundImage && (Platform.OS !== "android" || contentBackgroundColor !== outerBackgroundColor);

  return (
    <SafeAreaView
      {...props}
      edges={fullscreenEnabled ? fullscreenEdges : edges}
      style={[style, styles.outer, { backgroundColor: showBackgroundImage ? "transparent" : outerBackgroundColor }]}
    >
      <View style={[styles.content, needsContentBackground && { backgroundColor: contentBackgroundColor }]}>
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  content: { flex: 1 },
});
