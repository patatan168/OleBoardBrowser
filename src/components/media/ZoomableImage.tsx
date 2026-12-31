/** ビューアーの画像表示、ピンチ拡縮、アニメーション形式の切り替えを扱う。 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { type AnimatedImageFormat, detectAnimatedImageFormat } from "@/functions/media/animatedImageFormat";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import { isMediaAutoRetryBlocked } from "@/functions/media/mediaPreviewFailureMemory";
import { getImageAnimationHint, type MediaLink } from "@/functions/media/mediaUrl";
import { getMediaSwipeDirection, type MediaSwipeDirection } from "@/functions/media/mediaViewerSwipe";
import { AndroidAnimatedImage } from "./AndroidAnimatedImage";
import { CachedMediaImage } from "./CachedMediaImage";
import { getImageAdjustmentStyle, type ImageAdjustments, ImagePresentation } from "./ImageAdjustments";

const MAX_IMAGE_SCALE = 5;
const RESET_IMAGE_SCALE_THRESHOLD = 1.03;

type ZoomableImageProps = {
  adjustments: ImageAdjustments;
  height: number;
  item: MediaLink;
  onSwipe: (direction: MediaSwipeDirection) => void;
  width: number;
  imageSizePolicy: MediaImageSizePolicy;
};

/**
 * ジェスチャーの実行スレッド側で位置や倍率を指定範囲内に収める。
 * @param value 補正前の値。
 * @param minimum 下限。
 * @param maximum 上限。
 * @returns 範囲内に補正した値。
 */
function clamp(value: number, minimum: number, maximum: number) {
  "worklet";
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * ピンチ拡縮と拡大後の移動ができる画像を表示する。
 * @param props 画像、表示寸法、取得サイズ設定、前後移動の通知先。
 * @returns アニメーション画像にも対応するジェスチャー付きの画像。
 */
export function ZoomableImage({ adjustments, height, imageSizePolicy, item, onSwipe, width }: ZoomableImageProps) {
  const scale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const pinchStart = useSharedValue({ scale: 1, x: 0, y: 0, originX: 0, originY: 0 });
  const panStart = useSharedValue({ x: 0, y: 0 });

  const [nativeAnimatedFailureUrl, setNativeAnimatedFailureUrl] = useState<string | null>(null);
  const [detectedAnimation, setDetectedAnimation] = useState<{
    format: AnimatedImageFormat | null;
    url: string;
  } | null>(null);
  const url = item.previewUrl;
  const hint = useMemo(() => (Platform.OS === "android" ? getImageAnimationHint(url) : null), [url]);
  const detected = detectedAnimation?.url === url ? detectedAnimation : null;
  const format = hint === "apng" ? "apng" : detected?.format;
  const blocked = hint !== null && isMediaAutoRetryBlocked(url);
  const shouldDetect = !blocked && (hint === "gif" || hint === "candidate");
  const awaitingAnimation = shouldDetect && !detected && hint === "gif";

  useEffect(() => {
    setDetectedAnimation(null);
    if (!shouldDetect) return;

    let cancelled = false;
    void detectAnimatedImageFormat(url).then((format) => {
      // 静止PNGなどは表示が変わらない。GIFのみ判定待ちを解除する。
      if (!cancelled && (format || hint === "gif")) setDetectedAnimation({ format, url });
    });
    return () => {
      cancelled = true;
    };
  }, [hint, shouldDetect, url]);

  const previousFrame = useRef({ url: item.url, rotation: adjustments.rotation, width, height });
  useLayoutEffect(() => {
    const frame = previousFrame.current;
    if (
      frame.url === item.url &&
      frame.rotation === adjustments.rotation &&
      frame.width === width &&
      frame.height === height
    )
      return;
    previousFrame.current = { url: item.url, rotation: adjustments.rotation, width, height };
    scale.value = 1;
    translateX.value = 0;
    translateY.value = 0;
  }, [item.url, adjustments.rotation, height, width, scale, translateX, translateY]);

  /** ピンチ終了とダブルタップで同じ等倍位置へ戻す。 */
  const resetZoom = () => {
    "worklet";
    if (scale.value !== 1) scale.value = withTiming(1);
    if (translateX.value !== 0) translateX.value = withTiming(0);
    if (translateY.value !== 0) translateY.value = withTiming(0);
  };

  const pinchGesture = Gesture.Pinch()
    .onBegin((event) => {
      pinchStart.value = {
        scale: scale.value,
        x: translateX.value,
        y: translateY.value,
        originX: event.focalX - width / 2,
        originY: event.focalY - height / 2,
      };
    })
    .onUpdate((event) => {
      const start = pinchStart.value;
      const nextScale = clamp(start.scale * event.scale, 1, MAX_IMAGE_SCALE);
      const relativeScale = nextScale / start.scale;
      const maximumX = (width * (nextScale - 1)) / 2;
      const maximumY = (height * (nextScale - 1)) / 2;
      scale.value = nextScale;
      translateX.value = clamp(start.x + start.originX * (1 - relativeScale), -maximumX, maximumX);
      translateY.value = clamp(start.y + start.originY * (1 - relativeScale), -maximumY, maximumY);
    })
    .onFinalize(() => {
      if (scale.value >= RESET_IMAGE_SCALE_THRESHOLD) {
        return;
      }
      resetZoom();
    });

  /** 等倍時は画像切替、拡大時は画像内移動として扱う1本指ジェスチャー。 */
  const panGesture = Gesture.Pan()
    .maxPointers(1)
    .minDistance(2)
    .onBegin(() => {
      panStart.value = { x: translateX.value, y: translateY.value };
    })
    .onUpdate((event) => {
      if (scale.value < RESET_IMAGE_SCALE_THRESHOLD) {
        if (Math.abs(event.translationX) > Math.abs(event.translationY)) {
          translateX.value = event.translationX * 0.22;
        }
        return;
      }
      const start = panStart.value;
      const maximumX = (width * (scale.value - 1)) / 2;
      const maximumY = (height * (scale.value - 1)) / 2;
      translateX.value = clamp(start.x + event.translationX, -maximumX, maximumX);
      translateY.value = clamp(start.y + event.translationY, -maximumY, maximumY);
    })
    .onEnd((event) => {
      if (scale.value >= RESET_IMAGE_SCALE_THRESHOLD) return;
      const direction = getMediaSwipeDirection(
        event.translationX,
        event.translationY,
        event.velocityX,
        event.velocityY,
      );
      if (direction !== null) runOnJS(onSwipe)(direction);
    })
    .onFinalize(() => {
      if (scale.value >= RESET_IMAGE_SCALE_THRESHOLD) return;
      if (translateX.value !== 0) translateX.value = withTiming(0, { duration: 120 });
      if (translateY.value !== 0) translateY.value = withTiming(0, { duration: 120 });
    });

  const resetGesture = Gesture.Tap().numberOfTaps(2).maxDuration(250).onEnd(resetZoom);

  const adjustmentStyle = getImageAdjustmentStyle(adjustments);
  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }, { scale: scale.value }],
  }));
  const gesture = Gesture.Simultaneous(pinchGesture, panGesture, resetGesture);

  return (
    <GestureDetector gesture={gesture}>
      <Reanimated.View style={[styles.fill, imageStyle]}>
        <ImagePresentation width={width} height={height} adjustments={adjustments}>
          {format && nativeAnimatedFailureUrl !== url && !blocked ? (
            <AndroidAnimatedImage
              imageStyle={adjustmentStyle}
              url={item.previewUrl}
              format={format}
              autoplay
              onError={() => setNativeAnimatedFailureUrl(item.previewUrl)}
              style={styles.fill}
            />
          ) : (
            <CachedMediaImage
              awaitingAnimation={awaitingAnimation}
              imageStyle={adjustmentStyle}
              url={item.previewUrl}
              autoplay
              contentFit="contain"
              imageSizePolicy={imageSizePolicy}
              preserveDisplayOnSourceChange
              priority="high"
              statusVariant="dark"
              style={styles.fill}
              transition={120}
            />
          )}
        </ImagePresentation>
      </Reanimated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
});
