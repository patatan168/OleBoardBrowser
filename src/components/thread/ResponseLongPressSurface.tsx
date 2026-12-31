/** レスの余白で長押しとフリックを受け付ける。 */
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  type StyleProp,
  View,
  type ViewStyle,
} from "react-native";
import { useLongPressGesturePreemption } from "./ThreadCompetingGestureContext";
import { useThreadActionLongPressDelay } from "./ThreadInteractionTimingContext";

type Props = {
  children?: ReactNode;
  accessibilityLabel?: string;
  onLongPress: (event?: GestureResponderEvent) => void;
  onLongPressMove?: (event: GestureResponderEvent) => void;
  onLongPressEnd?: (event: GestureResponderEvent) => void;
  onLongPressCancel?: () => void;
  onLongPressResponderTerminationRequest?: () => boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
};

type WebPointerEvent = {
  button?: number;
  currentTarget: unknown;
  target: unknown;
  preventDefault: () => void;
  stopPropagation: () => void;
};

const LONG_PRESS_CLICK_GUARD = 750;
const INTERACTIVE_SELECTOR = "a,button,input,select,textarea,[role='button'],[role='link'],[tabindex]";

/** Webイベントがレス内のリンクやサムネイルから発生したかを判定する。 */
function isNestedInteractiveTarget(event: WebPointerEvent) {
  if (typeof Element === "undefined") return false;
  if (!(event.target instanceof Element) || !(event.currentTarget instanceof Element)) return false;
  const interactiveElement = event.target.closest(INTERACTIVE_SELECTOR);
  return Boolean(
    interactiveElement &&
      interactiveElement !== event.currentTarget &&
      event.currentTarget.contains(interactiveElement),
  );
}

/**
 * レスやヘッダーの余白から、長押しと続けて指を動かす操作を受け付ける。
 * ラベルが省略された余白は画面読み上げの対象から外す。
 * Webでは無効なbuttonの入れ子を避けるため、非インタラクティブなView上で長押しを検出する。
 */
export const ResponseLongPressSurface = Platform.OS === "web" ? WebLongPressSurface : NativeLongPressSurface;

/** ネイティブではPressableの長押しを利用し、Web用タイマーと解除処理を持たない。 */
function NativeLongPressSurface({
  children,
  accessibilityLabel,
  onLongPress,
  onLongPressMove,
  onLongPressEnd,
  onLongPressCancel,
  onLongPressResponderTerminationRequest,
  onLayout,
  onPress,
  style,
  pressedStyle,
}: Props) {
  const longPressDelay = useThreadActionLongPressDelay();
  const lastLongPressAtRef = useRef(0);
  const { beginPreemption, cancelPreemption, commitPreemption } = useLongPressGesturePreemption();

  return (
    <Pressable
      accessible={accessibilityLabel !== undefined}
      accessibilityRole={accessibilityLabel === undefined ? undefined : "button"}
      accessibilityLabel={accessibilityLabel}
      focusable={accessibilityLabel !== undefined}
      delayLongPress={longPressDelay}
      onPressIn={beginPreemption}
      onPressOut={cancelPreemption}
      onLayout={onLayout}
      onLongPress={(event) => {
        event.stopPropagation();
        commitPreemption();
        lastLongPressAtRef.current = Date.now();
        onLongPress(event);
      }}
      onMoveShouldSetResponderCapture={() => onLongPressResponderTerminationRequest?.() === false}
      onResponderMove={onLongPressMove}
      onResponderRelease={onLongPressEnd}
      onResponderTerminate={onLongPressCancel}
      onResponderTerminationRequest={onLongPressResponderTerminationRequest}
      onTouchCancel={onLongPressCancel}
      onTouchEnd={onLongPressEnd}
      onTouchMove={onLongPressMove}
      onPress={(event) => {
        if (accessibilityLabel === undefined) event.stopPropagation();
        if (Date.now() - lastLongPressAtRef.current < LONG_PRESS_CLICK_GUARD) return;
        onPress?.();
      }}
      style={pressedStyle ? ({ pressed }) => [style, pressed && pressedStyle] : style}
    >
      {children}
    </Pressable>
  );
}

/** Webでは要素内のリンクと競合しないようポインターで長押しを追跡する。 */
function WebLongPressSurface({ children, accessibilityLabel, onLongPress, onLayout, onPress, style }: Props) {
  const longPressDelay = useThreadActionLongPressDelay();
  const lastLongPressAtRef = useRef(0);
  const webLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Webの長押し待機タイマーを停止する。 */
  const clearWebLongPressTimer = () => {
    if (webLongPressTimerRef.current) clearTimeout(webLongPressTimerRef.current);
    webLongPressTimerRef.current = null;
  };

  useEffect(
    () => () => {
      if (webLongPressTimerRef.current) clearTimeout(webLongPressTimerRef.current);
    },
    [],
  );

  const webEventProps = {
    onPointerDown: (event: WebPointerEvent) => {
      if ((event.button !== undefined && event.button !== 0) || isNestedInteractiveTarget(event)) return;
      clearWebLongPressTimer();
      webLongPressTimerRef.current = setTimeout(() => {
        webLongPressTimerRef.current = null;
        lastLongPressAtRef.current = Date.now();
        onLongPress();
      }, longPressDelay);
    },
    onPointerUp: clearWebLongPressTimer,
    onPointerCancel: clearWebLongPressTimer,
    onPointerLeave: clearWebLongPressTimer,
    onClick: (event: WebPointerEvent) => {
      clearWebLongPressTimer();
      if (isNestedInteractiveTarget(event)) return;
      if (Date.now() - lastLongPressAtRef.current < LONG_PRESS_CLICK_GUARD) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onPress?.();
    },
    onContextMenu: (event: WebPointerEvent) => {
      if (isNestedInteractiveTarget(event)) return;
      event.preventDefault();
      clearWebLongPressTimer();
      if (Date.now() - lastLongPressAtRef.current < LONG_PRESS_CLICK_GUARD) return;
      lastLongPressAtRef.current = Date.now();
      onLongPress();
    },
  };

  return (
    <View {...webEventProps} accessibilityLabel={accessibilityLabel} onLayout={onLayout} style={style}>
      {children}
    </View>
  );
}
