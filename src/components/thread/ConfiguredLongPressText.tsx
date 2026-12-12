/** 設定時間で長押しを判定し、入れ子の操作対象による親タイマーの取り消しを管理する。 */
import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { type GestureResponderEvent, Platform, Text, type TextProps } from "react-native";
import { useLongPressGesturePreemption } from "./ThreadCompetingGestureContext";
import { useThreadActionLongPressDelay } from "./ThreadInteractionTimingContext";

type Props = Omit<TextProps, "onLongPress"> & {
  /** 内側にも長押し可能なTextがある場合だけ、親タイマーを共有する。 */
  nestedLongPress?: boolean;
  onLongPress?: (event: GestureResponderEvent) => void;
  onResponderTerminate?: (event: GestureResponderEvent) => void;
  onTouchCancel?: (event: GestureResponderEvent) => void;
};

type WebPointerEvent = GestureResponderEvent & { button?: number; clientX: number; clientY: number };

const WEB_LONG_PRESS_MOVE_TOLERANCE = 8;
const CancelAncestorLongPressContext = createContext<(() => void) | null>(null);

/**
 * React Nativeの固定長押し時間を使わず、レス操作設定の時間で長押しを成立させるText。
 * 長押し成立後は同じ指を離した際の短押し処理を抑止する。
 */
export function ConfiguredLongPressText({
  nestedLongPress = true,
  onLongPress,
  onPress,
  onPressIn,
  onPressOut,
  onResponderTerminate,
  onTouchCancel,
  ...props
}: Props) {
  const delayMs = useThreadActionLongPressDelay();
  const cancelAncestorLongPress = useContext(CancelAncestorLongPressContext);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressGenerationRef = useRef(0);
  const webPressOrigin = useRef<{ x: number; y: number } | null>(null);
  const longPressRecognizedRef = useRef(false);
  const { beginPreemption, cancelPreemption, commitPreemption } = useLongPressGesturePreemption();

  /** 長押し待機中のタイマーと、すでに実行キューへ入った旧コールバックを無効化する。 */
  const clearTimer = useCallback(() => {
    pressGenerationRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    webPressOrigin.current = null;
    cancelPreemption();
  }, [cancelPreemption]);

  useEffect(() => clearTimer, [clearTimer]);

  const handlePressIn = (event: GestureResponderEvent) => {
    cancelAncestorLongPress?.();
    clearTimer();
    longPressRecognizedRef.current = false;
    event.persist();
    onPressIn?.(event);
    if (!onLongPress) return;
    beginPreemption(event);
    const pressGeneration = pressGenerationRef.current;
    timerRef.current = setTimeout(() => {
      if (pressGeneration !== pressGenerationRef.current) return;
      timerRef.current = null;
      commitPreemption();
      longPressRecognizedRef.current = true;
      onLongPress(event);
    }, delayMs);
  };

  const handlePress = (event: GestureResponderEvent) => {
    if (longPressRecognizedRef.current) {
      event.stopPropagation();
      return;
    }
    onPress?.(event);
  };

  // React Native 0.86のText実装は対応しているが、公開TextPropsから漏れているキャンセル属性を橋渡しする。
  const cancellationProps = {
    onResponderTerminate: (event: GestureResponderEvent) => {
      clearTimer();
      onResponderTerminate?.(event);
    },
    onTouchCancel: (event: GestureResponderEvent) => {
      clearTimer();
      onTouchCancel?.(event);
    },
  } as unknown as TextProps;

  // react-native-webのTextはonPressIn/Outを発火しないため、同じ判定をPointerEventへ接続する。
  const webPointerProps =
    Platform.OS === "web"
      ? ({
          onPointerDown: (event: WebPointerEvent) => {
            if (event.button !== undefined && event.button !== 0) return;
            event.stopPropagation();
            handlePressIn(event);
            webPressOrigin.current = { x: event.clientX, y: event.clientY };
          },
          onPointerMove: (event: WebPointerEvent) => {
            const origin = webPressOrigin.current;
            if (!timerRef.current || !origin) return;
            // WebのTextは移動中もタイマーを維持するため、スワイプが始まったら長押し待ちを解除する。
            if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= WEB_LONG_PRESS_MOVE_TOLERANCE) {
              clearTimer();
            }
          },
          onPointerUp: clearTimer,
          onPointerCancel: clearTimer,
          onPointerLeave: clearTimer,
        } as unknown as TextProps)
      : {};

  const text = (
    <Text
      {...props}
      {...cancellationProps}
      {...webPointerProps}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={(event) => {
        clearTimer();
        onPressOut?.(event);
      }}
    />
  );
  return nestedLongPress ? (
    <CancelAncestorLongPressContext.Provider value={clearTimer}>{text}</CancelAncestorLongPressContext.Provider>
  ) : (
    text
  );
}
