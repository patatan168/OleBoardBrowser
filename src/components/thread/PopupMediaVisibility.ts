/** ポップアップ内でメディアを読み込む範囲と行単位の購読を管理する。 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

type RowLayout = { height: number; y: number };
type IndexRange = { end: number; start: number };

const INITIAL_ACTIVE_RADIUS = 2;
const VERTICAL_OVERSCAN_RATIO = 0.75;

/** ポップアップ内の可視行だけへメディア取得許可を配信する軽量ストア。 */
export class PopupMediaVisibilityController {
  private activeRange: IndexRange;
  private frame: number | null = null;
  private listenersByIndex?: Map<number, Set<() => void>>;
  private updatesEnabled: boolean;
  private readonly rowLayouts: Array<RowLayout | undefined> = [];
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
    if (this.rowLayouts.length > nextCount) this.rowLayouts.length = nextCount;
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

  /** 同じツリー内の参照元変更時に、メディア判定と同じ行座標を参照する。 */
  getRowLayout(index: number): Readonly<RowLayout> | undefined {
    return this.rowLayouts[index];
  }

  /** 行のコンテンツ内位置を登録する。 */
  setRowLayout(index: number, y: number, height: number) {
    const previous = this.rowLayouts[index];
    if (previous?.y === y && previous.height === height) return;
    this.rowLayouts[index] = { y, height };
    this.scheduleUpdate();
  }

  /** 現在の縦スクロール位置を反映する。 */
  setScrollOffset(offset: number) {
    const next = Math.max(0, offset);
    if (this.scrollOffset === next) return;
    this.scrollOffset = next;
    this.scheduleUpdate();
  }

  /** ポップアップの実表示高を反映する。 */
  setViewportHeight(height: number) {
    const next = Math.max(0, height);
    if (this.viewportHeight === next) return;
    this.viewportHeight = next;
    this.scheduleUpdate();
  }

  /** 投稿者一覧と返信ツリーで仮想リストの可視行通知を共有する。 */
  onViewableItemsChanged = ({ viewableItems }: { viewableItems: readonly { index: number | null | undefined }[] }) => {
    let first = this.itemCount;
    let last = -1;
    for (const { index } of viewableItems) {
      if (index == null) continue;
      first = Math.min(first, index);
      last = Math.max(last, index);
    }
    this.onVisibleRangeChanged(first, last);
  };

  /** 仮想リストの表示範囲は行別の通知へ展開せずに使う。 */
  onVisibleRangeChanged = (first: number, last: number) => {
    if (last < first) return;
    this.setActiveRange(Math.max(0, first - 1), Math.min(this.itemCount - 1, last + 1));
  };

  /** 指定行の表示許可が変わった場合だけ通知を受け取る。 */
  subscribe = (index: number, listener: () => void) => {
    this.listenersByIndex ??= new Map();
    const subscriptions = this.listenersByIndex;
    const listeners = subscriptions.get(index) ?? new Set<() => void>();
    listeners.add(listener);
    subscriptions.set(index, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size && subscriptions.get(index) === listeners) subscriptions.delete(index);
    };
  };

  /** 所有コンポーネントの破棄時に予約済み計算と購読を解放する。 */
  dispose() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.listenersByIndex?.clear();
    this.listenersByIndex = undefined;
  }

  private scheduleUpdate() {
    if (!this.updatesEnabled || this.frame !== null || !this.rowLayouts.length) return;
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
    // 実寸を登録するのは短いツリーだけ。仮想一覧では可視行通知を使う。
    for (let index = 0; index < this.rowLayouts.length; index++) {
      const layout = this.rowLayouts[index];
      if (!layout || layout.y + layout.height < visibleStart || layout.y > visibleEnd) continue;
      if (start < 0) start = index;
      end = index;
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
    if (!this.listenersByIndex?.size) return;
    this.notifyOutside(previous, this.activeRange);
    this.notifyOutside(this.activeRange, previous);
  }

  /** 移動前後で重なる行と、ジャンプで飛び越えた区間には通知しない。 */
  private notifyOutside(range: IndexRange, other: IndexRange) {
    for (let index = range.start; index <= range.end; index++) {
      if (index >= other.start && index <= other.end) {
        index = other.end;
        continue;
      }
      const listeners = this.listenersByIndex?.get(index);
      if (listeners) for (const listener of listeners) listener();
    }
  }
}

/** 表示中のパネルだけがメディアの購読と実測更新を所有する。 */
export function usePopupMediaVisibility(itemCount: number, initialIndex: number, holdInitialRange = false) {
  const [controller] = useState(() => new PopupMediaVisibilityController(itemCount, initialIndex, holdInitialRange));
  useEffect(() => controller.setItemCount(itemCount), [controller, itemCount]);
  useEffect(() => () => controller.dispose(), [controller]);
  return controller;
}

/** 行ごとに取得許可だけを購読し、範囲外レスの再描画を避ける。 */
export function usePopupMediaActive(controller: PopupMediaVisibilityController, index: number) {
  const subscribe = useCallback((listener: () => void) => controller.subscribe(index, listener), [controller, index]);
  const getSnapshot = useCallback(() => controller.isActive(index), [controller, index]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
