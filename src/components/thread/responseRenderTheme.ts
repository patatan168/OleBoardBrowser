/** 一覧と設定プレビューで再利用するレスの配色を解決する。 */
import type { TextStyle, ViewStyle } from "react-native";
import {
  getResponseHighlightPalette,
  getSearchHighlightPalette,
  type InteractionSettings,
  type RESPONSE_HIGHLIGHT_COLORS,
} from "@/functions/settings/interactionSettings";
import { resolveThemeStateSurfaceColor, withColorOpacity } from "@/functions/settings/themeSettings";

/** 多数のレスで共有し、レスごとのテーマ購読と配色計算を避ける解決済みスタイル。 */
export type ResponseRenderTheme = Readonly<{
  isDark: boolean;
  responseSurfaceStyle?: ViewStyle;
  responseContentStyle?: ViewStyle;
  primaryTextStyle?: TextStyle;
  secondaryTextStyle?: TextStyle;
  linkTextStyle?: TextStyle;
  searchHighlightColor: string;
  responseHighlightBackgroundColors: Readonly<Record<(typeof RESPONSE_HIGHLIGHT_COLORS)[number]["value"], string>>;
}>;

type CreateResponseRenderThemeInput = Readonly<{
  backgroundImageVisible: boolean;
  customColorsEnabled: boolean;
  isDark: boolean;
  palette: Readonly<{ link: string; secondaryText: string; surface: string; text: string }>;
  responseSurfaceOpacity: number;
  searchHighlightColor: InteractionSettings["searchHighlightColor"];
}>;

/**
 * 一覧行を生成する前に、レス共通の配色を解決する。
 * @param input 暗色設定、背景画像の有無、配色と検索ハイライトの設定。
 * @returns レスの外枠・本文と参照件数の強調表示で共有するスタイル。
 */
export function createResponseRenderTheme({
  backgroundImageVisible,
  customColorsEnabled,
  isDark,
  palette,
  responseSurfaceOpacity,
  searchHighlightColor,
}: CreateResponseRenderThemeInput): ResponseRenderTheme {
  const themeVariant = isDark ? "dark" : "light";
  const resolveHighlightBackgroundColor = (color: (typeof RESPONSE_HIGHLIGHT_COLORS)[number]["value"]) =>
    resolveThemeStateSurfaceColor(
      getResponseHighlightPalette(color, themeVariant).backgroundColor,
      backgroundImageVisible,
    );
  return {
    isDark,
    responseSurfaceStyle: backgroundImageVisible
      ? { backgroundColor: withColorOpacity(palette.surface, responseSurfaceOpacity) }
      : customColorsEnabled
        ? { backgroundColor: palette.surface }
        : undefined,
    responseContentStyle: backgroundImageVisible
      ? { backgroundColor: "transparent" }
      : customColorsEnabled
        ? { backgroundColor: palette.surface }
        : undefined,
    primaryTextStyle: customColorsEnabled ? { color: palette.text } : undefined,
    secondaryTextStyle: customColorsEnabled ? { color: palette.secondaryText } : undefined,
    linkTextStyle: customColorsEnabled ? { color: palette.link } : undefined,
    searchHighlightColor: getSearchHighlightPalette(searchHighlightColor, themeVariant).backgroundColor,
    responseHighlightBackgroundColors: {
      yellow: resolveHighlightBackgroundColor("yellow"),
      orange: resolveHighlightBackgroundColor("orange"),
      red: resolveHighlightBackgroundColor("red"),
      blue: resolveHighlightBackgroundColor("blue"),
      purple: resolveHighlightBackgroundColor("purple"),
    },
  };
}
