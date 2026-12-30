/** 短い返信ツリーと投稿者一覧の初期配置を実寸から決定する。 */
import { type ReactElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, ScrollView, StyleSheet, View } from "react-native";
import { getInitialItemViewPosition } from "@/functions/thread/virtualizedRenderRange";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { usePopupInitialPosition } from "./usePopupInitialPosition";

type Props<T> = {
  onPositionTimeout: () => void;
  items: readonly T[];
  initialIndex: number;
  focusedResponseNumber: number | null;
  alignment?: "center" | "start";
  decelerationRate?: number | "normal";
  interactionEnabled: boolean;
  initialScrollToEnd?: boolean;
  onPreferredHeightChange?: (height: number) => void;
  headerHeight?: number;
  mediaVisibility: PopupMediaVisibilityController;
  renderRow: (
    item: T,
    index: number,
    onLayout: (event: LayoutChangeEvent, position: number, number: number) => void,
  ) => ReactElement;
  onPanelLayout?: (event: LayoutChangeEvent) => void;
};

/** 短い会話では全行を実測し、内容に合わせて外枠を縮める。 */
export function MeasuredPopupList<T>({
  items,
  alignment = "center",
  renderRow,
  headerHeight = 0,
  decelerationRate,
  initialIndex,
  onPositionTimeout,
  mediaVisibility,
  initialScrollToEnd,
  focusedResponseNumber,
  interactionEnabled,
  onPreferredHeightChange,
  onPanelLayout,
}: Props<T>) {
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  const [contentHeight, setContentHeight] = useState(0);
  const alignmentInterruptedRef = useRef(!initialScrollToEnd && focusedResponseNumber === null);
  const alignmentRef = useRef<{ target: number; retry: "idle" | "pending" | "sent" } | null>(null);
  const initialScrollFrameRef = useRef<number | null>(null);
  const scrollRequired = viewportHeight > 0 && contentHeight > viewportHeight + 1;

  /** 安価の参照先と表示領域の最新寸法が揃った後、参照先をユーザー操作まで追従させる。 */
  const alignPosition = useCallback(() => {
    if (alignmentInterruptedRef.current || (!initialScrollToEnd && focusedResponseNumber === null)) return;
    if (initialScrollFrameRef.current !== null) return;
    if (viewportHeightRef.current <= 0 || contentHeightRef.current <= 0) return;
    initialScrollFrameRef.current = requestAnimationFrame(() => {
      initialScrollFrameRef.current = null;
      if (alignmentInterruptedRef.current) return;
      const latestResponseLayout = initialScrollToEnd ? undefined : mediaVisibility.getRowLayout(initialIndex);
      const settledViewportHeight = viewportHeightRef.current;
      const settledContentHeight = contentHeightRef.current;
      if (settledViewportHeight <= 0 || settledContentHeight <= 0) return;
      if (settledContentHeight <= settledViewportHeight + 1) {
        alignmentRef.current = null;
        mediaVisibility.resumeUpdates();
        return;
      }
      if (!initialScrollToEnd && !latestResponseLayout) return;
      const height = latestResponseLayout?.height ?? 0;
      const centeredY = initialScrollToEnd
        ? settledContentHeight - settledViewportHeight
        : (latestResponseLayout?.y ?? 0) -
          (settledViewportHeight - height) * getInitialItemViewPosition(alignment, height, settledViewportHeight);
      const targetY = Math.min(settledContentHeight - settledViewportHeight, Math.max(0, centeredY));
      const scroll = scrollViewRef.current;
      if (!scroll) return;
      const previous = alignmentRef.current;
      const sameTarget = previous?.target === targetY;
      if (sameTarget && previous.retry !== "pending") return;
      alignmentRef.current = { target: targetY, retry: sameTarget ? "sent" : "idle" };
      scroll.scrollTo({ y: targetY, animated: false });
      mediaVisibility.resumeUpdates();
      mediaVisibility.setScrollOffset(targetY);
    });
  }, [alignment, focusedResponseNumber, initialIndex, initialScrollToEnd, mediaVisibility]);

  const focusRef = useRef({ focusedResponseNumber, alignPosition });
  // 再利用した行では onLayout が再発火しない。保存済みの実寸で新しい参照元に合わせる。
  useLayoutEffect(() => {
    focusRef.current = { focusedResponseNumber, alignPosition };
    alignmentRef.current = null;
    alignmentInterruptedRef.current = !initialScrollToEnd && focusedResponseNumber === null;
    alignPosition();
    return () => {
      if (initialScrollFrameRef.current !== null) cancelAnimationFrame(initialScrollFrameRef.current);
      initialScrollFrameRef.current = null;
    };
  }, [focusedResponseNumber, initialScrollToEnd, alignPosition]);

  useEffect(() => {
    if (headerHeight <= 0 || contentHeight <= 0) return;
    onPreferredHeightChange?.(Math.ceil(headerHeight + contentHeight));
  }, [contentHeight, headerHeight, onPreferredHeightChange]);

  /** 行の計測処理を共有し、パネルの高さだけが変わっても各行の操作を作り直さない。 */
  const handleRowLayout = useCallback(
    (event: LayoutChangeEvent, position: number, number: number) => {
      const { y, height } = event.nativeEvent.layout;
      mediaVisibility.setRowLayout(position, y, height);
      if (number === focusRef.current.focusedResponseNumber) focusRef.current.alignPosition();
    },
    [mediaVisibility],
  );

  /** ポップアップの表示領域高を保持し、レス配置済みなら中央へ移動する。 */
  const handleViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      onPanelLayout?.(event);
      viewportHeightRef.current = nextHeight;
      mediaVisibility.setViewportHeight(nextHeight);
      setViewportHeight(nextHeight);
      alignPosition();
    },
    [mediaVisibility, onPanelLayout, alignPosition],
  );

  /** 余白を含まないレス一覧の実寸を保持し、スクロールの必要性を判定する。 */
  const handleContentLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      contentHeightRef.current = nextHeight;
      setContentHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
      alignPosition();
    },
    [alignPosition],
  );

  const popupReady = usePopupInitialPosition(
    scrollViewRef,
    true,
    () => {
      const height = viewportHeightRef.current;
      const content = contentHeightRef.current;
      if (!height || !content || initialScrollFrameRef.current !== null) return null;
      const offset =
        content <= height + 1 || (!initialScrollToEnd && focusedResponseNumber === null)
          ? 0
          : alignmentRef.current?.target;
      return offset === undefined ? null : { offset, contentHeight: content, viewportHeight: height };
    },
    onPositionTimeout,
  );
  const interruptAlignment = () => {
    alignmentInterruptedRef.current = true;
    mediaVisibility.resumeUpdates();
  };

  return (
    <ScrollView
      decelerationRate={decelerationRate}
      ref={scrollViewRef}
      onLayout={handleViewportLayout}
      onScrollBeginDrag={interruptAlignment}
      {...(Platform.OS === "web"
        ? { onWheel: interruptAlignment, onTouchStart: interruptAlignment, onPointerDown: interruptAlignment }
        : {})}
      onScroll={(event) => {
        const y = event.nativeEvent.contentOffset.y;
        mediaVisibility.setScrollOffset(y);
        const command = alignmentRef.current;
        if (!command || alignmentInterruptedRef.current) return;
        // 一時的に小さい内容高で移動が丸められたら、最新の実寸で一度だけ再試行する。
        if (Math.abs(command.target - y) <= 1) command.retry = "idle";
        else if (command.retry === "idle") {
          command.retry = "pending";
          alignPosition();
        }
      }}
      scrollEventThrottle={48}
      scrollEnabled={interactionEnabled && scrollRequired}
      showsVerticalScrollIndicator={scrollRequired}
      pointerEvents={popupReady ? "auto" : "none"}
      style={[
        Platform.OS === "web" && alignment === "center" ? styles.treeScroll : styles.measuredScroll,
        !popupReady && { opacity: 0 },
      ]}
    >
      <View onLayout={handleContentLayout} style={styles.treeItems}>
        {items.map((item, index) => renderRow(item, index, handleRowLayout))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  treeScroll: { flex: 1 },
  measuredScroll: { flexGrow: 0, flexShrink: 1 },
  treeItems: { alignSelf: "stretch" },
});
