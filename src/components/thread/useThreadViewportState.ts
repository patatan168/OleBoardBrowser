/** 表示領域・可視レス・スクロールバーの実測値を画面インスタンス内で所有する。 */

import { useRef, useState } from "react";
import { Dimensions, Platform } from "react-native";
import type { ThreadActivityScrollbarHandle } from "@/components/thread/ThreadActivityScrollbar";
import type { ThreadVirtualizedListHandle } from "@/components/thread/ThreadVirtualizedList";
import type { ResponseBodyLayout } from "@/functions/thread/responseBodyVisibility";
import { getCachedThreadViewportWidth } from "./threadViewportMeasurementCache";

/** 表示領域・可視レス・スクロールバーの実測値を初期化し、再描画間で同じrefを保持する。 */
export function useThreadViewportState(url: string, scrollbarWidth: number) {
  const [viewportWidth, setViewportWidth] = useState(() =>
    Platform.OS === "android" ? getCachedThreadViewportWidth(Dimensions.get("window"), scrollbarWidth) : 0,
  );
  const [viewportHeight, setViewportHeight] = useState(0);
  const [viewportLayoutObserved, setViewportLayoutObserved] = useState(false);
  const listRef = useRef<ThreadVirtualizedListHandle>(null);
  const activityScrollbarRef = useRef<ThreadActivityScrollbarHandle>(null);
  const responseBodyLayoutsRef = useRef<{ layouts: Map<number, ResponseBodyLayout>; url: string }>({
    layouts: new Map(),
    url,
  });
  if (responseBodyLayoutsRef.current.url !== url) {
    responseBodyLayoutsRef.current = { layouts: new Map(), url };
  }
  const lastVisibleResponseRef = useRef(0);
  const firstVisibleResponseRef = useRef<number | null>(null);
  const firstVisibleListIndexRef = useRef(0);
  const lastVisibleListIndexRef = useRef(0);
  const listScrollActiveRef = useRef(false);
  const scrollOffsetRef = useRef(0);
  const scrollMotionRef = useRef({ offset: 0, measuredAt: 0, speed: 0 });
  const scrollbarSettleTokenRef = useRef(0);
  const activeScrollbarTargetRef = useRef<number | null>(null);
  const pendingScrollbarTargetRef = useRef<{
    index: number;
    offset: number | null;
    position: number;
    viewPosition: number;
    settle: boolean;
  } | null>(null);
  const listContentHeightRef = useRef(0);
  const scrollbarContentHeightRef = useRef(0);
  const listViewportHeightRef = useRef(0);
  const viewportWidthRef = useRef(viewportWidth);
  viewportWidthRef.current = viewportWidth;
  return {
    viewportWidth,
    setViewportWidth,
    viewportHeight,
    setViewportHeight,
    viewportLayoutObserved,
    setViewportLayoutObserved,
    listRef,
    activityScrollbarRef,
    responseBodyLayoutsRef,
    lastVisibleResponseRef,
    firstVisibleResponseRef,
    firstVisibleListIndexRef,
    lastVisibleListIndexRef,
    listScrollActiveRef,
    scrollOffsetRef,
    scrollMotionRef,
    scrollbarSettleTokenRef,
    activeScrollbarTargetRef,
    pendingScrollbarTargetRef,
    listContentHeightRef,
    scrollbarContentHeightRef,
    listViewportHeightRef,
    viewportWidthRef,
  };
}
