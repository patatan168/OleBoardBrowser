/** 画像・動画のサムネイル表示と、取得枠および画像寸法の再利用を扱う。 */
import { Image, type ImageLoadEventData, type ImageSource } from "expo-image";
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PixelRatio, Platform, StyleSheet, Text, View } from "react-native";
import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import { getAnimatedImageThumbnailSource } from "@/functions/media/animatedImageThumbnail";
import { loadImgurAlbumPreviewUrl } from "@/functions/media/imgurAlbum";
import { getMediaHttpStatus, shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import {
  checkMediaPreviewCache,
  getMediaPreviewImageSource,
  hasMediaPreviewCache,
  rejectMediaPreviewCache,
  rememberMediaPreviewCache,
} from "@/functions/media/mediaPreviewCache";
import {
  forgetMediaPreviewFailure,
  hasMediaPreviewFailure,
  isMissingThumbnail,
  rememberMediaPreviewFailure,
  rememberMissingThumbnail,
} from "@/functions/media/mediaPreviewFailureMemory";
import { type MediaPreviewLoadTicket, mediaPreviewLoadQueue } from "@/functions/media/mediaPreviewLoadQueue";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { isAnimatedImageUrl, type MediaLink } from "@/functions/media/mediaUrl";
import { nativeAdaptiveThumbnailFit } from "@/functions/media/nativeThumbnailFit";
import {
  canDownscaleYouTubePoster,
  getAdaptiveThumbnailZoom,
  getPosterHeight,
  getStableThumbnailDimensions,
  getThumbnailZoomLayout,
  isYouTubePlaceholder,
  isYouTubeThumbnailUrl,
} from "@/functions/media/thumbnailFit";
import { CachedMediaImage } from "./CachedMediaImage";
import { ImageSafetyGate } from "./ImageSafetyGate";
import { useMediaPreviewCacheReady } from "./MediaPreviewCacheProvider";
import { MediaPreviewError } from "./MediaPreviewError";
import { MediaPreviewPriorityContext } from "./MediaPreviewPriorityContext";
import type { PreviewReveals } from "./ThreadPreviewRequests";
import { VideoThumbnailPreview } from "./VideoThumbnailPreview";

/** Androidの一覧では高速移動で通過する画像をメモリキャッシュに残さず、つまみの減速後は往復に備える。 */
function useThumbnailCachePolicy() {
  const cell = useContext(MediaPreviewPriorityContext);
  // 操作の切り替えで表示中の画像を読み直さないよう、生成時の方針を維持する。
  const [policy] = useState<"disk" | "memory-disk">(() =>
    Platform.OS === "android" && cell && (!cell.priorities.navigation || cell.priorities.isDeferred())
      ? "disk"
      : "memory-disk",
  );
  return policy;
}

type PreviewFrame = {
  safety?: MediaDisplaySettings;
  onlyCached?: boolean;
  allowedImages?: Set<string>;
  reveals?: PreviewReveals;
  refreshVersion?: number;
  mediaUrl?: string;
  dark: boolean;
  width: number;
  height: number;
};

type AlbumPreviewProps = PreviewFrame & {
  media: MediaLink;
  blurred: boolean;
  onReady?: () => void;
  imageSizePolicy: MediaImageSizePolicy;
};

type AdaptiveCachedMediaThumbnailProps = PreviewFrame & {
  videoPoster?: boolean;
  concealed?: boolean;
  onSource?: (source: string | ImageSource) => void;
  blurred: boolean;
  fullScale?: boolean;
  youtube?: MediaLink["youtubePoster"];
  onMissing?: () => void;
  onReady?: () => void;
  transition?: number;
  url: string;
  imageSizePolicy: MediaImageSizePolicy;
};

/** キャッシュ済み画像を優先し、未キャッシュ画像だけ共有キューから読み込み枠を取得する。 */
function useMediaPreviewLoadPermit(url: string) {
  const priority = useContext(MediaPreviewPriorityContext);
  const [permitState, setPermitState] = useState<{ url: string; cached: boolean; settle?: () => void } | null>(() =>
    hasMediaPreviewFailure(url) ? { url, cached: false } : null,
  );
  const ticketRef = useRef<MediaPreviewLoadTicket | null>(null);
  const priorityRef = useRef(true);
  const startPendingCheck = useRef<(() => void) | null>(null);
  const permitted = permitState?.url === url;
  const cachedPermit = permitted && permitState.cached;
  useLayoutEffect(() => {
    if (permitted) return;
    const update = (visible: boolean) => {
      priorityRef.current = visible;
      ticketRef.current?.setPriority(visible);
      if (visible) startPendingCheck.current?.();
    };
    if (priority) return priority.priorities.subscribe(priority.index, update);
    update(true);
  }, [permitted, priority]);

  useEffect(() => {
    if (cachedPermit) return;
    let active = true;
    let ticket: MediaPreviewLoadTicket | null = null;
    // 前の画像から遅れて届いた完了通知で、次の画像の枠を解放しない。
    const settle = () => {
      if (!active || !ticket) return;
      ticket.finish();
      if (ticketRef.current === ticket) ticketRef.current = null;
      ticket = null;
    };
    const permit = (cached: boolean) => {
      if (active) setPermitState({ url, cached, settle: cached ? undefined : settle });
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      if (timer !== null) clearTimeout(timer);
      startPendingCheck.current = null;
      const known = hasMediaPreviewCache(url);
      if (known || hasMediaPreviewFailure(url)) {
        permit(known);
        return;
      }
      void checkMediaPreviewCache(url).then((cached) => {
        if (!active) return;
        if (cached) {
          permit(true);
          return;
        }
        ticket = mediaPreviewLoadQueue.request(() => permit(false), priorityRef.current);
        ticketRef.current = ticket;
      });
    };
    // Androidの先読み境界が測定中に揺れるため、画面外だけディスク照会・取得を少し待つ。
    if (Platform.OS === "android" && !priorityRef.current) {
      startPendingCheck.current = check;
      timer = setTimeout(check, 120);
    } else {
      check();
    }
    return () => {
      active = false;
      if (timer !== null) clearTimeout(timer);
      startPendingCheck.current = null;
      ticket?.cancel();
      if (ticketRef.current === ticket) ticketRef.current = null;
    };
  }, [url, cachedPermit]);

  return { permitted, cached: cachedPermit, settle: permitState?.settle };
}

type LoadedImageDimensions = {
  height: number;
  url: string;
  width: number;
};

const LOADED_IMAGE_DIMENSIONS_CACHE_LIMIT = 2_048;
const loadedImageDimensionsCache = new Map<string, LoadedImageDimensions>();

/** バックグラウンド移行時に、再取得可能な画像寸法キャッシュを破棄する。 */
function clearLoadedImageDimensionsCache(): void {
  loadedImageDimensionsCache.clear();
}

registerRuntimeMemoryCleanup("media-loaded-image-dimensions", clearLoadedImageDimensionsCache);

/**
 * 修復したキャッシュの画像を、次回表示時に新しい寸法で読み込ませる。
 * @param url 修復したプレビュー画像のURL。
 */
export function invalidateLoadedImageDimensions(url: string) {
  loadedImageDimensionsCache.delete(url);
}

/** 表示済み画像の寸法を上限付きで再利用し、仮想リストへの再登場時に倍率を変化させない。 */
function rememberLoadedImageDimensions(url: string, width: number, height: number) {
  const dimensions = getStableThumbnailDimensions(loadedImageDimensionsCache.get(url) ?? null, url, width, height);
  if (!dimensions) return null;
  loadedImageDimensionsCache.delete(url);
  loadedImageDimensionsCache.set(url, dimensions);
  while (loadedImageDimensionsCache.size > LOADED_IMAGE_DIMENSIONS_CACHE_LIMIT) {
    const oldestUrl = loadedImageDimensionsCache.keys().next().value;
    if (oldestUrl === undefined) break;
    loadedImageDimensionsCache.delete(oldestUrl);
  }
  return dimensions;
}

/** 確認済みの画像は待機列の購読とタイマーを作らず、同じ表示中に取得経路を切り替えない。 */
function AdaptiveCachedMediaThumbnail(props: AdaptiveCachedMediaThumbnailProps) {
  const [cachedUrl] = useState(() => (hasMediaPreviewCache(props.url) ? props.url : null));
  const Thumbnail = cachedUrl !== props.url ? PendingMediaThumbnail : CachedThumbnail;
  if (!props.safety) return <Thumbnail {...props} />;
  return (
    <ImageSafetyGate
      settings={props.safety}
      url={props.url}
      mediaUrl={props.mediaUrl ?? props.url}
      allowedImages={props.allowedImages}
      reveals={props.reveals}
      refreshVersion={props.refreshVersion}
      videoPoster={props.videoPoster}
    >
      {(concealed, onSource) => <Thumbnail {...props} concealed={concealed} onSource={onSource} />}
    </ImageSafetyGate>
  );
}

/** 未確認の画像だけが優先度を購読し、ディスク上の画像は取得枠を使わず表示する。 */
function PendingMediaThumbnail(props: AdaptiveCachedMediaThumbnailProps) {
  const { permitted, cached, settle } = useMediaPreviewLoadPermit(props.url);
  if (!permitted) {
    const { width, height, dark } = props;
    return (
      <View style={[styles.previewPlaceholder, dark && styles.placeholderDark, { width, height }]}>
        <Text style={[styles.previewLoadingText, dark && styles.placeholderTextDark]}>画像を読み込み中…</Text>
      </View>
    );
  }

  if (cached) return <CachedThumbnail {...props} />;
  return <LoadingMediaThumbnail {...props} settle={settle} cachedPreview={false} />;
}

/** Androidのキャッシュ済み静止画では転送進捗の管理を省く。 */
function CachedThumbnail(props: AdaptiveCachedMediaThumbnailProps) {
  const thumbnailCachePolicy = useThumbnailCachePolicy();
  const cacheReady = useMediaPreviewCacheReady();
  const displayedUrl = useRef<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(() => null);
  const cachedUrl =
    nativeAdaptiveThumbnailFit &&
    cacheReady &&
    !props.youtube &&
    failedUrl !== props.url &&
    !isAnimatedImageUrl(props.url)
      ? props.url
      : null;
  const activeUrl = useRef<string | null>(null);
  useLayoutEffect(() => {
    activeUrl.current = cachedUrl;
    return () => {
      activeUrl.current = null;
    };
  }, [cachedUrl]);
  if (!nativeAdaptiveThumbnailFit || cachedUrl !== props.url) return <LoadingMediaThumbnail {...props} cachedPreview />;
  const source = getMediaPreviewImageSource(props.url);
  /** Androidが先に通知した表示または読込成功を一度だけ列へ伝える。 */
  const markDisplayed = () => {
    if (activeUrl.current !== props.url || displayedUrl.current === props.url) return;
    displayedUrl.current = props.url;
    if (rememberMediaPreviewCache(props.url, source)) forgetMediaPreviewFailure(props.url);
    props.onSource?.(source);
    props.onReady?.();
  };
  return (
    <Image
      allowDownscaling
      autoplay={false}
      blurRadius={props.blurred ? 30 : 0}
      cachePolicy={thumbnailCachePolicy}
      contentFit={(props.fullScale ?? isYouTubeThumbnailUrl(props.url)) ? "cover" : nativeAdaptiveThumbnailFit}
      enforceEarlyResizing
      onDisplay={markDisplayed}
      onLoad={markDisplayed}
      onError={(event) => {
        if (activeUrl.current !== props.url) return;
        if (shouldStopMediaAutoRetry(event) && rejectMediaPreviewCache(props.url, source))
          rememberMediaPreviewFailure(props.url, true);
        activeUrl.current = null;
        setFailedUrl(props.url);
      }}
      priority="low"
      recyclingKey={props.url}
      source={source}
      style={[styles.preview, props.concealed && { opacity: 0 }, { width: props.width, height: props.height }]}
      transition={props.transition}
    />
  );
}

/** 元画像と枠の縦横比に応じ、表示倍率50%を下限として画像だけを引いたサムネイルを表示する。 */
function LoadingMediaThumbnail({
  cachedPreview,
  concealed,
  safety,
  onlyCached,
  onSource,
  settle,
  blurred,
  dark,
  fullScale: explicitFullScale,
  youtube,
  onMissing,
  height,
  imageSizePolicy,
  onReady,
  transition,
  url,
  width,
}: AdaptiveCachedMediaThumbnailProps & { cachedPreview: boolean; settle?: () => void }) {
  const thumbnailCachePolicy = useThumbnailCachePolicy();
  const [loadedDimensions, setLoadedDimensions] = useState<LoadedImageDimensions | null>(
    () => loadedImageDimensionsCache.get(url) ?? null,
  );
  const fullScale = typeof explicitFullScale === "boolean" ? explicitFullScale : isYouTubeThumbnailUrl(url);
  const measuresImageDimensions = !fullScale && nativeAdaptiveThumbnailFit === undefined;
  const currentDimensions =
    loadedDimensions?.url === url ? loadedDimensions : (loadedImageDimensionsCache.get(url) ?? null);
  const zoom =
    measuresImageDimensions && currentDimensions
      ? getAdaptiveThumbnailZoom(currentDimensions.width, currentDimensions.height, width, height)
      : 1;

  // 4:3配信版の上下の黒帯だけを除き、16:9の映像部分は左右まで残す。
  const posterHeight = getPosterHeight(youtube, width, height);
  const contentFit = fullScale ? "cover" : (nativeAdaptiveThumbnailFit ?? "contain");
  const handleLoad = useCallback(
    (event: ImageLoadEventData) => {
      const next = rememberLoadedImageDimensions(url, event.source.width, event.source.height);
      if (!next) return;
      setLoadedDimensions((current) => getStableThumbnailDimensions(current, url, next.width, next.height));
    },
    [url],
  );

  return (
    <CachedMediaImage
      key={url}
      url={url}
      videoPoster={youtube ? { badge: <VideoBadge />, isPlaceholder: isYouTubePlaceholder, onMissing } : undefined}
      onError={
        onMissing
          ? (event) => {
              if (getMediaHttpStatus(event) === 404) onMissing();
            }
          : undefined
      }
      retryImgurPreview
      autoplay={false}
      allowDownscaling={
        !youtube ||
        (Platform.OS === "android" &&
          fullScale &&
          canDownscaleYouTubePoster(width * PixelRatio.get(), posterHeight * PixelRatio.get()))
      }
      cachePolicy={thumbnailCachePolicy}
      contentFit={contentFit}
      enforceEarlyResizing
      imageStyle={[
        concealed && { opacity: 0 },
        measuresImageDimensions && !currentDimensions && styles.previewAwaitingDimensions,
        youtube === "wide" && { height: posterHeight, top: (height - posterHeight) / 2, bottom: "auto" },
        zoom > 1 && getThumbnailZoomLayout(width, height, zoom),
      ]}
      imageSizePolicy={imageSizePolicy}
      previewCacheChecked
      priority="low"
      onLoad={measuresImageDimensions ? handleLoad : undefined}
      onPreviewReady={
        onSource
          ? (source) => {
              onSource(source);
              onReady?.();
            }
          : onReady
      }
      onPreviewSettled={settle}
      showLoadingProgress
      showLoadingStatus={!cachedPreview}
      sourceResolver={(!safety || onlyCached) && isAnimatedImageUrl(url) ? getAnimatedImageThumbnailSource : undefined}
      statusVariant={dark ? "dark" : "light"}
      transition={transition}
      blurRadius={blurred ? 30 : 0}
      style={[concealed ? (dark ? styles.placeholderDark : styles.pendingPreview) : styles.preview, { width, height }]}
    />
  );
}

/** 動画キャッシュを迂回して再取得させるため、操作ごとのクエリをURLへ加える。 */
function getRefreshedVideoUrl(url: string, refreshVersion: number) {
  if (refreshVersion <= 0) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("ole_preview_reload", String(refreshVersion));
    return parsed.toString();
  } catch {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}ole_preview_reload=${refreshVersion}`;
  }
}

/** Imgurアルバムの先頭画像を遅延解決して表示する。 */
function ImgurAlbumPreview({
  safety,
  allowedImages,
  reveals,
  refreshVersion,
  media,
  width,
  height,
  blurred,
  onReady,
  dark,
  imageSizePolicy,
}: AlbumPreviewProps) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null | undefined>(() =>
    hasMediaPreviewFailure(media.url) ? null : undefined,
  );

  useEffect(() => {
    if (hasMediaPreviewFailure(media.url)) {
      setResolvedUrl(null);
      return;
    }
    let active = true;
    setResolvedUrl(undefined);
    void loadImgurAlbumPreviewUrl(media.url).then((url) => {
      if (!active) return;
      if (url) {
        forgetMediaPreviewFailure(media.url);
      } else {
        rememberMediaPreviewFailure(media.url);
      }
      setResolvedUrl(url);
    });
    return () => {
      active = false;
    };
  }, [media.url]);

  if (resolvedUrl) {
    return (
      <AdaptiveCachedMediaThumbnail
        safety={safety}
        allowedImages={allowedImages}
        reveals={reveals}
        refreshVersion={refreshVersion}
        mediaUrl={media.url}
        key={resolvedUrl}
        url={resolvedUrl}
        width={width}
        height={height}
        blurred={blurred}
        dark={dark}
        imageSizePolicy={imageSizePolicy}
        onReady={onReady}
      />
    );
  }

  return (
    <View style={[styles.albumPlaceholder, dark && styles.placeholderDark, { width, height }]}>
      {resolvedUrl === undefined ? (
        <Text style={[styles.albumLoading, dark && styles.placeholderTextDark]}>画像を読み込み中…</Text>
      ) : (
        <MediaPreviewError dark={dark} />
      )}
    </View>
  );
}

/** 動画リンクであることをサムネイルの右下に表示する。 */
function VideoBadge() {
  return (
    <View style={[styles.videoBadge, styles.noPointerEvents]}>
      <Text style={styles.videoBadgeText}>▶ VIDEO</Text>
    </View>
  );
}

/** 取得失敗を通信やデコードなしで復元する。 */
export function FailedMediaPreview({ dark, height, media, width }: PreviewFrame & Pick<AlbumPreviewProps, "media">) {
  return (
    <View style={[styles.preview, { width, height }]}>
      <MediaPreviewError video={media.type === "video"} dark={dark} />
    </View>
  );
}

type MediaPreviewProps = Omit<AlbumPreviewProps, "onReady"> & {
  sizedUrl?: string;
  refreshVersion: number;
  loadPreview?: boolean;
  deferStartingPreview?: boolean;
  onReady?: (url: string) => void;
};

/**
 * メディア種別に応じたプレビューを、表示範囲と先読み状態に従って生成する。
 * @param props 画像・動画の表示設定と、読み込み開始および完了通知の条件。
 */
export const MediaPreview = memo(function MediaPreview({
  media,
  safety,
  allowedImages,
  reveals,
  width,
  height,
  blurred,
  refreshVersion,
  sizedUrl,
  onlyCached,
  loadPreview = true,
  deferStartingPreview = false,
  onReady: onMediaReady,
  dark,
  imageSizePolicy,
}: MediaPreviewProps) {
  const onReady = useCallback(() => onMediaReady?.(media.url), [media.url, onMediaReady]);
  const [missingUrl, setMissingUrl] = useState<string | null>(() => null);
  const previewMountedRef = useRef(false);
  const shouldLoadPreview = loadPreview && (!deferStartingPreview || previewMountedRef.current);
  useLayoutEffect(() => {
    previewMountedRef.current = shouldLoadPreview;
  }, [shouldLoadPreview]);
  if (!shouldLoadPreview) {
    return (
      <View style={[styles.previewPlaceholder, dark && styles.placeholderDark, { width, height }]}>
        <Text style={[styles.previewPlaceholderIcon, dark && styles.placeholderTextDark]}>
          {media.previewType === "video" ? "▶" : "▧"}
        </Text>
      </View>
    );
  }
  if (media.previewResolver === "imgurAlbum") {
    return (
      <ImgurAlbumPreview
        safety={safety}
        allowedImages={allowedImages}
        reveals={reveals}
        refreshVersion={refreshVersion}
        mediaUrl={media.url}
        media={media}
        width={width}
        height={height}
        blurred={blurred}
        dark={dark}
        imageSizePolicy={imageSizePolicy}
        onReady={onReady}
      />
    );
  }
  const variant =
    sizedUrl &&
    sizedUrl !== media.previewUrl &&
    (onlyCached || (sizedUrl !== missingUrl && !isMissingThumbnail(sizedUrl)))
      ? sizedUrl
      : undefined;
  const previewUrl = variant ?? media.previewUrl;
  if (media.previewType === "image" && hasMediaPreviewFailure(previewUrl)) {
    return <FailedMediaPreview media={media} width={width} height={height} dark={dark} />;
  }
  if (media.previewType === "video") {
    const previewUrl = getRefreshedVideoUrl(media.previewUrl, refreshVersion);
    const preview = (concealed = false, loaded?: (source: string) => void) => (
      <VideoThumbnailPreview
        url={previewUrl}
        width={width}
        height={height}
        dark={dark}
        sampleVideo={!!safety && !onlyCached}
        concealed={concealed}
        onReady={
          loaded
            ? () => {
                loaded(previewUrl);
                onReady();
              }
            : onReady
        }
        badge={<VideoBadge />}
      />
    );
    return (
      <View style={[styles.preview, { width, height }]}>
        {safety ? (
          <ImageSafetyGate
            key={previewUrl}
            video
            settings={safety}
            url={previewUrl}
            mediaUrl={media.url}
            allowedImages={allowedImages}
            reveals={reveals}
            refreshVersion={refreshVersion}
          >
            {preview}
          </ImageSafetyGate>
        ) : (
          preview()
        )}
      </View>
    );
  }
  // キャッシュ済みの代替画像も通常の取得時と同じ寸法判定を通す。
  const youtube = media.youtubePoster;
  const thumbnail = (
    <AdaptiveCachedMediaThumbnail
      safety={safety}
      onlyCached={onlyCached}
      allowedImages={allowedImages}
      reveals={reveals}
      refreshVersion={refreshVersion}
      mediaUrl={media.url}
      key={previewUrl}
      videoPoster={media.type === "video"}
      youtube={youtube}
      url={previewUrl}
      onMissing={
        variant && !onlyCached
          ? () => {
              rememberMissingThumbnail(variant);
              setMissingUrl(variant);
            }
          : undefined
      }
      width={width}
      height={height}
      blurred={blurred}
      dark={dark}
      imageSizePolicy={imageSizePolicy}
      onReady={onReady}
      fullScale={Boolean(youtube) || isYouTubeThumbnailUrl(media.url)}
      transition={Platform.OS === "android" ? 0 : 120}
    />
  );
  if (media.type !== "video" || youtube) return thumbnail;
  return (
    <View style={[styles.preview, { width, height }]}>
      {thumbnail}
      <VideoBadge />
    </View>
  );
});

const styles = StyleSheet.create({
  noPointerEvents: { pointerEvents: "none" },
  preview: { backgroundColor: "#000" },
  pendingPreview: { backgroundColor: "#e2e8f0" },
  previewAwaitingDimensions: { opacity: 0 },
  previewLoadingText: { color: "#64748b", fontSize: 10, fontWeight: "700", textAlign: "center" },
  albumPlaceholder: { alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: "#e2e8f0" },
  albumLoading: { color: "#475569", fontSize: 10, fontWeight: "700" },
  previewPlaceholder: { alignItems: "center", justifyContent: "center", backgroundColor: "#e2e8f0" },
  previewPlaceholderIcon: { color: "#64748b", fontSize: 30 },
  placeholderDark: { borderColor: "#475569", backgroundColor: "#202631" },
  placeholderTextDark: { color: "#cbd5e1" },
  videoBadge: {
    position: "absolute",
    right: 7,
    bottom: 7,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 5,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
  },
  videoBadgeText: { color: "#fff", fontSize: 10, fontWeight: "700" },
});
