/** 一覧の横スワイプを認識し、画像・動画から始まったタッチを除外する。 */

import { createContext, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Platform, type ViewStyle } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HistorySwipeAction, HistorySwipeMapping } from "@/functions/settings/historySwipe";
import { useGestureFeedback } from "./GestureFeedbackProvider";
import {
  advanceHistorySwipePath,
  createHistorySwipePath,
  HISTORY_SWIPE_START_DISTANCE,
  resolveHistorySwipeDirection,
} from "./historySwipePath";

export const IgnoreHistorySwipeContext = createContext<(() => void) | undefined>(undefined);
export const WEB_HISTORY_SWIPE_SCROLL_STYLE: ViewStyle & { touchAction: "pan-y" } = { touchAction: "pan-y" };

const MANUAL_ACTIVATION = Platform.OS !== "web";

/** 最初の移動方向を固定し、縦移動や折り返しで画面を切り替えない。 */
export function useHistorySwipe(
  mapping: HistorySwipeMapping,
  distance: number,
  onBack?: () => void,
  onForward?: () => void,
  bendDistance?: number,
) {
  const handlers = useRef({ back: onBack, forward: onForward });
  useLayoutEffect(() => {
    handlers.current = { back: onBack, forward: onForward };
  }, [onBack, onForward]);
  const pathValue = useSharedValue<ReturnType<typeof createHistorySwipePath> | null>(null);
  const ignored = useSharedValue(false);

  const showFeedback = useGestureFeedback();
  type SwipeAction = Exclude<HistorySwipeAction, "none">;
  const preview = useSharedValue<SwipeAction | null>(null);

  /** 認識完了後、現在の画面に対応する履歴操作を実行する。 */
  const dispatch = useCallback(
    (action: SwipeAction) => {
      const navigate = handlers.current[action];
      if (!navigate) return;
      showFeedback(action, true);
      navigate();
    },
    [showFeedback],
  );

  const left = (mapping.left === "back" ? onBack : mapping.left === "forward" ? onForward : undefined)
    ? mapping.left
    : "none";
  const right = (mapping.right === "back" ? onBack : mapping.right === "forward" ? onForward : undefined)
    ? mapping.right
    : "none";

  return useMemo(() => {
    const enabled = left !== "none" || right !== "none";
    /** しきい値をまたいだときだけ表示を更新する。 */
    const updatePreview = (action: SwipeAction | null) => {
      "worklet";
      if (preview.get() === action) return;
      preview.set(action);
      scheduleOnRN(showFeedback, action);
    };
    const gesture = Gesture.Pan()
      .enabled(enabled)
      .manualActivation(MANUAL_ACTIVATION)
      .maxPointers(1)
      .onTouchesDown((event, manager) => {
        const touch = event.allTouches[0];
        if (event.numberOfTouches !== 1 || !touch) {
          ignored.set(true);
          updatePreview(null);
          if (MANUAL_ACTIVATION) manager.fail();
          return;
        }
        const { absoluteX: x, absoluteY: y } = touch;
        pathValue.set(createHistorySwipePath(x, y, bendDistance));
      })
      .onTouchesMove((event, manager) => {
        const touch = event.allTouches[0];
        const path = pathValue.get();
        if (ignored.get() || !path || event.numberOfTouches !== 1 || !touch) {
          updatePreview(null);
          if (MANUAL_ACTIVATION) manager.fail();
          return;
        }
        const next = advanceHistorySwipePath(path, touch.absoluteX, touch.absoluteY, bendDistance);
        const action = next?.direction === "left" ? left : next?.direction === "right" ? right : null;
        if (!next || action === "none") {
          updatePreview(null);
          pathValue.set(null);
          if (MANUAL_ACTIVATION) manager.fail();
          return;
        }
        const travel = next.direction === "right" ? touch.absoluteX - next.x : next.x - touch.absoluteX;
        updatePreview(travel >= distance ? action : null);
        pathValue.set(next);
        if (MANUAL_ACTIVATION && !path.direction && next.direction) manager.activate();
      })
      .onEnd((event, success) => {
        if (!success || ignored.get()) return;
        const direction = resolveHistorySwipeDirection(
          pathValue.get(),
          event.absoluteX,
          event.absoluteY,
          distance,
          bendDistance,
        );
        const action = direction ? (direction === "left" ? left : right) : "none";
        if (action !== "none") scheduleOnRN(dispatch, action);
      })
      .onFinalize(() => {
        updatePreview(null);
        pathValue.set(null);
        ignored.set(false);
      });
    if (!MANUAL_ACTIVATION) {
      // Webではブラウザーのpan-yが縦操作を取り、RNGHは横方向の移動開始を監視する。
      const start = HISTORY_SWIPE_START_DISTANCE;
      gesture.activeOffsetX(left === "none" ? start : right === "none" ? -start : [-start, start]);
    }
    return {
      gesture,
      enabled,
      ignoreTouch: enabled
        ? () => {
            "worklet";
            ignored.set(true);
            updatePreview(null);
          }
        : undefined,
    };
  }, [bendDistance, dispatch, distance, ignored, left, pathValue, preview, right, showFeedback]);
}
