import { type RefObject, useLayoutEffect, useRef } from "react";
import type { View } from "react-native";

const listeners = new WeakMap<HTMLElement, (height: number) => void>();
let observer: ResizeObserver | undefined;

/** 監視対象の登録時に作ったクロージャを保持せず、実測した整数pxの高さを通知する。 */
function notifyObservedHeights(entries: ResizeObserverEntry[]) {
  for (const entry of entries) {
    const element = entry.target as HTMLElement;
    const listener = listeners.get(element);
    if (listener && element.isConnected) {
      const height = entry.borderBoxSize?.[0]?.blockSize;
      listener(height === undefined ? element.offsetHeight : Math.round(height));
    }
  }
}

/** Webでは行全体で共有するResizeObserverから、最新のcommit先に自然高を渡す。 */
export function useObservedViewHeight(
  ref: RefObject<React.ComponentRef<typeof View> | null>,
  onHeightChange?: (height: number) => void,
) {
  const committed = useRef(onHeightChange);
  useLayoutEffect(() => {
    committed.current = onHeightChange;
  }, [onHeightChange]);
  const enabled = onHeightChange !== undefined;
  useLayoutEffect(() => {
    if (!enabled || !ref.current || typeof ResizeObserver === "undefined") return;
    const element = ref.current as unknown as HTMLElement;
    observer ??= new ResizeObserver(notifyObservedHeights);
    listeners.set(element, (height) => committed.current?.(height));
    observer.observe(element, { box: "border-box" });
    return () => {
      observer?.unobserve(element);
      listeners.delete(element);
    };
  }, [enabled, ref]);
}

/** ヘッダーが配置された要素を監視し、折り返しを含む高さを通知する。 */
export function useViewHeightMeasurement(onHeightChange?: (height: number) => void) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  useObservedViewHeight(ref, onHeightChange);
  return { ref };
}
