/** UIスレッド上で追従する仮表示。本文とは独立して画面1枚分の線だけを保持する。 */
import { memo, useLayoutEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { type SharedValue, useAnimatedStyle, useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import {
  getScrollPlaceholderLineCount,
  hasVisibleScrollPlaceholderGap,
  resolveScrollPlaceholderBackground,
  resolveScrollPlaceholderPatternClip,
  SCROLL_PLACEHOLDER_LINE_HEIGHT,
  SCROLL_PLACEHOLDER_SPACING,
  type ScrollPlaceholderCoverage,
} from "@/functions/thread/scrollPlaceholderGeometry";

type Props = {
  coverage: ScrollPlaceholderCoverage;
  nativeOffset: SharedValue<number>;
  responseSkeletonBorder?: boolean;
  viewportHeight: number;
};

type VisiblePlaceholderViewport = { offset: number; coverage: ScrollPlaceholderCoverage } | null;

/** 既存レスとタッチに干渉せず、Reactの描画が遅れた間だけ背景に線を表示する。 */
export const ThreadScrollPlaceholder = memo(function ThreadScrollPlaceholder({
  coverage,
  nativeOffset,
  responseSkeletonBorder = false,
  viewportHeight,
}: Props) {
  const { backgroundImageVisible, isDark, palette } = useAppTheme();
  const { responseSurfaceOpacity } = useAppThemeSurfaceSettings();
  const backgroundColor = backgroundImageVisible
    ? withColorOpacity(palette.surface, responseSurfaceOpacity)
    : palette.surface;
  const committedCoverage = useSharedValue(coverage);
  useLayoutEffect(() => {
    committedCoverage.value = coverage;
  }, [committedCoverage, coverage]);
  // 通常スクロールではこの1か所だけを判定し、隠れた線の計算・属性送信をまとめて止める。
  const visibleViewport = useDerivedValue<VisiblePlaceholderViewport>(() => {
    const offset = nativeOffset.value;
    const currentCoverage = committedCoverage.value;
    return hasVisibleScrollPlaceholderGap(offset, viewportHeight, currentCoverage)
      ? { offset, coverage: currentCoverage }
      : null;
  });
  const lineCount = getScrollPlaceholderLineCount(viewportHeight);
  const indices = useMemo(() => Array.from({ length: lineCount }, (_, index) => index), [lineCount]);
  const backgroundIndices = useMemo(
    () => Array.from({ length: coverage.ranges.length + 1 }, (_, index) => index),
    [coverage.ranges.length],
  );
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.overlay}
    >
      {backgroundIndices.map((index) => (
        <PlaceholderGap
          key={index}
          index={index}
          backgroundColor={backgroundColor}
          lineColor={palette.secondaryText}
          skeletonBorderColor={responseSkeletonBorder ? (isDark ? "#374151" : "#e5e7eb") : undefined}
          indices={indices}
          visibleViewport={visibleViewport}
          viewportHeight={viewportHeight}
        />
      ))}
    </View>
  );
});

/** 線を静的な模様として保持し、区間単位のtransformだけで追従と切り取りを行う。 */
const PlaceholderGap = memo(function PlaceholderGap({
  index,
  backgroundColor,
  lineColor,
  skeletonBorderColor,
  indices,
  visibleViewport,
  viewportHeight,
}: {
  index: number;
  backgroundColor: string;
  lineColor: string;
  skeletonBorderColor?: string;
  indices: readonly number[];
  visibleViewport: SharedValue<VisiblePlaceholderViewport>;
  viewportHeight: number;
}) {
  const patternHeight = indices.length * SCROLL_PLACEHOLDER_SPACING;
  const geometry = useDerivedValue(() => {
    const viewport = visibleViewport.value;
    if (viewport === null) return null;
    const background = resolveScrollPlaceholderBackground(index, viewport.offset, viewportHeight, viewport.coverage);
    if (background.height <= 0) return null;
    return {
      background,
      pattern: resolveScrollPlaceholderPatternClip(index, viewport.offset, viewportHeight, viewport.coverage),
    };
  });
  const backgroundStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: geometry.value?.background.translateY ?? 0 },
      { scaleY: (geometry.value?.background.height ?? 0) / Math.max(1, viewportHeight) },
    ],
  }));
  const clipStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: geometry.value?.pattern.translateY ?? 0 },
      { scaleY: (geometry.value?.pattern.height ?? 0) / Math.max(1, viewportHeight) },
    ],
  }));
  // 外側は固定高のclipを縮め、内側で逆倍率を掛ける。線の太さを変えず、Yogaの再配置も避ける。
  const counterScaleStyle = useAnimatedStyle(() => {
    const height = geometry.value?.pattern.height ?? 0;
    return { transform: [{ scaleY: height > 0 ? Math.max(1, viewportHeight) / height : 1 }] };
  });
  const translationStyle = useAnimatedStyle(() => ({
    opacity: (geometry.value?.pattern.height ?? 0) > 0 ? 0.24 : 0,
    transform: [{ translateY: geometry.value?.pattern.patternTranslation ?? 0 }],
  }));
  return (
    <>
      <Animated.View style={[styles.background, { backgroundColor, height: viewportHeight }, backgroundStyle]} />
      {skeletonBorderColor ? (
        <Animated.View
          style={[
            styles.skeletonBorder,
            { backgroundColor: skeletonBorderColor, height: viewportHeight },
            backgroundStyle,
          ]}
        />
      ) : null}
      <Animated.View style={[styles.patternClip, { height: viewportHeight }, clipStyle]}>
        <Animated.View style={[styles.patternTransform, { height: patternHeight }, counterScaleStyle]}>
          <Animated.View style={[styles.patternTransform, { height: patternHeight }, translationStyle]}>
            {indices.map((lineIndex) => (
              <View
                key={lineIndex}
                style={[
                  styles.line,
                  {
                    backgroundColor: lineColor,
                    right: `${18 + (lineIndex % 3) * 13}%`,
                    top: lineIndex * SCROLL_PLACEHOLDER_SPACING,
                  },
                ]}
              />
            ))}
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </>
  );
});

const styles = StyleSheet.create({
  background: { position: "absolute", top: 0, left: 0, right: 0, transformOrigin: "top left" },
  patternClip: { position: "absolute", top: 0, left: 0, right: 0, overflow: "hidden", transformOrigin: "top left" },
  patternTransform: { position: "absolute", top: 0, left: 0, right: 0, transformOrigin: "top left" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  skeletonBorder: { position: "absolute", top: 0, left: 0, width: 4, transformOrigin: "top left" },
  line: { position: "absolute", top: 0, left: 12, height: SCROLL_PLACEHOLDER_LINE_HEIGHT, borderRadius: 3 },
});
