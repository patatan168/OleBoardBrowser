/** 操作可能なレス参照を表示し、検索なしでは文字列を直接描画する。 */
import type React from "react";
import { Platform, Text } from "react-native";
import { renderSearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import type { BodyWordMarkers } from "@/functions/thread/bodyWordMarkers";

type AnchorProps = {
  text: string;
  targets: readonly number[];
  onPress: (targets: readonly number[]) => void;
  searchQuery?: string;
  searchOrMode?: boolean;
  searchRegexMode?: boolean;
  searchHighlightColor?: string;
  markers?: BodyWordMarkers | null;
};

/**
 * 単一・複数・範囲レスアンカーをWebとネイティブに適した操作要素として表示する。
 * @param props 表示文字列、展開済みの参照先レス番号、操作時のコールバック。
 * @returns レスアンカー要素。
 */
export const Anchor: React.FC<AnchorProps> = ({
  text,
  targets,
  onPress,
  searchQuery = "",
  searchOrMode = false,
  searchRegexMode = false,
  searchHighlightColor = "transparent",
  markers,
}) => {
  const { customColorsEnabled, isDark, palette } = useAppTheme();
  return (
    <Text
      accessibilityRole={Platform.OS === "web" ? undefined : "button"}
      onPress={(event) => {
        event.stopPropagation();
        onPress(targets);
      }}
      style={{ color: customColorsEnabled ? palette.link : isDark ? LINK_COLORS.dark : LINK_COLORS.light }}
    >
      {renderSearchHighlightedText({
        text,
        query: searchQuery,
        backgroundColor: searchHighlightColor,
        orMode: searchOrMode,
        regexMode: searchRegexMode,
        markers,
      })}
    </Text>
  );
};
