/** ビューアーの画像表示、ピンチ拡縮、アニメーション形式の切り替えを扱う。 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { type AnimatedImageFormat, detectAnimatedImageFormat } from "@/functions/media/animatedImageFormat";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import { isMediaAutoRetryBlocked } from "@/functions/media/mediaPreviewFailureMemory";
import {
  isAnimatedImageCandidateUrl,
  isAnimatedImageUrl,
  isGifImageUrl,
  type MediaLink,
} from "@/functions/media/mediaUrl";
import { getMediaSwipeDirection, type MediaSwipeDirection } from "@/functions/media/mediaViewerSwipe";
import { AndroidAnimatedImage } from "./AndroidAnimatedImage";
import { CachedMediaImage } from "./CachedMediaImage";
import { type ImageAdjustments, ImagePresentation } from "./ImageAdjustments";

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
 * 明示されたAPNGはすぐに再生経路へ渡し、GIFは1フレームの場合があるため実データで判定する。
 * @param url 画像のURL。
 * @returns 即座に選択できるアニメーション形式。実データ判定が必要ならnull。
 */
function getExplicitAnimatedImageFormat(url: string): AnimatedImageFormat | null {
  return !isGifImageUrl(url) && isAnimatedImageUrl(url) ? "apng" : null;
}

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
  const startScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const pinchStartX = useSharedValue(0);
  const pinchStartY = useSharedValue(0);
  const pinchOriginX = useSharedValue(0);
  const pinchOriginY = useSharedValue(0);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);

  const [nativeAnimatedFailureUrl, setNativeAnimatedFailureUrl] = useState<string | null>(null);
  const [detectedAnimation, setDetectedAnimation] = useState<{
    format: AnimatedImageFormat | null;
    url: string;
  } | null>(null);
  const url = item.previewUrl;
  const explicitFormat = Platform.OS === "android" ? getExplicitAnimatedImageFormat(url) : null;
  const detected = detectedAnimation?.url === url ? detectedAnimation : null;
  const format = explicitFormat ?? detected?.format;
  const blocked = isMediaAutoRetryBlocked(url);
  const shouldDetect =
    Platform.OS === "android" && explicitFormat === null && !blocked && isAnimatedImageCandidateUrl(url);
  const awaitingAnimation = shouldDetect && !detected && isGifImageUrl(url);

  useEffect(() => {
    setDetectedAnimation(null);
    if (!shouldDetect) return;

    let cancelled = false;
    void detectAnimatedImageFormat(url).then((format) => {
      if (!cancelled) setDetectedAnimation({ format, url });
    });
    return () => {
      cancelled = true;
    };
  }, [shouldDetect, url]);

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

  const pinchGesture = Gesture.Pinch()
    .onBegin((event) => {
      startScale.value = scale.value;
      pinchStartX.value = translateX.value;
      pinchStartY.value = translateY.value;
      pinchOriginX.value = event.focalX - width / 2;
      pinchOriginY.value = event.focalY - height / 2;
    })
    .onUpdate((event) => {
      const nextScale = clamp(startScale.value * event.scale, 1, MAX_IMAGE_SCALE);
      const relativeScale = nextScale / startScale.value;
      const maximumX = (width * (nextScale - 1)) / 2;
      const maximumY = (height * (nextScale - 1)) / 2;
      scale.value = nextScale;
      translateX.value = clamp(pinchStartX.value + pinchOriginX.value * (1 - relativeScale), -maximumX, maximumX);
      translateY.value = clamp(pinchStartY.value + pinchOriginY.value * (1 - relativeScale), -maximumY, maximumY);
    })
    .onFinalize(() => {
      if (scale.value >= RESET_IMAGE_SCALE_THRESHOLD) {
        return;
      }
      scale.value = withTiming(1);
      translateX.value = withTiming(0);
      translateY.value = withTiming(0);
    });

  /** 等倍時は画像切替、拡大時は画像内移動として扱う1本指ジェスチャー。 */
  const panGesture = Gesture.Pan()
    .maxPointers(1)
    .minDistance(2)
    .onBegin(() => {
      panStartX.value = translateX.value;
      panStartY.value = translateY.value;
    })
    .onUpdate((event) => {
      if (scale.value < RESET_IMAGE_SCALE_THRESHOLD) {
        if (Math.abs(event.translationX) > Math.abs(event.translationY)) {
          translateX.value = event.translationX * 0.22;
        }
        return;
      }
      const maximumX = (width * (scale.value - 1)) / 2;
      const maximumY = (height * (scale.value - 1)) / 2;
      translateX.value = clamp(panStartX.value + event.translationX, -maximumX, maximumX);
      translateY.value = clamp(panStartY.value + event.translationY, -maximumY, maximumY);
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
      translateX.value = withTiming(0, { duration: 120 });
      translateY.value = withTiming(0, { duration: 120 });
    });

  const resetGesture = Gesture.Tap()
    .numberOfTaps(2)
    .maxDuration(250)
    .onEnd(() => {
      scale.value = withTiming(1);
      translateX.value = withTiming(0);
      translateY.value = withTiming(0);
    });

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
              url={item.previewUrl}
              format={format}
              autoplay
              onError={() => setNativeAnimatedFailureUrl(item.previewUrl)}
              style={styles.fill}
            />
          ) : (
            <CachedMediaImage
              awaitingAnimation={awaitingAnimation}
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
