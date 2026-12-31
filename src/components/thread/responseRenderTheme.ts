/** 一覧と設定プレビューで再利用するレスの配色を解決する。 */
import type { TextStyle, ViewStyle } from "react-native";
import {
  getResponseHighlightPalette,
  getSearchHighlightPalette,
  type InteractionSettings,
  type RESPONSE_HIGHLIGHT_COLORS,
} from "@/functions/settings/interactionSettings";
import { resolveThemeStateSurfaceColor, withColorOpacity } from "@/functions/settings/themeSettings";
import { getResponseHeaderInsets } from "./responseCellLayout";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";

/** 多数のレスで共有し、レスごとのテーマ購読と配色計算を避ける解決済みスタイル。 */
export type ResponseRenderTheme = Readonly<{
  isDark: boolean;
  header: ReturnType<typeof createHeaderStyles>;
  insets: ReturnType<typeof getResponseHeaderInsets>;
  shells: ReturnType<typeof createShellStyles>;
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
  settings: Pick<
    InteractionSettings,
    | "searchHighlightColor"
    | "responseHeaderFontSize"
    | "responseHeaderLineHeight"
    | "responseHorizontalPadding"
    | "responseSeparatorTopPadding"
    | "responseSeparatorBottomPadding"
  >;
}>;

/** 行ごとに外枠のスタイル配列を組み立てず、優先度の高い左線の色を選ぶ。 */
function createShellStyles({ settings, isDark }: CreateResponseRenderThemeInput, surface?: ViewStyle) {
  const shell = { ...styles.responseShell, ...(isDark && styles.responseShellDark), ...surface };
  const variants = (base: ViewStyle) => ({
    normal: base,
    tree: { ...base, ...(isDark ? styles.treeResponseShellDark : styles.treeResponseShell) },
    reply: { ...base, ...(isDark ? styles.replyToOwnResponseShellDark : styles.replyToOwnResponseShell) },
    own: { ...base, ...(isDark ? styles.ownResponseShellDark : styles.ownResponseShell) },
  });
  const row = {
    ...styles.response,
    ...shell,
    paddingHorizontal: settings.responseHorizontalPadding,
    // 線の下側は次のレスの上余白、上側はこのレスの下余白。
    paddingTop: settings.responseSeparatorBottomPadding,
    paddingBottom: settings.responseSeparatorTopPadding,
  };
  return {
    placeholder: variants(shell),
    row: variants(row),
    shared: variants({ ...row, ...styles.responseWithoutBackground }),
  };
}

/** 設定と配色が同じレスでは、識別子の件数によるリンク色も含めて文字スタイルを共有する。 */
function createHeaderStyles({ settings, isDark, customColorsEnabled, palette }: CreateResponseRenderThemeInput) {
  const fontSize = settings.responseHeaderFontSize;
  const primary = customColorsEnabled ? { color: palette.text } : undefined;
  const secondary = customColorsEnabled
    ? { color: palette.secondaryText }
    : isDark
      ? styles.secondaryTextDark
      : undefined;
  const link = customColorsEnabled ? { color: palette.link } : undefined;
  const base = { ...styles.responseHeaderText, fontSize, lineHeight: settings.responseHeaderLineHeight, ...secondary };
  const meta = { ...styles.responseMeta, fontSize: Math.max(8, fontSize - 1), ...secondary };
  const wacchoi = { ...styles.wacchoi, fontSize, ...secondary };
  const repeated = { ...styles.repeatedIdentity, ...(isDark && styles.repeatedIdentityDark), ...link };
  return {
    base,
    quoted: { ...base, ...styles.quotedResponseText },
    number: { ...styles.responseNumber, fontSize, ...(isDark && styles.responseNumberDark), ...primary },
    name: { ...styles.responseName, fontSize: fontSize + 2, ...(isDark && styles.primaryTextDark), ...primary },
    reply: { ...styles.replyTo, fontSize, ...(isDark && styles.linkDark), ...link },
    meta,
    repeatedId: { ...meta, ...repeated },
    wacchoi,
    repeatedWacchoi: { ...wacchoi, ...repeated },
  };
}

/**
 * 一覧行を生成する前に、レス共通の配色を解決する。
 * @param input 暗色設定、背景画像の有無、配色と検索ハイライトの設定。
 * @returns レスの外枠・本文と参照件数の強調表示で共有するスタイル。
 */
export function createResponseRenderTheme(input: CreateResponseRenderThemeInput): ResponseRenderTheme {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette, responseSurfaceOpacity, settings } = input;
  const responseSurfaceStyle = backgroundImageVisible
    ? { backgroundColor: withColorOpacity(palette.surface, responseSurfaceOpacity) }
    : customColorsEnabled
      ? { backgroundColor: palette.surface }
      : undefined;
  const themeVariant = isDark ? "dark" : "light";
  const resolveHighlightBackgroundColor = (color: (typeof RESPONSE_HIGHLIGHT_COLORS)[number]["value"]) =>
    resolveThemeStateSurfaceColor(
      getResponseHighlightPalette(color, themeVariant).backgroundColor,
      backgroundImageVisible,
    );
  return {
    isDark,
    header: createHeaderStyles(input),
    insets: getResponseHeaderInsets(settings.responseHorizontalPadding, settings.responseSeparatorBottomPadding),
    shells: createShellStyles(input, responseSurfaceStyle),
    responseSurfaceStyle,
    responseContentStyle: backgroundImageVisible
      ? { backgroundColor: "transparent" }
      : customColorsEnabled
        ? { backgroundColor: palette.surface }
        : undefined,
    primaryTextStyle: customColorsEnabled ? { color: palette.text } : undefined,
    secondaryTextStyle: customColorsEnabled ? { color: palette.secondaryText } : undefined,
    linkTextStyle: customColorsEnabled ? { color: palette.link } : undefined,
    searchHighlightColor: getSearchHighlightPalette(settings.searchHighlightColor, themeVariant).backgroundColor,
    responseHighlightBackgroundColors: {
      yellow: resolveHighlightBackgroundColor("yellow"),
      orange: resolveHighlightBackgroundColor("orange"),
      red: resolveHighlightBackgroundColor("red"),
      blue: resolveHighlightBackgroundColor("blue"),
      purple: resolveHighlightBackgroundColor("purple"),
    },
  };
}
