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
  // 未操作の文字は待機情報を持たない。押下ごとのオブジェクトを古いタイマーの識別にも使う。
  type PendingPress = {
    timer?: ReturnType<typeof setTimeout>;
    origin?: { x: number; y: number };
    recognized: boolean;
  };
  const press = useRef<PendingPress | null>(null);
  const { beginPreemption, cancelPreemption, commitPreemption } = useLongPressGesturePreemption();

  /** 長押し待機中のタイマーと、すでに実行キューへ入った旧コールバックを無効化する。 */
  const clearTimer = useCallback(() => {
    const current = press.current;
    if (current?.timer !== undefined) clearTimeout(current.timer);
    // 長押し直後のonPressを抑止するため、成立済みの印だけは次の接触まで残す。
    if (!current?.recognized) press.current = null;
    cancelPreemption();
  }, [cancelPreemption]);

  useEffect(() => clearTimer, [clearTimer]);

  const handlePressIn = (event: GestureResponderEvent) => {
    cancelAncestorLongPress?.();
    clearTimer();
    press.current = null;
    event.persist();
    onPressIn?.(event);
    if (!onLongPress) return;
    beginPreemption(event);
    const current: PendingPress = { recognized: false };
    press.current = current;
    current.timer = setTimeout(() => {
      if (press.current !== current) return;
      current.timer = undefined;
      commitPreemption();
      current.recognized = true;
      current.origin = undefined;
      onLongPress(event);
    }, delayMs);
  };

  const handlePress = (event: GestureResponderEvent) => {
    if (press.current?.recognized) {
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
            if (press.current) press.current.origin = { x: event.clientX, y: event.clientY };
          },
          onPointerMove: (event: WebPointerEvent) => {
            const origin = press.current?.origin;
            if (!origin) return;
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
