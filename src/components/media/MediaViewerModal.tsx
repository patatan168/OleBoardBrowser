/** 画像・動画一覧の拡大表示、前後移動、保存を共通のモーダルで提供する。 */
import { NavigationBar } from "expo-navigation-bar";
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
import { temporarilyAllowViewerRotation } from "@/functions/settings/screenOrientation";
import {
  DEFAULT_ADJUSTMENTS,
  getImageAdjustmentStyle,
  ImageAdjustmentControls,
  ImagePresentation,
  rotateImage,
} from "./ImageAdjustments";
import { useViewerControls } from "./useViewerControls";
import { VideoViewer } from "./VideoViewer";
import { ViewerIcon } from "./ViewerIcon";
import { ZoomableImage } from "./ZoomableImage";

type Props = {
  mediaItems: readonly MediaLink[];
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
  const messageRevision = useRef(0);
  const [message, setMessage] = useState<string | null>(null);
  const listRef = useRef<FlatList<MediaLink>>(null);
  const media = mediaItems[currentIndex] ?? mediaItems[0];
  const [mode, setMode] = useState<"view" | "menu" | "edit" | "fullscreen">("view");
  const fullscreen = mode === "fullscreen";
  const menuOpen = mode === "menu";
  const editing = mode === "edit";
  const { moveControlsOpacity, moveControlsInteractive, showMoveControls, toggleMoveControls } = useViewerControls(
    !fullscreen && compactMoveControls && mediaItems.length > 1,
  );
  const [adjustments, setAdjustments] = useState(DEFAULT_ADJUSTMENTS);
  useEffect(temporarilyAllowViewerRotation, []);

  /** メディア間で画像補正や全画面表示を引き継がない。 */
  const selectMedia = useCallback((index: number) => {
    messageRevision.current++;
    setCurrentIndex(index);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setMode("view");
    setMessage(null);
  }, []);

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
      if (saving || fullscreen || index < 0 || index >= mediaItems.length) return;
      showMoveControls();
      selectMedia(index);
      if (Platform.OS === "web") listRef.current?.scrollToIndex({ index, animated: true });
    },
    [fullscreen, mediaItems.length, saving, selectMedia, showMoveControls],
  );

  /**
   * 現在位置を基準に、横スワイプ方向のメディアへ移動する。
   * @param direction 次へは1、前へは-1。
   */
  const handleMediaSwipe = useCallback(
    (direction: MediaSwipeDirection) => moveTo(currentIndex + direction),
    [currentIndex, moveTo],
  );

  /**
   * 横スワイプ終了時の表示位置を現在のメディアへ反映する。
   * @param event カルーセルの最終スクロール位置。
   */
  const handleSwipeEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(event.nativeEvent.contentOffset.x / Math.max(viewerLayout?.width ?? 1, 1));
    if (index !== currentIndex) selectMedia(Math.min(Math.max(index, 0), mediaItems.length - 1));
    showMoveControls();
  };

  /** 表示中のメディアを端末へ保存し、結果を画面へ表示する。 */
  const handleSave = async () => {
    if (!media) return;
    const revision = ++messageRevision.current;
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveMedia(media, { saveImmediately, directoryUri: saveDirectoryUri });
      if (revision !== messageRevision.current) return;
      setMessage(
        result === "saved" ? "保存しました" : result === "opened" ? "保存できる画面をブラウザで開きました" : null,
      );
    } catch (reason) {
      if (revision !== messageRevision.current) return;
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
    const revision = ++messageRevision.current;
    setMessage(null);
    try {
      await openExternalUrl(targetUrl);
    } catch (reason) {
      if (revision !== messageRevision.current) return;
      setMessage(reason instanceof Error ? reason.message : "元URLを外部で開けませんでした");
    }
  };

  if (!media) return null;
  /** 戻る操作では重なっている操作欄から順に閉じる。 */
  const handleBack = () => {
    if (mode === "view") onClose();
    else setMode("view");
  };

  return (
    <Modal
      visible
      animationType="fade"
      hardwareAccelerated
      supportedOrientations={["portrait", "portrait-upside-down", "landscape"]}
      onRequestClose={handleBack}
    >
      <GestureHandlerRootView style={styles.container}>
        <StatusBar style="light" hidden={fullscreen ? true : undefined} />
        {fullscreen && <NavigationBar hidden />}
        <SafeAreaView edges={fullscreen ? [] : undefined} style={styles.container}>
          <View style={[styles.header, fullscreen && styles.hidden]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="メディアビューアーを閉じる"
              onPress={onClose}
              style={styles.headerButton}
            >
              <ViewerIcon name="close" />
            </Pressable>
            {mediaItems.length > 1 && (
              <Text style={styles.counterText}>
                {currentIndex + 1} / {mediaItems.length}
              </Text>
            )}
            <Text maxFontSizeMultiplier={1.2} numberOfLines={2} ellipsizeMode="tail" style={styles.title}>
              {media.displayName || getMediaFileName(media)}
            </Text>
            {editing ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setMode("view")}
                style={[styles.headerButton, styles.done]}
              >
                <Text style={styles.saveText}>完了</Text>
              </Pressable>
            ) : (
              <>
                {media.type !== "video" && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="右に90度回転"
                    onPress={() => {
                      setMode("view");
                      setAdjustments((current) => rotateImage(current, "right"));
                    }}
                    style={styles.headerButton}
                  >
                    <ViewerIcon name="rotate" />
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="保存"
                  disabled={saving}
                  onPress={() => void handleSave()}
                  style={[styles.headerButton, saving && styles.disabled]}
                >
                  {saving ? <ActivityIndicator color="#fff" size="small" /> : <ViewerIcon name="save" />}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="その他の操作"
                  accessibilityState={{ expanded: menuOpen }}
                  onPress={() => setMode(menuOpen ? "view" : "menu")}
                  style={styles.headerButton}
                >
                  <ViewerIcon name="menu" />
                </Pressable>
              </>
            )}
          </View>

          <View
            onLayout={handleViewerLayout}
            onTouchStart={fullscreen ? undefined : toggleMoveControls}
            style={styles.viewer}
          >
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
                        <ImagePresentation
                          width={viewerLayout.width}
                          height={viewerLayout.height}
                          adjustments={index === currentIndex ? adjustments : DEFAULT_ADJUSTMENTS}
                        >
                          <CachedMediaImage
                            imageStyle={index === currentIndex ? getImageAdjustmentStyle(adjustments) : undefined}
                            url={item.previewUrl}
                            recyclingKey={item.url}
                            autoplay={index === currentIndex}
                            contentFit="contain"
                            imageSizePolicy={imageSizePolicy}
                            priority={index === currentIndex ? "high" : "low"}
                            statusVariant="dark"
                            style={styles.media}
                          />
                        </ImagePresentation>
                      ) : (
                        <View style={styles.inactiveImage} />
                      )}
                    </View>
                  )}
                />
              ) : media.type === "video" ? (
                <VideoViewer
                  height={viewerLayout.height}
                  fullscreen={fullscreen}
                  onFullscreenPress={() => setMode(fullscreen ? "view" : "fullscreen")}
                  onSwipe={fullscreen ? undefined : handleMediaSwipe}
                  url={getMediaRequestUrl(media.previewUrl)}
                />
              ) : (
                <ZoomableImage
                  adjustments={adjustments}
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
            {!fullscreen && mediaItems.length > 1 && (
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
            {menuOpen && (
              <View style={StyleSheet.absoluteFill}>
                <Pressable
                  style={StyleSheet.absoluteFill}
                  accessibilityRole="button"
                  accessibilityLabel="メニューを閉じる"
                  onPress={() => setMode("view")}
                />
                <View style={styles.menu}>
                  {media.type !== "video" && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setMode("edit");
                      }}
                      style={styles.menuItem}
                    >
                      <ViewerIcon name="adjust" size={20} />
                      <Text style={styles.menuText}>画像調整</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => {
                      setMode("view");
                      void handleOpenExternal(media.sourceUrl ?? media.url);
                    }}
                    style={styles.menuItem}
                  >
                    <ViewerIcon name="external" size={20} />
                    <Text style={styles.menuText}>元URLを外部で開く</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          {!fullscreen && (editing || message) && (
            <View style={styles.footer}>
              {editing && <ImageAdjustmentControls value={adjustments} onChange={setAdjustments} />}
              {message && <Text style={styles.message}>{message}</Text>}
            </View>
          )}
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#020617" },
  header: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#334155",
  },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  done: { backgroundColor: "#1e40af", paddingHorizontal: 14 },
  // 2行目の j・p・g などが欠けないよう、行高はフォントに任せて上下にも余白を取る。
  title: {
    flex: 1,
    minWidth: 0,
    color: "#e2e8f0",
    fontSize: 13,
    includeFontPadding: true,
    paddingVertical: 2,
    textAlign: "center",
  },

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
  footer: { alignItems: "center", justifyContent: "center", gap: 5, padding: 8 },
  hidden: { display: "none" },
  menu: {
    position: "absolute",
    top: 4,
    right: 8,
    padding: 5,
    backgroundColor: "#182234",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 14,
    elevation: 6,
  },
  menuItem: { flexDirection: "row", gap: 12, paddingHorizontal: 14, minHeight: 48, alignItems: "center" },
  menuText: { color: "#f1f5f9", fontSize: 15 },
  counterText: { color: "#cbd5e1", fontSize: 12, fontVariant: ["tabular-nums"] },
  message: { color: "#e2e8f0", fontSize: 12 },
});
