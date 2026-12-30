/** 長い返信ツリーの可視行を描画し、実測した参照元または末尾へ初回だけ合わせる。 */
import { type ReactElement, useCallback, useRef } from "react";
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
  sourceResponseNumber?: number;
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
  sourceResponseNumber,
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
  const prefix = `pt:${layoutKey}:`;
  const cacheKey = useCallback(
    (item: TreeResponse) =>
      `${prefix}${item.index === sourceResponseNumber ? "s" : ""}${item.treeIndentLevel ?? 0}:${item.hash}`,
    [prefix, sourceResponseNumber],
  );
  /** 遅れて届いた初回計測で利用者のスクロールを巻き戻さない。 */
  const align = () => {
    const list = ref.current;
    // 先頭行の中央寄せは常に上端に収まるため、同じ位置への再移動を発行しない。
    if (!list || interrupted.current || (initialIndex === 0 && !initialScrollToEnd)) return;
    const layout = list.getLayout(initialIndex);
    if (!layout) return;
    const viewPosition = getInitialItemViewPosition(alignment, layout.height, viewportHeight);
    void list.scrollToIndex({ index: initialIndex, viewPosition, animated: false });
  };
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
      onLoad={align}
      renderItem={({ item, index, onContentReady }) => renderRow(item, index, onContentReady)}
    />
  );
}
