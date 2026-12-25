/** レスごとの推定高と実測高を保持し、一覧内の位置と項目インデックスの相互変換に使う。 */

import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import { setRecentEntry } from "@/functions/common/setRecentEntry";
import { getOrCreateLayoutEstimate } from "@/functions/thread/layoutEstimateCache";
import {
  getMountLayoutMinimumHeight,
  hasFixedHeightAdjustmentChanged,
  resolveReusedItemHeightWithFixedAdjustment,
} from "@/functions/thread/virtualizedRenderRange";

const LAYOUT_CACHE_LIMIT = 12_000;
const measuredHeightCache = new Map<string, number>();
const estimatedHeightCache = new Map<string, number>();

/** バックグラウンド移行時に、再計算可能なレス高キャッシュを破棄する。 */
export function clearThreadVirtualizedHeightCaches(): void {
  measuredHeightCache.clear();
  estimatedHeightCache.clear();
}

registerRuntimeMemoryCleanup("thread-virtualized-heights", clearThreadVirtualizedHeightCaches);

/** 新しく実測した高さから順に残し、スレッドを開き直した場合も初期座標へ反映する。 */
export function rememberMeasuredHeight(key: string, height: number) {
  setRecentEntry(measuredHeightCache, key, height, LAYOUT_CACHE_LIMIT);
}

/** 可変高レスの累積高を対数時間で検索・更新するFenwick木。 */
export class HeightIndex<T> {
  private readonly cacheKeys: string[];
  private readonly fixedHeightAdjustments: number[];
  readonly heights: number[];
  private readonly indexByItemKey = new Map<string, number>();
  private readonly itemKeys: string[];
  private readonly layoutObserved: boolean[];
  private readonly measured: boolean[];
  private readonly stableForCacheKey: boolean[];
  private readonly tree: number[];
  /** 直前モデルとの間で、レス本体外の固定高が付け替わったか。 */
  readonly fixedHeightAdjustmentChangedFromPrevious: boolean;

  constructor(
    readonly data: readonly T[],
    getCacheKey: (item: T, index: number) => string,
    getEstimatedHeight: (item: T, index: number) => number,
    getItemKey: (item: T, index: number) => string,
    previous?: HeightIndex<T>,
    initialEstimates?: Readonly<{ cacheKeys: readonly string[]; heights?: readonly number[] }>,
    getFixedHeightAdjustment?: (item: T, index: number) => number,
    preserveMeasuredItemKey?: string,
  ) {
    let fixedHeightAdjustmentChangedFromPrevious = false;
    const previousHasUniqueKeys = previous !== undefined && previous.indexByItemKey.size === previous.length;
    this.cacheKeys = new Array(data.length);
    this.fixedHeightAdjustments = new Array(data.length);
    this.heights = new Array(data.length);
    this.itemKeys = new Array(data.length);
    this.layoutObserved = new Array(data.length).fill(false);
    this.measured = new Array(data.length).fill(false);
    this.stableForCacheKey = new Array(data.length).fill(false);
    for (let index = 0; index < data.length; index += 1) {
      const item = data[index];
      if (item === undefined) continue;
      const cacheKey = initialEstimates?.cacheKeys[index] ?? getCacheKey(item, index);
      const itemKey = getItemKey(item, index);
      // 末尾追加で位置が変わらないレスは、以前のキーが重複していなければMapを引かずに照合できる。
      const previousIndex =
        previousHasUniqueKeys && previous.itemKeys[index] === itemKey ? index : previous?.indexByItemKey.get(itemKey);
      const requestedFixedHeightAdjustment = getFixedHeightAdjustment?.(item, index) ?? 0;
      const fixedHeightAdjustment = Number.isFinite(requestedFixedHeightAdjustment)
        ? Math.max(0, requestedFixedHeightAdjustment)
        : 0;
      const previousFixedHeightAdjustment =
        previousIndex === undefined ? 0 : (previous?.fixedHeightAdjustments[previousIndex] ?? 0);
      if (previousFixedHeightAdjustment !== fixedHeightAdjustment) {
        fixedHeightAdjustmentChangedFromPrevious ||= hasFixedHeightAdjustmentChanged(
          previous !== undefined,
          previousFixedHeightAdjustment,
          fixedHeightAdjustment,
        );
      }
      const previousHeight = previousIndex === undefined ? undefined : previous?.heights[previousIndex];
      const preservePreviousMeasuredHeight =
        itemKey === preserveMeasuredItemKey &&
        previousIndex !== undefined &&
        previous?.layoutObserved[previousIndex] === true &&
        previousHeight !== undefined;
      this.cacheKeys[index] = cacheKey;
      this.fixedHeightAdjustments[index] = fixedHeightAdjustment;
      this.itemKeys[index] = itemKey;
      this.indexByItemKey.set(itemKey, index);
      if (previous && previousIndex !== undefined && previous.cacheKeys[previousIndex] === cacheKey) {
        this.layoutObserved[index] = previous.layoutObserved[previousIndex];
        this.measured[index] = previous.measured[previousIndex];
        this.stableForCacheKey[index] =
          previous.stableForCacheKey[previousIndex] ||
          (!preservePreviousMeasuredHeight && measuredHeightCache.has(cacheKey));
        this.heights[index] = previousHeight ?? Math.max(1, getEstimatedHeight(item, index));
        continue;
      }
      const cachedHeight = measuredHeightCache.get(cacheKey);
      // 同じnative Viewでcache keyだけ変わり外寸が同じ場合、onLayoutは再通知されないため直前の観測を継承する。
      // 実際に高さが変われば後続onLayoutがこの暫定値を更新し、末尾要求も同じIDで再追従する。
      this.layoutObserved[index] = previousIndex !== undefined && (previous?.layoutObserved[previousIndex] ?? false);
      this.measured[index] =
        previousIndex !== undefined
          ? (previous?.measured[previousIndex] ?? cachedHeight !== undefined)
          : cachedHeight !== undefined;
      this.stableForCacheKey[index] = !preservePreviousMeasuredHeight && cachedHeight !== undefined;
      // 表示位置を固定するレスでは直前の実測を優先する。それ以外は現在のレイアウトのキャッシュを使う。
      if (!preservePreviousMeasuredHeight && cachedHeight !== undefined) {
        this.heights[index] = cachedHeight;
      } else if (previousHeight !== undefined) {
        this.heights[index] = resolveReusedItemHeightWithFixedAdjustment(
          previousHeight,
          previousFixedHeightAdjustment,
          fixedHeightAdjustment,
        );
      } else {
        this.heights[index] = getOrCreateLayoutEstimate(
          estimatedHeightCache,
          cacheKey,
          () => initialEstimates?.heights?.[index] ?? getEstimatedHeight(item, index),
          LAYOUT_CACHE_LIMIT,
        );
      }
    }
    this.fixedHeightAdjustmentChangedFromPrevious = fixedHeightAdjustmentChangedFromPrevious;
    this.tree = new Array(this.heights.length + 1).fill(0);
    for (let index = 1; index < this.tree.length; index += 1) {
      this.tree[index] = (this.tree[index] ?? 0) + (this.heights[index - 1] ?? 0);
      const parent = index + (index & -index);
      if (parent < this.tree.length) this.tree[parent] = (this.tree[parent] ?? 0) + (this.tree[index] ?? 0);
    }
  }

  private add(index: number, delta: number) {
    for (let treeIndex = index + 1; treeIndex < this.tree.length; treeIndex += treeIndex & -treeIndex) {
      this.tree[treeIndex] = (this.tree[treeIndex] ?? 0) + delta;
    }
  }

  get length() {
    return this.heights.length;
  }

  get totalHeight() {
    return this.offsetForIndex(this.heights.length);
  }

  getItemKey(index: number) {
    return this.itemKeys[index];
  }

  getCacheKey(index: number) {
    return this.cacheKeys[index];
  }

  /** 一覧の入れ替え時に、削除されたレスや旧レイアウトの本文準備済みキーを解放する。 */
  retainReadyKeys(previous: ReadonlySet<string>) {
    const retained = new Set<string>();
    for (const key of this.cacheKeys) {
      if (previous.has(key)) retained.add(key);
    }
    return retained;
  }

  indexForItemKey(key: string) {
    return this.indexByItemKey.get(key) ?? -1;
  }

  /** 指定項目より前の高さを合計する。末尾の次を指定すると一覧全体の高さになる。 */
  offsetForIndex(index: number) {
    let total = 0;
    for (
      let treeIndex = Math.min(this.heights.length, Math.max(0, index));
      treeIndex > 0;
      treeIndex -= treeIndex & -treeIndex
    ) {
      total += this.tree[treeIndex] ?? 0;
    }
    return total;
  }

  /** 表示前の推定だけを改善し、実測済み・配置済みとしては扱わない。 */
  updateEstimate(index: number, height: number) {
    const previous = this.heights[index];
    if (
      previous === undefined ||
      this.measured[index] ||
      !Number.isFinite(height) ||
      height <= 0 ||
      previous === height
    )
      return 0;
    const delta = height - previous;
    this.heights[index] = height;
    this.add(index, delta);
    return delta;
  }

  /** 実測済みと記録し、一覧の累積高に反映した差分を返す。 */
  update(index: number, height: number) {
    const previous = this.heights[index];
    if (previous === undefined) return 0;
    const hadStableHeight = this.stableForCacheKey[index];
    this.layoutObserved[index] = true;
    this.measured[index] = true;
    this.stableForCacheKey[index] = true;
    // 初回実測は小さな差も反映し、同じレイアウトの再測定時だけ座標の丸め誤差を吸収する。
    if (previous === height || (hadStableHeight && Math.abs(previous - height) < 0.01)) return 0;
    const delta = height - previous;
    this.heights[index] = height;
    this.add(index, delta);
    return delta;
  }

  isRangeMeasured(start: number, end: number) {
    for (let index = Math.max(0, start); index <= Math.min(end, this.length - 1); index += 1) {
      if (!this.measured[index]) return false;
    }
    return true;
  }

  /** 同一キャッシュキーで確定済みの場合だけ、再マウント中に維持できる高さを返す。 */
  getStableHeight(index: number) {
    return this.stableForCacheKey[index] ? this.heights[index] : undefined;
  }

  /** 同一レイアウトの実測高だけを再マウント中の最小高として返す。 */
  getMountMinimumHeight(index: number) {
    return getMountLayoutMinimumHeight(this.getStableHeight(index));
  }

  /** 指定範囲が現在の一覧モデルで少なくとも一度native layoutを報告済みか返す。 */
  isRangeLayoutObserved(start: number, end: number) {
    for (let index = Math.max(0, start); index <= Math.min(end, this.length - 1); index += 1) {
      if (!this.layoutObserved[index]) return false;
    }
    return true;
  }

  /** 指定座標を含む項目を返す。範囲外は先頭または末尾に収め、空の一覧は -1 を返す。 */
  indexAtOffset(offset: number) {
    if (this.heights.length === 0) return -1;
    const target = Math.max(0, Math.min(offset, Math.max(0, this.totalHeight - 0.5)));
    let treeIndex = 0;
    let accumulated = 0;
    let bit = 1;
    while (bit * 2 < this.tree.length) bit *= 2;
    for (; bit > 0; bit >>= 1) {
      const nextIndex = treeIndex + bit;
      const nextValue = accumulated + (this.tree[nextIndex] ?? 0);
      if (nextIndex < this.tree.length && nextValue <= target) {
        treeIndex = nextIndex;
        accumulated = nextValue;
      }
    }
    return Math.min(this.heights.length - 1, treeIndex);
  }
}
