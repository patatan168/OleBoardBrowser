/** レス内の操作領域で長押しから離指までのフリックを追跡する。 */
import { useMemo, useRef } from "react";
import { Platform, Pressable, type StyleProp, StyleSheet, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import type { ResponseActionFlickPointer } from "@/functions/thread/responseActionFlick";
import { useLongPressGesturePreemption } from "./ThreadCompetingGestureContext";
import { useThreadActionLongPressDelay } from "./ThreadInteractionTimingContext";

type Props = {
  accessibilityLabel?: string;
  onLongPressStart: (pointer: ResponseActionFlickPointer) => void;
  onLongPressMove: (pointer: ResponseActionFlickPointer) => void;
  onLongPressEnd: (pointer: ResponseActionFlickPointer) => void;
  onLongPressCancel: () => void;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
};

const LONG_PRESS_CLICK_GUARD = 750;

/** 文字やボタンの背面で、折り返しの行末やブロック間の余白からフリックを開始する。 */
export function ResponseHeaderFlickBackground(props: Omit<Props, "accessibilityLabel" | "style">) {
  return <ResponseFlickGestureSurface {...props} style={StyleSheet.absoluteFill} />;
}

/** Gesture Handlerの座標をレス長押しフリックの共通形式へ変換する。 */
function toPointer(absoluteX: number, absoluteY: number): ResponseActionFlickPointer {
  return { pageX: absoluteX, pageY: absoluteY };
}

/**
 * スクロール配下でも長押し成立後の移動と離指を同じネイティブジェスチャーで追跡する。
 * 長押し前に指が動いた場合は失敗させ、親のスクロール操作へ渡す。
 */
export function ResponseFlickGestureSurface({
  accessibilityLabel,
  onLongPressStart,
  onLongPressMove,
  onLongPressEnd,
  onLongPressCancel,
  onPress,
  style,
}: Props) {
  const longPressDelay = useThreadActionLongPressDelay();
  const lastLongPressAtRef = useRef(0);
  const { beginPreemption, cancelPreemption, commitPreemption } = useLongPressGesturePreemption();
  const longPressGesture = useMemo(() => {
    if (Platform.OS === "web") return null;
    return Gesture.Pan()
      .maxPointers(1)
      .activateAfterLongPress(longPressDelay)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onStart((event) => {
        commitPreemption();
        lastLongPressAtRef.current = Date.now();
        onLongPressStart(toPointer(event.absoluteX, event.absoluteY));
      })
      .onUpdate((event) => onLongPressMove(toPointer(event.absoluteX, event.absoluteY)))
      .onEnd((event, success) => {
        if (success) onLongPressEnd(toPointer(event.absoluteX, event.absoluteY));
        else onLongPressCancel();
      });
  }, [commitPreemption, longPressDelay, onLongPressCancel, onLongPressEnd, onLongPressMove, onLongPressStart]);

  const surface = (
    <Pressable
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel === undefined ? undefined : "button"}
      focusable={accessibilityLabel !== undefined}
      tabIndex={accessibilityLabel === undefined ? -1 : undefined}
      delayLongPress={Platform.OS === "web" ? longPressDelay : undefined}
      onPressIn={beginPreemption}
      onPressOut={cancelPreemption}
      onLongPress={
        Platform.OS === "web"
          ? (event) => {
              lastLongPressAtRef.current = Date.now();
              onLongPressStart(toPointer(event.nativeEvent.pageX, event.nativeEvent.pageY));
            }
          : undefined
      }
      onPress={(event) => {
        event.stopPropagation();
        if (Date.now() - lastLongPressAtRef.current < LONG_PRESS_CLICK_GUARD) return;
        onPress?.();
      }}
      style={style}
    />
  );

  if (!longPressGesture) return surface;
  return <GestureDetector gesture={longPressGesture}>{surface}</GestureDetector>;
}
