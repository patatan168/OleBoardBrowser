import { useCallback, useEffect, useRef, useState } from "react";
import { Animated as NativeAnimated } from "react-native";

const MOVE_CONTROLS_VISIBLE_DURATION_MS = 1_200;
const MOVE_CONTROLS_FADE_DURATION_MS = 180;

/** 前後移動ボタンの表示時間、フェード、タッチの有効状態を同期する。 */
export function useViewerControls(autoHideControls: boolean) {
  const [moveControlsOpacity] = useState(() => new NativeAnimated.Value(1));
  const moveControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moveControlsVisibleRef = useRef(true);
  const [moveControlsInteractive, setMoveControlsInteractive] = useState(true);
  /** スマホの移動ボタンを、ネイティブプレイヤー風の短いフェードで隠す。 */
  const hideMoveControls = useCallback(() => {
    if (!autoHideControls) return;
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
      if (finished && !moveControlsVisibleRef.current) setMoveControlsInteractive(false);
    });
  }, [autoHideControls, moveControlsOpacity]);

  /** スマホの移動ボタンを一時表示し、一定時間後に操作領域ごと隠す。 */
  const showMoveControls = useCallback(() => {
    if (!autoHideControls) return;
    moveControlsVisibleRef.current = true;
    if (moveControlsTimerRef.current) clearTimeout(moveControlsTimerRef.current);
    moveControlsOpacity.stopAnimation();
    setMoveControlsInteractive(true);
    NativeAnimated.timing(moveControlsOpacity, {
      toValue: 1,
      duration: 100,
      useNativeDriver: true,
    }).start();
    moveControlsTimerRef.current = setTimeout(hideMoveControls, MOVE_CONTROLS_VISIBLE_DURATION_MS);
  }, [autoHideControls, hideMoveControls, moveControlsOpacity]);

  useEffect(() => {
    if (autoHideControls) {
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
  }, [autoHideControls, moveControlsOpacity, showMoveControls]);

  /** 画像・動画への短いタップで、スマホの移動ボタン表示を切り替える。 */
  const toggleMoveControls = useCallback(() => {
    if (moveControlsVisibleRef.current) {
      hideMoveControls();
    } else {
      showMoveControls();
    }
  }, [hideMoveControls, showMoveControls]);

  return { moveControlsOpacity, moveControlsInteractive, showMoveControls, toggleMoveControls };
}
