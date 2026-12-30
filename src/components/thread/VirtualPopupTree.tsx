/** 長い返信ツリーの可視行を描画し、実測した参照元または末尾へ初回だけ合わせる。 */
import { type ReactElement, useCallback, useLayoutEffect, useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { getInitialItemViewPosition } from "@/functions/thread/virtualizedRenderRange";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { popupBodyUsesChunks } from "./popupTreeLayout";
import { ThreadVirtualizedList, type ThreadVirtualizedListHandle } from "./ThreadVirtualizedList";

/** 見出しの実測で再描画されても高さ索引を維持する。 */
const getRowKey = (item: TreeResponse) => String(item.index);

type Props = {
  tree: readonly TreeResponse[];
  initialIndex: number;
  initialScrollToEnd: boolean;
  viewportHeight: number;
  interactionEnabled: boolean;
  layoutKey: string;
  estimatedHeight: number;
  getPreparedItemHeight: (item: TreeResponse) => number | undefined;
  mediaVisibility: PopupMediaVisibilityController;
  renderRow: (
    item: TreeResponse,
    index: number,
    onLayout: (event: LayoutChangeEvent, position: number, responseNumber: number) => void,
  ) => ReactElement;
};

/** 画面外の本文解析を避け、計測済みの行高は同じ幅・表示設定・字下げの間だけ使う。 */
export function VirtualPopupTree({
  tree,
  initialIndex,
  initialScrollToEnd,
  viewportHeight,
  interactionEnabled,
  layoutKey,
  estimatedHeight,
  getPreparedItemHeight,
  mediaVisibility,
  renderRow,
}: Props) {
  const ref = useRef<ThreadVirtualizedListHandle>(null);
  const interrupted = useRef(false);
  const alignment = initialScrollToEnd ? "end" : "center";
  const cancelAlignment = () => {
    interrupted.current = true;
  };
  // ツリーの参照元は背景色だけが変わるため、実測高と高さ索引を共有できる。
  const prefix = `pt:${layoutKey}:`;
  const cacheKey = useCallback((item: TreeResponse) => `${prefix}${item.treeIndentLevel ?? 0}:${item.hash}`, [prefix]);
  /** 初回表示後の履歴移動でも、同じ一覧の実測座標から新しい参照元を求める。 */
  const align = useCallback(() => {
    const list = ref.current;
    if (!list || interrupted.current) return;
    const layout = list.getLayout(initialIndex);
    if (!layout) return;
    const viewPosition = getInitialItemViewPosition(alignment, layout.height, viewportHeight);
    void list.scrollToIndex({ index: initialIndex, viewPosition, animated: false });
  }, [alignment, initialIndex, viewportHeight]);
  const previousFocus = useRef({ initialIndex, alignment });
  useLayoutEffect(() => {
    if (previousFocus.current.initialIndex === initialIndex && previousFocus.current.alignment === alignment) return;
    previousFocus.current = { initialIndex, alignment };
    interrupted.current = false;
    align();
  }, [align, alignment, initialIndex]);
  return (
    <ThreadVirtualizedList
      ref={ref}
      data={tree}
      initialScrollIndex={initialIndex}
      initialScrollAlignment={alignment}
      initialViewportHeight={viewportHeight}
      drawDistance={viewportHeight}
      estimatedItemHeight={estimatedHeight}
      getPreparedItemHeight={getPreparedItemHeight}
      getItemLayoutCacheKey={cacheKey}
      mayRenderItemBodyInChunks={popupBodyUsesChunks}
      keyExtractor={getRowKey}
      pullUpRefreshDistance={0}
      scrollEnabled={interactionEnabled}
      showsVerticalScrollIndicator
      persistentScrollbar
      onVisibleRangeChanged={mediaVisibility.onVisibleRangeChanged}
      onScrollBeginDrag={cancelAlignment}
      onWebUserScrollStart={cancelAlignment}
      onLoad={() => {
        // 初回の先頭配置だけは既に上端にある。履歴で先頭へ戻るときは移動が必要。
        if (initialIndex !== 0 || initialScrollToEnd) align();
      }}
      renderItem={({ item, index, onContentReady }) => renderRow(item, index, onContentReady)}
    />
  );
}
