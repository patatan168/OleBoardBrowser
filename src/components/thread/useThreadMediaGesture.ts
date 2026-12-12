/** メディア操作と端移動の競合に必要な参照だけを受け取る。 */
import { useMemo } from "react";
import type { MediaThumbnailGestureTouchHandlers } from "@/components/thread/MediaThumbnailList";
import type { EdgeNavigationGesturePhase } from "@/functions/thread/edgeNavigationGesture";
import { advanceEdgeNavigationPath } from "@/functions/thread/edgeNavigationGesture";
import type { ThreadMediaGestureRuntimeDependencies } from "./threadScreenDependencies";
import {
  EDGE_NAVIGATION_MAX_SCROLL_SPEED,
  EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE,
  MEDIA_GESTURE_PRESS_SUPPRESSION_DELAY,
} from "./threadScreenTiming";

type ThreadMediaGestureDependencies = {
  clearEdgeNavigationGesturePhase: () => void;
  updateEdgeNavigationGesturePhase: (phase: EdgeNavigationGesturePhase) => void;
};

/**
 * メディア横操作とレス端移動ジェスチャーの競合を調停する。
 * @param runtime この処理が利用する画面状態と参照。
 * @param dependencies 親の端移動表示を更新する処理。
 * @returns メディアサムネイルへ渡すタッチハンドラ。
 */
export function useThreadMediaGesture(
  runtime: ThreadMediaGestureRuntimeDependencies,
  { clearEdgeNavigationGesturePhase, updateEdgeNavigationGesturePhase }: ThreadMediaGestureDependencies,
) {
  const {
    interactionSettings,
    scrollMotionRef,
    mediaEdgeNavigationTouchRef,
    mediaGesturePressSuppressedUntilRef,
    edgeNavigationJumpRef,
  } = runtime;
  const mediaGestureTouchHandlers = useMemo<MediaThumbnailGestureTouchHandlers>(
    () => ({
      enabled: interactionSettings.edgeNavigationGestureEnabled,
      onStart: (absoluteX, absoluteY) => {
        const motion = scrollMotionRef.current;
        const blocked =
          Date.now() - motion.measuredAt <= EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE &&
          motion.speed > EDGE_NAVIGATION_MAX_SCROLL_SPEED;
        mediaEdgeNavigationTouchRef.current = {
          startX: absoluteX,
          startY: absoluteY,
          phase: null,
          blocked,
          consumed: false,
        };
      },
      onMove: (absoluteX, absoluteY) => {
        const gesture = mediaEdgeNavigationTouchRef.current;
        if (!gesture || gesture.blocked) return;
        const next = advanceEdgeNavigationPath(
          {
            originX: gesture.startX,
            originY: gesture.startY,
            phase: gesture.phase === "left" ? "seeking" : (gesture.phase ?? "seeking"),
          },
          absoluteX,
          absoluteY,
          interactionSettings.edgeNavigationGestureDistance,
        );
        gesture.startX = next.originX;
        gesture.startY = next.originY;
        const turnPhase = next.phase === "up" || next.phase === "down" ? next.phase : null;
        if (turnPhase) {
          if (!gesture.consumed) {
            gesture.consumed = true;
            mediaGesturePressSuppressedUntilRef.current = Date.now() + MEDIA_GESTURE_PRESS_SUPPRESSION_DELAY;
          }
          if (gesture.phase !== turnPhase) {
            gesture.phase = turnPhase;
            updateEdgeNavigationGesturePhase(turnPhase);
          }
          return;
        }
        if (gesture.consumed) return;
        // サムネイルの通常の横送りでは表示せず、曲がり角へ到達したことだけを保持する。
        gesture.phase = next.phase === "seeking" ? null : next.phase;
      },
      onFinalize: (recognized) => {
        const gesture = mediaEdgeNavigationTouchRef.current;
        const completedPhase = recognized && gesture?.consumed ? gesture.phase : null;
        mediaEdgeNavigationTouchRef.current = null;
        if (completedPhase === "up" || completedPhase === "down") {
          mediaGesturePressSuppressedUntilRef.current = Date.now() + MEDIA_GESTURE_PRESS_SUPPRESSION_DELAY;
        }
        clearEdgeNavigationGesturePhase();
        if (completedPhase === "up" || completedPhase === "down") {
          edgeNavigationJumpRef.current[completedPhase]();
        }
      },
      shouldSuppressPress: () =>
        mediaEdgeNavigationTouchRef.current?.consumed === true ||
        Date.now() <= mediaGesturePressSuppressedUntilRef.current,
    }),
    [
      clearEdgeNavigationGesturePhase,
      interactionSettings.edgeNavigationGestureDistance,
      interactionSettings.edgeNavigationGestureEnabled,
      updateEdgeNavigationGesturePhase,
      edgeNavigationJumpRef,
      mediaEdgeNavigationTouchRef,
      scrollMotionRef,
      mediaGesturePressSuppressedUntilRef,
    ],
  );

  return { mediaGestureTouchHandlers };
}
