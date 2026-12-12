/** 画像・動画一覧の拡大表示、前後移動、保存を共通のモーダルで提供する。 */
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  type LayoutChangeEvent,
  Modal,
  Animated as NativeAnimated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { CachedMediaImage } from "@/components/media/CachedMediaImage";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { getMediaFileName } from "@/functions/media/mediaFileName";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import { getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type { MediaSwipeDirection } from "@/functions/media/mediaViewerSwipe";
import { saveMedia } from "@/functions/media/saveMedia";
import { VideoViewer } from "./VideoViewer";
import { ZoomableImage } from "./ZoomableImage";

type Props = {
  mediaItems: MediaLink[];
  initialIndex: number;
  saveImmediately: boolean;
  saveDirectoryUri: string | null;
  imageSizePolicy: MediaImageSizePolicy;
  onClose: () => void;
};

type ViewerLayout = {
  width: number;
  height: number;
};

const COMPACT_VIEWER_MAX_WIDTH = 767;
const MOVE_CONTROLS_VISIBLE_DURATION_MS = 1_200;
const MOVE_CONTROLS_FADE_DURATION_MS = 180;
/**
 * ビューアー寸法の確定前から、黒画面ではなく明示的な読込状態を表示する。
 * @returns 画像取得中を示す画面。
 */
function ViewerLoadingState() {
  return (
    <View accessibilityLabel="画像を読み込み中" pointerEvents="none" style={styles.initialLoadingOverlay}>
      <View style={styles.initialLoadingBadge}>
        <ActivityIndicator color="#fff" />
        <Text style={styles.initialLoadingText}>画像を読み込み中…</Text>
      </View>
    </View>
  );
}

/**
 * 直接リンクされた画像・動画を全画面表示し、端末への保存操作を提供する。
 * @param props 表示対象メディア、保存方法、終了処理。
 * @returns 全画面メディアビューアー。
 */
export function MediaViewerModal({
  mediaItems,
  initialIndex,
  saveImmediately,
  saveDirectoryUri,
  imageSizePolicy,
  onClose,
}: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const compactMoveControls = Platform.OS !== "web" && windowWidth <= COMPACT_VIEWER_MAX_WIDTH;
  const startingIndex = Math.min(Math.max(initialIndex, 0), Math.max(mediaItems.length - 1, 0));
  const [currentIndex, setCurrentIndex] = useState(startingIndex);
  const [viewerLayout, setViewerLayout] = useState<ViewerLayout | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const listRef = useRef<FlatList<MediaLink>>(null);
  const moveControlsOpacity = useRef(new NativeAnimated.Value(1)).current;
  const moveControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moveControlsVisibleRef = useRef(true);
  const [moveControlsInteractive, setMoveControlsInteractive] = useState(true);
  const media = mediaItems[currentIndex] ?? mediaItems[0];

  /** スマホの移動ボタンを、ネイティブプレイヤー風の短いフェードで隠す。 */
  const hideMoveControls = useCallback(() => {
    if (!compactMoveControls || mediaItems.length <= 1) return;
    moveControlsVisibleRef.current = false;
    if (moveControlsTimerRef.current) {
      clearTimeout(moveControlsTimerRef.current);
      moveControlsTimerRef.current = null;
    }
    moveControlsOpacity.stopAnimation();
    NativeAnimated.timing(moveControlsOpacity, {
      toValue: 0,
      duration: MOVE_CONTROLS_FADE_DURATION_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMoveControlsInteractive(false);
    });
  }, [compactMoveControls, mediaItems.length, moveControlsOpacity]);

  /** スマホの移動ボタンを一時表示し、一定時間後に操作領域ごと隠す。 */
  const showMoveControls = useCallback(() => {
    if (!compactMoveControls || mediaItems.length <= 1) return;
    moveControlsVisibleRef.current = true;
    if (moveControlsTimerRef.current) clearTimeout(moveControlsTimerRef.current);
    moveControlsOpacity.stopAnimation();
    setMoveControlsInteractive(true);
    NativeAnimated.timing(moveControlsOpacity, {
      toValue: 1,
      duration: 100,
      useNativeDriver: true,
    }).start();
    moveControlsTimerRef.current = setTimeout(() => {
      hideMoveControls();
    }, MOVE_CONTROLS_VISIBLE_DURATION_MS);
  }, [compactMoveControls, hideMoveControls, mediaItems.length, moveControlsOpacity]);

  useEffect(() => {
    if (compactMoveControls) {
      showMoveControls();
    } else {
      moveControlsVisibleRef.current = true;
      moveControlsOpacity.setValue(1);
      setMoveControlsInteractive(true);
    }
    return () => {
      if (moveControlsTimerRef.current) clearTimeout(moveControlsTimerRef.current);
      moveControlsOpacity.stopAnimation();
    };
  }, [compactMoveControls, moveControlsOpacity, showMoveControls]);

  /**
   * ビューアーの実寸を各カルーセルページへ反映する。
   * @param event ビューアー領域の計測結果。
   */
  const handleViewerLayout = (event: LayoutChangeEvent) => {
    const width = Math.round(event.nativeEvent.layout.width);
    const height = Math.round(event.nativeEvent.layout.height);
    if (width <= 0 || height <= 0) return;
    setViewerLayout((current) => {
      if (current?.width === width && current.height === height) return current;
      return { width, height };
    });
  };

  /**
   * 指定したメディアへスライドし、保存結果の表示を消す。
   * @param index 遷移先のメディアの添字。
   */
  const moveTo = useCallback(
    (index: number) => {
      if (saving || index < 0 || index >= mediaItems.length) return;
      showMoveControls();
      setCurrentIndex(index);
      setMessage(null);
      if (Platform.OS === "web") listRef.current?.scrollToIndex({ index, animated: true });
    },
    [mediaItems.length, saving, showMoveControls],
  );

  /**
   * 現在位置を基準に、横スワイプ方向のメディアへ移動する。
   * @param direction 次へは1、前へは-1。
   */
  const handleMediaSwipe = useCallback(
    (direction: MediaSwipeDirection) => moveTo(currentIndex + direction),
    [currentIndex, moveTo],
  );

  /** 画像・動画への短いタップで、スマホの移動ボタン表示を切り替える。 */
  const toggleMoveControls = useCallback(() => {
    if (moveControlsVisibleRef.current) {
      hideMoveControls();
    } else {
      showMoveControls();
    }
  }, [hideMoveControls, showMoveControls]);

  /**
   * 横スワイプ終了時の表示位置を現在のメディアへ反映する。
   * @param event カルーセルの最終スクロール位置。
   */
  const handleSwipeEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(event.nativeEvent.contentOffset.x / Math.max(viewerLayout?.width ?? 1, 1));
    setCurrentIndex(Math.min(Math.max(index, 0), mediaItems.length - 1));
    setMessage(null);
    showMoveControls();
  };

  /** 表示中のメディアを端末へ保存し、結果を画面へ表示する。 */
  const handleSave = async () => {
    if (!media) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveMedia(media, { saveImmediately, directoryUri: saveDirectoryUri });
      setMessage(
        result === "saved" ? "保存しました" : result === "opened" ? "保存できる画面をブラウザで開きました" : null,
      );
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "保存できませんでした");
    } finally {
      setSaving(false);
    }
  };

  /**
   * 元URLを外部アプリで開き、起動に失敗した場合はビューアー内へ理由を表示する。
   * @param targetUrl 外部アプリへ渡すHTTP(S) URL。
   */
  const handleOpenExternal = async (targetUrl: string) => {
    setMessage(null);
    try {
      await openExternalUrl(targetUrl);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "元URLを外部で開けませんでした");
    }
  };

  if (!media) return null;

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.container}>
        <StatusBar style="light" />
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="メディアビューアーを閉じる"
              hitSlop={12}
              onPress={onClose}
              style={[styles.headerButton, styles.closeButton]}
            >
              <Text
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                minimumFontScale={0.8}
                numberOfLines={1}
                style={styles.headerButtonText}
              >
                × 閉じる
              </Text>
            </Pressable>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              minimumFontScale={0.75}
              numberOfLines={1}
              style={styles.title}
            >
              {media.displayName || getMediaFileName(media)}
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void handleSave()}
              style={[styles.headerButton, styles.saveButton, saving && styles.disabled]}
            >
              {saving ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={styles.saveText}>
                  保存
                </Text>
              )}
            </Pressable>
          </View>

          <View onLayout={handleViewerLayout} onTouchStart={toggleMoveControls} style={styles.viewer}>
            {viewerLayout ? (
              Platform.OS === "web" ? (
                <FlatList
                  key={`${viewerLayout.width}x${viewerLayout.height}`}
                  ref={listRef}
                  horizontal
                  pagingEnabled
                  decelerationRate="fast"
                  disableIntervalMomentum
                  data={mediaItems}
                  initialScrollIndex={currentIndex}
                  keyExtractor={(item, index) => `${item.url}:${index}`}
                  getItemLayout={(_, index) => ({
                    length: viewerLayout.width,
                    offset: viewerLayout.width * index,
                    index,
                  })}
                  initialNumToRender={1}
                  maxToRenderPerBatch={2}
                  onMomentumScrollEnd={handleSwipeEnd}
                  scrollEnabled={!saving}
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={viewerLayout.width}
                  style={styles.carousel}
                  windowSize={3}
                  renderItem={({ item, index }) => (
                    <View style={{ width: viewerLayout.width, height: viewerLayout.height }}>
                      {item.type === "video" && index === currentIndex ? (
                        <VideoViewer height={viewerLayout.height} url={getMediaRequestUrl(item.previewUrl)} />
                      ) : item.type === "video" ? (
                        <View style={styles.inactiveVideo}>
                          <Text style={styles.inactiveVideoIcon}>▶</Text>
                        </View>
                      ) : Math.abs(index - currentIndex) <= 1 ? (
                        <CachedMediaImage
                          url={item.previewUrl}
                          recyclingKey={item.url}
                          autoplay={index === currentIndex}
                          contentFit="contain"
                          imageSizePolicy={imageSizePolicy}
                          priority={index === currentIndex ? "high" : "low"}
                          statusVariant="dark"
                          style={styles.media}
                        />
                      ) : (
                        <View style={styles.inactiveImage} />
                      )}
                    </View>
                  )}
                />
              ) : media.type === "video" ? (
                <VideoViewer
                  height={viewerLayout.height}
                  onSwipe={handleMediaSwipe}
                  url={getMediaRequestUrl(media.previewUrl)}
                />
              ) : (
                <ZoomableImage
                  height={viewerLayout.height}
                  item={media}
                  imageSizePolicy={imageSizePolicy}
                  onSwipe={handleMediaSwipe}
                  width={viewerLayout.width}
                />
              )
            ) : (
              <ViewerLoadingState />
            )}
            {mediaItems.length > 1 && (
              <NativeAnimated.View
                accessibilityElementsHidden={compactMoveControls && !moveControlsInteractive}
                importantForAccessibility={
                  compactMoveControls && !moveControlsInteractive ? "no-hide-descendants" : "auto"
                }
                pointerEvents={compactMoveControls && !moveControlsInteractive ? "none" : "box-none"}
                style={[styles.moveControls, { opacity: moveControlsOpacity }]}
              >
                <Pressable
                  accessibilityLabel="前のメディア"
                  disabled={saving || currentIndex === 0}
                  hitSlop={8}
                  onPress={() => moveTo(currentIndex - 1)}
                  onTouchStart={(event) => event.stopPropagation()}
                  style={[
                    styles.previousButton,
                    styles.moveButton,
                    compactMoveControls && styles.compactMoveButton,
                    compactMoveControls && styles.compactPreviousButton,
                    currentIndex === 0 && styles.hiddenButton,
                    saving && styles.disabled,
                  ]}
                >
                  <Text style={[styles.moveButtonText, compactMoveControls && styles.compactMoveButtonText]}>‹</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="次のメディア"
                  disabled={saving || currentIndex === mediaItems.length - 1}
                  hitSlop={8}
                  onPress={() => moveTo(currentIndex + 1)}
                  onTouchStart={(event) => event.stopPropagation()}
                  style={[
                    styles.nextButton,
                    styles.moveButton,
                    compactMoveControls && styles.compactMoveButton,
                    compactMoveControls && styles.compactNextButton,
                    currentIndex === mediaItems.length - 1 && styles.hiddenButton,
                    saving && styles.disabled,
                  ]}
                >
                  <Text style={[styles.moveButtonText, compactMoveControls && styles.compactMoveButtonText]}>›</Text>
                </Pressable>
              </NativeAnimated.View>
            )}
          </View>

          <View style={styles.footer}>
            {message && <Text style={styles.message}>{message}</Text>}
            <View style={styles.footerActions}>
              {mediaItems.length > 1 && (
                <View style={[styles.counter, styles.noPointerEvents]}>
                  <Text style={styles.counterText}>
                    {currentIndex + 1} / {mediaItems.length}
                  </Text>
                </View>
              )}
              <Pressable
                accessibilityRole="link"
                onPress={() => void handleOpenExternal(media.sourceUrl ?? media.url)}
                style={styles.external}
              >
                <Text style={styles.externalText}>元URLを外部で開く</Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  noPointerEvents: { pointerEvents: "none" },
  container: { flex: 1, backgroundColor: "#020617" },
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#334155",
  },
  headerButton: { minWidth: 72, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  closeButton: { minWidth: 88, backgroundColor: "#172033" },
  headerButtonText: { color: "#93c5fd", fontWeight: "700" },
  title: { flex: 1, minWidth: 0, color: "#e2e8f0", fontSize: 13, textAlign: "center" },
  saveButton: { backgroundColor: "#2563eb" },
  saveText: { color: "#fff", fontWeight: "700" },
  disabled: { opacity: 0.55 },
  viewer: { position: "relative", flex: 1, backgroundColor: "#000" },
  carousel: { flex: 1 },
  initialLoadingOverlay: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#000" },
  initialLoadingBadge: {
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 16,
    borderRadius: 12,
    backgroundColor: "rgba(0, 0, 0, 0.68)",
  },
  initialLoadingText: { color: "#fff", fontSize: 15, fontWeight: "600" },
  media: { width: "100%", height: "100%" },
  inactiveVideo: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#020617" },
  inactiveVideoIcon: { color: "#64748b", fontSize: 42 },
  inactiveImage: { flex: 1, backgroundColor: "#020617" },
  moveControls: { ...StyleSheet.absoluteFill, pointerEvents: "box-none" },
  moveButton: {
    position: "absolute",
    top: "50%",
    width: 48,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -32,
    borderRadius: 10,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
  },
  previousButton: { left: 10 },
  nextButton: { right: 10 },
  compactMoveButton: {
    width: 36,
    height: 48,
    marginTop: -24,
    borderRadius: 18,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
  },
  compactPreviousButton: { left: 5 },
  compactNextButton: { right: 5 },
  hiddenButton: { opacity: 0 },
  moveButtonText: { color: "#fff", fontSize: 42, lineHeight: 44 },
  compactMoveButtonText: { fontSize: 32, lineHeight: 34, opacity: 0.78 },
  footer: { minHeight: 66, alignItems: "center", justifyContent: "center", gap: 5, padding: 8 },
  footerActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  counter: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: "#172033",
  },
  counterText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  message: { color: "#e2e8f0", fontSize: 12 },
  external: { paddingHorizontal: 14, paddingVertical: 7 },
  externalText: { color: "#93c5fd", fontSize: 12, textDecorationLine: "underline" },
});
