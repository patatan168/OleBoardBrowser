import { useCallback, useSyncExternalStore } from "react";

type RowLayout = { height: number; y: number };
type IndexRange = { end: number; start: number };

const INITIAL_ACTIVE_RADIUS = 2;
const VERTICAL_OVERSCAN_RATIO = 0.75;

/** ポップアップ内の可視行だけへメディア取得許可を配信する軽量ストア。 */
export class PopupMediaVisibilityController {
  private activeRange: IndexRange;
  private frame: number | null = null;
  private readonly listenersByIndex = new Map<number, Set<() => void>>();
  private measuredRowCount = 0;
  private updatesEnabled: boolean;
  private readonly rowLayouts: Array<RowLayout | undefined>;
  private scrollOffset = 0;
  private viewportHeight = 0;

  constructor(
    private itemCount: number,
    initialIndex: number,
    holdInitialRange = false,
  ) {
    this.updatesEnabled = !holdInitialRange;
    const boundedIndex = itemCount > 0 ? Math.max(0, Math.min(itemCount - 1, initialIndex)) : 0;
    this.activeRange = {
      start: Math.max(0, boundedIndex - INITIAL_ACTIVE_RADIUS),
      end: itemCount > 0 ? Math.min(itemCount - 1, boundedIndex + INITIAL_ACTIVE_RADIUS) : -1,
    };
    this.rowLayouts = Array.from({ length: itemCount });
  }

  /** 対象レスへの初期移動が済んだ後、実際の表示位置による範囲更新を開始する。 */
  resumeUpdates() {
    if (this.updatesEnabled) return;
    this.updatesEnabled = true;
    this.scheduleUpdate();
  }

  /** レス更新で件数だけが変わった場合も、現在の表示位置と実測値を維持する。 */
  setItemCount(itemCount: number) {
    const nextCount = Math.max(0, Math.floor(itemCount));
    if (nextCount === this.itemCount) return;
    this.itemCount = nextCount;
    this.rowLayouts.length = nextCount;
    this.measuredRowCount = this.rowLayouts.reduce((count, layout) => count + (layout ? 1 : 0), 0);
    const lastIndex = nextCount - 1;
    this.setActiveRange(
      nextCount > 0 ? Math.min(this.activeRange.start, lastIndex) : 0,
      nextCount > 0 ? Math.min(this.activeRange.end, lastIndex) : -1,
    );
    this.scheduleUpdate();
  }

  /** 指定行が取得許可範囲に含まれるか返す。 */
  isActive(index: number) {
    return index >= this.activeRange.start && index <= this.activeRange.end;
  }

  /** 行のコンテンツ内位置を登録する。 */
  setRowLayout(index: number, y: number, height: number) {
    if (!this.rowLayouts[index]) this.measuredRowCount += 1;
    this.rowLayouts[index] = { y, height };
    this.scheduleUpdate();
  }

  /** 現在の縦スクロール位置を反映する。 */
  setScrollOffset(offset: number) {
    this.scrollOffset = Math.max(0, offset);
    this.scheduleUpdate();
  }

  /** ポップアップの実表示高を反映する。 */
  setViewportHeight(height: number) {
    this.viewportHeight = Math.max(0, height);
    this.scheduleUpdate();
  }

  /** 仮想リストが通知した可視行と、その前後1行だけを取得許可へ切り替える。 */
  setVisibleIndexes(indexes: readonly number[]) {
    if (indexes.length === 0) return;
    const start = Math.max(0, Math.min(...indexes) - 1);
    const end = Math.min(this.itemCount - 1, Math.max(...indexes) + 1);
    this.setActiveRange(start, end);
  }

  /** 指定行の表示許可が変わった場合だけ通知を受け取る。 */
  subscribe = (index: number, listener: () => void) => {
    const listeners = this.listenersByIndex.get(index) ?? new Set<() => void>();
    listeners.add(listener);
    this.listenersByIndex.set(index, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listenersByIndex.delete(index);
    };
  };

  /** 所有コンポーネントの破棄時に予約済み計算と購読を解放する。 */
  dispose() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.listenersByIndex.clear();
  }

  private scheduleUpdate() {
    if (!this.updatesEnabled || this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.updateActiveRange();
    });
  }

  private updateActiveRange() {
    if (this.itemCount === 0 || this.viewportHeight <= 0) return;
    const overscan = this.viewportHeight * VERTICAL_OVERSCAN_RATIO;
    const visibleStart = Math.max(0, this.scrollOffset - overscan);
    const visibleEnd = this.scrollOffset + this.viewportHeight + overscan;
    let start = -1;
    let end = -1;
    if (this.measuredRowCount === this.itemCount) {
      let low = 0;
      let high = this.itemCount - 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const layout = this.rowLayouts[middle];
        if (layout && layout.y + layout.height >= visibleStart) {
          start = middle;
          high = middle - 1;
        } else {
          low = middle + 1;
        }
      }
      low = 0;
      high = this.itemCount - 1;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const layout = this.rowLayouts[middle];
        if (layout && layout.y <= visibleEnd) {
          end = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
    } else {
      for (let index = 0; index < this.itemCount; index += 1) {
        const layout = this.rowLayouts[index];
        if (!layout || layout.y + layout.height < visibleStart || layout.y > visibleEnd) continue;
        if (start < 0) start = index;
        end = index;
      }
    }
    if (start < 0 || end < 0) return;
    start = Math.max(0, start - 1);
    end = Math.min(this.itemCount - 1, end + 1);
    this.setActiveRange(start, end);
  }

  private setActiveRange(start: number, end: number) {
    if (start === this.activeRange.start && end === this.activeRange.end) return;
    const previous = this.activeRange;
    this.activeRange = { start, end };
    for (let index = previous.start; index <= previous.end; index += 1) {
      if (index >= start && index <= end) continue;
      for (const listener of this.listenersByIndex.get(index) ?? []) listener();
    }
    for (let index = start; index <= end; index += 1) {
      if (index >= previous.start && index <= previous.end) continue;
      for (const listener of this.listenersByIndex.get(index) ?? []) listener();
    }
  }
}

/** 行ごとに取得許可だけを購読し、範囲外レスの再描画を避ける。 */
export function usePopupMediaActive(
  controller: PopupMediaVisibilityController | undefined,
  index: number,
  enabled = true,
) {
  const subscribe = useCallback(
    (listener: () => void) => (controller && enabled ? controller.subscribe(index, listener) : () => undefined),
    [controller, enabled, index],
  );
  const getSnapshot = useCallback(
    () => !enabled || (controller?.isActive(index) ?? true),
    [controller, enabled, index],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
