/** サムネイルの横並び表示・取得制御と、画像・動画ビューアーへの操作を提供する。 */
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewProps,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { MediaBatchDownloadModal } from "@/components/media/MediaBatchDownloadModal";
import { useCachedMediaPreviewUrls } from "@/components/media/MediaPreviewCacheProvider";
import { MediaPreviewPressable } from "@/components/media/MediaPreviewPressable";
import { MediaPreviewPriorityContext } from "@/components/media/MediaPreviewPriorityContext";
import {
  FailedMediaPreview,
  invalidateLoadedImageDimensions,
  MediaPreview,
} from "@/components/media/MediaThumbnailPreview";
import { MediaViewerModal } from "@/components/media/MediaViewerModal";
import { PreviewReveals, ThreadPreviewRequestsContext } from "@/components/media/ThreadPreviewRequests";
import { useMediaBatchDownload } from "@/components/media/useMediaBatchDownload";
import { useMediaThumbnailRefresh } from "@/components/media/useMediaThumbnailRefresh";
import { useMediaViewerSelection } from "@/components/media/useMediaViewerSelection";
import { IgnoreHistorySwipeContext } from "@/components/navigation/useHistorySwipe";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { hasMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { hasMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import { getMediaImageSizePolicy, getThumbnailWidth, type MediaDisplaySettings } from "@/functions/media/mediaSettings";
import {
  getMediaBlankTargetWidth,
  getMediaPreviewWindow,
  hasMediaPreviewViewportChanged,
} from "@/functions/media/mediaThumbnailLayout";
import type { MediaLink } from "@/functions/media/mediaUrl";
import { setMediaViewerActive, useMediaViewerActive } from "@/functions/media/mediaViewerActivity";
import { getPosterHeight, getYouTubePosterUrl } from "@/functions/media/thumbnailFit";
import { hasVideoThumbnailCache } from "@/functions/media/videoThumbnailMemory";
import { disallowAndroidAncestorTouchInterception } from "@/functions/thread/androidTouchInterception";
import {
  EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE,
  EDGE_NAVIGATION_HORIZONTAL_DISTANCE,
} from "@/functions/thread/edgeNavigationGesture";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import { getDeferredMediaMountHeight } from "@/functions/thread/responseBodyRenderProgress";
import { ResponseFlickGestureSurface } from "./ResponseFlickGestureSurface";
import { ResponseLongPressSurface } from "./ResponseLongPressSurface";

type Props = {
  /** インデントと余白を引いた本文幅。幅が不明なら横スクロールを維持する。 */
  availableWidth?: number;
  mediaLinks: readonly MediaLink[];
  settings: MediaDisplaySettings;
  warningCount: number;
  revealedWarningMediaUrls?: ReadonlySet<string>;
  onRevealWarningMedia?: (url: string) => void;
  onBackgroundPress?: () => void;
  onBackgroundLongPress?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressMove?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressEnd?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressCancel?: () => void;
  gestureTouchHandlers?: MediaThumbnailGestureTouchHandlers;
  deferPreviews?: boolean;
  preserveReadyPreviewsWhenSuspended?: boolean;
  suspendPreviews?: boolean;
  /** 縦の先読み範囲外では、表示済み・キャッシュ済みでもプレビューViewを解放する。 */
  releasePreviews?: boolean;
  /** 高速通過中の動画フレーム生成とアルバム解決だけを待たせる。 */
  deferStartingPreviews?: boolean;
};

export type MediaThumbnailGestureTouchHandlers = {
  enabled: boolean;
  onStart: (absoluteX: number, absoluteY: number) => void;
  onMove: (absoluteX: number, absoluteY: number) => void;
  onFinalize: (recognized: boolean) => void;
  shouldSuppressPress?: () => boolean;
};

type MediaGestureScrollViewProps = ScrollViewProps & {
  gestureTouchHandlers?: MediaThumbnailGestureTouchHandlers;
  horizontalSwipeEnabled: boolean;
  fitsSingleCard: boolean;
};

const THUMBNAIL_HORIZONTAL_OWNERSHIP_DISTANCE = 8;
const THUMBNAIL_VERTICAL_RELEASE_DISTANCE = 16;

/** 横送りと競合せず、明示的に成立した曲げ軌道だけを並行認識する。 */
function MediaGestureScrollView({
  gestureTouchHandlers,
  horizontalSwipeEnabled,
  fitsSingleCard,
  ...scrollViewProps
}: MediaGestureScrollViewProps) {
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const ignoreHistorySwipe = useContext(IgnoreHistorySwipeContext);
  // 本文幅に収まる1枚だけなら、履歴・曲げ操作を監視する場合に限ってDetectorが必要。
  const needsGesture = !fitsSingleCard || !!ignoreHistorySwipe || !!gestureTouchHandlers?.enabled;
  const nativeScrollGesture = useMemo(() => {
    if (!needsGesture) return null;
    const scrollGesture = Gesture.Native();
    return ignoreHistorySwipe ? scrollGesture.onTouchesDown(ignoreHistorySwipe) : scrollGesture;
  }, [ignoreHistorySwipe, needsGesture]);
  const horizontalOwnershipGesture = useMemo(() => {
    if (Platform.OS !== "android" || !horizontalSwipeEnabled) return null;
    return Gesture.Pan()
      .maxPointers(1)
      .activeOffsetX([-THUMBNAIL_HORIZONTAL_OWNERSHIP_DISTANCE, THUMBNAIL_HORIZONTAL_OWNERSHIP_DISTANCE])
      .failOffsetY([-THUMBNAIL_VERTICAL_RELEASE_DISTANCE, THUMBNAIL_VERTICAL_RELEASE_DISTANCE])
      .shouldCancelWhenOutside(false)
      .cancelsTouchesInView(false)
      .runOnJS(true)
      .onStart(() => disallowAndroidAncestorTouchInterception(scrollViewRef.current));
  }, [horizontalSwipeEnabled]);
  const composedGesture = useMemo(() => {
    if (!nativeScrollGesture) return null;
    const gestures: GestureType[] = [nativeScrollGesture];
    if (horizontalOwnershipGesture) gestures.push(horizontalOwnershipGesture);
    if (gestureTouchHandlers?.enabled) {
      gestures.push(
        Gesture.Pan()
          .maxPointers(1)
          .activeOffsetX(EDGE_NAVIGATION_HORIZONTAL_DISTANCE)
          .failOffsetY([-EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE, EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE])
          .shouldCancelWhenOutside(false)
          .cancelsTouchesInView(false)
          .runOnJS(true)
          .onTouchesDown((event) => {
            const touch = event.numberOfTouches === 1 ? event.allTouches[0] : undefined;
            if (!touch) return;
            gestureTouchHandlers.onStart(touch.absoluteX, touch.absoluteY);
          })
          .onTouchesMove((event) => {
            const touch = event.numberOfTouches === 1 ? event.allTouches[0] : undefined;
            if (!touch) return;
            gestureTouchHandlers.onMove(touch.absoluteX, touch.absoluteY);
          })
          .onFinalize((_event, recognized) => gestureTouchHandlers.onFinalize(recognized)),
      );
    }
    return gestures.length === 1 ? nativeScrollGesture : Gesture.Simultaneous(...gestures);
  }, [gestureTouchHandlers, horizontalOwnershipGesture, nativeScrollGesture]);

  if (!composedGesture) return <View style={scrollViewProps.style}>{scrollViewProps.children}</View>;
  return (
    <GestureDetector gesture={composedGesture}>
      {fitsSingleCard ? (
        <View style={scrollViewProps.style}>{scrollViewProps.children}</View>
      ) : (
        <ScrollView ref={scrollViewRef} {...scrollViewProps} />
      )}
    </GestureDetector>
  );
}

const THUMBNAIL_LONG_PRESS_GUARD = 750;
const THUMBNAIL_GAP = 10;
// RGBA換算で単独画像は1MiB、横並びの表示領域は2MiBまで。
const MAX_CARD_TEXTURE_PIXELS = 256 * 1024;
const MAX_ROW_TEXTURE_PIXELS = 2 * MAX_CARD_TEXTURE_PIXELS;
const EMPTY_REVEALED_URLS: ReadonlySet<string> = new Set();
const EMPTY_CACHE_CHECK_URLS: readonly string[] = [];

/** 設定からサムネイル帯の確定寸法を返し、測定セルと通常セルの高さを一致させる。 */
function createThumbnailLayout(width: number) {
  const height = Math.round(width * 0.65);
  return {
    width,
    height,
    card: { ...styles.card, width, height },
    container: { ...styles.mediaScrollerContainer, height },
    scroller: { ...styles.scroller, height },
  };
}

/**
 * レス本文中の画像・動画を横並びのサムネイルとして表示する。
 * 注意報告が設定した件数に達したメディアは、最初のタップまで隠す。
 * タップ済みURLは報告件数が増えても再び隠さず、同じスレッド内で表示許可を共有する。
 * 自動取得を保留する場合は未取得のメディアを枠で表示し、タップしたものだけ取得する。
 * 仮想リストが画面外セルを破棄した場合は、未完了の画像取得も解放する。
 * @param props メディア一覧、表示設定、注意報告数、自動取得の保留。
 * @returns 対応メディアがない場合はnull。
 */
const InteractiveMediaThumbnailList = memo(function InteractiveMediaThumbnailList({
  cacheDrawing = false,
  availableWidth,
  mediaLinks: originalLinks,
  settings,
  warningCount,
  revealedWarningMediaUrls,
  onRevealWarningMedia,
  onBackgroundPress,
  onBackgroundLongPress,
  onBackgroundLongPressMove,
  onBackgroundLongPressEnd,
  onBackgroundLongPressCancel,
  gestureTouchHandlers,
  deferPreviews = false,
  preserveReadyPreviewsWhenSuspended = false,
  suspendPreviews = false,
  releasePreviews = false,
  deferStartingPreviews = false,
}: Props & { cacheDrawing?: boolean }) {
  const { isDark } = useAppTheme();
  const { width: windowWidth, scale } = useWindowDimensions();
  const filterImages = Platform.OS === "android" && (settings.hideGore || settings.hideAdult);
  // Xの直リンクは判定時だけ静止ポスターから動画本体に切り替える。
  const mediaLinks = useMemo(() => {
    if (!filterImages) return originalLinks;
    return originalLinks.map((media) =>
      media.type === "video" && media.previewType === "image" && media.openInApp && !media.youtubePoster
        ? { ...media, previewType: "video" as const, previewUrl: media.url }
        : media,
    );
  }, [filterImages, originalLinks]);
  const imageMediaLinks = useMemo(
    () =>
      mediaLinks.every((media) => media.type === "image")
        ? mediaLinks
        : mediaLinks.filter((media) => media.type === "image"),
    [mediaLinks],
  );
  const [locallyRevealedUrls, setLocallyRevealedUrls] = useState(EMPTY_REVEALED_URLS);
  const previewRequests = useContext(ThreadPreviewRequestsContext);
  const layout = getThumbnailLayout(settings.thumbnailSize);
  const { width, height } = layout;
  const viewer = useMediaViewerSelection(mediaLinks, width);
  const viewerVisible = viewer.selection !== null;
  const anyViewerVisible = useMediaViewerActive();
  const readyPreviewUrlsRef = useRef<Set<string> | null>(null);
  const observesReadyPreviews =
    deferPreviews || viewerVisible || anyViewerVisible || (preserveReadyPreviewsWhenSuspended && suspendPreviews);
  const [readyRevision, setReadyRevision] = useState(0);
  const readyPreviewUrls = useMemo(() => {
    void readyRevision;
    return observesReadyPreviews ? new Set(readyPreviewUrlsRef.current) : null;
  }, [observesReadyPreviews, readyRevision]);
  const localStateIdentityRef = useRef({ mediaLinks, width });
  const lastLongPressRef = useRef<{ url: string; at: number } | null>(null);
  // 画像はビューアー・保存と同じURLを使い、YouTubeの動画ポスターだけ配信サイズを選ぶ。
  const previewUrls = useMemo(() => {
    if (Platform.OS !== "android") return undefined;
    let variants: string[] | undefined;
    for (let index = 0; index < mediaLinks.length; index++) {
      const { youtubePoster, previewUrl } = mediaLinks[index];
      if (!youtubePoster) continue;
      const posterHeight = getPosterHeight(youtubePoster, width, height);
      const variant = getYouTubePosterUrl(previewUrl, width * scale, posterHeight * scale);
      if (variant === previewUrl) continue;
      variants ??= [];
      variants[index] = variant;
    }
    return variants;
  }, [mediaLinks, width, height, scale]);
  const {
    batchSelectionVisible,
    setBatchSelectionVisible,
    batchBusy,
    batchSaving,
    batchCompletedCount,
    batchMessage,
    setBatchMessage,
    downloadImages,
  } = useMediaBatchDownload(mediaLinks, settings);
  const imageSizePolicy = useMemo(() => getMediaImageSizePolicy(settings), [settings]);
  const { refreshByUrl, refreshThumbnail, requestPreview } = useMediaThumbnailRefresh(
    mediaLinks,
    width,
    imageSizePolicy,
    invalidateLoadedImageDimensions,
    previewRequests,
  );
  // ツリーの字下げや余白で隠れる画像の取得を始めないよう、初回も本文の幅で見積もる。
  const previewViewportWidthRef = useRef(
    availableWidth !== undefined && Number.isFinite(availableWidth) && availableWidth > 0
      ? Math.round(availableWidth)
      : windowWidth,
  );
  const [, setPreviewViewportRevision] = useState(0);
  const stride = width + THUMBNAIL_GAP;
  const previewScrollOffsetRef = useRef(0);
  const horizontalScrollStarted = useRef(Platform.OS !== "android");
  const previewViewportWidth = previewViewportWidthRef.current;
  // 1枚なら余白の開始位置が確定しているため、実測幅による再描画を省く。
  const singleAndroidCard = Platform.OS === "android" && mediaLinks.length === 1;
  // 複数枚の角丸を毎フレーム合成せず、横スクロールの表示領域だけを1枚にまとめる。
  // カード数が変わらないリサイズでも上限を再判定できるよう、幅はウィンドウ全体で見積もる。
  const cachePreviewRow =
    cacheDrawing &&
    Platform.OS === "android" &&
    mediaLinks.length > 1 &&
    !releasePreviews &&
    !suspendPreviews &&
    Math.ceil(windowWidth * scale) * Math.ceil(height * scale) <= MAX_ROW_TEXTURE_PIXELS;
  const mediaBlankTargetWidth = getMediaBlankTargetWidth(previewViewportWidth, mediaLinks.length, width, THUMBNAIL_GAP);
  const mediaPreviewWindow = getMediaPreviewWindow(
    Math.floor(previewScrollOffsetRef.current / stride),
    previewViewportWidth,
    mediaLinks.length,
    width,
    THUMBNAIL_GAP,
    horizontalScrollStarted.current,
  );
  // 横送りで次にフォーカスできるカードを両端に残し、離れた画像は幅だけ確保する。
  const cardStart = Platform.OS === "android" ? Math.max(0, mediaPreviewWindow.start - 1) : 0;
  const cardEnd =
    Platform.OS === "android" ? Math.min(mediaLinks.length - 1, mediaPreviewWindow.end + 1) : mediaLinks.length - 1;
  const cards =
    cardStart === 0 && cardEnd === mediaLinks.length - 1 ? mediaLinks : mediaLinks.slice(cardStart, cardEnd + 1);
  const allowedImages = useMemo(() => (filterImages ? new Set<string>() : undefined), [filterImages]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: スレッド外では画像列が入れ替わったら解除状態を破棄する。
  const reveals = useMemo<PreviewReveals | undefined>(
    () => (filterImages ? (previewRequests?.reveals ?? new PreviewReveals()) : undefined),
    [filterImages, mediaLinks, previewRequests],
  );
  const shouldHide = settings.mosaicEnabled && warningCount >= settings.negativeThreshold;
  const shouldSuppressGesturePress = gestureTouchHandlers?.shouldSuppressPress;
  const hasActiveMediaAction = viewerVisible || batchSelectionVisible || batchBusy;

  useEffect(() => {
    if (!hasActiveMediaAction) return;
    const owner = Symbol("media-viewer-owner");
    setMediaViewerActive(owner, true);
    return () => setMediaViewerActive(owner, false);
  }, [hasActiveMediaAction]);
  const cacheChecksEnabled = !suspendPreviews && !releasePreviews && deferPreviews;
  const cacheCheckUrls = useMemo(() => {
    if (!cacheChecksEnabled) return EMPTY_CACHE_CHECK_URLS;
    return mediaLinks.flatMap((media, index) => {
      if (media.previewResolver || media.previewType !== "image") return [];
      const sized = previewUrls?.[index];
      return sized && sized !== media.previewUrl ? [sized, media.previewUrl] : [media.previewUrl];
    });
  }, [mediaLinks, previewUrls, cacheChecksEnabled]);
  const cachedPreviewUrls = useCachedMediaPreviewUrls(cacheCheckUrls, cacheChecksEnabled);

  /** 画面外へ解放したプレビューを、再表示時の保持対象から外す。 */
  const clearReadyPreviews = useCallback(() => {
    if (!readyPreviewUrlsRef.current) return;
    readyPreviewUrlsRef.current = null;
    setReadyRevision((revision) => revision + 1);
  }, []);
  useEffect(() => {
    if (releasePreviews) clearReadyPreviews();
  }, [clearReadyPreviews, releasePreviews]);

  useEffect(() => {
    const previousIdentity = localStateIdentityRef.current;
    localStateIdentityRef.current = { mediaLinks, width };
    if (previousIdentity.mediaLinks === mediaLinks && previousIdentity.width === width) return;
    setLocallyRevealedUrls(EMPTY_REVEALED_URLS);
    clearReadyPreviews();
  }, [clearReadyPreviews, mediaLinks, width]);

  /** ビューアー表示中も保持できるよう、描画まで完了したサムネイルだけを記録する。 */
  const markPreviewReady = useCallback(
    (url: string) => {
      readyPreviewUrlsRef.current ??= new Set();
      if (readyPreviewUrlsRef.current.has(url)) return;
      readyPreviewUrlsRef.current.add(url);
      if (observesReadyPreviews) setReadyRevision((revision) => revision + 1);
    },
    [observesReadyPreviews],
  );

  /** 実測幅を保存し、表示に使うカード範囲や操作余白が変わる場合だけ描画へ戻す。 */
  const handlePreviewViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const previousWidth = previewViewportWidthRef.current;
      const measuredWidth = event.nativeEvent.layout.width;
      if (!Number.isFinite(measuredWidth)) return;
      const nextWidth = Math.max(1, Math.round(measuredWidth));
      previewViewportWidthRef.current = nextWidth;
      const firstIndex = Math.floor(previewScrollOffsetRef.current / (width + THUMBNAIL_GAP));
      if (
        hasMediaPreviewViewportChanged(
          previousWidth,
          nextWidth,
          firstIndex,
          mediaLinks.length,
          width,
          THUMBNAIL_GAP,
          horizontalScrollStarted.current,
        )
      ) {
        setPreviewViewportRevision((revision) => revision + 1);
      }
    },
    [mediaLinks.length, width],
  );

  /** 横位置は保持し、先読みも含めた画像範囲が変わるときだけ列を更新する。 */
  const handlePreviewScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>, dragging = false) => {
      const nextOffset = Math.max(0, event.nativeEvent.contentOffset.x);
      const previousIndex = Math.floor(previewScrollOffsetRef.current / stride);
      const nextIndex = Math.floor(nextOffset / stride);
      const started = horizontalScrollStarted.current;
      previewScrollOffsetRef.current = nextOffset;
      if (started ? previousIndex === nextIndex : !dragging && nextOffset === 0) return;
      horizontalScrollStarted.current = true;
      const viewport = previewViewportWidthRef.current;
      const count = mediaLinks.length;
      // 先読み済みの短い列は、横送りしても全カードが範囲内に残る。
      if (count <= Math.ceil(viewport / stride) + 1) return;
      const before = getMediaPreviewWindow(previousIndex, viewport, count, width, THUMBNAIL_GAP, started);
      const after = getMediaPreviewWindow(nextIndex, viewport, count, width, THUMBNAIL_GAP);
      if (before.start !== after.start || before.end !== after.end) {
        setPreviewViewportRevision((revision) => revision + 1);
      }
    },
    [mediaLinks.length, stride, width],
  );

  /** サムネイルとビューアーで、注意画像の公開状態と自動取得の保留を共有する。 */
  const getPreviewVisibility = (media: MediaLink, index: number) => {
    const hidden = shouldHide && !locallyRevealedUrls.has(media.url) && !revealedWarningMediaUrls?.has(media.url);
    const onlyCached = deferPreviews && !refreshByUrl.has(media.url);
    const sizedUrl = previewUrls?.[index];
    const cachedOriginal = cachedPreviewUrls.has(media.previewUrl);
    const previewDeferred =
      onlyCached &&
      !readyPreviewUrls?.has(media.url) &&
      // 動画のディスク照会は、取得保留の判断に必要な場合だけ行う。
      !(media.previewType === "video"
        ? hasVideoThumbnailCache(getMediaRequestUrl(media.previewUrl))
        : cachedOriginal || cachedPreviewUrls.has(sizedUrl ?? media.previewUrl));
    return { hidden, previewDeferred, sizedUrl: onlyCached && cachedOriginal ? undefined : sizedUrl, onlyCached };
  };

  /** 表示を許可した画像・動画を本文順にまとめ、タップした位置から開く。 */
  const openViewer = (mediaIndex: number) => {
    let selectedIndex = -1;
    const allowedLinks: MediaLink[] = [];
    mediaLinks.forEach((media, index) => {
      const { hidden, previewDeferred } = getPreviewVisibility(media, index);
      if (hidden || previewDeferred) return;
      // 別画像からの横送りでも未判定・非表示の画像を開かない。
      if (allowedImages && !allowedImages.has(media.url)) return;
      if (index === mediaIndex) selectedIndex = allowedLinks.length;
      allowedLinks.push(media);
    });
    if (selectedIndex >= 0) void viewer.open(allowedLinks, selectedIndex);
  };

  /** Androidではレス行が移動・離指を追跡するため、長押し開始時のイベントをそのまま渡す。 */
  const renderBlankTarget = (
    accessibilityLabel: string,
    style: StyleProp<ViewStyle>,
    suppressPress?: () => boolean,
  ) => {
    const begin = (event?: ResponseActionFlickPointerInput) => {
      if (event && !suppressPress?.()) onBackgroundLongPress?.(event);
    };
    const target = { accessibilityLabel, style, onPress: onBackgroundPress };
    if (Platform.OS === "android") {
      return <ResponseLongPressSurface {...target} onLongPress={begin} />;
    }
    return (
      <ResponseFlickGestureSurface
        {...target}
        onLongPressStart={begin}
        onLongPressMove={(pointer) => onBackgroundLongPressMove?.(pointer)}
        onLongPressEnd={(pointer) => onBackgroundLongPressEnd?.(pointer)}
        onLongPressCancel={() => onBackgroundLongPressCancel?.()}
      />
    );
  };

  if (mediaLinks.length === 0) return null;

  return (
    <>
      <View style={layout.container}>
        <MediaGestureScrollView
          gestureTouchHandlers={gestureTouchHandlers}
          horizontalSwipeEnabled={mediaLinks.length > 1}
          fitsSingleCard={singleAndroidCard && availableWidth !== undefined && availableWidth >= width}
          horizontal
          directionalLockEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          onLayout={singleAndroidCard ? undefined : handlePreviewViewportLayout}
          onScrollBeginDrag={
            horizontalScrollStarted.current || singleAndroidCard
              ? undefined
              : (event) => handlePreviewScroll(event, true)
          }
          onScroll={mediaLinks.length > 1 ? handlePreviewScroll : undefined}
          scrollEventThrottle={16}
          renderToHardwareTextureAndroid={cachePreviewRow}
          style={layout.scroller}
          contentContainerStyle={styles.content}
        >
          {cardStart > 0 ? <View style={{ width: cardStart * stride - THUMBNAIL_GAP }} /> : null}
          {cards.map((media, offset) => {
            const mediaIndex = cardStart + offset;
            const { hidden, previewDeferred, sizedUrl, onlyCached } = getPreviewVisibility(media, mediaIndex);
            // 失敗表示は通信なしで復元し、明示操作までビューアーの先読みからも除外する。
            const failedWhileDeferred =
              previewDeferred &&
              !hidden &&
              hasMediaPreviewFailure(media.previewResolver === "imgurAlbum" ? media.url : media.previewUrl);
            const filtering = filterImages && !hidden && !previewDeferred && !failedWhileDeferred;
            const canRetry = !hidden && (!previewDeferred || failedWhileDeferred);
            const refresh = refreshByUrl.get(media.url);
            const refreshVersion = refresh?.version ?? 0;
            const refreshing = refresh?.refreshing ?? false;
            const keepReadyPreview =
              ((preserveReadyPreviewsWhenSuspended && suspendPreviews) || viewerVisible || anyViewerVisible) &&
              Boolean(readyPreviewUrls?.has(media.url));
            return (
              <MediaPreviewPressable
                filtering={filtering}
                key={`${media.url}:${mediaIndex}`}
                accessibilityRole={
                  hidden || previewDeferred || media.openInApp || media.previewResolver ? "button" : "link"
                }
                accessibilityLabel={
                  hidden
                    ? `注意報告${warningCount}件。タップして取得`
                    : failedWhileDeferred
                      ? `${media.type}の取得失敗。タップして再取得`
                      : previewDeferred
                        ? `${media.type}のサムネイルを取得`
                        : `${media.type}を開く`
                }
                accessibilityHint={canRetry ? "長押しで再取得" : undefined}
                accessibilityState={{ busy: refreshing || viewer.openingUrl === media.url }}
                delayLongPress={450}
                onLongPress={
                  !canRetry || refreshing
                    ? undefined
                    : (event) => {
                        event.stopPropagation();
                        if (shouldSuppressGesturePress?.()) return;
                        void refreshThumbnail(media, () => {
                          lastLongPressRef.current = { url: media.url, at: Date.now() };
                        });
                      }
                }
                onPress={(event) => {
                  event.stopPropagation();
                  if (shouldSuppressGesturePress?.()) return;
                  const lastLongPress = lastLongPressRef.current;
                  if (lastLongPress?.url === media.url && Date.now() - lastLongPress.at < THUMBNAIL_LONG_PRESS_GUARD) {
                    return;
                  }
                  if (refreshing) return;
                  // 通常表示中のタップも記録し、後から注意報告が増えても表示許可を維持する。
                  setLocallyRevealedUrls((current) =>
                    current.has(media.url) ? current : new Set(current).add(media.url),
                  );
                  onRevealWarningMedia?.(media.url);
                  if (hidden) {
                    if (previewDeferred) {
                      requestPreview(media.url);
                    }
                    return;
                  }
                  if (failedWhileDeferred) {
                    void refreshThumbnail(media, () => {});
                    return;
                  }
                  if (previewDeferred) {
                    requestPreview(media.url);
                    return;
                  }
                  if (media.openInApp || media.previewResolver === "imgurAlbum") {
                    openViewer(mediaIndex);
                    return;
                  }
                  viewer.close();
                  void openExternalUrl(media.url);
                }}
                // 角丸と縮小画像を毎フレーム合成しない。RGBA換算で1枚1MiBを超える場合は避ける。
                renderToHardwareTextureAndroid={
                  singleAndroidCard &&
                  cacheDrawing &&
                  media.type === "image" &&
                  !previewDeferred &&
                  !hidden &&
                  !releasePreviews &&
                  !suspendPreviews &&
                  width * height * scale * scale <= MAX_CARD_TEXTURE_PIXELS
                }
                style={layout.card}
              >
                {failedWhileDeferred ? (
                  <FailedMediaPreview media={media} width={width} height={height} dark={isDark} />
                ) : previewDeferred ? (
                  <View style={[styles.deferredPreview, isDark && styles.placeholderDark, { width, height }]}>
                    <Text style={[styles.deferredPreviewIcon, isDark && styles.placeholderTextDark]}>
                      {media.previewType === "video" ? "▶" : "▧"}
                    </Text>
                    <Text style={[styles.deferredPreviewText, isDark && styles.placeholderTextDark]}>
                      {settings.alwaysDeferThumbnails ? "自動取得オフ" : "携帯回線"}
                    </Text>
                    <Text style={[styles.deferredPreviewHint, isDark && styles.placeholderTextDark]}>
                      タップして取得
                    </Text>
                  </View>
                ) : (
                  <MediaPreview
                    key={`${media.url}-preview-${refreshVersion}`}
                    media={media}
                    safety={filtering ? settings : undefined}
                    allowedImages={allowedImages}
                    reveals={reveals}
                    sizedUrl={refreshVersion > 0 ? undefined : sizedUrl}
                    onlyCached={onlyCached}
                    width={width}
                    height={height}
                    blurred={hidden}
                    refreshVersion={refreshVersion}
                    dark={isDark}
                    imageSizePolicy={imageSizePolicy}
                    deferStartingPreview={
                      deferStartingPreviews &&
                      (filtering || media.previewType === "video" || media.previewResolver === "imgurAlbum")
                    }
                    onReady={markPreviewReady}
                    loadPreview={
                      !releasePreviews &&
                      mediaIndex >= mediaPreviewWindow.start &&
                      mediaIndex <= mediaPreviewWindow.end &&
                      !hidden &&
                      ((!suspendPreviews && !viewerVisible && !anyViewerVisible) || keepReadyPreview)
                    }
                  />
                )}
                {refreshing ? (
                  <View style={[styles.refreshingOverlay, styles.noPointerEvents]}>
                    <ActivityIndicator color="#fff" size="small" />
                    <Text style={styles.refreshingText}>再取得中</Text>
                  </View>
                ) : null}
                {hidden && (
                  <View style={styles.mosaic}>
                    <Text accessible={false} style={styles.mosaicPattern}>
                      {"▓▒░▓▒░▓▒░▓▒░\n░▓▒░▓▒░▓▒░▓▒\n▒░▓▒░▓▒░▓▒░▓\n▓▒░▓▒░▓▒░▓▒░"}
                    </Text>
                    <Text style={styles.mosaicIcon}>▦</Text>
                    <Text style={styles.mosaicText}>注意報告 {warningCount}件</Text>
                    <Text style={styles.mosaicHint}>タップして表示</Text>
                  </View>
                )}
              </MediaPreviewPressable>
            );
          })}
          {cardEnd + 1 < mediaLinks.length ? (
            <View style={{ width: (mediaLinks.length - cardEnd - 1) * stride - THUMBNAIL_GAP }} />
          ) : null}
        </MediaGestureScrollView>
        {(singleAndroidCard || mediaBlankTargetWidth > 0) && (onBackgroundPress || onBackgroundLongPress)
          ? renderBlankTarget(
              onBackgroundPress ? "このレスの安価ツリーを表示。長押しでレスメニュー" : "長押しでレスメニュー",
              [styles.mediaBlankTapTarget, singleAndroidCard ? { left: stride } : { width: mediaBlankTargetWidth }],
              shouldSuppressGesturePress,
            )
          : null}
      </View>
      {imageMediaLinks.length > 0 ? (
        <View style={styles.batchSection}>
          <View style={styles.batchActions}>
            <Text style={[styles.batchCount, isDark && styles.batchCountDark]}>画像 {imageMediaLinks.length}件</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                imageMediaLinks.length === 1 ? "画像を保存" : `${imageMediaLinks.length}件の画像をすべて保存`
              }
              disabled={batchBusy}
              onPress={(event) => {
                event.stopPropagation();
                void downloadImages(imageMediaLinks);
              }}
              style={[styles.batchButton, batchBusy && styles.batchButtonDisabled]}
            >
              {batchSaving ? (
                <View style={styles.batchSavingRow}>
                  <ActivityIndicator color="#fff" size="small" />
                  <Text style={styles.batchButtonText}>
                    保存中 {batchCompletedCount}/{imageMediaLinks.length}
                  </Text>
                </View>
              ) : (
                <Text style={styles.batchButtonText}>{imageMediaLinks.length === 1 ? "保存" : "全部保存"}</Text>
              )}
            </Pressable>
            {imageMediaLinks.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="保存する画像を選択"
                disabled={batchBusy}
                onPress={(event) => {
                  event.stopPropagation();
                  setBatchMessage(null);
                  setBatchSelectionVisible(true);
                }}
                style={[
                  styles.selectButton,
                  isDark && styles.selectButtonDark,
                  batchBusy && styles.batchButtonDisabled,
                ]}
              >
                <Text style={[styles.selectButtonText, isDark && styles.selectButtonTextDark]}>選択して保存</Text>
              </Pressable>
            ) : null}
            {onBackgroundLongPress
              ? renderBlankTarget("画像保存欄の余白。長押しでレスメニュー", styles.batchBlankTapTarget)
              : null}
          </View>
          {batchMessage ? (
            <Text style={[styles.batchMessage, isDark && styles.batchMessageDark]}>{batchMessage}</Text>
          ) : null}
        </View>
      ) : null}
      {viewer.error ? (
        <Text style={[styles.batchMessage, isDark && styles.batchMessageDark]}>{viewer.error}</Text>
      ) : null}
      {viewer.selection && (
        <MediaViewerModal
          mediaItems={viewer.selection.mediaItems}
          initialIndex={viewer.selection.initialIndex}
          saveImmediately={settings.saveMediaImmediately}
          saveDirectoryUri={settings.saveDirectoryUri}
          imageSizePolicy={imageSizePolicy}
          onClose={viewer.close}
        />
      )}
      {batchSelectionVisible ? (
        <MediaBatchDownloadModal
          items={imageMediaLinks}
          previewsHidden={shouldHide}
          deferPreviews={deferPreviews}
          saving={batchSaving}
          completedCount={batchCompletedCount}
          imageSizePolicy={imageSizePolicy}
          onSave={(items) => void downloadImages(items)}
          onClose={() => setBatchSelectionVisible(false)}
        />
      ) : null}
    </>
  );
});

/** つまみ移動中に初めて入るキャッシュ済み画像だけ、横送り・保存の準備を減速まで待つ。 */
function ScrollingThumbnails({ mediaLinks, settings }: Props) {
  const { isDark } = useAppTheme();
  const { width: viewport } = useWindowDimensions();
  const viewerActive = useMediaViewerActive();
  const { width, height, card } = getThumbnailLayout(settings.thumbnailSize);
  const count = Math.ceil(viewport / (width + THUMBNAIL_GAP));
  const imageSizePolicy = getMediaImageSizePolicy(settings);
  return (
    <View pointerEvents="none" style={[styles.scrolling, { height: getDeferredMediaMountHeight(width, true) }]}>
      {!viewerActive &&
        mediaLinks.slice(0, count).map((media, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 同一URLの重複を本文中の位置で区別する。
          <View key={`${media.url}:${index}`} style={card}>
            <MediaPreview
              media={media}
              width={width}
              height={height}
              blurred={false}
              refreshVersion={0}
              dark={isDark}
              imageSizePolicy={imageSizePolicy}
            />
          </View>
        ))}
    </View>
  );
}

/** 未取得画像は通常の取得キューを維持し、減速時にリクエストをやり直さない。 */
function canShowScrollingThumbnails(props: Props) {
  return (
    props.mediaLinks.length > 0 &&
    !props.settings.previewSettingsPending &&
    !(Platform.OS === "android" && (props.settings?.hideGore || props.settings?.hideAdult)) &&
    !props.deferPreviews &&
    !props.suspendPreviews &&
    !props.releasePreviews &&
    !(props.settings.mosaicEnabled && props.warningCount >= props.settings.negativeThreshold) &&
    props.mediaLinks.every(
      (media) =>
        media.type === "image" &&
        !media.previewResolver &&
        media.previewType === "image" &&
        hasMediaPreviewCache(media.previewUrl),
    )
  );
}

const skipSubscription = () => () => {};
const alwaysReady = () => false;

/** 操作可能なメディアプレビューを表示する。 */
export const MediaThumbnailList = memo(function MediaThumbnailList(props: Props) {
  // 先読み境界を跨いでもレス本文と引用は作り直さず、画像列だけを切り替える。
  const cell = useContext(MediaPreviewPriorityContext);
  const eligible = Boolean(
    cell?.active && cell.priorities.navigation && cell.priorities.isDeferred() && canShowScrollingThumbnails(props),
  );
  const [entering, setEntering] = useState(() => eligible);
  const motion =
    cell?.active &&
    (entering ||
      (Platform.OS === "android" && (props.settings?.hideGore || props.settings?.hideAdult)) ||
      props.mediaLinks.some((media) => media.previewType === "video" || media.previewResolver === "imgurAlbum"))
      ? cell.priorities
      : null;
  const deferred = useSyncExternalStore(
    motion?.subscribeDeferral ?? skipSubscription,
    motion?.isDeferred ?? alwaysReady,
    alwaysReady,
  );
  const scrolling = entering && deferred && eligible;
  useLayoutEffect(() => {
    if (entering && !scrolling) setEntering(false);
  }, [entering, scrolling]);
  if (scrolling) return <ScrollingThumbnails {...props} />;
  if (props.mediaLinks.length === 0 || props.settings?.previewSettingsPending) return null;
  if (!cell) return <InteractiveMediaThumbnailList {...props} />;
  return (
    <InteractiveMediaThumbnailList
      {...props}
      cacheDrawing={cell.cacheDrawing}
      suspendPreviews={!cell.active || props.suspendPreviews}
      releasePreviews={!cell.active || props.releasePreviews}
      deferStartingPreviews={deferred || props.deferStartingPreviews}
    />
  );
});

const styles = StyleSheet.create({
  noPointerEvents: { pointerEvents: "none" },
  mediaScrollerContainer: { position: "relative", marginTop: 10 },
  scrolling: { paddingTop: 10, flexDirection: "row", gap: THUMBNAIL_GAP, overflow: "hidden" },
  scroller: { flex: 1 },
  content: { flexGrow: 1, gap: THUMBNAIL_GAP },
  mediaBlankTapTarget: { position: "absolute", top: 0, right: 0, bottom: 0 },
  batchSection: { marginTop: 8, gap: 5 },
  batchActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7 },
  batchBlankTapTarget: { flexGrow: 1, flexBasis: 1, minWidth: 1, minHeight: 34, alignSelf: "stretch" },
  batchCount: { color: "#475569", fontSize: 12, fontWeight: "700" },
  batchCountDark: { color: "#a8b3c4" },
  batchButton: {
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#2563eb",
  },
  batchButtonText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  batchSavingRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  selectButton: {
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#93c5fd",
    borderRadius: 8,
    backgroundColor: "#eff6ff",
  },
  selectButtonText: { color: "#1d4ed8", fontSize: 12, fontWeight: "700" },
  selectButtonDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  selectButtonTextDark: { color: "#dbeafe" },
  batchButtonDisabled: { opacity: 0.5 },
  batchMessage: { color: "#475569", fontSize: 11 },
  batchMessageDark: { color: "#a8b3c4" },
  // 画像と各待機表示が枠全体を塗るため、Androidでは下に同じ大きさの角丸背景を重ねない。
  card: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 9,
    backgroundColor: Platform.OS === "android" ? "transparent" : "#cbd5e1",
  },
  placeholderDark: { borderColor: "#475569", backgroundColor: "#202631" },
  placeholderTextDark: { color: "#cbd5e1" },
  refreshingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "rgba(15, 23, 42, 0.68)",
  },
  refreshingText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  deferredPreview: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    backgroundColor: "#f1f5f9",
  },
  deferredPreviewIcon: { color: "#64748b", fontSize: 28, lineHeight: 34 },
  deferredPreviewText: { marginTop: 3, color: "#475569", fontSize: 12, fontWeight: "700" },
  deferredPreviewHint: { marginTop: 2, color: "#64748b", fontSize: 10 },
  mosaic: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 8,
    backgroundColor: "rgba(51, 65, 85, 0.92)",
  },
  mosaicPattern: {
    position: "absolute",
    color: "rgba(148, 163, 184, 0.22)",
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: 2,
    textAlign: "center",
  },
  mosaicIcon: { color: "#cbd5e1", fontSize: 30, lineHeight: 36 },
  mosaicText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  mosaicHint: { marginTop: 3, color: "#e2e8f0", fontSize: 11 },
});

const thumbnailLayouts = new Map<number, ReturnType<typeof createThumbnailLayout>>();

/** 小・中・大の3種類の枠とスクロール領域を全レスで共有する。 */
function getThumbnailLayout(size: MediaDisplaySettings["thumbnailSize"]) {
  const width = getThumbnailWidth(size);
  let layout = thumbnailLayouts.get(width);
  if (!layout) {
    layout = createThumbnailLayout(width);
    thumbnailLayouts.set(width, layout);
  }
  return layout;
}
