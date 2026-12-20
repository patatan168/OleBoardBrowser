/** レス1件のヘッダー・本文・添付メディアを描画し、長押しや実測高を扱う。 */
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  PixelRatio,
  Platform,
  Text,
  type TextProps,
  View,
} from "react-native";
import { renderSearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { DonguriBadge } from "@/components/thread/DonguriBadge";
import { type MediaThumbnailGestureTouchHandlers, MediaThumbnailList } from "@/components/thread/MediaThumbnailList";
import { ResponseAliasMarker } from "@/components/thread/ResponseAliasMarker";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type { NgMatch } from "@/functions/ng/ngRules";
import { type InteractionSettings, resolveResponseHighlightLevel } from "@/functions/settings/interactionSettings";
import { disallowAndroidAncestorTouchInterception } from "@/functions/thread/androidTouchInterception";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";
import type { ResponseBodyLayout } from "@/functions/thread/responseBodyVisibility";
import type { ResponseIdentityKind, ResponseIdentityOccurrence } from "@/functions/thread/responseIdentity";
import type { BulletinBoardDestination } from "@/functions/thread/responseUrl";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { ResponseBodyContent } from "./ResponseBodyContent";
import { CellBottomSeparator } from "./ResponseCellSeparator";
import { ResponseHeaderFlickBackground } from "./ResponseFlickGestureSurface";
import { ResponseHeaderFlow } from "./ResponseHeaderFlow";
import { ResponseLongPressSurface } from "./ResponseLongPressSurface";
import { getResponseHeaderInsets, getResponseTreeIndent } from "./responseCellLayout";
import type { ResponseRenderTheme } from "./responseRenderTheme";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";
import type { CommitResponseLayout } from "./ThreadVirtualizedList.types";
import { useResponseContentReady } from "./useResponseContentReady";

type ResponseHeaderLayoutProps = {
  horizontalPadding: number;
  topPadding: number;
  onLongPressStart: (event: ResponseActionFlickPointerInput) => void;
  onLongPressMove: (event: ResponseActionFlickPointerInput) => void;
  onLongPressEnd: (event: ResponseActionFlickPointerInput) => void;
  onLongPressCancel: () => void;
  onLongPressResponderTerminationRequest: () => boolean;
  backgroundColor?: string;
  children: ReactNode;
  fixedTextHeight?: number;
};

/**
 * 長押し領域を文字の実測領域の外側まで広げ、計測前後の折り返し幅を揃える。
 * @param props 背景・ヘッダー内容と、確定済みの場合に固定する文字領域の高さ。
 */
function ResponseHeaderLayout({
  horizontalPadding,
  topPadding,
  onLongPressStart,
  onLongPressMove,
  onLongPressEnd,
  onLongPressCancel,
  onLongPressResponderTerminationRequest,
  backgroundColor,
  children,
  fixedTextHeight,
}: ResponseHeaderLayoutProps) {
  const { row, highlight } = getResponseHeaderInsets(horizontalPadding, topPadding);
  const content = (
    <>
      {backgroundColor !== undefined && (
        <View pointerEvents="none" style={[styles.responseHeaderHighlight, highlight, { backgroundColor }]} />
      )}
      <View
        pointerEvents="box-none"
        style={fixedTextHeight !== undefined ? { height: fixedTextHeight, overflow: "hidden" } : undefined}
      >
        {children}
      </View>
    </>
  );
  // Androidは高さ確定後の文字コンテナが余白に重なっても、子が処理しない入力を親で受ける。
  if (Platform.OS === "android") {
    return (
      <ResponseLongPressSurface
        style={row}
        onLongPress={(event) => {
          if (event) onLongPressStart(event);
        }}
        onLongPressMove={onLongPressMove}
        onLongPressEnd={onLongPressEnd}
        onLongPressCancel={onLongPressCancel}
        onLongPressResponderTerminationRequest={onLongPressResponderTerminationRequest}
      >
        {content}
      </ResponseLongPressSurface>
    );
  }
  return (
    <View style={row}>
      <ResponseHeaderFlickBackground
        onLongPressStart={onLongPressStart}
        onLongPressMove={onLongPressMove}
        onLongPressEnd={onLongPressEnd}
        onLongPressCancel={onLongPressCancel}
      />
      {content}
    </View>
  );
}

export type ResponseItemProps = {
  item: TreeResponse;
  renderTheme: ResponseRenderTheme;
  /** 親の一覧が同じ無地色を描いている場合、本文セルで背景を塗り重ねない。 */
  inheritListBackground?: boolean;
  onPress: (targets: readonly number[], sourceResponseNumber: number) => void;
  mediaSettings: MediaDisplaySettings;
  deferMediaPreviews: boolean;
  suspendMediaPreviews: boolean;
  /** 縦スクロールの先読み範囲から離れた場合、表示済みサムネイルも解放する。 */
  releaseMediaPreviews?: boolean;
  displayBody: string;
  longResponseCollapsed?: boolean;
  onExpandLongResponse?: () => void;
  responseBodyWidth: number;
  bodyTokenChunks: readonly (readonly ResponseBodyToken[])[];
  /** falseの間は長文本文を先頭ブロックのまま保持し、連続commitを開始しない。 */
  bodyRenderActive?: boolean;
  /** リストの高さモデルと同じキーで長文の追加描画を優先する。 */
  bodyRenderKey?: string;
  /** 可視領域を最初のcommitで埋める本文ブロック数。先読みセルは1。 */
  initialBodyRenderCount?: number;
  /** 高速通過中の未開始プレビューを待たせ、表示済みのものは保持する。 */
  deferStartingMediaPreviews?: boolean;
  prioritizeMediaPreviews?: boolean;
  estimatedBodyHeight: number;
  mediaLinks: readonly MediaLink[];
  warningCount: number;
  revealedWarningMediaUrls: ReadonlySet<string>;
  referenceCount: number;
  tapTargets: readonly number[] | number | null;
  nameOccurrence?: ResponseIdentityOccurrence;
  displayAlias?: string | null;
  displayName: string;
  idOccurrence?: ResponseIdentityOccurrence;
  secondaryIdOccurrence?: ResponseIdentityOccurrence;
  wacchoiOccurrence?: ResponseIdentityOccurrence;
  interactionSettings: InteractionSettings;
  isOwnPost: boolean;
  isReplyToOwnPost: boolean;
  onIdentityPress: (kind: ResponseIdentityKind, key: string, value: string, sourceResponseNumber?: number) => void;
  onUrlPress: (url: string, boardDestination: BulletinBoardDestination | null) => void;
  onUrlLongPress: (url: string, responseNumber: number) => void;
  onRevealWarningMedia: (url: string) => void;
  mediaGestureTouchHandlers?: MediaThumbnailGestureTouchHandlers;
  onLongPress: (item: TreeResponse, event?: ResponseActionFlickPointerInput) => void;
  onLongPressMove: (item: TreeResponse, event: ResponseActionFlickPointerInput) => void;
  onLongPressEnd: (item: TreeResponse, event: ResponseActionFlickPointerInput) => void;
  onLongPressCancel: () => void;
  searchQuery: string;
  searchOrMode: boolean;
  searchRegexMode: boolean;
  asciiArtEnabled?: boolean;
  ngMatch?: NgMatch;
  onRevealNg: (responseNumber: number) => void;
  /** 初回表示で本文の段階描画が完了したことを一覧へ通知する。 */
  onContentReady: () => void;
  onBodyLayout: (
    responseNumber: number,
    layout: ResponseBodyLayout | null,
    previousLayout?: ResponseBodyLayout,
    applyLayout?: CommitResponseLayout,
  ) => void;
};

/**
 * 親画面の状態変更で表示済みレスを作り直さないよう、レス1件をメモ化して表示する。
 *
 * @param props 表示用の本文・テーマ、レス操作、実測高と描画完了の通知先。
 * @returns レス本文、NGで閉じている場合はタップで開くプレースホルダー。
 */
export const ResponseItem = memo(function ResponseItem({
  item,
  renderTheme,
  inheritListBackground = false,
  onPress,
  mediaSettings,
  deferMediaPreviews,
  suspendMediaPreviews,
  releaseMediaPreviews = false,
  displayBody,
  longResponseCollapsed,
  onExpandLongResponse,
  bodyTokenChunks,
  bodyRenderActive = true,
  bodyRenderKey,
  initialBodyRenderCount,
  deferStartingMediaPreviews,
  prioritizeMediaPreviews,
  estimatedBodyHeight,
  mediaLinks,
  warningCount,
  revealedWarningMediaUrls,
  referenceCount,
  tapTargets,
  nameOccurrence,
  displayAlias,
  displayName,
  idOccurrence,
  secondaryIdOccurrence,
  wacchoiOccurrence,
  interactionSettings,
  isOwnPost,
  isReplyToOwnPost,
  onIdentityPress,
  onUrlPress,
  onUrlLongPress,
  onRevealWarningMedia,
  mediaGestureTouchHandlers,
  onLongPress,
  onLongPressMove,
  onLongPressEnd,
  onLongPressCancel,
  searchQuery,
  searchOrMode,
  searchRegexMode,
  asciiArtEnabled,
  responseBodyWidth,
  ngMatch,
  onRevealNg,
  onContentReady,
  onBodyLayout,
}: ResponseItemProps) {
  // 再マウントや本文・幅の変更を、更新によるヘッダーだけの移動と混同しない。
  const previousBodyLayoutRef = useRef<{
    body: string;
    responseNumber: number;
    width: number;
    layout: ResponseBodyLayout;
  } | null>(null);
  if (ngMatch) previousBodyLayoutRef.current = null;
  // 更新中は直前の実測高を保持し、新しい実測高と本文位置の補正を同時に反映する。
  const headerTextLayoutRef = useRef<{ key: string; height: number } | null>(null);
  const pendingHeaderTextLayoutRef = useRef<{ key: string; height: number } | null>(null);
  const [, setHeaderLayoutRevision] = useState(0);
  const headerLayoutKey = `${item.index}:${responseBodyWidth}:${interactionSettings.responseHeaderFontSize}:${interactionSettings.responseHeaderLineHeight}`;
  const headerMeasurementKey = `${headerLayoutKey}:${item.hash}:${referenceCount}:${Boolean(ngMatch)}`;
  const committedHeaderMeasurementKeyRef = useRef(headerMeasurementKey);
  useLayoutEffect(() => {
    committedHeaderMeasurementKeyRef.current = headerMeasurementKey;
    return () => {
      pendingHeaderTextLayoutRef.current = null;
    };
  }, [headerMeasurementKey]);
  if (ngMatch) {
    headerTextLayoutRef.current = null;
    pendingHeaderTextLayoutRef.current = null;
  }
  const { onBodyReady: handleBodyContentReady, onHeaderReady: handleHeaderContentReady } = useResponseContentReady(
    headerLayoutKey,
    headerTextLayoutRef.current?.key === headerLayoutKey ? headerTextLayoutRef.current.height : undefined,
    bodyTokenChunks,
    !!ngMatch,
    onContentReady,
  );
  const treeIndent = getResponseTreeIndent(item);
  const highlightLevel = resolveResponseHighlightLevel(interactionSettings.responseHighlightLevels, referenceCount);
  const highlightBackgroundColor = highlightLevel
    ? renderTheme.responseHighlightBackgroundColors[highlightLevel.color]
    : undefined;
  /** 被参照レス自身を開くときだけ、操作APIへ渡す単一要素の配列を作る。 */
  const pressTapTargets = useCallback(() => {
    if (tapTargets !== null) onPress(typeof tapTargets === "number" ? [tapTargets] : tapTargets, item.index);
  }, [item.index, onPress, tapTargets]);
  const openTapTargets = tapTargets === null ? undefined : pressTapTargets;
  const longPressFlickActiveRef = useRef(false);
  const nativeLongPressFlickActiveRef = useRef(false);
  /**
   * 長押しの入力経路を記録し、Androidの親スクロールが操作を横取りしないようにする。
   * @param event レスポンダーかネイティブジェスチャーから届いた長押しの入力。
   */
  const beginLongPressFlick = useCallback(
    (event: ResponseActionFlickPointerInput) => {
      if ("nativeEvent" in event) {
        disallowAndroidAncestorTouchInterception(event.currentTarget);
      }
      longPressFlickActiveRef.current = Platform.OS !== "web";
      nativeLongPressFlickActiveRef.current = Platform.OS !== "web" && !("nativeEvent" in event);
      onLongPress(item, event);
    },
    [item, onLongPress],
  );
  /** 長押しが続いている場合に、指の移動をレス操作へ渡す。 */
  const moveLongPressFlick = useCallback(
    (event: ResponseActionFlickPointerInput) => {
      if (!longPressFlickActiveRef.current) return;
      onLongPressMove(item, event);
    },
    [item, onLongPressMove],
  );
  /** 指を離した位置でフリック操作を確定し、入力経路の記録を解放する。 */
  const finishLongPressFlick = useCallback(
    (event: ResponseActionFlickPointerInput) => {
      if (!longPressFlickActiveRef.current) return;
      longPressFlickActiveRef.current = false;
      nativeLongPressFlickActiveRef.current = false;
      onLongPressEnd(item, event);
    },
    [item, onLongPressEnd],
  );
  /** ジェスチャーが中断されたら、操作の確定前にフリックと入力経路の記録を破棄する。 */
  const cancelLongPressFlick = useCallback(() => {
    if (!longPressFlickActiveRef.current) return;
    longPressFlickActiveRef.current = false;
    nativeLongPressFlickActiveRef.current = false;
    onLongPressCancel();
  }, [onLongPressCancel]);
  const moveResponderLongPressFlick = (event: GestureResponderEvent) => {
    if (!nativeLongPressFlickActiveRef.current) moveLongPressFlick(event);
  };
  const finishResponderLongPressFlick = (event: GestureResponderEvent) => {
    if (!nativeLongPressFlickActiveRef.current) finishLongPressFlick(event);
  };
  const cancelResponderLongPressFlick = () => {
    if (!nativeLongPressFlickActiveRef.current) cancelLongPressFlick();
  };
  const allowLongPressResponderTermination = useCallback(
    () => nativeLongPressFlickActiveRef.current || !longPressFlickActiveRef.current,
    [],
  );
  // React Native 0.86のText実装は対応しているが、公開TextPropsから漏れているResponder属性を橋渡しする。
  const longPressResponderProps = {
    onResponderTerminationRequest: allowLongPressResponderTermination,
  } as unknown as TextProps;
  useEffect(() => {
    traceThreadLayout("response-mount", {
      bodyChunkCount: bodyTokenChunks.length,
      identity: item.hash,
      mediaCount: mediaLinks.length,
      responseNumber: item.index,
    });
    return () => {
      traceThreadLayout("response-unmount", { identity: item.hash, responseNumber: item.index });
    };
  }, [bodyTokenChunks.length, item.hash, item.index, mediaLinks.length]);
  /**
   * 本文の実測位置を通知し、同じレス・本文・幅の場合に前回値も補正用に渡す。
   * @param event セル内の本文の座標と高さを含む計測イベント。
   */
  const handleBodyLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { height, y } = event.nativeEvent.layout;
      const previous = previousBodyLayoutRef.current;
      const layout = { height, y };
      previousBodyLayoutRef.current = {
        body: displayBody,
        responseNumber: item.index,
        width: responseBodyWidth,
        layout,
      };
      onBodyLayout(
        item.index,
        layout,
        previous?.body === displayBody && previous.responseNumber === item.index && previous.width === responseBodyWidth
          ? previous.layout
          : undefined,
      );
    },
    [displayBody, item.index, onBodyLayout, responseBodyWidth],
  );
  const shellStyle = [
    styles.responseShell,
    renderTheme.isDark && styles.responseShellDark,
    renderTheme.responseSurfaceStyle,
    treeIndent > 0 && styles.treeResponseShell,
    renderTheme.isDark && treeIndent > 0 && styles.treeResponseShellDark,
    isReplyToOwnPost && styles.replyToOwnResponseShell,
    renderTheme.isDark && isReplyToOwnPost && styles.replyToOwnResponseShellDark,
    isOwnPost && styles.ownResponseShell,
    renderTheme.isDark && isOwnPost && styles.ownResponseShellDark,
    treeIndent > 0 && { marginLeft: treeIndent },
  ];
  if (ngMatch) {
    return (
      <ResponseLongPressSurface
        accessibilityLabel={`レス ${item.index} はNGです。タップで表示`}
        onLongPress={(event) => {
          if (event) beginLongPressFlick(event);
          else onLongPress(item);
        }}
        onLongPressMove={moveLongPressFlick}
        onLongPressEnd={finishLongPressFlick}
        onLongPressCancel={cancelLongPressFlick}
        onLongPressResponderTerminationRequest={allowLongPressResponderTermination}
        onPress={() => onRevealNg(item.index)}
        pressedStyle={styles.responsePressed}
        style={shellStyle}
      >
        <View
          onLayout={(event) => {
            const { height, y } = event.nativeEvent.layout;
            onBodyLayout(item.index, { height, y });
          }}
          style={[
            styles.ngPlaceholder,
            renderTheme.isDark && styles.ngPlaceholderDark,
            renderTheme.responseContentStyle,
          ]}
        >
          <Text
            style={[
              styles.ngPlaceholderNumber,
              renderTheme.isDark && styles.secondaryTextDark,
              renderTheme.secondaryTextStyle,
            ]}
          >
            {item.index}
          </Text>
          <Text
            style={[
              styles.ngPlaceholderText,
              renderTheme.isDark && styles.secondaryTextDark,
              renderTheme.secondaryTextStyle,
            ]}
          >
            NGレス（タップで表示）
          </Text>
        </View>
        <CellBottomSeparator isDark={renderTheme.isDark} spanResponseShell />
      </ResponseLongPressSurface>
    );
  }
  const content = (
    <>
      <ResponseHeaderLayout
        horizontalPadding={interactionSettings.responseHorizontalPadding}
        topPadding={interactionSettings.responseSeparatorBottomPadding}
        onLongPressStart={beginLongPressFlick}
        onLongPressMove={moveLongPressFlick}
        onLongPressEnd={finishLongPressFlick}
        onLongPressCancel={cancelLongPressFlick}
        onLongPressResponderTerminationRequest={allowLongPressResponderTermination}
        backgroundColor={highlightBackgroundColor}
        fixedTextHeight={
          headerTextLayoutRef.current?.key === headerLayoutKey ? headerTextLayoutRef.current.height : undefined
        }
      >
        <ResponseHeaderFlow
          keepNumberWithNext
          onLongPress={(event) => {
            event.stopPropagation();
            beginLongPressFlick(event);
          }}
          onHeightChange={(rawHeight) => {
            // 長いスレッドの大きな座標で生じる小数誤差を、実際の表示ピクセル単位へ揃える。
            const height = Platform.OS === "android" ? PixelRatio.roundToNearestPixel(rawHeight) : rawHeight;
            if (!Number.isFinite(height) || height <= 0) return;
            if (committedHeaderMeasurementKeyRef.current !== headerMeasurementKey) return;
            const pendingHeader = pendingHeaderTextLayoutRef.current;
            const previousHeader = headerTextLayoutRef.current;
            if (!previousHeader || previousHeader.key !== headerLayoutKey) {
              headerTextLayoutRef.current = { key: headerLayoutKey, height };
              // 初回は自然高が既にnativeへ反映済み。固定高への切替だけの再描画を全セルへ追加しない。
              handleHeaderContentReady();
              return;
            }
            if ((pendingHeader?.key === headerLayoutKey ? pendingHeader.height : previousHeader.height) === height)
              return;
            const previousBody = previousBodyLayoutRef.current;
            const sameBody =
              previousBody?.body === displayBody &&
              previousBody.responseNumber === item.index &&
              previousBody.width === responseBodyWidth;
            const nextBodyLayout = sameBody
              ? { ...previousBody.layout, y: previousBody.layout.y + height - previousHeader.height }
              : undefined;
            const pendingLayout = { key: headerLayoutKey, height };
            pendingHeaderTextLayoutRef.current = pendingLayout;
            /** 仮想リストの補正と同時に、同じヘッダーの高さ・本文位置を反映する。 */
            const applyLayout: CommitResponseLayout = () => {
              if (
                committedHeaderMeasurementKeyRef.current !== headerMeasurementKey ||
                pendingHeaderTextLayoutRef.current !== pendingLayout
              )
                return false;
              headerTextLayoutRef.current = pendingLayout;
              pendingHeaderTextLayoutRef.current = null;
              const currentBody = previousBodyLayoutRef.current;
              if (currentBody && nextBodyLayout && currentBody.layout.y === previousBody?.layout.y)
                previousBodyLayoutRef.current = {
                  ...currentBody,
                  layout: { ...currentBody.layout, y: nextBodyLayout.y },
                };
              setHeaderLayoutRevision((revision) => revision + 1);
              return true;
            };
            if (sameBody && nextBodyLayout) onBodyLayout(item.index, nextBodyLayout, previousBody.layout, applyLayout);
            else applyLayout();
          }}
          {...longPressResponderProps}
          onPress={
            openTapTargets
              ? (event) => {
                  event.stopPropagation();
                  openTapTargets();
                }
              : undefined
          }
          style={
            headerTextLayoutRef.current?.key === headerLayoutKey
              ? { position: "absolute", top: 0, left: 0, right: 0 }
              : undefined
          }
          textStyle={[
            styles.responseHeaderText,
            {
              fontSize: interactionSettings.responseHeaderFontSize,
              lineHeight: interactionSettings.responseHeaderLineHeight,
            },
            renderTheme.isDark && styles.secondaryTextDark,
            renderTheme.secondaryTextStyle,
          ]}
        >
          <ConfiguredLongPressText
            nestedLongPress={false}
            accessibilityLabel={`${isOwnPost ? "自分のレス" : "レス"} ${item.index}${
              referenceCount > 0 ? `、安価${referenceCount}件` : ""
            }`}
            onLongPress={(event) => {
              event.stopPropagation();
              beginLongPressFlick(event);
            }}
            {...longPressResponderProps}
            onPress={
              !openTapTargets
                ? undefined
                : (event) => {
                    event.stopPropagation();
                    openTapTargets();
                  }
            }
            style={[
              styles.responseNumber,
              { fontSize: interactionSettings.responseHeaderFontSize },
              renderTheme.isDark && styles.responseNumberDark,
              renderTheme.primaryTextStyle,
            ]}
          >
            {item.index}
            {referenceCount > 0 ? `(${referenceCount})` : ""}
          </ConfiguredLongPressText>
          {item.treeParent !== null && item.treeParent !== undefined ? (
            <Text
              accessibilityLabel={`返信先 レス ${item.treeParent}`}
              style={[
                styles.replyTo,
                { fontSize: interactionSettings.responseHeaderFontSize },
                renderTheme.isDark && styles.linkDark,
                renderTheme.linkTextStyle,
              ]}
            >
              ↳ {item.treeParent}
            </Text>
          ) : null}
          {displayName || displayAlias ? (
            <ConfiguredLongPressText
              nestedLongPress={false}
              accessibilityRole={Platform.OS !== "web" && (nameOccurrence?.total ?? 0) > 1 ? "button" : undefined}
              onLongPress={(event) => {
                event.stopPropagation();
                beginLongPressFlick(event);
              }}
              {...longPressResponderProps}
              onPress={
                (nameOccurrence?.total ?? 0) > 1
                  ? (event) => {
                      event.stopPropagation();
                      onIdentityPress("name", nameOccurrence?.key ?? "", item.name || "名無しさん", item.index);
                    }
                  : undefined
              }
              style={[
                styles.responseName,
                { fontSize: interactionSettings.responseHeaderFontSize + 2 },
                renderTheme.isDark && styles.primaryTextDark,
                renderTheme.primaryTextStyle,
              ]}
            >
              {displayAlias ? <ResponseAliasMarker name={displayAlias} /> : null}
              {renderSearchHighlightedText({
                text: displayName,
                query: searchQuery,
                backgroundColor: renderTheme.searchHighlightColor,
                orMode: searchOrMode,
                regexMode: searchRegexMode,
              })}
            </ConfiguredLongPressText>
          ) : null}
          {item.donguri ? (
            <DonguriBadge
              value={item.donguri}
              isDark={renderTheme.isDark}
              fontSize={Math.max(8, interactionSettings.responseHeaderFontSize - 1)}
              query={searchQuery}
              backgroundColor={renderTheme.searchHighlightColor}
              orMode={searchOrMode}
              regexMode={searchRegexMode}
            />
          ) : null}
          {item.wacchoi ? (
            <ConfiguredLongPressText
              nestedLongPress={false}
              accessibilityRole={Platform.OS !== "web" && (wacchoiOccurrence?.total ?? 0) > 1 ? "button" : undefined}
              onLongPress={(event) => {
                event.stopPropagation();
                beginLongPressFlick(event);
              }}
              {...longPressResponderProps}
              onPress={
                (wacchoiOccurrence?.total ?? 0) > 1
                  ? (event) => {
                      event.stopPropagation();
                      onIdentityPress("wacchoi", wacchoiOccurrence?.key ?? "", item.wacchoi, item.index);
                    }
                  : undefined
              }
              style={[
                styles.wacchoi,
                { fontSize: interactionSettings.responseHeaderFontSize },
                renderTheme.isDark && styles.secondaryTextDark,
                renderTheme.secondaryTextStyle,
                (wacchoiOccurrence?.total ?? 0) > 1 && styles.repeatedIdentity,
                renderTheme.isDark && (wacchoiOccurrence?.total ?? 0) > 1 && styles.repeatedIdentityDark,
                (wacchoiOccurrence?.total ?? 0) > 1 && renderTheme.linkTextStyle,
              ]}
            >
              (
              {renderSearchHighlightedText({
                text: item.wacchoi,
                query: searchQuery,
                backgroundColor: renderTheme.searchHighlightColor,
                orMode: searchOrMode,
                regexMode: searchRegexMode,
              })}
              ) {wacchoiOccurrence?.ordinal ?? 1}/{wacchoiOccurrence?.total ?? 1}
            </ConfiguredLongPressText>
          ) : null}
          {item.secondaryId ? (
            <ConfiguredLongPressText
              nestedLongPress={false}
              accessibilityRole={
                Platform.OS !== "web" && (secondaryIdOccurrence?.total ?? 0) > 1 ? "button" : undefined
              }
              onLongPress={(event) => {
                event.stopPropagation();
                beginLongPressFlick(event);
              }}
              {...longPressResponderProps}
              onPress={
                (secondaryIdOccurrence?.total ?? 0) > 1
                  ? (event) => {
                      event.stopPropagation();
                      onIdentityPress("secondaryId", secondaryIdOccurrence?.key ?? "", item.secondaryId, item.index);
                    }
                  : undefined
              }
              style={[
                styles.responseMeta,
                { fontSize: Math.max(8, interactionSettings.responseHeaderFontSize - 1) },
                renderTheme.isDark && styles.secondaryTextDark,
                renderTheme.secondaryTextStyle,
                (secondaryIdOccurrence?.total ?? 0) > 1 && styles.repeatedIdentity,
                renderTheme.isDark && (secondaryIdOccurrence?.total ?? 0) > 1 && styles.repeatedIdentityDark,
                (secondaryIdOccurrence?.total ?? 0) > 1 && renderTheme.linkTextStyle,
              ]}
            >
              ID:
              {renderSearchHighlightedText({
                text: item.secondaryId,
                query: searchQuery,
                backgroundColor: renderTheme.searchHighlightColor,
                orMode: searchOrMode,
                regexMode: searchRegexMode,
              })}
              {secondaryIdOccurrence ? ` ${secondaryIdOccurrence.ordinal}/${secondaryIdOccurrence.total}` : ""}
            </ConfiguredLongPressText>
          ) : null}
          <Text
            style={[
              styles.responseMeta,
              { fontSize: Math.max(8, interactionSettings.responseHeaderFontSize - 1) },
              renderTheme.isDark && styles.secondaryTextDark,
              renderTheme.secondaryTextStyle,
            ]}
          >
            {item.date}
          </Text>
          {item.id ? (
            <ConfiguredLongPressText
              nestedLongPress={false}
              accessibilityRole={Platform.OS !== "web" && (idOccurrence?.total ?? 0) > 1 ? "button" : undefined}
              onLongPress={(event) => {
                event.stopPropagation();
                beginLongPressFlick(event);
              }}
              {...longPressResponderProps}
              onPress={
                (idOccurrence?.total ?? 0) > 1
                  ? (event) => {
                      event.stopPropagation();
                      onIdentityPress("id", idOccurrence?.key ?? "", item.id, item.index);
                    }
                  : undefined
              }
              style={[
                styles.responseMeta,
                { fontSize: Math.max(8, interactionSettings.responseHeaderFontSize - 1) },
                renderTheme.isDark && styles.secondaryTextDark,
                renderTheme.secondaryTextStyle,
                (idOccurrence?.total ?? 0) > 1 && styles.repeatedIdentity,
                renderTheme.isDark && (idOccurrence?.total ?? 0) > 1 && styles.repeatedIdentityDark,
                (idOccurrence?.total ?? 0) > 1 && renderTheme.linkTextStyle,
              ]}
            >
              ID:
              {renderSearchHighlightedText({
                text: item.id,
                query: searchQuery,
                backgroundColor: renderTheme.searchHighlightColor,
                orMode: searchOrMode,
                regexMode: searchRegexMode,
              })}
              {idOccurrence ? ` ${idOccurrence.ordinal}/${idOccurrence.total}` : ""}
            </ConfiguredLongPressText>
          ) : null}
        </ResponseHeaderFlow>
      </ResponseHeaderLayout>
      <ResponseBodyContent
        item={item}
        renderTheme={renderTheme}
        displayBody={displayBody}
        longResponseCollapsed={longResponseCollapsed}
        onExpandLongResponse={onExpandLongResponse}
        bodyTokenChunks={bodyTokenChunks}
        bodyRenderActive={bodyRenderActive}
        bodyRenderKey={bodyRenderKey}
        initialBodyRenderCount={initialBodyRenderCount}
        responseBodyWidth={responseBodyWidth}
        estimatedBodyHeight={estimatedBodyHeight}
        asciiArtEnabled={asciiArtEnabled}
        interactionSettings={interactionSettings}
        mediaSettings={mediaSettings}
        mediaLinks={mediaLinks}
        onPress={onPress}
        onUrlPress={onUrlPress}
        onUrlLongPress={onUrlLongPress}
        onIdentityPress={onIdentityPress}
        searchQuery={searchQuery}
        searchOrMode={searchOrMode}
        searchRegexMode={searchRegexMode}
        beginLongPressFlick={beginLongPressFlick}
        allowLongPressResponderTermination={allowLongPressResponderTermination}
        openTapTargets={openTapTargets}
        onLayout={handleBodyLayout}
        onContentReady={handleBodyContentReady}
        media={
          mediaLinks.length > 0 ? (
            <MediaThumbnailList
              mediaLinks={mediaLinks}
              settings={mediaSettings}
              warningCount={warningCount}
              revealedWarningMediaUrls={revealedWarningMediaUrls}
              onRevealWarningMedia={onRevealWarningMedia}
              onBackgroundPress={openTapTargets}
              onBackgroundLongPress={beginLongPressFlick}
              onBackgroundLongPressMove={moveLongPressFlick}
              onBackgroundLongPressEnd={finishLongPressFlick}
              onBackgroundLongPressCancel={cancelLongPressFlick}
              gestureTouchHandlers={mediaGestureTouchHandlers}
              deferPreviews={deferMediaPreviews}
              preserveReadyPreviewsWhenSuspended
              suspendPreviews={suspendMediaPreviews}
              releasePreviews={releaseMediaPreviews}
              deferStartingPreviews={deferStartingMediaPreviews}
              prioritizePreviews={prioritizeMediaPreviews}
            />
          ) : null
        }
      />
    </>
  );

  return (
    <View
      nativeID={inheritListBackground ? "ole-response-shared-surface" : undefined}
      onMoveShouldSetResponderCapture={() => longPressFlickActiveRef.current && !nativeLongPressFlickActiveRef.current}
      onResponderMove={moveResponderLongPressFlick}
      onResponderRelease={finishResponderLongPressFlick}
      onResponderTerminate={cancelResponderLongPressFlick}
      onResponderTerminationRequest={allowLongPressResponderTermination}
      onTouchCancel={cancelResponderLongPressFlick}
      onTouchEnd={finishResponderLongPressFlick}
      onTouchMove={moveResponderLongPressFlick}
      style={[
        styles.response,
        shellStyle,
        inheritListBackground && styles.responseWithoutBackground,
        {
          paddingHorizontal: interactionSettings.responseHorizontalPadding,
          // 線の下側は次のレスの上余白、上側はこのレスの下余白。
          paddingTop: interactionSettings.responseSeparatorBottomPadding,
          paddingBottom: interactionSettings.responseSeparatorTopPadding,
        },
      ]}
    >
      {content}
      <CellBottomSeparator isDark={renderTheme.isDark} spanResponseShell />
    </View>
  );
});
