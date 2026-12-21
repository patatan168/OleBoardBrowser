import { useMemo, useRef } from "react";
import { Platform } from "react-native";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";

type Dependencies<Item> = {
  onStart: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onMove: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onEnd: (item: Item, event: ResponseActionFlickPointerInput) => void;
  onCancel: () => void;
};

/** 一覧とポップアップで、長押しを始めたレスと入力経路を離指・取消まで保持する。 */
export function useResponseLongPressFlick<Item>({ onStart, onMove, onEnd, onCancel }: Dependencies<Item>) {
  const active = useRef<{ item: Item; responder: boolean } | null>(null);

  return useMemo(() => {
    const begin = (item: Item, event: ResponseActionFlickPointerInput) => {
      active.current = Platform.OS === "web" ? null : { item, responder: "nativeEvent" in event };
      onStart(item, event);
    };
    const move = (event: ResponseActionFlickPointerInput) => {
      if (active.current) onMove(active.current.item, event);
    };
    const finish = (event: ResponseActionFlickPointerInput) => {
      const current = active.current;
      if (!current) return;
      active.current = null;
      onEnd(current.item, event);
    };
    const cancel = () => {
      if (!active.current) return;
      active.current = null;
      onCancel();
    };
    // Gesture Handlerが追跡中の指を、行のResponderから二重に確定させない。
    const shouldCaptureResponder = () => active.current?.responder === true;
    const moveResponder = (event: ResponseActionFlickPointerInput) => {
      if (shouldCaptureResponder()) move(event);
    };
    const finishResponder = (event: ResponseActionFlickPointerInput) => {
      if (shouldCaptureResponder()) finish(event);
    };
    const cancelResponder = () => {
      if (shouldCaptureResponder()) cancel();
    };
    const allowTermination = () => !shouldCaptureResponder();
    return {
      begin,
      move,
      finish,
      cancel,
      allowTermination,
      responderProps: {
        onMoveShouldSetResponderCapture: shouldCaptureResponder,
        onResponderMove: moveResponder,
        onResponderRelease: finishResponder,
        onResponderTerminate: cancelResponder,
        onResponderTerminationRequest: allowTermination,
        onTouchCancel: cancelResponder,
        onTouchEnd: finishResponder,
        onTouchMove: moveResponder,
      },
    };
  }, [onStart, onMove, onEnd, onCancel]);
}
