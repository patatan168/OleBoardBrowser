/** 範囲・配置通知だけの更新では、保持済みセルの本文準備と位置workletを作り直さない。 */
import { type ComponentProps, memo, useCallback, useMemo } from "react";
import {
  type MediaPreviewPriorities,
  MediaPreviewPriorityContext,
} from "@/components/media/MediaPreviewPriorityContext";
import { type ItemLayoutMeasurement, StabilizedItemContainer } from "./StabilizedItemContainer";
import type { ThreadVirtualizedListProps } from "./ThreadVirtualizedList.types";

type Props<T> = Omit<ComponentProps<typeof StabilizedItemContainer>, "children" | "onLayout" | "onPlacementLayout"> & {
  layoutCacheKey: string;
  item: T;
  index: number;
  contentActive: boolean;
  mediaActive: boolean;
  initialBodyRenderHeight?: number;
  deferStartingMediaPreviews?: boolean;
  mediaPriorities?: MediaPreviewPriorities;
  renderItem: ThreadVirtualizedListProps<T>["renderItem"];
  onItemLayout: (itemKey: string, layoutCacheKey: string, event: ItemLayoutMeasurement) => void;
  onItemLaidOut: (index: number) => void;
  onItemContentReady: (itemKey: string, layoutCacheKey: string) => void;
};

/** 内容の変更と配置の変更を分け、座標だけが変わる場合にも本文を再利用する。 */
function ThreadVirtualizedCellImpl<T>({
  item,
  index,
  contentActive,
  mediaActive,
  initialBodyRenderHeight = 0,
  deferStartingMediaPreviews = false,
  mediaPriorities,
  renderItem,
  onItemLayout,
  onItemLaidOut,
  onItemContentReady,
  itemKey,
  layoutCacheKey,
  ...containerProps
}: Props<T>) {
  const priority = useMemo(
    () => (mediaPriorities ? { priorities: mediaPriorities, index } : null),
    [mediaPriorities, index],
  );
  const onContentReady = useCallback(() => {
    onItemContentReady(itemKey, layoutCacheKey);
  }, [itemKey, layoutCacheKey, onItemContentReady]);
  const content = useMemo(
    () =>
      renderItem({
        item,
        index,
        contentActive,
        mediaActive,
        onContentReady,
        bodyRenderKey: itemKey,
        initialBodyRenderHeight,
        deferStartingMediaPreviews,
      }),
    [
      renderItem,
      item,
      index,
      contentActive,
      mediaActive,
      onContentReady,
      itemKey,
      initialBodyRenderHeight,
      deferStartingMediaPreviews,
    ],
  );
  const onLayout = useCallback(
    (event: ItemLayoutMeasurement) => {
      onItemLayout(itemKey, layoutCacheKey, event);
    },
    [itemKey, layoutCacheKey, onItemLayout],
  );
  const onPlacementLayout = useCallback(() => onItemLaidOut(index), [index, onItemLaidOut]);
  return (
    <StabilizedItemContainer
      {...containerProps}
      itemKey={itemKey}
      layoutCacheKey={layoutCacheKey}
      onLayout={onLayout}
      onPlacementLayout={onPlacementLayout}
    >
      {priority ? <MediaPreviewPriorityContext value={priority}>{content}</MediaPreviewPriorityContext> : content}
    </StabilizedItemContainer>
  );
}

/** データ・高さ・座標・操作設定が変わったセルだけを更新する。 */
export const ThreadVirtualizedCell = memo(ThreadVirtualizedCellImpl) as typeof ThreadVirtualizedCellImpl;
