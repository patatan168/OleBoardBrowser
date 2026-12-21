/** 長文の段階描画を本文内に閉じ、追加済みブロックとヘッダーを再生成せずに表示する。 */
import {
  type ComponentProps,
  memo,
  type ReactElement,
  type ReactNode,
  use,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type LayoutChangeEvent, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { renderSearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { getThumbnailWidth } from "@/functions/media/mediaSettings";
import { getAsciiArtLayout } from "@/functions/thread/asciiArtLayout";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import { getResponseBodyLayoutWidth } from "@/functions/thread/responseBodyLayoutWidth";
import { getPlainResponseBodyText } from "@/functions/thread/responseBodyPlainText";
import {
  advanceResponseBodyRenderCount,
  getDeferredMediaMountHeight,
} from "@/functions/thread/responseBodyRenderProgress";
import { getResponseIdKey } from "@/functions/thread/responseIdentity";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { AsciiArtText } from "./AsciiArtText";
import { BoardWordMarkerContext } from "./BoardWordMarkerContext";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { supportsNativeResponseMountedCellCoverage } from "./NativeThreadScrollPlaceholder";
import { ResponseBody } from "./RenderBody";
import { ResponseBodyFrameContext } from "./ResponseBodyFrameContext";
import type { ResponseItemProps } from "./ResponseItem";
import { createResponseBodyStyle } from "./responseBodyStyle";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";

type Props = Pick<
  ResponseItemProps,
  | "item"
  | "quoted"
  | "renderTheme"
  | "displayBody"
  | "longResponseCollapsed"
  | "onExpandLongResponse"
  | "bodyTokenChunks"
  | "bodyRenderActive"
  | "bodyRenderKey"
  | "initialBodyRenderCount"
  | "responseBodyWidth"
  | "estimatedBodyHeight"
  | "asciiArtEnabled"
  | "interactionSettings"
  | "mediaSettings"
  | "mediaLinks"
  | "onPress"
  | "onUrlPress"
  | "onUrlLongPress"
  | "onIdentityPress"
  | "searchQuery"
  | "searchOrMode"
  | "searchRegexMode"
> & {
  beginLongPressFlick: (event: ResponseActionFlickPointerInput) => void;
  allowLongPressResponderTermination: () => boolean;
  openTapTargets?: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
  onContentReady: () => void;
  media: ReactNode;
};

/** Androidの長文を先読み中に1ブロックずつ生成し、巨大Textの一括マウントを避ける。 */
export function useProgressiveBodyRender(
  identity: string,
  chunkCount: number,
  responseNumber: number,
  active = true,
  renderKey = String(responseNumber),
  minimumInitialCount = 1,
) {
  const scheduler = useContext(ResponseBodyFrameContext);
  const initialCount = Platform.OS === "android" ? Math.min(chunkCount, Math.max(1, minimumInitialCount)) : chunkCount;
  const progressive = Platform.OS === "android" && chunkCount > initialCount;
  const [progress, setProgress] = useState(() => ({
    chunkCount,
    identity,
    mediaReady: !progressive,
    renderedCount: initialCount,
  }));
  const progressRef = useRef(progress);
  const renderedCount = Math.max(
    initialCount,
    progress.identity === identity && progress.chunkCount === chunkCount ? progress.renderedCount : initialCount,
    progressRef.current.identity === identity && progressRef.current.chunkCount === chunkCount
      ? progressRef.current.renderedCount
      : initialCount,
  );
  const mediaReady =
    !progressive || (progress.identity === identity && progress.chunkCount === chunkCount && progress.mediaReady);
  progressRef.current = { chunkCount, identity, mediaReady, renderedCount };

  useEffect(() => {
    traceThreadLayout("body-progress-start", { chunkCount, identity, responseNumber });
    if (!progressive) {
      setProgress((current) => {
        if (
          current.identity === identity &&
          current.chunkCount === chunkCount &&
          current.mediaReady &&
          current.renderedCount === chunkCount
        ) {
          return current;
        }
        return { chunkCount, identity, mediaReady: true, renderedCount: chunkCount };
      });
      return;
    }
    if (!active) return;
    let cancelPending: (() => void) | null = null;
    /** 一覧内では共通予算へ登録し、一覧外では従来の単独フレームを使う。 */
    const schedule = (run: () => void) => {
      if (scheduler) cancelPending = scheduler.enqueue(renderKey, run);
      else {
        const frame = requestAnimationFrame(run);
        cancelPending = () => cancelAnimationFrame(frame);
      }
    };
    const currentProgress = progressRef.current;
    if (
      currentProgress.identity === identity &&
      currentProgress.chunkCount === chunkCount &&
      currentProgress.mediaReady &&
      currentProgress.renderedCount >= chunkCount
    )
      return;
    let nextCount =
      currentProgress.identity === identity && currentProgress.chunkCount === chunkCount
        ? currentProgress.renderedCount
        : initialCount;
    const appendChunk = () => {
      nextCount = advanceResponseBodyRenderCount(nextCount, chunkCount);
      traceThreadLayout("body-progress-chunk", { chunkCount, identity, renderedCount: nextCount, responseNumber });
      setProgress({ chunkCount, identity, mediaReady: false, renderedCount: nextCount });
      if (nextCount < chunkCount) {
        schedule(appendChunk);
        return;
      }
      schedule(() => {
        traceThreadLayout("body-progress-complete", { chunkCount, identity, responseNumber });
        setProgress({ chunkCount, identity, mediaReady: true, renderedCount: chunkCount });
      });
    };
    schedule(appendChunk);
    return () => {
      cancelPending?.();
      traceThreadLayout("body-progress-cleanup", { chunkCount, identity, renderedCount: nextCount, responseNumber });
    };
  }, [active, chunkCount, identity, initialCount, progressive, responseNumber, renderKey, scheduler]);

  return { mediaReady, renderedCount: Math.min(chunkCount, renderedCount) };
}

/** 親のレイアウト補正を維持し、本文完了後にだけメディアをマウントする。 */
export const ResponseBodyContent = memo(function ResponseBodyContent({
  item,
  quoted,
  renderTheme,
  displayBody,
  longResponseCollapsed,
  onExpandLongResponse,
  bodyTokenChunks,
  bodyRenderActive,
  bodyRenderKey,
  initialBodyRenderCount = 1,
  responseBodyWidth,
  estimatedBodyHeight,
  asciiArtEnabled,
  interactionSettings,
  mediaSettings,
  mediaLinks,
  onPress,
  onUrlPress,
  onUrlLongPress,
  onIdentityPress,
  searchQuery,
  searchOrMode,
  searchRegexMode,
  beginLongPressFlick,
  allowLongPressResponderTermination,
  openTapTargets,
  onLayout,
  onContentReady,
  media,
}: Props) {
  const markers = use(BoardWordMarkerContext);
  const androidPixelRatio = Platform.OS === "android" ? PixelRatio.get() : 0;
  const { mediaReady: bodyMediaReady, renderedCount: renderedBodyChunkCount } = useProgressiveBodyRender(
    item.hash,
    bodyTokenChunks.length,
    item.index,
    bodyRenderActive,
    bodyRenderKey,
    initialBodyRenderCount,
  );
  const bodyChunksPending = renderedBodyChunkCount < bodyTokenChunks.length;
  useEffect(() => {
    if (bodyMediaReady) onContentReady();
  }, [bodyMediaReady, onContentReady]);
  const deferredMediaMountHeight = getDeferredMediaMountHeight(
    getThumbnailWidth(mediaSettings.thumbnailSize),
    mediaLinks.some((media) => media.type === "image"),
  );
  const preparedAsciiArtLayout = useMemo(
    () =>
      asciiArtEnabled && responseBodyWidth > 0
        ? getAsciiArtLayout(displayBody, responseBodyWidth, interactionSettings.responseBodyFontSize, androidPixelRatio)
        : null,
    [asciiArtEnabled, displayBody, responseBodyWidth, interactionSettings.responseBodyFontSize, androidPixelRatio],
  );
  const getBodyChunks = useMemo(() => {
    const chunks: ReactElement[] = [];
    const layoutWidth = androidPixelRatio > 0 ? getResponseBodyLayoutWidth(responseBodyWidth, androidPixelRatio) : 0;
    const widthStyle = layoutWidth > 0 ? { width: layoutWidth } : undefined;
    const bodyStyle = createResponseBodyStyle(
      {
        responseBodyFontSize: interactionSettings.responseBodyFontSize,
        responseBodyLineHeight: interactionSettings.responseBodyLineHeight,
        responseBodyTopMargin: interactionSettings.responseBodyTopMargin,
      },
      renderTheme.isDark,
      renderTheme.primaryTextStyle,
    );
    /** 通常文は文字列、非AAは直接Textへ渡し、初回マウントの部品とフックを減らす。 */
    const createChunk = (chunkTokens: (typeof bodyTokenChunks)[number], chunkIndex: number) => {
      const plainText = getPlainResponseBodyText(chunkTokens, searchQuery);
      const children =
        plainText !== null ? (
          renderSearchHighlightedText({
            text: plainText,
            query: searchQuery,
            backgroundColor: renderTheme.searchHighlightColor,
            markers,
          })
        ) : (
          <ResponseBody
            tokens={chunkTokens}
            onPress={(targets) => onPress(targets, item.index)}
            onUrlPress={onUrlPress}
            onUrlLongPress={(targetUrl) => onUrlLongPress(targetUrl, item.index)}
            onIdentityPress={(kind, value) =>
              onIdentityPress(kind, kind === "id" ? getResponseIdKey(item.date, value) : value, value, item.index)
            }
            searchQuery={searchQuery}
            searchOrMode={searchOrMode}
            searchRegexMode={searchRegexMode}
            searchHighlightColor={renderTheme.searchHighlightColor}
          />
        );
      const textProps: ComponentProps<typeof ConfiguredLongPressText> = {
        onLayout: bodyTokenChunks.length === 1 ? onLayout : undefined,
        onLongPress: (event) => {
          event.stopPropagation();
          beginLongPressFlick(event);
        },
        // TextPropsに未公開の属性はAsciiArtTextと同じ方法で別途渡す。
        onPress: !openTapTargets
          ? undefined
          : (event) => {
              event.stopPropagation();
              openTapTargets();
            },
        // URLを含む通常文はAndroidで行単位に折り返し、段落全体の改行候補探索を省く。
        textBreakStrategy:
          Platform.OS === "android" && !asciiArtEnabled && chunkTokens.some((token) => token.type === "url")
            ? "simple"
            : undefined,
        selectable: Platform.OS !== "android",
        style: [
          bodyStyle,
          quoted && styles.quotedResponseText,
          chunkIndex > 0 && styles.responseBodyContinuation,
          bodyTokenChunks.length > 1 && styles.responseBodyChunk,
          widthStyle,
        ],
        children,
      };
      return asciiArtEnabled === false ? (
        <ConfiguredLongPressText
          key={`body-chunk-${chunkIndex}`}
          {...textProps}
          {...({ onResponderTerminationRequest: allowLongPressResponderTermination } as unknown as ComponentProps<
            typeof ConfiguredLongPressText
          >)}
        />
      ) : (
        <AsciiArtText
          key={`body-chunk-${chunkIndex}`}
          {...textProps}
          body={displayBody}
          contentWidth={responseBodyWidth}
          enabled={asciiArtEnabled}
          preferredFontSize={interactionSettings.responseBodyFontSize}
          preparedLayout={preparedAsciiArtLayout}
          onResponderTerminationRequest={allowLongPressResponderTermination}
        />
      );
    };
    // 未表示ブロックは要素も生成せず、同じ描画条件の既存要素だけを再利用する。
    return (count: number) => {
      for (let index = chunks.length; index < count; index += 1) {
        chunks.push(createChunk(bodyTokenChunks[index], index));
      }
      return chunks;
    };
  }, [
    bodyTokenChunks,
    quoted,
    onLayout,
    displayBody,
    responseBodyWidth,
    androidPixelRatio,
    asciiArtEnabled,
    preparedAsciiArtLayout,
    beginLongPressFlick,
    allowLongPressResponderTermination,
    openTapTargets,
    interactionSettings.responseBodyFontSize,
    interactionSettings.responseBodyLineHeight,
    interactionSettings.responseBodyTopMargin,
    renderTheme.isDark,
    renderTheme.primaryTextStyle,
    renderTheme.searchHighlightColor,
    onPress,
    item.index,
    item.date,
    onUrlPress,
    onUrlLongPress,
    onIdentityPress,
    searchQuery,
    searchOrMode,
    searchRegexMode,
    markers,
  ]);
  const bodyChunks = getBodyChunks(renderedBodyChunkCount);
  const body =
    bodyTokenChunks.length === 1 ? (
      bodyChunks[0]
    ) : (
      <View
        nativeID={
          bodyChunksPending && supportsNativeResponseMountedCellCoverage ? "ole-response-body-pending" : undefined
        }
        onLayout={onLayout}
        style={bodyChunksPending ? { minHeight: estimatedBodyHeight } : undefined}
      >
        {bodyChunks.slice(0, renderedBodyChunkCount)}
      </View>
    );
  return (
    <>
      {body}
      {longResponseCollapsed && onExpandLongResponse ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`省略されたレス${item.index}の全文を表示`}
          onPress={onExpandLongResponse}
          style={[collapseStyles.button, renderTheme.isDark && collapseStyles.buttonDark]}
        >
          <Text style={[collapseStyles.label, renderTheme.isDark && collapseStyles.labelDark]}>
            ▼ 続きを省略中 · 全文を表示
          </Text>
        </Pressable>
      ) : null}
      {mediaLinks.length > 0 && !bodyMediaReady ? <View style={{ height: deferredMediaMountHeight }} /> : media}
    </>
  );
});

const collapseStyles = StyleSheet.create({
  button: {
    alignSelf: "flex-start",
    minHeight: 36,
    justifyContent: "center",
    marginTop: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#e0f2fe",
  },
  buttonDark: { backgroundColor: "#19354b" },
  label: { color: "#075985", fontSize: 13, fontWeight: "700" },
  labelDark: { color: "#7dd3fc" },
});
