/** レス一覧のスクロールと、同時に認識する画面ジェスチャーの接触状態を管理する。 */
import { useCallback, useMemo, useRef } from "react";
import { Gesture, type LegacyGestureStateManager } from "react-native-gesture-handler";
import type { ThreadVirtualizedListProps } from "./ThreadVirtualizedList.types";

type ScrollGestureOptions = Pick<
  ThreadVirtualizedListProps<unknown>,
  "simultaneousGesture" | "onScrollTouchStart" | "onScrollTouchRelease" | "onScrollTouchCancel"
> & { ignoreHistorySwipe: (() => void) | undefined };

/** 接触中に通知先が変わっても、認識中のスクロールジェスチャーを維持する。 */
export function useThreadScrollGesture(options: ScrollGestureOptions) {
  const { simultaneousGesture, ignoreHistorySwipe } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const nativeScrollGestureStateManagerRef = useRef<LegacyGestureStateManager | null>(null);
  /** レス長押し成立時に、背面スクロールと履歴移動を止める。 */
  const cancelCompetingTouchGesture = useCallback(() => {
    nativeScrollGestureStateManagerRef.current?.fail();
    nativeScrollGestureStateManagerRef.current = null;
    ignoreHistorySwipe?.();
  }, [ignoreHistorySwipe]);

  const nativeScrollGesture = useMemo(
    () =>
      Gesture.Native()
        .runOnJS(true)
        .onTouchesDown((_event, stateManager) => {
          nativeScrollGestureStateManagerRef.current = stateManager;
          optionsRef.current.onScrollTouchStart?.();
        })
        .onTouchesUp((event) => {
          if (event.numberOfTouches === 0) optionsRef.current.onScrollTouchRelease?.();
        })
        .onTouchesCancelled(() => {
          optionsRef.current.onScrollTouchCancel?.();
        })
        .onFinalize(() => {
          nativeScrollGestureStateManagerRef.current = null;
        }),
    [],
  );
  const composedScrollGesture = useMemo(
    () => (simultaneousGesture ? Gesture.Simultaneous(nativeScrollGesture, simultaneousGesture) : nativeScrollGesture),
    [nativeScrollGesture, simultaneousGesture],
  );
  return { composedScrollGesture, cancelCompetingTouchGesture };
}
