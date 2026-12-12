import { useRef } from "react";
import { Platform } from "react-native";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";

type Dependencies<Item> = {
  onStart: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onMove: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onEnd: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onCancel: () => void;
};

/** ポップアップ内で長押しが成立した同じ指を、移動から解除まで追跡する。 */
export function usePopupResponseLongPressFlick<Item>({ onStart, onMove, onEnd, onCancel }: Dependencies<Item>) {
  const activeItemRef = useRef<Item | null>(null);
  const nativeGestureActiveRef = useRef(false);

  const begin = (item: Item, event: ResponseActionFlickPointerInput) => {
    activeItemRef.current = Platform.OS === "web" ? null : item;
    nativeGestureActiveRef.current = Platform.OS !== "web" && !("nativeEvent" in event);
    onStart(item, event);
  };
  const move = (event: ResponseActionFlickPointerInput) => {
    const item = activeItemRef.current;
    if (item) onMove(item, event);
  };
  const finish = (event: ResponseActionFlickPointerInput) => {
    const item = activeItemRef.current;
    if (!item) return;
    activeItemRef.current = null;
    nativeGestureActiveRef.current = false;
    onEnd(item, event);
  };
  const cancel = () => {
    if (!activeItemRef.current) return;
    activeItemRef.current = null;
    nativeGestureActiveRef.current = false;
    onCancel();
  };
  const moveResponder = (event: ResponseActionFlickPointerInput) => {
    if (!nativeGestureActiveRef.current) move(event);
  };
  const finishResponder = (event: ResponseActionFlickPointerInput) => {
    if (!nativeGestureActiveRef.current) finish(event);
  };
  const cancelResponder = () => {
    if (!nativeGestureActiveRef.current) cancel();
  };

  return {
    allowTermination: () => nativeGestureActiveRef.current || activeItemRef.current === null,
    begin,
    cancel,
    cancelResponder,
    finish,
    finishResponder,
    move,
    moveResponder,
    shouldCaptureResponder: () => activeItemRef.current !== null && !nativeGestureActiveRef.current,
  };
}
