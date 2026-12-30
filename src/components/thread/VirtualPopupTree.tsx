/** 長い返信ツリーの可視行を描画し、実測した参照元または末尾へ初回だけ合わせる。 */
import { type ReactElement, useCallback, useRef } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { popupBodyUsesChunks } from "./popupTreeLayout";
import { ThreadVirtualizedList, type ThreadVirtualizedListHandle } from "./ThreadVirtualizedList";

/** 見出しの実測で再描画されても高さ索引を維持する。 */
const getRowKey = (item: TreeResponse) => String(item.index);

type Props = {
  onPositionTimeout: () => void;
  tree: readonly TreeResponse[];
  initialIndex: number;
  initialScrollToEnd: boolean;
  decelerationRate?: number | "normal";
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
  onPositionTimeout,
  initialScrollToEnd,
  decelerationRate,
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
  const cacheKey = useCallback(
    (item: TreeResponse) => `${prefix}${item.index}:${item.treeIndentLevel ?? 0}:${item.hash}`,
    [prefix],
  );
  return (
    <ThreadVirtualizedList
      decelerationRate={decelerationRate}
      ref={ref}
      onPositionTimeout={onPositionTimeout}
      data={tree}
      initialScrollIndex={initialIndex}
      initialScrollAlignment={alignment}
      preparePopupTree
      initialViewportHeight={viewportHeight}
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
        // 中央寄せは一覧の実測補正に任せ、末尾だけnativeの到達確認を開始する。
        if (initialScrollToEnd && !interrupted.current) ref.current?.scrollToEnd("initial-restore");
      }}
      renderItem={({ item, index, onContentReady }) => renderRow(item, index, onContentReady)}
    />
  );
}
