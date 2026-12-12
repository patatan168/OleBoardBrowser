import { useCallback, useMemo } from "react";
import {
  areRangesEqual,
  trimVirtualizedRenderRange,
  type VirtualizedRenderRange as VisibleRange,
} from "@/functions/thread/virtualizedRenderRange";
import type { ThreadVirtualizedListProps, ThreadVirtualizedViewToken } from "../ThreadVirtualizedList.types";

/** 表示範囲から親への通知とメディア準備範囲を作り、同じ内容の再通知を省く。 */
export function useThreadViewableItems<T>(
  data: readonly T[],
  keyExtractor: ThreadVirtualizedListProps<T>["keyExtractor"],
  onViewableItemsChanged: ThreadVirtualizedListProps<T>["onViewableItemsChanged"],
  mayRenderItemMedia: ThreadVirtualizedListProps<T>["mayRenderItemMedia"],
) {
  /**
   * 可視範囲の変化を親へ伝え、同じモデルと範囲の二重通知を避ける。
   * @param range 現在画面に重なる項目の範囲。
   */
  const emitViewableItems = useMemo(() => {
    let lastRange: VisibleRange | undefined;
    return (range: VisibleRange) => {
      if (!onViewableItemsChanged || (lastRange && areRangesEqual(lastRange, range))) return;
      lastRange = range;
      const viewableItems: ThreadVirtualizedViewToken<T>[] = [];
      for (let index = range.start; index <= range.end; index += 1) {
        const item = data[index];
        if (item === undefined) continue;
        viewableItems.push({ index, isViewable: true, item, key: keyExtractor(item, index) });
      }
      onViewableItemsChanged({ viewableItems });
    };
  }, [data, keyExtractor, onViewableItemsChanged]);

  /** メディアがあるレスだけで範囲を作り、文章だけの境界移動で画像の制御を更新しない。 */
  const getMediaRange = useCallback(
    (range: VisibleRange) => {
      if (!mayRenderItemMedia) return range;
      return trimVirtualizedRenderRange(range, (index) => {
        const item = data[index];
        return item !== undefined && mayRenderItemMedia(item);
      });
    },
    [data, mayRenderItemMedia],
  );

  return { emitViewableItems, getMediaRange };
}
