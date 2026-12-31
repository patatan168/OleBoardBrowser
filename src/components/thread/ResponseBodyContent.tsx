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
import {
  getScrollbarResponseHighlightLevels,
  resolveResponseHighlightLevel,
} from "@/functions/settings/interactionSettings";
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
import { createResponseBodyStyle, getAsciiArtMeasurementText, getThreadBodyTopMargin } from "./responseBodyStyle";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";

type Props = Pick<
  ResponseItemProps,
  | "item"
  | "referenceCount"
  | "isOwnPost"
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
  hasMedia = true,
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
  const progressMatches =
    progress.identity === identity &&
    progress.chunkCount === chunkCount &&
    progress.renderedCount === renderedCount &&
    progress.mediaReady === mediaReady;
  progressRef.current = progressMatches ? progress : { chunkCount, identity, mediaReady, renderedCount };
  const needsCompletion = !progressive && !progressMatches;

  useEffect(() => {
    traceThreadLayout("body-progress-start", { chunkCount, identity, responseNumber });
    if (!progressive) {
      // 通常の1ブロック本文は初期状態で完了している。長文の切替時だけ状態を同期する。
      if (needsCompletion) setProgress({ chunkCount, identity, mediaReady: true, renderedCount: chunkCount });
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
      // 画像列がなければ最後の本文と同じ更新で完了し、空の追加フレームを予約しない。
      const complete = nextCount === chunkCount && !hasMedia;
      setProgress({ chunkCount, identity, mediaReady: complete, renderedCount: nextCount });
      if (complete) {
        traceThreadLayout("body-progress-complete", { chunkCount, identity, responseNumber });
        return;
      }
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
  }, [
    active,
    chunkCount,
    identity,
    initialCount,
    progressive,
    needsCompletion,
    responseNumber,
    renderKey,
    scheduler,
    hasMedia,
  ]);

  return { mediaReady, renderedCount: Math.min(chunkCount, renderedCount) };
}

/**
 * 描画条件ごとに長文の要素を保持し、表示が進んだ分だけ追加する。
 * コンポーネント内の空配列はReact Compilerが再利用し、返信追加前の押下処理まで残るため、
 * キャッシュは描画関数と同じ寿命になるようにここで生成する。
 */
function createChunkRenderer(create: (index: number) => ReactElement) {
  const chunks: ReactElement[] = [];
  return (count: number) => {
    while (chunks.length < count) chunks.push(create(chunks.length));
    return chunks.slice(0, count);
  };
}

/** 親のレイアウト補正を維持し、本文完了後にだけメディアをマウントする。 */
export const ResponseBodyContent = memo(function ResponseBodyContent(props: Props) {
  const {
    item,
    referenceCount,
    isOwnPost,
    quoted,
    renderTheme,
    displayBody,
    longResponseCollapsed,
    onExpandLongResponse,
    bodyTokenChunks,
    responseBodyWidth,
    asciiArtEnabled,
    interactionSettings,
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
  } = props;
  const markers = use(BoardWordMarkerContext);
  const androidPixelRatio = Platform.OS === "android" ? PixelRatio.get() : 0;
  const single = bodyTokenChunks.length === 1;
  useEffect(() => {
    if (single) onContentReady();
  }, [single, onContentReady]);
  const bodyTopMargin = getThreadBodyTopMargin(interactionSettings);
  const preparedAsciiArtLayout = useMemo(
    () =>
      asciiArtEnabled && responseBodyWidth > 0
        ? getAsciiArtLayout(
            getAsciiArtMeasurementText(displayBody, item.index, interactionSettings.simpleResponseDisplay),
            responseBodyWidth,
            interactionSettings.responseBodyFontSize,
            androidPixelRatio,
          )
        : null,
    [
      asciiArtEnabled,
      displayBody,
      item.index,
      interactionSettings.simpleResponseDisplay,
      responseBodyWidth,
      interactionSettings.responseBodyFontSize,
      androidPixelRatio,
    ],
  );
  const numberColors =
    interactionSettings.simpleResponseDisplay && referenceCount > 0
      ? renderTheme.responseHighlightBackgroundColors
      : undefined;
  const bodyContent = useMemo(() => {
    const layoutWidth = androidPixelRatio > 0 ? getResponseBodyLayoutWidth(responseBodyWidth, androidPixelRatio) : 0;
    const widthStyle = layoutWidth > 0 ? { width: layoutWidth } : undefined;
    const bodyStyle = createResponseBodyStyle(
      {
        responseBodyFontSize: interactionSettings.responseBodyFontSize,
        responseBodyLineHeight: interactionSettings.responseBodyLineHeight,
        responseBodyTopMargin: bodyTopMargin,
      },
      renderTheme.isDark,
      renderTheme.primaryTextStyle,
    );
    // 人気安価の判定はスクロールバーと共通。番号の文字色は本文から継承する。
    const numberHighlight = numberColors
      ? resolveResponseHighlightLevel(
          getScrollbarResponseHighlightLevels(interactionSettings.responseHighlightLevels),
          referenceCount,
        )
      : null;
    const linkNumber = referenceCount > 0 && !numberHighlight;
    /** 通常文は文字列、非AAは直接Textへ渡し、初回マウントの部品とフックを減らす。 */
    const createChunk = (chunkTokens: (typeof bodyTokenChunks)[number], chunkIndex: number) => {
      const plainText = getPlainResponseBodyText(chunkTokens, searchQuery);
      const body =
        plainText !== null ? (
          markers ? (
            renderSearchHighlightedText({
              text: plainText,
              query: searchQuery,
              backgroundColor: renderTheme.searchHighlightColor,
              markers,
            })
          ) : (
            plainText
          )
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
        nestedLongPress: plainText === null || interactionSettings.simpleResponseDisplay,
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
          Platform.OS === "android" &&
          plainText === null &&
          !asciiArtEnabled &&
          chunkTokens.some((token) => token.type === "url")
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
      };
      // 番号も本文と同じテキストに含め、折り返し行に番号分の字下げを作らない。
      const children =
        interactionSettings.simpleResponseDisplay && chunkIndex === 0 ? (
          <>
            <ConfiguredLongPressText
              nestedLongPress={false}
              accessibilityLabel={`${quoted ? "引用元 " : ""}${isOwnPost ? "自分のレス" : "レス"} ${item.index}`}
              onPress={textProps.onPress}
              onLongPress={textProps.onLongPress}
              style={[
                styles.simpleResponseNumber,
                numberHighlight && numberColors && { backgroundColor: numberColors[numberHighlight.color] },
                linkNumber && styles.simpleResponseLink,
                linkNumber && renderTheme.isDark && styles.linkDark,
                linkNumber && renderTheme.linkTextStyle,
              ]}
            >
              {item.index}
            </ConfiguredLongPressText>
            <Text> </Text>
            {body}
          </>
        ) : (
          body
        );
      return asciiArtEnabled === false ? (
        <ConfiguredLongPressText
          key={`body-chunk-${chunkIndex}`}
          {...textProps}
          {...({ onResponderTerminationRequest: allowLongPressResponderTermination } as unknown as ComponentProps<
            typeof ConfiguredLongPressText
          >)}
        >
          {children}
        </ConfiguredLongPressText>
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
        >
          {children}
        </AsciiArtText>
      );
    };
    if (bodyTokenChunks.length === 1) return createChunk(bodyTokenChunks[0], 0);
    return createChunkRenderer((index) => createChunk(bodyTokenChunks[index], index));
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
    bodyTopMargin,
    interactionSettings.simpleResponseDisplay,
    interactionSettings.responseHighlightLevels,
    numberColors,
    isOwnPost,
    referenceCount,
    renderTheme.linkTextStyle,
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
  const collapseControl =
    longResponseCollapsed && onExpandLongResponse ? (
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
    ) : null;
  if (typeof bodyContent !== "function") {
    return (
      <>
        {bodyContent}
        {collapseControl}
        {media}
      </>
    );
  }
  return <ProgressiveBody source={props} collapseControl={collapseControl} renderChunks={bodyContent} />;
});

/** 複数ブロックの本文だけがフレーム予約・進捗・メディア待機領域を保持する。 */
function ProgressiveBody({
  source,
  collapseControl,
  renderChunks,
}: {
  source: Props;
  collapseControl: ReactNode;
  renderChunks: (count: number) => ReactElement[];
}) {
  const {
    item,
    bodyTokenChunks,
    bodyRenderActive,
    bodyRenderKey,
    initialBodyRenderCount,
    estimatedBodyHeight,
    mediaLinks,
    mediaSettings,
    onLayout,
    onContentReady,
    media,
  } = source;
  const { mediaReady: bodyMediaReady, renderedCount: renderedBodyChunkCount } = useProgressiveBodyRender(
    item.hash,
    bodyTokenChunks.length,
    item.index,
    bodyRenderActive,
    bodyRenderKey,
    initialBodyRenderCount,
    mediaLinks.length > 0,
  );
  const bodyChunksPending = renderedBodyChunkCount < bodyTokenChunks.length;
  useEffect(() => {
    if (bodyMediaReady) onContentReady();
  }, [bodyMediaReady, onContentReady]);
  const deferredMediaMountHeight =
    !bodyMediaReady && mediaLinks.length > 0
      ? getDeferredMediaMountHeight(
          getThumbnailWidth(mediaSettings.thumbnailSize),
          mediaLinks.some((media) => media.type === "image"),
        )
      : 0;
  return (
    <>
      <View
        nativeID={
          bodyChunksPending && supportsNativeResponseMountedCellCoverage ? "ole-response-body-pending" : undefined
        }
        onLayout={onLayout}
        style={bodyChunksPending ? { minHeight: estimatedBodyHeight } : undefined}
      >
        {renderChunks(renderedBodyChunkCount)}
      </View>
      {collapseControl}
      {mediaLinks.length > 0 && !bodyMediaReady ? <View style={{ height: deferredMediaMountHeight }} /> : media}
    </>
  );
}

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
