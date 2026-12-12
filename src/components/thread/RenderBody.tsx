/** 解析済み本文の文字列・安価・URL・識別子へ、装飾と操作を付けて表示する。 */
import { use } from "react";
import { StyleSheet, Text } from "react-native";
import { renderSearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";
import type { BulletinBoardDestination } from "@/functions/thread/responseUrl";
import { Anchor } from "./Anchor";
import { BoardWordMarkerContext } from "./BoardWordMarkerContext";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { resolveResponseLinkColor } from "./responseLinkColors";

type UrlPressHandler = (url: string, boardDestination: BulletinBoardDestination | null) => void;

type Props = {
  tokens: readonly ResponseBodyToken[];
  onPress: (targets: readonly number[]) => void;
  onUrlPress: UrlPressHandler;
  onUrlLongPress: (url: string) => void;
  onIdentityPress: (kind: "id" | "wacchoi", value: string) => void;
  searchQuery: string;
  searchOrMode: boolean;
  searchRegexMode: boolean;
  searchHighlightColor: string;
};

/** 事前解析済みトークンから、本文と操作可能なアンカー・URL・識別子を描画する。 */
export function ResponseBody({
  tokens,
  onPress,
  onUrlPress,
  onUrlLongPress,
  onIdentityPress,
  searchQuery,
  searchOrMode,
  searchRegexMode,
  searchHighlightColor,
}: Props) {
  const { customColorsEnabled, isDark, palette } = useAppTheme();
  const customLinkColor = customColorsEnabled ? palette.link : undefined;
  const markers = use(BoardWordMarkerContext);
  const highlightsSearchQuery = Boolean(searchQuery.trim());

  return tokens.map((token, index) => {
    if (token.type === "anchor") {
      return (
        <Anchor
          // biome-ignore lint/suspicious/noArrayIndexKey: 解析済み本文のトークン順はレスの生存中に変化しない。
          key={`anchor-${token.text}:${index}`}
          text={token.text}
          targets={token.targets}
          onPress={onPress}
          searchQuery={searchQuery}
          searchOrMode={searchOrMode}
          searchRegexMode={searchRegexMode}
          searchHighlightColor={searchHighlightColor}
          markers={markers}
        />
      );
    }
    if (token.type === "url") {
      const { link } = token;
      return (
        <ConfiguredLongPressText
          nestedLongPress={false}
          accessibilityRole="link"
          accessibilityHint="長押しでコピー、NG、共有"
          // biome-ignore lint/suspicious/noArrayIndexKey: 同じURLの重複を含む不変トークン列を一意にする。
          key={`url-${link.url}:${index}`}
          onLongPress={(event) => {
            event.stopPropagation();
            onUrlLongPress(link.url);
          }}
          onPress={(event) => {
            event.stopPropagation();
            onUrlPress(link.targetUrl, link.boardDestination);
          }}
          style={[styles.url, { color: resolveResponseLinkColor(link.kind, isDark, customLinkColor) }]}
        >
          {renderSearchHighlightedText({
            text: link.url,
            query: searchQuery,
            backgroundColor: searchHighlightColor,
            orMode: searchOrMode,
            regexMode: searchRegexMode,
            markers,
          })}
          {link.suffix ? (
            <Text
              style={[styles.plainText, isDark && styles.plainTextDark, customColorsEnabled && { color: palette.text }]}
            >
              {renderSearchHighlightedText({
                text: link.suffix,
                query: searchQuery,
                backgroundColor: searchHighlightColor,
                orMode: searchOrMode,
                regexMode: searchRegexMode,
                markers,
              })}
            </Text>
          ) : null}
        </ConfiguredLongPressText>
      );
    }
    if (token.type === "identity") {
      return (
        <Text
          accessibilityRole="link"
          accessibilityHint={token.identityKind === "wacchoi" ? "同じワッチョイのレスを表示" : "同じIDのレスを表示"}
          // biome-ignore lint/suspicious/noArrayIndexKey: 同じIDの重複を含む不変トークン列を一意にする。
          key={`identity-${token.identityKind}:${token.value}:${index}`}
          onPress={(event) => {
            event.stopPropagation();
            onIdentityPress(token.identityKind, token.value);
          }}
          style={[
            styles.identity,
            { color: isDark ? LINK_COLORS.dark : LINK_COLORS.light },
            customColorsEnabled && { color: palette.link },
          ]}
        >
          {renderSearchHighlightedText({
            text: token.text,
            query: searchQuery,
            backgroundColor: searchHighlightColor,
            orMode: searchOrMode,
            regexMode: searchRegexMode,
            markers,
          })}
        </Text>
      );
    }
    if (!highlightsSearchQuery && !markers) return token.text;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: 解析済み本文のトークン順はレスの生存中に変化しない。
      <Text key={`text-${index}`}>
        {renderSearchHighlightedText({
          text: token.text,
          query: searchQuery,
          backgroundColor: searchHighlightColor,
          orMode: searchOrMode,
          regexMode: searchRegexMode,
          markers,
        })}
      </Text>
    );
  });
}

const styles = StyleSheet.create({
  url: { textDecorationLine: "underline" },
  identity: { textDecorationLine: "underline" },
  plainText: { color: "#111827", textDecorationLine: "none" },
  plainTextDark: { color: "#e5e7eb" },
});
