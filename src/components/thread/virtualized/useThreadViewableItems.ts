import { useMemo } from "react";
import {
  areRangesEqual,
  trimVirtualizedRenderRange,
  type VirtualizedRenderRange as VisibleRange,
} from "@/functions/thread/virtualizedRenderRange";
import type { ThreadVirtualizedListProps } from "../ThreadVirtualizedList.types";

/** 表示範囲から親への通知とメディア準備範囲を作り、同じ内容の再通知を省く。 */
export function useThreadViewableItems<T>(
  data: readonly T[],
  onVisibleRangeChanged: ThreadVirtualizedListProps<T>["onVisibleRangeChanged"],
  mayRenderItemMedia: ThreadVirtualizedListProps<T>["mayRenderItemMedia"],
) {
  /**
   * 可視範囲の変化を親へ伝え、同じモデルと範囲の二重通知を避ける。
   * @param range 現在画面に重なる項目の範囲。
   */
  const emitViewableItems = useMemo(() => {
    let lastRange: VisibleRange | undefined;
    return (range: VisibleRange) => {
      if (!onVisibleRangeChanged || (lastRange && areRangesEqual(lastRange, range))) return;
      lastRange = range;
      onVisibleRangeChanged(range.start, range.end, data);
    };
  }, [data, onVisibleRangeChanged]);

  // 先読みと可視帯を交互に照会する。直近2範囲だけを保持し、スクロール距離に応じて増やさない。
  const getMediaRange = useMemo(() => {
    const includesMedia = (index: number) => {
      const item = data[index];
      return item !== undefined && !!mayRenderItemMedia?.(item);
    };
    let latest: { range: VisibleRange; result: VisibleRange } | undefined;
    let previous: typeof latest;
    return (range: VisibleRange) => {
      if (!mayRenderItemMedia) return range;
      if (latest && areRangesEqual(latest.range, range)) return latest.result;
      if (previous && areRangesEqual(previous.range, range)) return previous.result;
      const result = trimVirtualizedRenderRange(range, includesMedia);
      previous = latest;
      latest = { range, result };
      return result;
    };
  }, [data, mayRenderItemMedia]);

  return { emitViewableItems, getMediaRange };
}
