/** アンカーと投稿者の両ポップアップで、レス1件の表示と操作を共有する。 */
import { memo } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  type TextStyle,
  View,
} from "react-native";
import { DARK_THREAD_POPUP_SURFACE_COLOR, POPUP_SOURCE_RESPONSE_COLORS } from "@/constants/contrastColors";
import type { typeParseDat } from "@/functions/dat/parseDat";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type { ResponseAnchorTargetIndexes, TreeResponse } from "@/functions/thread/createResponseTree";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";
import {
  getResponseIdKey,
  type ResponseIdentityIndex,
  type ResponseIdentityKind,
} from "@/functions/thread/responseIdentity";
import type { BulletinBoardDestination } from "@/functions/thread/responseUrl";
import { AsciiArtText } from "./AsciiArtText";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { PopupResponseHeader } from "./PopupResponseHeader";
import { PopupResponseMedia } from "./PopupResponseMedia";
import { PopupResponseSeparator } from "./PopupResponseSeparator";
import { POPUP_ROW_BORDER, POPUP_ROW_PADDING } from "./popupTreeLayout";
import { ResponseBody } from "./RenderBody";
import { ResponseRowBackground } from "./ResponseHeaderSurface";
import { ResponseTreeIndent } from "./ResponseTreeIndent";
import type { ResponseDisplay } from "./responseContentTypes";
import type { useResponseLongPressFlick } from "./useResponseLongPressFlick";

export type PopupResponseRowProps = {
  sourceResponseNumber?: number;
  mediaSettings: MediaDisplaySettings;
  getResponseDisplay: (item: typeParseDat) => ResponseDisplay;
  getResponseAlias: (item: typeParseDat) => string | null;
  getResponseDisplayName: (item: typeParseDat) => string;
  getMediaLinks: (item: typeParseDat) => readonly MediaLink[];
  getBodyTokens: (item: typeParseDat) => readonly ResponseBodyToken[];
  warningCounts: ReadonlyMap<number, number>;
  revealedWarningMediaUrls: ReadonlySet<string>;
  ownPostIndexes: ReadonlySet<number>;
  replyToOwnPostIndexes: ReadonlySet<number>;
  responseReferenceCounts: ReadonlyMap<number, number>;
  responseAnchorTargetIndexes: ResponseAnchorTargetIndexes;
  responseIdentityIndex: ResponseIdentityIndex;
  deferMediaPreviews: boolean;
  searchQuery: string;
  searchOrMode: boolean;
  searchRegexMode: boolean;
  searchHighlightColor: string;
  responseBodyStyle: TextStyle;
  responseHeaderFontSize: number;
  responseHeaderLineHeight: number;
  onAnchorPress: (responseNumbers: readonly number[], sourceResponseNumber: number) => void;
  onIdentityPress: (kind: ResponseIdentityKind, key: string, value: string, sourceResponseNumber?: number) => void;
  onUrlPress: (url: string, boardDestination: BulletinBoardDestination | null) => void;
  onUrlLongPress: (url: string, responseNumber: number) => void;
  onRevealWarningMedia: (url: string) => void;
  onJumpToResponse: (responseNumber: number) => void;
};

export type PopupResponseFlickHandlers = {
  onResponseLongPress: (item: typeParseDat, event: ResponseActionFlickPointerInput) => void;
  onResponseLongPressMove: (item: typeParseDat, event: ResponseActionFlickPointerInput) => void;
  onResponseLongPressEnd: (item: typeParseDat, event: ResponseActionFlickPointerInput) => void;
  onResponseLongPressCancel: () => void;
};

type Props = PopupResponseRowProps & {
  item: TreeResponse;
  variant: "anchor" | "identity";
  isDark: boolean;
  indent?: number;
  bodyWidth?: number;
  highlightedAnchorTarget?: boolean;
  flick: ReturnType<typeof useResponseLongPressFlick<typeParseDat>>;
  mediaRowIndex: number;
  mediaVisibility: PopupMediaVisibilityController;
  onLayout?: (event: LayoutChangeEvent, position: number, responseNumber: number) => void;
};

/** レスの引用先・識別子・メディア操作に元レス番号を添え、一覧ごとの配置と配色を適用する。 */
export const PopupResponseRow = memo(function PopupResponseRow({
  item,
  variant,
  isDark,
  indent = 0,
  bodyWidth,
  highlightedAnchorTarget = false,
  flick,
  mediaRowIndex,
  mediaVisibility,
  onLayout,
  sourceResponseNumber,
  mediaSettings,
  getResponseDisplay,
  getResponseAlias,
  getResponseDisplayName,
  getBodyTokens,
  getMediaLinks,
  warningCounts,
  revealedWarningMediaUrls,
  ownPostIndexes,
  replyToOwnPostIndexes,
  responseReferenceCounts,
  responseAnchorTargetIndexes,
  responseIdentityIndex,
  deferMediaPreviews,
  searchQuery,
  searchOrMode,
  searchRegexMode,
  searchHighlightColor,
  responseBodyStyle,
  responseHeaderFontSize,
  responseHeaderLineHeight,
  onAnchorPress,
  onIdentityPress,
  onUrlPress,
  onUrlLongPress,
  onRevealWarningMedia,
  onJumpToResponse,
}: Props) {
  const responseNumber = item.index;
  const referenceCount = responseReferenceCounts.get(responseNumber) ?? 0;
  const anchorTargets = responseAnchorTargetIndexes.get(responseNumber);
  const tapTargets = anchorTargets?.length ? anchorTargets : referenceCount > 0 ? [responseNumber] : null;
  const responseDisplay = getResponseDisplay(item);
  const mediaLinks = getMediaLinks(item);
  const isTree = variant === "anchor";
  const isOwn = ownPostIndexes.has(responseNumber);
  const isReplyToOwn = replyToOwnPostIndexes.has(responseNumber);
  const isSource = responseNumber === sourceResponseNumber;

  const onBackgroundPress = tapTargets ? () => onAnchorPress(tapTargets, responseNumber) : undefined;
  /** 本文の余白をタップしたときは親へのイベント伝搬を止める。 */
  const onBodyPress = (event: GestureResponderEvent) => {
    event.stopPropagation();
    onBackgroundPress?.();
  };
  const beginFlick = (event: ResponseActionFlickPointerInput) => flick.begin(item, event);

  const handleLayout = onLayout
    ? (event: LayoutChangeEvent) => onLayout(event, mediaRowIndex, responseNumber)
    : undefined;
  const body = (
    <AsciiArtText
      contentWidth={bodyWidth}
      body={responseDisplay.body}
      enabled={responseDisplay.asciiArtEnabled}
      preferredFontSize={responseBodyStyle.fontSize}
      onLongPress={(event) => {
        event.stopPropagation();
        beginFlick(event);
      }}
      onPress={onBackgroundPress ? onBodyPress : undefined}
      selectable={Platform.OS !== "android"}
      style={responseBodyStyle}
    >
      <ResponseBody
        tokens={getBodyTokens(item)}
        onPress={(targets) => onAnchorPress(targets, responseNumber)}
        onUrlPress={onUrlPress}
        onUrlLongPress={(url) => onUrlLongPress(url, responseNumber)}
        onIdentityPress={(kind, value) =>
          onIdentityPress(kind, kind === "id" ? getResponseIdKey(item.date, value) : value, value, responseNumber)
        }
        searchQuery={searchQuery}
        searchOrMode={searchOrMode}
        searchRegexMode={searchRegexMode}
        searchHighlightColor={searchHighlightColor}
      />
    </AsciiArtText>
  );
  const row = (
    <View
      onLayout={indent > 0 ? undefined : handleLayout}
      {...flick.responderProps}
      style={[
        styles.row,
        isTree && styles.treeRow,
        isDark && styles.rowDark,
        highlightedAnchorTarget && !isOwn && (isDark ? styles.anchorTargetDark : styles.anchorTarget),
        isSource && (isDark ? styles.sourceDark : styles.source),
        isTree && indent > 0 && (isDark ? styles.treeReplyDark : styles.treeReply),
        isReplyToOwn && (isDark ? styles.replyToOwnDark : styles.replyToOwn),
        isOwn && (isDark ? styles.ownDark : styles.own),
      ]}
    >
      {onBackgroundPress && <ResponseRowBackground onPress={onBackgroundPress} onLongPressStart={beginFlick} />}
      <PopupResponseHeader
        item={item}
        isDark={isDark}
        variant={variant}
        sourceResponseNumber={isTree ? undefined : sourceResponseNumber}
        referenceCount={referenceCount}
        onBackgroundPress={onBackgroundPress}
        displayName={getResponseDisplayName(item)}
        alias={getResponseAlias(item)}
        identityIndex={responseIdentityIndex}
        fontSize={responseHeaderFontSize}
        lineHeight={responseHeaderLineHeight}
        search={{
          query: searchQuery,
          backgroundColor: searchHighlightColor,
          orMode: searchOrMode,
          regexMode: searchRegexMode,
        }}
        flick={flick}
        onIdentityPress={onIdentityPress}
        onJumpToResponse={onJumpToResponse}
      />
      {Platform.OS === "android" ? <View style={styles.body}>{body}</View> : body}
      {mediaLinks.length > 0 ? (
        <PopupResponseMedia
          mediaLinks={mediaLinks}
          settings={mediaSettings}
          warningCount={warningCounts.get(responseNumber) ?? 0}
          revealedWarningMediaUrls={revealedWarningMediaUrls}
          onRevealWarningMedia={onRevealWarningMedia}
          onBackgroundPress={onBackgroundPress}
          onBackgroundLongPress={beginFlick}
          onBackgroundLongPressMove={flick.move}
          onBackgroundLongPressEnd={flick.finish}
          onBackgroundLongPressCancel={flick.cancel}
          deferPreviews={deferMediaPreviews}
          mediaRowIndex={mediaRowIndex}
          mediaVisibility={mediaVisibility}
        />
      ) : null}
      <PopupResponseSeparator isDark={isDark} />
    </View>
  );
  return indent > 0 ? (
    <ResponseTreeIndent
      indent={indent}
      onLayout={handleLayout}
      onLongPressStart={beginFlick}
      onLongPressMove={flick.move}
      onLongPressEnd={flick.finish}
      onLongPressCancel={flick.cancel}
    >
      {row}
    </ResponseTreeIndent>
  ) : (
    row
  );
});

const styles = StyleSheet.create({
  // AndroidのTextは左端を切り捨てるため、親Viewでヘッダーと同じピクセルに揃える。
  body: { width: "100%" },
  row: {
    position: "relative",
    paddingHorizontal: POPUP_ROW_PADDING,
    paddingVertical: 10,
    borderLeftWidth: POPUP_ROW_BORDER,
    borderLeftColor: "#e5e7eb",
  },
  treeRow: { paddingVertical: 9, backgroundColor: "#fff" },
  rowDark: { borderLeftColor: "#3f4b5d", backgroundColor: DARK_THREAD_POPUP_SURFACE_COLOR },
  anchorTarget: { borderLeftColor: "#60a5fa", backgroundColor: "#eff6ff" },
  anchorTargetDark: { borderLeftColor: "#5b92d4", backgroundColor: "#1e354f" },
  source: { backgroundColor: POPUP_SOURCE_RESPONSE_COLORS.light },
  sourceDark: { backgroundColor: POPUP_SOURCE_RESPONSE_COLORS.dark },
  treeReply: { borderLeftColor: "#60a5fa" },
  treeReplyDark: { borderLeftColor: "#557fad" },
  replyToOwn: { borderLeftColor: "#84cc16" },
  replyToOwnDark: { borderLeftColor: "#879b52" },
  own: { borderLeftColor: "#dc2626" },
  ownDark: { borderLeftColor: "#b75b65" },
});
