/** AAの本文を幅に合わせて縮小し、親で共有した寸法も利用する。 */
import { type ReactNode, useCallback, useMemo, useState } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  PixelRatio,
  Platform,
  type StyleProp,
  StyleSheet,
  type TextProps,
  type TextStyle,
  View,
} from "react-native";
import {
  ASCII_ART_BASE_FONT_SIZE,
  ASCII_ART_LINE_HEIGHT_RATIO,
  getAsciiArtLayout,
} from "../../functions/thread/asciiArtLayout";
import { getResponseBodyLayoutWidth } from "../../functions/thread/responseBodyLayoutWidth";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";

const AA_SYMBOL_PATTERN = /[＿￣─━│┃┌┐└┘├┤┬┴┼＼／∧∨ω∀Дд彡ﾉヽ（）()＜＞≡=|\\]/g;
const AA_DISTINCTIVE_SYMBOL_PATTERN = /[＿￣─━│┃┌┐└┘├┤┬┴┼＼∧∨ω∀Дд彡ﾉヽ＜＞≡]/g;
const AA_LEADING_INDENT_PATTERN = /^[\t 　\u00a0]{2,}\S/;
const AA_COLUMN_GAP_PATTERN = /\S[\t 　\u00a0]{2,}\S/;

/** 判定に必要な個数で走査を止め、大きなAAの全一致配列を作らない。 */
function countAsciiArtSymbols(text: string, pattern: RegExp, limit: number) {
  pattern.lastIndex = 0;
  let count = 0;
  while (count < limit && pattern.exec(text) !== null) count += 1;
  pattern.lastIndex = 0;
  return count;
}

type Props = {
  body: string;
  children?: ReactNode;
  /** 親が把握している本文の実幅。初回と再マウント時の文字サイズ変更を防ぐ。 */
  contentWidth?: number;
  enabled?: boolean;
  /** 本文設定の文字サイズ。幅に収まるときはこの大きさを維持する。 */
  preferredFontSize?: number;
  /** 分割本文で共有する全文の寸法。未指定時は自身で計算する。 */
  preparedLayout?: ReturnType<typeof getAsciiArtLayout> | null;
  onLayout?: (event: LayoutChangeEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  onPress?: (event: GestureResponderEvent) => void;
  onResponderTerminationRequest?: () => boolean;
  selectable?: boolean;
  style?: StyleProp<TextStyle>;
};

/**
 * 複数行の記号配置から、折り返しを避けるべきAAレスか判定する。
 * @param body 表示対象のレス本文。
 * @returns AAとして扱う場合はtrue。
 */
export function isAsciiArt(body: string) {
  const distinctiveSymbolCount = countAsciiArtSymbols(body, AA_DISTINCTIVE_SYMBOL_PATTERN, 8);
  // 通常文・長文の大半はここで除外でき、行配列と行ごとの正規表現処理を作らない。
  if (distinctiveSymbolCount < 4) return false;
  const symbolCount = countAsciiArtSymbols(body, AA_SYMBOL_PATTERN, 8);
  if (symbolCount < 8) return false;
  let nonemptyLineCount = 0;
  let structuredLineCount = 0;
  let distinctiveLineCount = 0;
  let alignedLineCount = 0;
  for (let start = 0; start <= body.length; ) {
    const newline = body.indexOf("\n", start);
    const end = newline < 0 ? body.length : newline;
    const line = body.slice(start, end);
    start = end + 1;
    if (line.trim().length === 0) continue;
    nonemptyLineCount += 1;
    const lineSymbolCount = countAsciiArtSymbols(line, AA_SYMBOL_PATTERN, 2);
    const lineDistinctiveCount = countAsciiArtSymbols(line, AA_DISTINCTIVE_SYMBOL_PATTERN, 2);
    if (lineDistinctiveCount > 0) distinctiveLineCount += 1;

    const aligned = AA_LEADING_INDENT_PATTERN.test(line) || AA_COLUMN_GAP_PATTERN.test(line);
    if (aligned) alignedLineCount += 1;
    if (lineDistinctiveCount >= 2 || (aligned && lineDistinctiveCount >= 1 && lineSymbolCount >= 2)) {
      structuredLineCount += 1;
    }
    if (
      nonemptyLineCount >= 3 &&
      distinctiveLineCount >= 2 &&
      structuredLineCount >= 2 &&
      (alignedLineCount >= 2 || distinctiveSymbolCount >= 8)
    )
      return true;
  }

  return false;
}

/** AAの縮小と、通常本文も含めたAndroidの計測・描画幅の統一を行う。 */
export function AsciiArtText({
  body,
  children = body,
  contentWidth,
  enabled,
  preferredFontSize = ASCII_ART_BASE_FONT_SIZE,
  preparedLayout,
  onLayout,
  onLongPress,
  onPress,
  onResponderTerminationRequest,
  selectable,
  style,
}: Props) {
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const viewportWidth = contentWidth !== undefined && contentWidth > 0 ? contentWidth : measuredWidth;
  const androidPixelRatio = Platform.OS === "android" ? PixelRatio.get() : 0;
  const layoutWidth = androidPixelRatio > 0 ? getResponseBodyLayoutWidth(viewportWidth, androidPixelRatio) : 0;
  const widthStyle = layoutWidth > 0 ? { width: layoutWidth } : undefined;
  const detectedAsciiArt = useMemo(() => (enabled === undefined ? isAsciiArt(body) : false), [body, enabled]);
  const asciiArt = enabled ?? detectedAsciiArt;
  const asciiArtLayout = useMemo(
    () =>
      asciiArt
        ? (preparedLayout ?? getAsciiArtLayout(body, viewportWidth, preferredFontSize, androidPixelRatio))
        : null,
    [asciiArt, body, viewportWidth, preferredFontSize, preparedLayout, androidPixelRatio],
  );
  // React Native 0.86のText実装は対応しているが、公開TextPropsから漏れているResponder属性を橋渡しする。
  const responderTerminationProps = { onResponderTerminationRequest } as unknown as TextProps;
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      if (Number.isFinite(nextWidth) && nextWidth > 0) {
        setMeasuredWidth((currentWidth) => (currentWidth === nextWidth ? currentWidth : nextWidth));
      }
      onLayout?.(event);
    },
    [onLayout],
  );
  if (!asciiArt || !asciiArtLayout) {
    return (
      <ConfiguredLongPressText
        {...responderTerminationProps}
        onLayout={onLayout}
        onLongPress={onLongPress}
        onPress={onPress}
        selectable={selectable}
        style={widthStyle ? [style, widthStyle] : style}
      >
        {children}
      </ConfiguredLongPressText>
    );
  }

  return (
    <View
      onLayout={contentWidth !== undefined && contentWidth > 0 ? onLayout : handleLayout}
      style={styles.aaContainer}
    >
      <ConfiguredLongPressText
        {...responderTerminationProps}
        allowFontScaling={false}
        onLongPress={onLongPress}
        onPress={onPress}
        selectable={selectable}
        style={[
          style,
          styles.aaText,
          widthStyle,
          { fontSize: asciiArtLayout.fontSize, lineHeight: asciiArtLayout.lineHeight },
        ]}
      >
        {children}
      </ConfiguredLongPressText>
    </View>
  );
}

const styles = StyleSheet.create({
  aaContainer: { width: "100%" },
  aaText: {
    width: "100%",
    flexShrink: 1,
    // Textar未収録の漢字・絵文字は、Webのフォント列またはネイティブ描画エンジンへ委ねる。
    fontFamily: Platform.select({
      web: 'Textar, "Hiragino Sans", "Yu Gothic", sans-serif',
      default: "Textar",
    }),
    fontSize: ASCII_ART_BASE_FONT_SIZE,
    lineHeight: ASCII_ART_BASE_FONT_SIZE * ASCII_ART_LINE_HEIGHT_RATIO,
    ...Platform.select({ android: { includeFontPadding: false } }),
  },
});
