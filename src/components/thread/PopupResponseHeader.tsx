/** アンカーと識別子のポップアップでレスヘッダーを共有する。 */
import { Platform, StyleSheet, Text, View } from "react-native";
import { SearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { IDENTITY_LINK_COLORS } from "@/constants/theme";
import type { typeParseDat } from "@/functions/dat/parseDat";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import {
  getResponseIdentityOccurrence,
  type ResponseIdentityIndex,
  type ResponseIdentityKind,
} from "@/functions/thread/responseIdentity";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { DonguriBadge } from "./DonguriBadge";
import { ResponseAliasMarker } from "./ResponseAliasMarker";
import { ResponseHeaderFlow } from "./ResponseHeaderFlow";
import { HEADER_HANDLES_LONG_PRESS, ResponseHeaderSurface } from "./ResponseHeaderSurface";
import { RESPONSE_JUMP_BUTTON_WIDTH, ResponseJumpButton } from "./ResponseJumpButton";
import { threadScreenStyles } from "./ThreadScreen.styles";
import type { useResponseLongPressFlick } from "./useResponseLongPressFlick";

type Props = {
  item: TreeResponse;
  isDark: boolean;
  sourceResponseNumber?: number;
  variant: "anchor" | "identity";
  referenceCount: number;
  tapTargets: readonly number[] | null;
  displayName: string;
  alias: string | null;
  identityIndex: ResponseIdentityIndex;
  fontSize: number;
  lineHeight: number;
  search: Pick<Parameters<typeof SearchHighlightedText>[0], "query" | "backgroundColor" | "orMode" | "regexMode">;
  flick: Pick<ReturnType<typeof useResponseLongPressFlick<typeParseDat>>, "begin" | "move" | "finish" | "cancel">;
  onAnchorPress: (targets: readonly number[], sourceResponseNumber: number) => void;
  onIdentityPress: (kind: ResponseIdentityKind, key: string, value: string, sourceResponseNumber: number) => void;
  onJumpToResponse: (responseNumber: number) => void;
};

/** ポップアップごとの配色と返信元表示を適用し、識別子タップと背景の長押しを接続する。 */
export function PopupResponseHeader({
  item,
  isDark,
  sourceResponseNumber,
  variant,
  referenceCount,
  tapTargets,
  displayName,
  alias,
  identityIndex,
  fontSize,
  lineHeight,
  search,
  flick,
  onAnchorPress,
  onIdentityPress,
  onJumpToResponse,
}: Props) {
  const secondaryColor = isDark
    ? "#a8b3c4"
    : variant === "anchor"
      ? LIGHT_MODE_CONTRAST_COLORS.secondaryText
      : "#64748b";
  const referenceSuffix = referenceCount > 0 ? `(${referenceCount})` : "";
  const treeParent = variant === "anchor" ? item.treeParent : undefined;
  const beginFlick = (event: ResponseActionFlickPointerInput) => flick.begin(item, event);

  /** 識別子1件を折り返しブロックにし、重複時だけ同じ識別子の一覧を開く。 */
  const renderIdentity = (kind: ResponseIdentityKind, value: string, label = value) => {
    const occurrence = getResponseIdentityOccurrence(identityIndex, kind, item.index);
    const hasMatches = (occurrence?.total ?? 0) > 1;
    const isWacchoi = kind === "wacchoi";
    const isName = kind === "name";
    return (
      <ConfiguredLongPressText
        accessibilityRole={Platform.OS !== "web" && hasMatches ? "button" : undefined}
        onLongPress={(event) => {
          event.stopPropagation();
          beginFlick(event);
        }}
        onPress={
          hasMatches
            ? (event) => {
                event.stopPropagation();
                onIdentityPress(kind, occurrence?.key ?? "", value, item.index);
              }
            : undefined
        }
        style={
          isName
            ? undefined
            : [
                isWacchoi && [styles.wacchoi, { color: secondaryColor }],
                hasMatches && styles.identityLink,
                isDark && hasMatches && styles.identityLinkDark,
              ]
        }
      >
        {isName ? alias && <ResponseAliasMarker name={alias} /> : isWacchoi ? "(" : "ID:"}
        <SearchHighlightedText text={label} {...search} />
        {isWacchoi
          ? `) ${occurrence?.ordinal ?? 1}/${occurrence?.total ?? 1}`
          : !isName && occurrence
            ? ` ${occurrence.ordinal}/${occurrence.total}`
            : ""}
      </ConfiguredLongPressText>
    );
  };

  return (
    <ResponseHeaderSurface flick={flick} onLongPressStart={beginFlick}>
      <View pointerEvents="box-none" style={styles.headingRow}>
        <ResponseHeaderFlow
          keepNumberWithNext
          parentHandlesLongPress={HEADER_HANDLES_LONG_PRESS}
          onLongPress={beginFlick}
          onPress={tapTargets === null ? undefined : () => onAnchorPress(tapTargets, item.index)}
          style={styles.headingFlow}
          textStyle={[styles.heading, { fontSize, lineHeight }, isDark && styles.textDark]}
        >
          {variant === "identity" ? (
            <Text>
              <Text style={item.index === sourceResponseNumber ? styles.sourceNumber : undefined}>{item.index}</Text>
              {referenceSuffix}
            </Text>
          ) : (
            `${item.index}${referenceSuffix}`
          )}
          {treeParent !== null && treeParent !== undefined ? (
            <Text
              accessibilityLabel={`返信先 レス ${treeParent}`}
              style={[threadScreenStyles.replyTo, { fontSize }, isDark && threadScreenStyles.linkDark]}
            >
              ↳ {treeParent}
            </Text>
          ) : null}
          {displayName || alias ? renderIdentity("name", item.name || "名無しさん", displayName) : null}
          {item.donguri ? <DonguriBadge value={item.donguri} isDark={isDark} {...search} /> : null}
          {item.wacchoi ? renderIdentity("wacchoi", item.wacchoi) : null}
        </ResponseHeaderFlow>
        <ResponseJumpButton isDark={isDark} responseNumber={item.index} onPress={() => onJumpToResponse(item.index)} />
      </View>
      <ResponseHeaderFlow
        parentHandlesLongPress={HEADER_HANDLES_LONG_PRESS}
        onLongPress={beginFlick}
        textStyle={[styles.meta, { color: secondaryColor }]}
      >
        {item.secondaryId ? renderIdentity("secondaryId", item.secondaryId) : null}
        {item.date}
        {item.id ? renderIdentity("id", item.id) : null}
      </ResponseHeaderFlow>
    </ResponseHeaderSurface>
  );
}

const styles = StyleSheet.create({
  headingRow: { position: "relative", flexDirection: "row", paddingRight: RESPONSE_JUMP_BUTTON_WIDTH },
  sourceNumber: { textDecorationLine: "none", fontWeight: "900" },
  headingFlow: { flex: 1 },
  heading: { color: "#0f172a", fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  wacchoi: { fontSize: 11, fontWeight: "400" },
  identityLink: { color: IDENTITY_LINK_COLORS.light, textDecorationLine: "none" },
  identityLinkDark: { color: IDENTITY_LINK_COLORS.dark },
  meta: { fontSize: 10 },
});
