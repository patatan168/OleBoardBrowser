/** プレビュー画像の取得制限、キャッシュと表示状態を管理する。 */
import {
  Image,
  type ImageErrorEventData,
  type ImageProgressEventData,
  type ImageProps,
  type ImageSource,
} from "expo-image";
import {
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type GestureResponderEvent, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useMediaPreviewCacheReady } from "@/components/media/MediaPreviewCacheProvider";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import {
  formatMediaImageSizeBlockReason,
  type MediaImageSizeDecision,
  type MediaImageSizePolicy,
} from "@/functions/media/mediaImageSizePolicy";
import { probeMediaImageSize } from "@/functions/media/mediaImageSizeProbe";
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
  isImgurPreviewUrl,
  rememberMediaPreviewFailure,
} from "@/functions/media/mediaPreviewFailureMemory";
import { ImageLoadingOverlay } from "./ImageLoadingOverlay";
import { MediaPreviewPressContext } from "./MediaPreviewPressable";

type Props = Omit<ImageProps, "source"> & {
  /** 静止画を表示できても、アニメーション判定中は読み込み表示を保つ。 */
  awaitingAnimation?: boolean;
  imageStyle?: ImageProps["style"];
  imageSizePolicy?: MediaImageSizePolicy;
  onPreviewReady?: () => void;
  onPreviewSettled?: () => void;
  preserveDisplayOnSourceChange?: boolean;
  /** URLごとにマウントする一覧プレビューで、初回の画像エラーから一度だけ即時再取得する。 */
  retryImgurPreview?: boolean;
  /** 転送中の画像に、取得したバイト数を表示する。 */
  showLoadingProgress?: boolean;
  showLoadingStatus?: boolean;
  sourceResolver?: (url: string) => Promise<string | ImageSource>;
  statusVariant?: "light" | "dark";
  url: string;
};

type LoadState = "loading" | "loaded" | "error" | "canceled";
type UrlLoadState = { url: string; state: LoadState };
type SizeGateState = { key: string } & (
  | { decision: MediaImageSizeDecision; pending?: never }
  | { decision: null; pending: "cache" | "probe" }
);
type ResolvedSourceState = { source: string | ImageSource; url: string };

const UNLIMITED_IMAGE_SIZE_POLICY: MediaImageSizePolicy = { maximumBytes: null, allowUnknownSize: true };
const PROGRESS_UPDATE_INTERVAL_MS = 250;
const UNKNOWN_SIZE_GRACE_MS = 750;
const PROGRESS_LINE_HEIGHT = 15;
const BYTES_PER_HUNDREDTH_MB = 10_000;
const IMAGE_SIZE_OVERRIDE_HINT = "設定した上限をこの画像だけ無視します";
type LoadingProgressHandle = { update: (event: ImageProgressEventData) => void };

/** 数値が出る前から行の高さを確保し、読み込み文言の位置を固定する。 */
function ImageLoadingProgressText({ dark, ref }: { dark: boolean; ref: Ref<LoadingProgressHandle> }) {
  const [label, setLabel] = useState<string | null>(null);
  const lastUpdate = useRef({ at: Number.NEGATIVE_INFINITY, loaded: -1, total: -1 });
  const unknownSizeSince = useRef<number | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      update(event) {
        if (!Number.isFinite(event.loaded) || event.loaded <= 0) return;
        const previous = lastUpdate.current;
        const now = performance.now();
        const hasTotal = Number.isFinite(event.total) && event.total >= event.loaded;
        if (hasTotal) {
          unknownSizeSince.current = null;
        } else {
          // 次の取得通知で判定し、短い取得に「不明」が一瞬出るのを避ける。
          unknownSizeSince.current ??= now;
          if (now - unknownSizeSince.current < UNKNOWN_SIZE_GRACE_MS) return;
        }
        const totalBecameKnown = hasTotal && previous.total < 0;
        if (!totalBecameKnown && now - previous.at < PROGRESS_UPDATE_INTERVAL_MS) return;

        const loaded = Math.round(event.loaded / BYTES_PER_HUNDREDTH_MB);
        const total = hasTotal ? Math.round(event.total / BYTES_PER_HUNDREDTH_MB) : -1;
        if (loaded === previous.loaded && total === previous.total) return;

        lastUpdate.current = { at: now, loaded, total };
        const received = `${(loaded / 100).toFixed(2)}MB`;
        const expected = total < 0 ? "不明" : `${(total / 100).toFixed(2)}MB`;
        setLabel(`${received} / ${expected}`);
      },
    }),
    [],
  );
  return (
    <Text
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      numberOfLines={1}
      style={[
        styles.loadingText,
        { height: Math.ceil(PROGRESS_LINE_HEIGHT * PixelRatio.getFontScale()) },
        dark && styles.loadingTextDark,
      ]}
    >
      {label ?? "\u00a0"}
    </Text>
  );
}

/**
 * 容量制御されたプレビューキャッシュを優先し、拒否画像はタップされた場合だけ取得する。
 * @param props 画像URL、内側画像のスタイル、任意のネイティブキャッシュ方針、expo-imageの表示属性。
 * @returns キャッシュ対応画像。
 */
export function CachedMediaImage({
  autoplay = false,
  awaitingAnimation = false,
  cachePolicy = "disk",
  imageStyle,
  imageSizePolicy = UNLIMITED_IMAGE_SIZE_POLICY,
  preserveDisplayOnSourceChange = false,
  retryImgurPreview = false,
  showLoadingProgress = false,
  showLoadingStatus = true,
  sourceResolver,
  statusVariant = "light",
  url,
  onError,
  onDisplay,
  onLoad,
  onLoadStart,
  onProgress,
  onPreviewReady,
  onPreviewSettled,
  placeholder,
  style,
  ...imageProps
}: Props) {
  const cacheReady = useMediaPreviewCacheReady();
  const registerPreviewPress = useContext(MediaPreviewPressContext);
  const [urlLoadState, setUrlLoadState] = useState<UrlLoadState>({
    url,
    state: hasMediaPreviewFailure(url) ? "error" : "loading",
  });
  const [isRetry, setIsRetry] = useState(false);
  const progressTextRef = useRef<LoadingProgressHandle>(null);
  const imageRef = useRef<Image | null>(null);
  const previousAutoplayRef = useRef(false);
  const hasDisplayedRef = useRef(false);
  const successfulLoadRef = useRef<object | null>(null);
  const onPreviewReadyRef = useRef(onPreviewReady);
  onPreviewReadyRef.current = onPreviewReady;
  const onPreviewSettledRef = useRef(onPreviewSettled);
  onPreviewSettledRef.current = onPreviewSettled;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  /** サイズ確認・サムネイル生成・本体取得の失敗を同じ表示へ反映する。 */
  const failPreview = useCallback(
    (event: ImageErrorEventData, manualRetryOnly: boolean) => {
      rejectMediaPreviewCache(url);
      rememberMediaPreviewFailure(url, manualRetryOnly);
      setUrlLoadState({ url, state: "error" });
      onPreviewSettledRef.current?.();
      onErrorRef.current?.(event);
    },
    [url],
  );
  const sizeGateKey = `${url}|${imageSizePolicy.maximumBytes ?? "unlimited"}|${imageSizePolicy.allowUnknownSize}`;
  const [sizeGate, setSizeGate] = useState<SizeGateState>(() =>
    imageSizePolicy.maximumBytes === null || hasMediaPreviewCache(url)
      ? { key: sizeGateKey, decision: { allowed: true, byteLength: null, reason: "allowed" } }
      : { key: sizeGateKey, decision: null, pending: "cache" },
  );
  const [sizeOverrideKey, setSizeOverrideKey] = useState<string | null>(null);
  const [resolvedSource, setResolvedSource] = useState<ResolvedSourceState | null>(null);
  const currentSizeDecision = sizeGate.key === sizeGateKey ? sizeGate.decision : null;
  const maximumBytes = imageSizePolicy.maximumBytes;
  const allowUnknownSize = imageSizePolicy.allowUnknownSize;
  const sizeLimitOverridden = sizeOverrideKey === sizeGateKey;

  useEffect(() => {
    if (maximumBytes === null || sizeLimitOverridden || hasMediaPreviewCache(url)) {
      setSizeGate((current) =>
        current.key === sizeGateKey && current.decision?.allowed
          ? current
          : { key: sizeGateKey, decision: { allowed: true, byteLength: null, reason: "allowed" } },
      );
      return;
    }
    if (hasMediaPreviewFailure(url)) return;
    const controller = new AbortController();
    let active = true;
    // ディスク照会中は容量確認の表示を出さず、未保存と判明した画像だけ配信元へ問い合わせる。
    setSizeGate((current) =>
      current.key === sizeGateKey && current.pending === "cache"
        ? current
        : { key: sizeGateKey, decision: null, pending: "cache" },
    );
    void checkMediaPreviewCache(url)
      .then(async (cached) => {
        if (!active) return;
        if (cached) {
          setSizeGate({ key: sizeGateKey, decision: { allowed: true, byteLength: null, reason: "allowed" } });
          return;
        }
        setSizeGate({ key: sizeGateKey, decision: null, pending: "probe" });
        const decision = await probeMediaImageSize(url, { maximumBytes, allowUnknownSize }, controller.signal);
        if (!active) return;
        setSizeGate({ key: sizeGateKey, decision });
        if (!decision.allowed) onPreviewSettledRef.current?.();
      })
      .catch((reason) => {
        if (active && shouldStopMediaAutoRetry(reason)) failPreview({ error: String(reason) }, true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [allowUnknownSize, failPreview, maximumBytes, sizeGateKey, sizeLimitOverridden, url]);

  useEffect(() => {
    if (!currentSizeDecision?.allowed || !sourceResolver || hasMediaPreviewFailure(url)) return;
    let active = true;
    void sourceResolver(url)
      .then((nextSource) => {
        if (active) setResolvedSource({ source: nextSource, url });
      })
      .catch((reason) => {
        if (!active) return;
        if (shouldStopMediaAutoRetry(reason)) {
          failPreview({ error: String(reason) }, true);
          return;
        }
        setResolvedSource({ source: getMediaPreviewImageSource(url), url });
      });
    return () => {
      active = false;
    };
  }, [currentSizeDecision?.allowed, failPreview, sourceResolver, url]);

  const source = useMemo<string | ImageSource | null>(() => {
    if (!currentSizeDecision?.allowed) return null;
    if (sourceResolver) return resolvedSource?.url === url ? resolvedSource.source : null;
    // 初期化前からproxy/headerを適用し、完了時だけ永続化された修復キーを再解決する。
    void cacheReady;
    return getMediaPreviewImageSource(url);
  }, [cacheReady, currentSizeDecision?.allowed, resolvedSource, sourceResolver, url]);
  const loadIdentity = useMemo(() => ({ url, source, isRetry }), [url, source, isRetry]);
  const activeLoad = useRef<typeof loadIdentity | null>(null);
  useLayoutEffect(() => {
    activeLoad.current = loadIdentity;
    return () => {
      activeLoad.current = null;
    };
  }, [loadIdentity]);
  const loadState = urlLoadState.url === url ? urlLoadState.state : hasMediaPreviewFailure(url) ? "error" : "loading";
  const checkingSize = currentSizeDecision === null;
  const sizeBlocked = currentSizeDecision?.allowed === false;
  const loadingStatusVisible =
    showLoadingStatus && loadState === "loading" && !(preserveDisplayOnSourceChange && hasDisplayedRef.current);
  const loadingCancelable = showLoadingStatus && loadState === "loading" && !checkingSize && !sizeBlocked;
  const showsDownloadProgress = showLoadingProgress && loadingStatusVisible && !checkingSize && !sizeBlocked;
  /** 同じ試行の転送通知だけを読み込み文言へ渡し、既存の通知先にも届ける。 */
  const handleProgress = useCallback(
    (event: ImageProgressEventData) => {
      if (activeLoad.current !== loadIdentity) return;
      progressTextRef.current?.update(event);
      onProgress?.(event);
    },
    [loadIdentity, onProgress],
  );
  /**
   * 現在URLの表示状態だけを更新し、利用者による中断を保持する。
   * @param state 現在URLへ反映する表示状態。
   */
  const markLoadState = useCallback(
    (state: LoadState) => {
      setUrlLoadState((current) =>
        current.url === url && (current.state === state || current.state === "canceled") ? current : { url, state },
      );
    },
    [url],
  );

  /** 同じ画像の読み込み通知と表示通知で、内部状態と待機列を一度だけ更新する。 */
  const markLoadSucceeded = () => {
    if (successfulLoadRef.current === loadIdentity) return;
    successfulLoadRef.current = loadIdentity;
    hasDisplayedRef.current = true;
    forgetMediaPreviewFailure(url);
    rememberMediaPreviewCache(url);
    markLoadState("loaded");
    onPreviewReadyRef.current?.();
    onPreviewSettledRef.current?.();
  };

  /** 現在の画像だけサイズ制限を一時解除して取得する。 */
  const overrideSizeLimit = useCallback(() => {
    setSizeOverrideKey(sizeGateKey);
    setSizeGate({ key: sizeGateKey, decision: { allowed: true, byteLength: null, reason: "allowed" } });
    markLoadState("loading");
  }, [markLoadState, sizeGateKey]);

  const sizeBlockReason = sizeBlocked ? formatMediaImageSizeBlockReason(currentSizeDecision, imageSizePolicy) : null;
  const sizeBlockActionLabel = sizeBlockReason ? `画像を取得しません。${sizeBlockReason}。タップして取得` : undefined;
  useLayoutEffect(() => {
    if (!registerPreviewPress || !sizeBlockActionLabel) return;
    return registerPreviewPress({
      label: sizeBlockActionLabel,
      hint: IMAGE_SIZE_OVERRIDE_HINT,
      onPress: overrideSizeLimit,
    });
  }, [registerPreviewPress, sizeBlockActionLabel, overrideSizeLimit]);

  useEffect(() => {
    // SDK 57で再生・停止のメソッドが提供されるのはAndroidとiOS。
    if (Platform.OS !== "android" && Platform.OS !== "ios") return;
    const wasAutoplay = previousAutoplayRef.current;
    previousAutoplayRef.current = autoplay;
    // 一覧の静止画像はautoplay=falseのnative propだけで制御し、無意味な停止命令を送らない。
    if (!autoplay && !wasAutoplay) return;
    const image = imageRef.current;
    if (!image) return;
    if (autoplay && loadState === "loaded") {
      void image.startAnimating();
      return;
    }
    void image.stopAnimating();
  }, [autoplay, loadState]);

  /** 読み込み中の画像表示を取り外し、親の長押し操作へ伝播させずに取得を中断する。 */
  const cancelLoading = () => {
    if (loadState !== "loading" || activeLoad.current !== loadIdentity) return;
    activeLoad.current = null;
    rejectMediaPreviewCache(url);
    markLoadState("canceled");
    onPreviewSettledRef.current?.();
  };
  const darkStatus = statusVariant === "dark";
  const SizeLimitStatus = registerPreviewPress ? View : Pressable;
  const sizeLimitStatusProps = registerPreviewPress
    ? {}
    : {
        accessibilityHint: IMAGE_SIZE_OVERRIDE_HINT,
        accessibilityLabel: sizeBlockActionLabel,
        accessibilityRole: "button" as const,
        onPress: (event: GestureResponderEvent) => {
          event.stopPropagation();
          overrideSizeLimit();
        },
      };
  return (
    <View
      accessibilityHint={loadingStatusVisible ? "長押しで取得を中断します" : undefined}
      accessibilityLabel={loadingStatusVisible ? "画像を読み込み中" : undefined}
      accessibilityRole={loadingStatusVisible && Platform.OS !== "web" ? "button" : undefined}
      style={[styles.container, darkStatus && styles.containerDark, style]}
    >
      {source && loadState !== "canceled" && loadState !== "error" ? (
        <Image
          key={isRetry ? "retry" : undefined}
          ref={imageRef}
          recyclingKey={preserveDisplayOnSourceChange ? undefined : url}
          {...imageProps}
          autoplay={autoplay && loadState === "loaded"}
          cachePolicy={cachePolicy}
          onProgress={showsDownloadProgress || onProgress ? handleProgress : undefined}
          placeholder={placeholder}
          onDisplay={() => {
            if (activeLoad.current !== loadIdentity) return;
            markLoadSucceeded();
            onDisplay?.();
          }}
          onError={(event) => {
            if (activeLoad.current !== loadIdentity) return;
            activeLoad.current = null;
            const manualRetryOnly = shouldStopMediaAutoRetry(event);
            if (!manualRetryOnly && !isRetry && retryImgurPreview && isImgurPreviewUrl(url)) {
              setIsRetry(true);
              return;
            }
            failPreview(event, manualRetryOnly);
          }}
          onLoad={(event) => {
            if (activeLoad.current !== loadIdentity) return;
            markLoadSucceeded();
            onLoad?.(event);
          }}
          onLoadStart={() => {
            if (activeLoad.current !== loadIdentity) return;
            // ローカル画像は再利用時にonLoadが来ない場合があるため、表示済み状態を維持する。
            setUrlLoadState((current) =>
              current.url === url &&
              (current.state === "loading" || current.state === "loaded" || current.state === "canceled")
                ? current
                : { url, state: "loading" },
            );
            onLoadStart?.();
          }}
          source={source}
          style={[StyleSheet.absoluteFill, imageStyle]}
        />
      ) : null}
      {loadState === "loading" && sizeGate.key === sizeGateKey && sizeGate.pending === "probe" ? (
        <View pointerEvents="none" style={[styles.status, darkStatus && styles.statusDark]}>
          <Text style={[styles.loadingText, darkStatus && styles.loadingTextDark]}>画像サイズを確認中…</Text>
        </View>
      ) : null}
      {sizeBlockReason !== null ? (
        <SizeLimitStatus
          {...sizeLimitStatusProps}
          style={[
            styles.status,
            styles.canceledStatus,
            darkStatus && styles.canceledStatusDark,
            registerPreviewPress && { pointerEvents: "none" },
          ]}
        >
          <Text style={[styles.canceledTitle, darkStatus && styles.canceledTitleDark]}>画像を取得しません</Text>
          <Text style={[styles.loadingHint, darkStatus && styles.loadingHintDark]}>{sizeBlockReason}</Text>
          <Text style={[styles.loadingHint, darkStatus && styles.loadingHintDark]}>タップして取得</Text>
        </SizeLimitStatus>
      ) : null}
      {loadingStatusVisible && !checkingSize && !sizeBlocked ? (
        <View pointerEvents="none" style={[styles.status, darkStatus && styles.statusDark]}>
          <Text style={[styles.loadingText, darkStatus && styles.loadingTextDark]}>画像を読み込み中…</Text>
          {showsDownloadProgress ? (
            <ImageLoadingProgressText key={isRetry ? "retry" : "initial"} ref={progressTextRef} dark={darkStatus} />
          ) : null}
          <Text style={[styles.loadingHint, darkStatus && styles.loadingHintDark]}>長押しで中断</Text>
        </View>
      ) : null}
      {awaitingAnimation &&
      !loadingStatusVisible &&
      !checkingSize &&
      !sizeBlocked &&
      (loadState === "loaded" || loadState === "loading") ? (
        <ImageLoadingOverlay />
      ) : null}
      {loadState === "canceled" ? (
        <View
          accessibilityLabel="画像の読み込みを中断しました"
          accessibilityLiveRegion="polite"
          pointerEvents="none"
          style={[styles.status, styles.canceledStatus, darkStatus && styles.canceledStatusDark]}
        >
          <Text style={[styles.canceledTitle, darkStatus && styles.canceledTitleDark]}>読み込みを中断しました</Text>
        </View>
      ) : null}
      {loadState === "error" ? (
        <View
          accessibilityLabel="画像を表示できません。削除済み、または取得に失敗しました"
          accessibilityLiveRegion="polite"
          pointerEvents="none"
          style={[styles.status, styles.errorStatus, darkStatus && styles.errorStatusDark]}
        >
          <Text style={[styles.errorIcon, darkStatus && styles.errorTextDark]}>!</Text>
          <Text style={[styles.errorTitle, darkStatus && styles.errorTextDark]}>画像を表示できません</Text>
          <Text style={[styles.errorDetail, darkStatus && styles.errorDetailDark]}>削除済み、または取得失敗</Text>
        </View>
      ) : null}
      {loadingCancelable ? (
        <GestureDetector gesture={Gesture.LongPress().minDuration(400).runOnJS(true).onStart(cancelLoading)}>
          <View accessible={false} style={StyleSheet.absoluteFill} />
        </GestureDetector>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "hidden", backgroundColor: "#cbd5e1" },
  containerDark: { backgroundColor: "#000" },
  status: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
    backgroundColor: "rgba(241, 245, 249, 0.94)",
  },
  statusDark: { backgroundColor: "rgba(15, 23, 42, 0.9)" },
  loadingText: { color: "#475569", fontSize: 10, fontWeight: "700", textAlign: "center" },
  loadingTextDark: { color: "#e2e8f0" },
  loadingHint: { color: "#64748b", fontSize: 9, textAlign: "center" },
  loadingHintDark: { color: "#cbd5e1" },
  canceledStatus: { backgroundColor: "rgba(226, 232, 240, 0.96)" },
  canceledStatusDark: { backgroundColor: "rgba(30, 41, 59, 0.94)" },
  canceledTitle: { color: "#475569", fontSize: 10, fontWeight: "800", textAlign: "center" },
  canceledTitleDark: { color: "#e2e8f0" },
  errorStatus: { backgroundColor: "rgba(254, 226, 226, 0.96)" },
  errorStatusDark: { backgroundColor: "rgba(69, 10, 10, 0.94)" },
  errorIcon: {
    width: 20,
    height: 20,
    color: "#b91c1c",
    fontSize: 14,
    fontWeight: "900",
    lineHeight: 18,
    textAlign: "center",
    borderWidth: 2,
    borderColor: "#b91c1c",
    borderRadius: 10,
  },
  errorTitle: { color: "#991b1b", fontSize: 10, fontWeight: "800", textAlign: "center" },
  errorDetail: { color: "#b91c1c", fontSize: 9, textAlign: "center" },
  errorTextDark: { color: "#fecaca", borderColor: "#fca5a5" },
  errorDetailDark: { color: "#fca5a5" },
});
