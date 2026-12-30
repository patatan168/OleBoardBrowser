/** 板名・掲示板名・スレッド名に共通の表示調整。検索対象には元の文字列を渡す。 */
import { useState } from "react";
import { PixelRatio, StyleSheet, Text, type TextProps } from "react-native";
import { createPhraseSlice, formatPhraseTitle, layoutPhraseLabel } from "@/functions/common/phraseLayout";
import { renderSearchHighlightedText } from "./SearchHighlightedText";

type Props = Pick<TextProps, "style" | "maxFontSizeMultiplier" | "numberOfLines"> & {
  children: string;
  isThreadTitle?: boolean;
  search?: { query: string; orMode: boolean; backgroundColor: string };
};

/** 同じ幅での再配置では再描画せず、末尾を収める場合だけ文字サイズを変える。 */
export function PhraseTitle({
  children,
  isThreadTitle = false,
  style,
  search,
  maxFontSizeMultiplier,
  numberOfLines,
}: Props) {
  const [size, setSize] = useState<number>();
  const fontSize = StyleSheet.flatten(style)?.fontSize ?? 15;
  const scale = Math.min(PixelRatio.getFontScale(), maxFontSizeMultiplier ?? Infinity);
  return (
    <Text
      key={children}
      accessibilityLabel={children}
      style={size ? [style, { fontSize: size }] : style}
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      onLayout={({ nativeEvent }) => {
        const result = layoutPhraseLabel(
          children,
          nativeEvent.layout.width / scale,
          fontSize,
          isThreadTitle ? "thread" : "title",
        );
        setSize(result.fontSize === fontSize ? undefined : result.fontSize);
      }}
    >
      {search?.query.trim()
        ? renderSearchHighlightedText({
            ...search,
            text: children,
            formatPart: isThreadTitle ? undefined : createPhraseSlice(children),
          })
        : isThreadTitle
          ? children
          : formatPhraseTitle(children)}
    </Text>
  );
}
