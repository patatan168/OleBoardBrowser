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
  // 実測後の同じキーで推定値を二重に保持しない。
  estimatedHeightCache.delete(key);
  setRecentEntry(measuredHeightCache, key, height, LAYOUT_CACHE_LIMIT);
}

/**
 * 可視範囲と移動先で高さの事前計算を共有する。通常レスの「補正なし」は1ビットで記録し、
 * AAやポップアップなど実際に補正高を持つ行だけ数値を保持する。
 */
export function createPreparedHeightReader<T>(
  data: readonly T[],
  prepare: (item: T, index: number) => number | undefined,
) {
  let unchanged: Uint8Array | undefined;
  let heights: Map<number, number> | undefined;
  return (index: number) => {
    const byte = index >>> 3;
    const mask = 1 << (index & 7);
    if (unchanged && unchanged[byte] & mask) return undefined;
    const cached = heights?.get(index);
    if (cached !== undefined) return cached;
    const item = data[index];
    if (item === undefined) return undefined;
    const height = prepare(item, index);
    if (height === undefined) {
      unchanged ??= new Uint8Array(Math.ceil(data.length / 8));
      unchanged[byte] |= mask;
    } else {
      heights ??= new Map();
      heights.set(index, height);
    }
    return height;
  };
}

// 実測キャッシュ・行の配置通知・現在のキーでの確定は独立して引き継ぐ。
const OBSERVED = 1;
const MEASURED = 2;
const STABLE = 4;

/** 可変高レスの累積高を対数時間で検索・更新するFenwick木。 */
export class HeightIndex<T> {
  private readonly keyExtractor: (item: T, index: number) => string;
  private readonly fixedAdjustment?: (item: T, index: number) => number;
  private readonly cacheKeys: readonly string[];
  private readonly fixedHeightAdjustments?: number[];
  readonly heights: number[];
  private readonly indexByItemKey?: Map<string, number>;
  private readonly itemKeys: string[];
  private readonly flags: Uint8Array;
  private readonly tree: Float64Array;
  private readonly searchBit: number;
  private cachedTotal?: number;
  /** 直前モデルとの間で、レス本体外の固定高が付け替わったか。 */
  readonly fixedHeightAdjustmentChangedFromPrevious: boolean;

  constructor(
    readonly data: readonly T[],
    getCacheKey: (item: T, index: number) => string,
    getEstimatedHeight: number | ((item: T, index: number) => number),
    getItemKey: (item: T, index: number) => string,
    previous?: HeightIndex<T>,
    initialEstimates?: Readonly<{ cacheKeys: readonly string[]; heights?: readonly number[] }>,
    getFixedHeightAdjustment?: (item: T, index: number) => number,
    preserveMeasuredItemKey?: string,
  ) {
    this.keyExtractor = getItemKey;
    this.fixedAdjustment = getFixedHeightAdjustment;
    const constantHeight =
      typeof getEstimatedHeight === "number" && Number.isFinite(getEstimatedHeight)
        ? Math.max(1, getEstimatedHeight)
        : 1;
    let fixedHeightAdjustmentChangedFromPrevious = false;
    const previousHasUniqueKeys =
      previous !== undefined && (!previous.indexByItemKey || previous.indexByItemKey.size === previous.length);
    // 既に揃っている高さキー列は共有し、欠けたキーを補うときだけコピーする。
    const supplied = initialEstimates?.cacheKeys;
    // 表示モードだけ変わり並び・高さ条件が同じなら、不変の索引を共有する。
    // 実測で書き換える配列は旧モデルへの遅延通知に影響されないよう独立させる。
    if (
      previous &&
      previousHasUniqueKeys &&
      data === previous.data &&
      supplied === previous.cacheKeys &&
      getItemKey === previous.keyExtractor &&
      getFixedHeightAdjustment === previous.fixedAdjustment
    ) {
      this.cacheKeys = supplied;
      this.itemKeys = previous.itemKeys;
      this.indexByItemKey = previous.indexByItemKey;
      this.fixedHeightAdjustments = previous.fixedHeightAdjustments;
      this.fixedHeightAdjustmentChangedFromPrevious = false;
      this.heights = previous.heights.slice();
      this.flags = previous.flags.slice();
      this.tree = previous.tree.slice();
      this.searchBit = previous.searchBit;
      this.cachedTotal = previous.cachedTotal;
      for (let i = 0; i < this.flags.length; i++) {
        const flags = this.flags[i];
        if (flags & STABLE || (flags & OBSERVED && this.itemKeys[i] === preserveMeasuredItemKey)) continue;
        if (measuredHeightCache.has(supplied[i])) this.flags[i] |= STABLE;
      }
      return;
    }
    let generated = supplied?.length === data.length ? undefined : new Array<string>(data.length);
    this.heights = new Array(data.length);
    this.itemKeys = new Array(data.length);
    this.flags = new Uint8Array(data.length);
    // 返信ツリーの初回は共通推定高と実測キャッシュだけで決まる。行ごとの引き継ぎ判定を省く。
    const uniformStart =
      !previous && !getFixedHeightAdjustment && !initialEstimates && typeof getEstimatedHeight === "number";
    let allConstant = uniformStart;
    for (let index = 0; index < data.length; index += 1) {
      const item = data[index];
      if (item === undefined) {
        allConstant = false;
        continue;
      }
      const cacheKey = supplied?.[index] ?? getCacheKey(item, index);
      if (!generated && supplied && supplied[index] === undefined) generated = supplied.slice();
      if (generated) generated[index] = cacheKey;
      const itemKey = getItemKey(item, index);
      this.itemKeys[index] = itemKey;
      // 通常の連番は直接引ける。並べ替えや重複が初めて現れた時だけ先頭から索引を補う。
      if (!this.indexByItemKey && itemKey !== String(index + 1)) {
        this.indexByItemKey = new Map();
        for (let i = 0; i < index; i++) {
          const key = this.itemKeys[i];
          if (key !== undefined) this.indexByItemKey.set(key, i);
        }
      }
      this.indexByItemKey?.set(itemKey, index);
      if (uniformStart) {
        const measured = measuredHeightCache.get(cacheKey);
        this.heights[index] = measured ?? constantHeight;
        if (measured !== undefined) {
          this.flags[index] = MEASURED | STABLE;
          if (measured !== constantHeight) allConstant = false;
        }
        continue;
      }
      // 末尾追加で位置が変わらないレスは、以前のキーが重複していなければMapを引かずに照合できる。
      const previousIndex =
        previousHasUniqueKeys && previous.itemKeys[index] === itemKey ? index : previous?.findItemIndex(itemKey);
      const requestedFixedHeightAdjustment = getFixedHeightAdjustment?.(item, index) ?? 0;
      const fixedHeightAdjustment = Number.isFinite(requestedFixedHeightAdjustment)
        ? Math.max(0, requestedFixedHeightAdjustment)
        : 0;
      const previousFixedHeightAdjustment =
        previousIndex === undefined ? 0 : (previous?.fixedHeightAdjustments?.[previousIndex] ?? 0);
      if (previousFixedHeightAdjustment !== fixedHeightAdjustment) {
        fixedHeightAdjustmentChangedFromPrevious ||= hasFixedHeightAdjustmentChanged(
          previous !== undefined,
          previousFixedHeightAdjustment,
          fixedHeightAdjustment,
        );
      }
      const previousHeight = previousIndex === undefined ? undefined : previous?.heights[previousIndex];
      const priorFlags = previousIndex === undefined ? 0 : (previous?.flags[previousIndex] ?? 0);
      const preservePreviousMeasuredHeight =
        itemKey === preserveMeasuredItemKey &&
        previousIndex !== undefined &&
        (priorFlags & OBSERVED) !== 0 &&
        previousHeight !== undefined;
      if (fixedHeightAdjustment > 0) {
        this.fixedHeightAdjustments ??= new Array(data.length);
        this.fixedHeightAdjustments[index] = fixedHeightAdjustment;
      }
      if (previous && previousIndex !== undefined && previous.cacheKeys[previousIndex] === cacheKey) {
        this.flags[index] = priorFlags;
        if (!(priorFlags & STABLE) && !preservePreviousMeasuredHeight && measuredHeightCache.has(cacheKey)) {
          this.flags[index] |= STABLE;
        }
        this.heights[index] =
          previousHeight ??
          (typeof getEstimatedHeight === "number" ? constantHeight : Math.max(1, getEstimatedHeight(item, index)));
        continue;
      }
      const cachedHeight = measuredHeightCache.get(cacheKey);
      // 同じnative Viewでcache keyだけ変わり外寸が同じ場合、onLayoutは再通知されないため直前の観測を継承する。
      // 実際に高さが変われば後続onLayoutがこの暫定値を更新し、末尾要求も同じIDで再追従する。
      this.flags[index] = priorFlags & OBSERVED;
      if (previousIndex !== undefined ? priorFlags & MEASURED : cachedHeight !== undefined) {
        this.flags[index] |= MEASURED;
      }
      if (!preservePreviousMeasuredHeight && cachedHeight !== undefined) this.flags[index] |= STABLE;
      // 表示位置を固定するレスでは直前の実測を優先する。それ以外は現在のレイアウトのキャッシュを使う。
      if (!preservePreviousMeasuredHeight && cachedHeight !== undefined) {
        this.heights[index] = cachedHeight;
      } else if (previousHeight !== undefined) {
        this.heights[index] = resolveReusedItemHeightWithFixedAdjustment(
          previousHeight,
          previousFixedHeightAdjustment,
          fixedHeightAdjustment,
        );
      } else if (typeof getEstimatedHeight === "number") {
        const height = initialEstimates?.heights?.[index] ?? constantHeight;
        this.heights[index] = Number.isFinite(height) ? Math.max(1, height) : constantHeight;
      } else {
        this.heights[index] = getOrCreateLayoutEstimate(
          estimatedHeightCache,
          cacheKey,
          () => initialEstimates?.heights?.[index] ?? getEstimatedHeight(item, index),
          LAYOUT_CACHE_LIMIT,
        );
      }
    }
    this.cacheKeys = generated ?? supplied ?? [];
    this.fixedHeightAdjustmentChangedFromPrevious = fixedHeightAdjustmentChangedFromPrevious;
    this.tree = new Float64Array(data.length + 1);
    this.searchBit = data.length ? 2 ** (31 - Math.clz32(data.length)) : 0;
    // 一律高の初回は各区間の要素数が最下位ビットから分かる。親への加算と再読み込みを省く。
    if (allConstant) {
      for (let index = 1; index < this.tree.length; index += 1) {
        this.tree[index] = (index & -index) * constantHeight;
      }
      return;
    }
    for (let index = 1; index < this.tree.length; index += 1) {
      this.tree[index] = (this.tree[index] ?? 0) + (this.heights[index - 1] ?? 0);
      const parent = index + (index & -index);
      if (parent < this.tree.length) this.tree[parent] = (this.tree[parent] ?? 0) + (this.tree[index] ?? 0);
    }
  }

  private add(index: number, delta: number) {
    this.cachedTotal = undefined;
    for (let treeIndex = index + 1; treeIndex < this.tree.length; treeIndex += treeIndex & -treeIndex) {
      this.tree[treeIndex] = (this.tree[treeIndex] ?? 0) + delta;
    }
  }

  get length() {
    return this.heights.length;
  }

  get totalHeight() {
    this.cachedTotal ??= this.offsetForIndex(this.heights.length);
    return this.cachedTotal;
  }

  getItemKey(index: number) {
    return this.itemKeys[index];
  }

  getCacheKey(index: number) {
    return this.cacheKeys[index];
  }

  /** 一覧の入れ替え時に、削除されたレスや旧レイアウトの本文準備済みキーを解放する。 */
  retainReadyKeys(previous: ReadonlySet<string>) {
    if (!previous.size) return new Set<string>();
    const retained = new Set<string>();
    for (const key of this.cacheKeys) {
      if (previous.has(key)) retained.add(key);
      if (retained.size === previous.size) break;
    }
    return retained;
  }

  /** 数値変換だけで「01」など別のキーを同一視しない。 */
  private findItemIndex(key: string) {
    if (this.indexByItemKey) return this.indexByItemKey.get(key);
    const position = Number(key) - 1;
    return this.itemKeys[position] === key ? position : undefined;
  }

  indexForItemKey(key: string) {
    return this.findItemIndex(key) ?? -1;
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
      this.flags[index] & MEASURED ||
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
    const hadStableHeight = this.flags[index] & STABLE;
    this.flags[index] = OBSERVED | MEASURED | STABLE;
    // 初回実測は小さな差も反映し、同じレイアウトの再測定時だけ座標の丸め誤差を吸収する。
    if (previous === height || (hadStableHeight && Math.abs(previous - height) < 0.01)) return 0;
    const delta = height - previous;
    this.heights[index] = height;
    this.add(index, delta);
    return delta;
  }

  isRangeMeasured(start: number, end: number) {
    for (let index = Math.max(0, start); index <= Math.min(end, this.length - 1); index += 1) {
      if (!(this.flags[index] & MEASURED)) return false;
    }
    return true;
  }

  /** 同一キャッシュキーで確定済みの場合だけ、再マウント中に維持できる高さを返す。 */
  getStableHeight(index: number) {
    return this.flags[index] & STABLE ? this.heights[index] : undefined;
  }

  /** 同一レイアウトの実測高だけを再マウント中の最小高として返す。 */
  getMountMinimumHeight(index: number) {
    return getMountLayoutMinimumHeight(this.getStableHeight(index));
  }

  /** 指定範囲が現在の一覧モデルで少なくとも一度native layoutを報告済みか返す。 */
  isRangeLayoutObserved(start: number, end: number) {
    for (let index = Math.max(0, start); index <= Math.min(end, this.length - 1); index += 1) {
      if (!(this.flags[index] & OBSERVED)) return false;
    }
    return true;
  }

  /** 指定座標を含む項目を返す。範囲外は先頭または末尾に収め、空の一覧は -1 を返す。 */
  indexAtOffset(offset: number) {
    if (this.heights.length === 0) return -1;
    const target = Math.max(0, Math.min(offset, Math.max(0, this.totalHeight - 0.5)));
    let treeIndex = 0;
    let accumulated = 0;
    for (let bit = this.searchBit; bit > 0; bit >>= 1) {
      const nextIndex = treeIndex + bit;
      if (nextIndex >= this.tree.length) continue;
      const nextValue = accumulated + this.tree[nextIndex];
      if (nextValue <= target) {
        treeIndex = nextIndex;
        accumulated = nextValue;
      }
    }
    return Math.min(this.heights.length - 1, treeIndex);
  }
}
