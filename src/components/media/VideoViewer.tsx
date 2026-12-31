/** 動画の再生状態と操作領域を管理する。 */
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { getMediaSwipeDirection, type MediaSwipeDirection } from "@/functions/media/mediaViewerSwipe";
import { createDirectVideoSource } from "@/functions/media/videoSource";
import { useMediaPreviewCacheReady } from "./MediaPreviewCacheProvider";

// Androidでは別Activityへのプレイヤー移動を避け、親モーダルが同じVideoViewを拡大する。
const FULLSCREEN_OPTIONS = { enable: Platform.OS !== "android" };
const VIDEO_SWIPE_ACTIVATION_DISTANCE = 18;
const VIDEO_SWIPE_VERTICAL_TOLERANCE = 14;
const VIDEO_CONTROL_GESTURE_EXCLUSION_HEIGHT = 96;
// 高ビットレート動画では時間より先に先読み容量の目安に達した時点で取得を休止する。
const ANDROID_VIDEO_BUFFER_BYTES = 32 * 1024 * 1024;

type VideoViewerProps = {
  fullscreen?: boolean;
  onFullscreenPress?: () => void;
  height: number;
  onSwipe?: (direction: MediaSwipeDirection) => void;
  url: string;
};

/**
 * キャッシュ設定が反映されてから動画プレイヤーを表示する。
 * @param props 動画のURL、表示高さ、横スワイプの通知先。
 * @returns 動画ビュー。端末でキャッシュ設定中は同じ寸法の領域を表示する。
 */
export function VideoViewer(props: VideoViewerProps) {
  const cacheReady = useMediaPreviewCacheReady();
  if (Platform.OS !== "web" && !cacheReady) return <View style={styles.media} />;
  return <ReadyVideoViewer {...props} />;
}

/**
 * プレイヤーを作成し、ネイティブ操作領域を避けて横スワイプを受け付ける。
 * @param props 動画のURL、操作領域算出に使う高さ、横スワイプの通知先。
 * @returns プレイヤーと、再生に失敗した際の操作パネル。
 */
function ReadyVideoViewer({ fullscreen, onFullscreenPress, height, onSwipe, url }: VideoViewerProps) {
  // prebuildで追加したMedia3のボタンだけを使用し、別Activityは起動しない。
  const viewerControls =
    Platform.OS === "android" && onFullscreenPress
      ? { viewerFullscreen: fullscreen, onViewerFullscreenPress: onFullscreenPress }
      : {};
  const source = useMemo(() => createDirectVideoSource(url), [url]);
  const player = useVideoPlayer(source, (instance) => {
    if (Platform.OS === "android") {
      instance.bufferOptions = {
        maxBufferBytes: ANDROID_VIDEO_BUFFER_BYTES,
        prioritizeTimeOverSizeThreshold: false,
      };
    }
  });
  const statusEvent = useEvent(player, "statusChange");
  const status = statusEvent?.status ?? player.status;
  const error = statusEvent?.error;
  const retry = () => {
    void player.replaceAsync(source);
  };
  const nativeControlsGesture = useMemo(() => Gesture.Native(), []);
  const swipeGesture = useMemo(() => {
    const excludedBottomHeight = Math.min(VIDEO_CONTROL_GESTURE_EXCLUSION_HEIGHT, Math.max(height * 0.3, 1));
    return Gesture.Pan()
      .enabled(Platform.OS !== "web" && onSwipe !== undefined)
      .maxPointers(1)
      .activeOffsetX([-VIDEO_SWIPE_ACTIVATION_DISTANCE, VIDEO_SWIPE_ACTIVATION_DISTANCE])
      .failOffsetY([-VIDEO_SWIPE_VERTICAL_TOLERANCE, VIDEO_SWIPE_VERTICAL_TOLERANCE])
      .hitSlop({ bottom: -excludedBottomHeight })
      .simultaneousWithExternalGesture(nativeControlsGesture)
      .onEnd((event) => {
        const direction = getMediaSwipeDirection(
          event.translationX,
          event.translationY,
          event.velocityX,
          event.velocityY,
        );
        if (direction !== null && onSwipe) runOnJS(onSwipe)(direction);
      });
  }, [height, nativeControlsGesture, onSwipe]);

  return (
    <GestureDetector gesture={swipeGesture}>
      <View style={styles.media}>
        <GestureDetector gesture={nativeControlsGesture}>
          <VideoView
            {...viewerControls}
            player={player}
            fullscreenOptions={FULLSCREEN_OPTIONS}
            nativeControls
            contentFit="contain"
            style={styles.media}
          />
        </GestureDetector>
        {status === "error" && (
          <View style={styles.videoError}>
            <Text style={styles.videoErrorText}>{error?.message || "この動画を端末で再生できませんでした"}</Text>
            <View style={styles.videoErrorActions}>
              <Pressable accessibilityRole="button" onPress={retry} style={styles.videoErrorButton}>
                <Text style={styles.videoErrorButtonText}>再試行</Text>
              </Pressable>
              <Pressable
                accessibilityRole="link"
                onPress={() => void openExternalUrl(url)}
                style={styles.videoErrorButton}
              >
                <Text style={styles.videoErrorButtonText}>外部で開く</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  media: { width: "100%", height: "100%" },
  videoError: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
    backgroundColor: "rgba(2, 6, 23, 0.88)",
  },
  videoErrorText: { color: "#f8fafc", textAlign: "center" },
  videoErrorActions: { flexDirection: "row", gap: 10 },
  videoErrorButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: "#2563eb" },
  videoErrorButtonText: { color: "#fff", fontWeight: "700" },
});
