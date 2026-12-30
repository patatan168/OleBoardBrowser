/** 閲覧画面のタイトルと、向きに応じた押下領域を持つ操作ボタンを表示する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Circle, Line, Path } from "react-native-svg";
import { DecorativeSvg } from "@/components/common/DecorativeSvg";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme, useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { formatPhraseTitle, hasShortTail, titlePrefixEnd } from "@/functions/common/phraseLayout";
import { withColorOpacity } from "@/functions/settings/themeSettings";

type Props = {
  title: string;
  renderTitleContent?: (width: number) => React.ReactNode;
  /** スレッド名は端末標準の折り返しを使い、長い場合は最小11まで縮める。 */
  isThreadTitle?: boolean;
  /** 本文の再描画から独立したAndroidのレイヤーにヘッダーを保持する。 */
  cacheAndroidDrawing?: boolean;
  onOpenMenu: () => void;
  /** 操作練習中は、案内と関係のないメニューを無効にする。 */
  menuEnabled?: boolean;
  onToggleSearch: () => void;
  onOpenCategories?: () => void;
  onOpenActions?: () => void;
  sortToggle?: { favoriteOrder: boolean; onChange: (favoriteOrder: boolean) => void };
  actionText?: string;
  actionDestructive?: boolean;
  onBack?: () => void;
  searchActive?: boolean;
  searchEnabled?: boolean;
  /** 操作練習中の検索ボタンを強調する。 */
  highlightSearch?: boolean;
  onTitleLayoutReady?: () => void;
};

const HEADER_HEIGHT = 58;
const MAX_TITLE_LINES = 3;
// 高さ制約のない計測で途中の行を末尾にする場合も、フォント余白を確保する。
const ANDROID_TITLE_HEIGHT_RESERVE = 3;
const TITLE_SIZES = {
  base: { fontSize: 18, lineHeight: 19 },
  compact: { fontSize: 14.4, lineHeight: 15.5 },
  small: { fontSize: 13.6, lineHeight: 14.8 },
  minimum: { fontSize: 11, lineHeight: 14.8 },
} as const;
const TITLE_REVEAL_DURATION_MS = 60;
const ACTIONS_BUTTON_HIT_SLOP = { left: 6, right: 6 } as const;

type TitleSize = keyof typeof TITLE_SIZES;
type TitleSizeMeasurement = { lineCount: number; fittingLineCount: number; shortTail: boolean };
type TitleMeasurement = { title: string } & Partial<Record<TitleSize, TitleSizeMeasurement>>;
const TITLE_MEASUREMENT_SIZES = ["base", "compact"] as const;
const SMALL_TITLE_MEASUREMENT_SIZES = [...TITLE_MEASUREMENT_SIZES, "small"] as const;
const THREAD_TITLE_MEASUREMENT_SIZES = [...SMALL_TITLE_MEASUREMENT_SIZES, "minimum"] as const;

/** Webは行の文字列を通知しないため、末尾2文字を除いた範囲が1行目に収まるか測る。 */
function hasShortWebTitleTail(event: object) {
  if (!("target" in event)) return false;
  const { target } = event;
  if (!(target instanceof HTMLElement)) return false;
  const node = target.firstChild;
  if (!node?.nodeValue) return false;
  const prefixEnd = titlePrefixEnd(node.nodeValue);
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, prefixEnd);
  return range.getBoundingClientRect().height < TITLE_SIZES.base.lineHeight * 1.5;
}

/**
 * ハンバーガーメニューと検索操作を持つ共通ヘッダーを表示する。
 * @param props タイトル、メニュー・検索・戻る・画面固有操作。
 * @returns アプリ共通のヘッダー。
 */
export function AppHeader({
  title,
  renderTitleContent,
  isThreadTitle = false,
  cacheAndroidDrawing = false,
  onOpenMenu,
  menuEnabled = true,
  onToggleSearch,
  onOpenCategories,
  onOpenActions,
  sortToggle,
  actionText,
  actionDestructive = false,
  onBack,
  searchActive = false,
  searchEnabled = true,
  highlightSearch = false,
  onTitleLayoutReady,
}: Props) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const { settings } = useAppThemeSettings();
  const landscapeButtonHeight = settings.landscapeHeaderButtonHeight;
  const headerHeight = landscape ? Math.max(HEADER_HEIGHT, landscapeButtonHeight + 10) : HEADER_HEIGHT;
  const landscapeButtonStyle = landscape && { height: landscapeButtonHeight };
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const [titleWidth, setTitleWidth] = useState(0);
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const [titleMeasurement, setTitleMeasurement] = useState<TitleMeasurement>({ title });
  const { base, compact, small, minimum } = titleMeasurement.title === title ? titleMeasurement : {};
  // Androidの固定行高では、フォールバックフォントの字形が行の下端からはみ出すことがある。
  const useNaturalTitleLineHeight = Platform.OS === "android";
  const measurementSizes =
    useNaturalTitleLineHeight && isThreadTitle
      ? THREAD_TITLE_MEASUREMENT_SIZES
      : useNaturalTitleLineHeight || isThreadTitle
        ? SMALL_TITLE_MEASUREMENT_SIZES
        : TITLE_MEASUREMENT_SIZES;
  const titleMeasurementReady = measurementSizes.every(
    (size) => titleMeasurement.title === title && titleMeasurement[size] !== undefined,
  );
  const displayTitle = isThreadTitle ? title : formatPhraseTitle(title);
  const fitOneLine = base?.lineCount === 2 && base.shortTail;
  const compactTitle = fitOneLine || (base !== undefined && base.lineCount > Math.min(2, base.fittingLineCount));
  const smallTitle =
    compactTitle && compact !== undefined && compact.lineCount > (fitOneLine ? 1 : compact.fittingLineCount);
  // 長いスレッド名だけ従来の最小サイズからもう一段縮め、行高とヘッダー高を保つ。
  const minimumTitle =
    isThreadTitle && smallTitle && small && small.lineCount > (fitOneLine ? 1 : small.fittingLineCount);
  const titleSize = minimumTitle ? "minimum" : smallTitle ? "small" : compactTitle ? "compact" : "base";
  const titleLineLimit =
    useNaturalTitleLineHeight && smallTitle
      ? Math.max(1, (minimumTitle ? minimum : small)?.fittingLineCount ?? 0)
      : MAX_TITLE_LINES;
  const titleFontSizeReduction = isThreadTitle ? 1 : 0;
  const titleFontSizes = {
    base: TITLE_SIZES.base.fontSize - titleFontSizeReduction,
    compact: TITLE_SIZES.compact.fontSize - titleFontSizeReduction,
    minimum: TITLE_SIZES.minimum.fontSize,
    small: useNaturalTitleLineHeight ? 12 : TITLE_SIZES.small.fontSize - titleFontSizeReduction,
  };
  const searchIconColor = searchActive
    ? isDark
      ? "#93c5fd"
      : "#1d4ed8"
    : customColorsEnabled
      ? palette.link
      : isDark
        ? "#60a5fa"
        : "#2563eb";

  /** サイズごとの行数と、ヘッダーに収まる行数を記録する。 */
  const handleTitleMeasurement = useCallback(
    (size: TitleSize, lineCount: number, fittingLineCount: number, shortTail = false) => {
      if (lineCount === 0) return;
      setTitleMeasurement((current) => {
        const next = current.title === title ? current : { title };
        const previous = next[size];
        if (
          previous?.lineCount === lineCount &&
          previous.fittingLineCount === fittingLineCount &&
          previous.shortTail === shortTail
        )
          return next;
        return { ...next, [size]: { lineCount, fittingLineCount, shortTail } };
      });
    },
    [title],
  );

  useLayoutEffect(() => {
    titleOpacity.stopAnimation();
    titleOpacity.setValue(0);
    if (!titleMeasurementReady) return;

    onTitleLayoutReady?.();
    const animation = Animated.timing(titleOpacity, {
      toValue: 1,
      duration: TITLE_REVEAL_DURATION_MS,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [onTitleLayoutReady, titleMeasurementReady, titleOpacity]);

  return (
    <View
      renderToHardwareTextureAndroid={cacheAndroidDrawing && !backgroundImageVisible}
      style={[
        styles.header,
        landscape && styles.landscapeHeader,
        landscape && { height: headerHeight },
        isDark && styles.headerDark,
        applySurfaceTheme && {
          backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.94 : 1),
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="メニューを開く"
        disabled={!menuEnabled}
        onPress={onOpenMenu}
        style={[
          styles.button,
          landscape && styles.landscapeButton,
          landscapeButtonStyle,
          landscape && isDark && styles.landscapeButtonDark,
        ]}
      >
        <View style={[styles.menuIcon, landscape && styles.landscapeMenuIcon]}>
          <View
            style={[
              styles.menuLine,
              isDark && styles.menuLineDark,
              customColorsEnabled && { backgroundColor: palette.text },
            ]}
          />
          <View
            style={[
              styles.menuLine,
              isDark && styles.menuLineDark,
              customColorsEnabled && { backgroundColor: palette.text },
            ]}
          />
          <View
            style={[
              styles.menuLine,
              isDark && styles.menuLineDark,
              customColorsEnabled && { backgroundColor: palette.text },
            ]}
          />
        </View>
      </Pressable>
      {onBack && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="前の画面に戻る"
          onPress={onBack}
          style={[
            styles.backButton,
            landscape && styles.landscapeButton,
            landscapeButtonStyle,
            landscape && isDark && styles.landscapeButtonDark,
          ]}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.back,
              landscape && styles.landscapeBack,
              landscape && {
                fontSize: Math.min(36, landscapeButtonHeight - 8),
                lineHeight: Math.min(40, landscapeButtonHeight - 4),
              },
              isDark && styles.linkDark,
              customColorsEnabled && { color: palette.link },
            ]}
          >
            ‹
          </Text>
        </Pressable>
      )}
      <View
        onLayout={renderTitleContent ? (event) => setTitleWidth(event.nativeEvent.layout.width) : undefined}
        style={[
          styles.titleArea,
          sortToggle && styles.fitTitle,
          useNaturalTitleLineHeight && styles.fullHeightTitleArea,
        ]}
      >
        {/* WebではonTextLayoutが発火しないため、計測用テキストの高さを行数へ換算する。 */}
        {measurementSizes.map((size) => (
          <Text
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            maxFontSizeMultiplier={1.2}
            key={Platform.OS === "web" ? `${size}:${title}` : size}
            onLayout={
              Platform.OS === "web"
                ? (event) => {
                    const count = Math.round(event.nativeEvent.layout.height / TITLE_SIZES[size].lineHeight);
                    handleTitleMeasurement(
                      size,
                      count,
                      MAX_TITLE_LINES,
                      size === "base" && count === 2 && hasShortWebTitleTail(event.nativeEvent),
                    );
                  }
                : undefined
            }
            onTextLayout={
              Platform.OS === "web"
                ? undefined
                : (event) => {
                    const { lines } = event.nativeEvent;
                    const fittingLineCount = useNaturalTitleLineHeight
                      ? lines
                          .slice(0, MAX_TITLE_LINES)
                          .filter((line) => line.y + line.height <= headerHeight - ANDROID_TITLE_HEIGHT_RESERVE).length
                      : MAX_TITLE_LINES;
                    const tail = size === "base" && lines.length === 2 ? lines[1].text.trim() : "";
                    handleTitleMeasurement(size, lines.length, fittingLineCount, hasShortTail(tail));
                  }
            }
            pointerEvents="none"
            style={[
              styles.titleMeasurement,
              useNaturalTitleLineHeight && styles.titleFontPadding,
              {
                // 表示と同じ文字サイズで各段階の行数を測る。
                fontSize: titleFontSizes[size],
                lineHeight: useNaturalTitleLineHeight ? undefined : TITLE_SIZES[size].lineHeight,
              },
            ]}
          >
            {displayTitle}
          </Text>
        ))}
        {renderTitleContent?.(titleWidth) ?? (
          <Animated.Text
            accessibilityLabel={title}
            ellipsizeMode="tail"
            maxFontSizeMultiplier={1.2}
            numberOfLines={fitOneLine ? 1 : titleLineLimit}
            adjustsFontSizeToFit={fitOneLine || undefined}
            style={[
              styles.title,
              sortToggle && styles.fitTitleText,
              useNaturalTitleLineHeight && styles.titleFontPadding,
              {
                fontSize: titleFontSizes[titleSize],
                lineHeight: useNaturalTitleLineHeight ? undefined : TITLE_SIZES[titleSize].lineHeight,
                opacity: titleMeasurementReady ? titleOpacity : 0,
              },
              isDark && styles.titleDark,
              customColorsEnabled && { color: palette.text },
            ]}
          >
            {displayTitle}
          </Animated.Text>
        )}
      </View>
      {sortToggle ? (
        <View style={styles.sortArea}>
          <View style={[styles.sortTrack, { backgroundColor: withColorOpacity(palette.text, 0.09) }]}>
            {([false, true] as const).map((favoriteOrder) => {
              const selected = favoriteOrder === sortToggle.favoriteOrder;
              const label = favoriteOrder ? "お気に入り順" : "時刻順";
              const color = selected ? palette.surface : palette.text;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  aria-pressed={selected}
                  hitSlop={{ top: 6, bottom: 6 }}
                  onPress={() => sortToggle.onChange(favoriteOrder)}
                  style={({ pressed }) => [
                    styles.sortSegment,
                    selected && { backgroundColor: palette.text },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  <DecorativeSvg width={18} height={18} viewBox="0 0 24 24">
                    {favoriteOrder ? (
                      <Path
                        d="m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z"
                        stroke={color}
                        fill={selected ? color : "none"}
                        strokeWidth={1.8}
                        strokeLinejoin="round"
                      />
                    ) : (
                      <>
                        <Circle cx={12} cy={12} r={9} fill="none" stroke={color} strokeWidth={1.8} />
                        <Path d="M12 6.5v6l4 2" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
                      </>
                    )}
                  </DecorativeSvg>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {onOpenCategories ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="カテゴリへ移動"
          onPress={onOpenCategories}
          style={({ pressed }) => [
            styles.categoryButton,
            landscapeButtonStyle,
            pressed && { backgroundColor: withColorOpacity(palette.link, 0.12) },
          ]}
        >
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.categoryText, { color: palette.link }]}>
            カテゴリ
          </Text>
        </Pressable>
      ) : null}
      {searchEnabled ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={searchActive ? "検索を閉じる" : "検索を開く"}
          onPress={onToggleSearch}
          style={[
            styles.searchButton,
            landscape && styles.landscapeButton,
            landscapeButtonStyle,
            landscape && isDark && styles.landscapeButtonDark,
            highlightSearch && { borderWidth: 2, borderColor: palette.link },
            searchActive && styles.activeSearch,
            isDark && searchActive && styles.activeSearchDark,
          ]}
        >
          <DecorativeSvg width={landscape ? 26 : 22} height={landscape ? 26 : 22} viewBox="0 0 24 24">
            <Circle cx={10.5} cy={10.5} r={6.25} fill="none" stroke={searchIconColor} strokeWidth={2} />
            <Line
              x1={15.1}
              y1={15.1}
              x2={20.25}
              y2={20.25}
              stroke={searchIconColor}
              strokeLinecap="round"
              strokeWidth={2}
            />
          </DecorativeSvg>
        </Pressable>
      ) : null}
      {onOpenActions ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionText ?? "スレッド操作を開く"}
          hitSlop={ACTIONS_BUTTON_HIT_SLOP}
          onPress={onOpenActions}
          style={[
            styles.actionsButton,
            actionText && styles.textActionButton,
            landscape && styles.landscapeButton,
            landscapeButtonStyle,
            landscape && isDark && styles.landscapeButtonDark,
            landscape && actionText && styles.landscapeTextActionButton,
          ]}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.actionsText,
              landscape && styles.landscapeActionsText,
              landscape && {
                fontSize: Math.min(32, landscapeButtonHeight - 8),
                lineHeight: Math.min(34, landscapeButtonHeight - 4),
              },
              actionText && styles.textActionText,
              landscape && actionText && styles.landscapeTextActionText,
              isDark && styles.actionsTextDark,
              customColorsEnabled && { color: palette.text },
              actionDestructive && styles.destructiveActionText,
              isDark && actionDestructive && styles.destructiveActionTextDark,
            ]}
          >
            {actionText ?? "⋮"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    height: HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    gap: 4,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  landscapeHeader: { gap: 8, paddingHorizontal: 12 },
  landscapeButton: { width: 56, height: 48, borderRadius: 10, backgroundColor: "#f1f5f9" },
  landscapeButtonDark: { backgroundColor: "#202631" },
  landscapeMenuIcon: { width: 26, gap: 5 },
  landscapeBack: { fontSize: 36 },
  landscapeActionsText: { fontSize: 32, lineHeight: 34 },
  landscapeTextActionButton: { width: "auto", minWidth: 72, paddingHorizontal: 12 },
  landscapeTextActionText: { fontSize: 16, lineHeight: 22 },
  headerDark: { backgroundColor: "#151a23", borderBottomColor: "#303846" },
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  menuIcon: { width: 22, gap: 4 },
  menuLine: { height: 2, borderRadius: 2, backgroundColor: "#0f172a" },
  menuLineDark: { backgroundColor: "#f1f5f9" },
  backButton: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
  back: { fontSize: 32, color: "#2563eb" },
  titleArea: { flex: 1, minWidth: 0, height: 48, justifyContent: "center" },
  fitTitle: { flex: 0, flexBasis: "auto", flexShrink: 1 },
  fitTitleText: { width: "auto" },
  sortArea: { flex: 1, alignItems: "center", justifyContent: "center" },
  sortTrack: { width: "100%", maxWidth: 94, flexDirection: "row", alignItems: "center", padding: 3, borderRadius: 18 },
  sortSegment: {
    flex: 1,
    minWidth: 0,
    minHeight: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  fullHeightTitleArea: { height: undefined, alignSelf: "stretch" },
  title: {
    width: "100%",
    paddingHorizontal: 4,
    fontWeight: "700",
    color: "#0f172a",
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  titleFontPadding: { includeFontPadding: true },
  titleMeasurement: {
    position: "absolute",
    top: 0,
    right: 4,
    left: 4,
    opacity: 0,
    fontWeight: "700",
    includeFontPadding: false,
  },
  titleDark: { color: "#f1f5f9" },
  categoryButton: { height: 44, justifyContent: "center", paddingHorizontal: 4, borderRadius: 8 },
  categoryText: { fontSize: 14, fontWeight: "700" },
  searchButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  linkDark: { color: "#60a5fa" },
  activeSearch: { backgroundColor: "#dbeafe" },
  activeSearchDark: { backgroundColor: "#1e3a5f" },
  actionsButton: { width: 32, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  textActionButton: { width: "auto", minWidth: 48, paddingHorizontal: 8 },
  actionsText: { color: "#334155", fontSize: 28, lineHeight: 30, fontWeight: "700" },
  textActionText: { fontSize: 14, lineHeight: 20 },
  destructiveActionText: { color: "#dc2626" },
  destructiveActionTextDark: { color: "#fda4af" },
  actionsTextDark: { color: "#e2e8f0" },
});
