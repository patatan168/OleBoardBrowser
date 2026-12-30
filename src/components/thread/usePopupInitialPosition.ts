/** ポップアップの初期移動と実際の表示位置を照合し、位置の確定前は本文を見せない。 */
import { type ComponentRef, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { PixelRatio, Platform, type ScrollView } from "react-native";

type Position = { offset: number; contentHeight: number; viewportHeight: number };
type ScrollRef = RefObject<ComponentRef<typeof ScrollView> | null>;

/** 実測前の高さで移動が丸められた場合は、新しいスクロール可能範囲で再発行する。 */
export function resolvePopupPosition(expected: Position, actual: Position, density: number) {
  const tolerance = 1.5 / density;
  if (
    actual.viewportHeight <= 0 ||
    actual.contentHeight <= 0 ||
    Math.abs(expected.viewportHeight - actual.viewportHeight) > tolerance ||
    Math.abs(expected.contentHeight - actual.contentHeight) > tolerance
  )
    return null;
  // 外寸の丸め誤差は許容するが、到達位置に1pxの差があれば補正する。
  const max = Math.max(0, Math.round(actual.contentHeight * density) - Math.round(actual.viewportHeight * density));
  const target = Math.max(0, Math.min(Math.round(expected.offset * density), max));
  return { target: target / density, aligned: target === Math.round(actual.offset * density) };
}

/** 移動命令を到達通知として扱わず、親と内容の画面座標を同じフレームで照合する。 */
export function usePopupInitialPosition(
  scrollRef: ScrollRef,
  enabled: boolean,
  readPosition: () => Position | null,
  onPositionTimeout?: () => void,
) {
  const [ready, setReady] = useState(false);
  const read = useRef(readPosition);
  useLayoutEffect(() => {
    read.current = readPosition;
  });
  const waiting = enabled && Platform.OS === "android" && !ready;
  useLayoutEffect(() => {
    if (!waiting) return;
    let cancelled = false;
    let frame = 0;
    let previous: Position | null = null;
    let lastMove = -Infinity;
    let sequence = 0;
    let measuringUntil = -Infinity;
    const density = PixelRatio.get();
    // 計測コールバックや次のフレームが届かない場合も、待機を独立して打ち切る。
    const stop = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    const timer = setTimeout(() => {
      if (cancelled) return;
      stop();
      onPositionTimeout?.();
    }, 1000);
    const check = (time: number) => {
      if (cancelled) return;
      frame = requestAnimationFrame(check);
      if (time < measuringUntil) return;
      const scroll = scrollRef.current;
      const expected = read.current();
      if (!scroll || !expected) {
        previous = null;
        return;
      }
      const viewport = scroll.getNativeScrollRef();
      const content = scroll.getInnerViewRef();
      if (!viewport || !content) return;
      measuringUntil = time + 250;
      const request = ++sequence;
      viewport.measureInWindow((_x, top, _width, viewportHeight) => {
        if (cancelled || request !== sequence) return;
        content.measureInWindow((_left, y, _w, contentHeight) => {
          if (cancelled || request !== sequence || scrollRef.current !== scroll) return;
          measuringUntil = -Infinity;
          const latest = read.current();
          if (!latest) {
            previous = null;
            return;
          }
          const result = resolvePopupPosition(latest, { offset: top - y, viewportHeight, contentHeight }, density);
          if (!result?.aligned) {
            previous = null;
            if (result && time - lastMove >= 80) {
              lastMove = time;
              scroll.scrollTo({ y: result.target, animated: false });
            }
            return;
          }
          if (
            previous &&
            previous.offset === latest.offset &&
            previous.viewportHeight === latest.viewportHeight &&
            previous.contentHeight === latest.contentHeight
          ) {
            stop();
            setReady(true);
          } else previous = latest;
        });
      });
    };
    frame = requestAnimationFrame(check);
    return stop;
  }, [scrollRef, waiting, onPositionTimeout]);
  return !waiting;
}
