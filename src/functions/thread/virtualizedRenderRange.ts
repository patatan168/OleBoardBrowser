/** 可変高の一覧で、表示窓と先読み範囲を計算する。 */
import { canKeepVirtualizedWindow } from "../common/virtualizedWindow.ts";

/** 末尾は下端、通常の対象は中央、画面に収まらない対象は冒頭を見せる。 */
export function getInitialItemViewPosition(
  alignment: "start" | "center" | "end",
  itemHeight: number,
  viewportHeight: number,
) {
  return alignment === "end" ? 1 : alignment === "start" || itemHeight > viewportHeight ? 0 : 0.5;
}

export type VirtualizedRenderRange = { start: number; end: number };

/** ポップアップの再計測で上下に入る行を、可視帯と同じcommitに含める。余白は片側半画面、最大6行。 */
export function getPopupMountRange(
  visible: VirtualizedRenderRange,
  target: VirtualizedRenderRange,
  offset: number,
  viewportHeight: number,
  indexAtOffset: (offset: number) => number,
): VirtualizedRenderRange {
  if (viewportHeight <= 0 || visible.end < visible.start) return visible;
  const reserve = viewportHeight / 2;
  return {
    start: Math.min(
      visible.start,
      Math.max(target.start, visible.start - 6, indexAtOffset(Math.max(0, offset - reserve))),
    ),
    end: Math.max(visible.end, Math.min(target.end, visible.end + 6, indexAtOffset(offset + viewportHeight + reserve))),
  };
}

/** 端点ジャンプ到達後に通常の先読み距離へ戻すまでの最終段階。 */
export const ENDPOINT_JUMP_RENDER_FINAL_PHASE = 3;

export const EMPTY_VIRTUALIZED_RENDER_RANGE: VirtualizedRenderRange = { start: 0, end: -1 };

/** 範囲内の対象のうち、最初と最後のインデックスだけを求める。 */
export function trimVirtualizedRenderRange(
  range: VirtualizedRenderRange,
  includesItem: (index: number) => boolean,
): VirtualizedRenderRange {
  let { start, end } = range;
  while (start <= end && !includesItem(start)) start += 1;
  if (end < start) return EMPTY_VIRTUALIZED_RENDER_RANGE;
  while (end > start && !includesItem(end)) end -= 1;
  return start === range.start && end === range.end ? range : { start, end };
}

/**
 * 画面切替中に届く一時的な0高を無視し、直近の有効なviewport高を維持する。
 * @param currentHeight 現在確定しているviewport高。
 * @param observedHeight nativeのonLayoutが通知した高さ。
 * @returns 次に利用するviewport高。
 */
export function resolveVirtualizedViewportHeight(currentHeight: number, observedHeight: number) {
  if (!Number.isFinite(observedHeight) || observedHeight <= 0) return Math.max(0, currentHeight);
  return observedHeight;
}

/** 2つの描画範囲が同じ開始・終了indexを持つか返す。 */
export function areRangesEqual(left: VirtualizedRenderRange, right: VirtualizedRenderRange) {
  return left.start === right.start && left.end === right.end;
}

/** 必要なindexがすべてnative配置済みかを判定する。 */
export function isVirtualizedRangeLaidOut(required: VirtualizedRenderRange, laidOutIndices: ReadonlySet<number>) {
  if (required.end < required.start) return true;
  for (let index = required.start; index <= required.end; index += 1) {
    if (!laidOutIndices.has(index)) return false;
  }
  return true;
}

/** 新しい必要範囲の配置完了までは、直前commitと新しい要求を同時にmountする。 */
export function retainCommittedRangesUntilReady(
  committed: readonly VirtualizedRenderRange[],
  requested: readonly VirtualizedRenderRange[],
  requestedRangeReady: boolean,
  itemCount: number,
) {
  return mergeVirtualizedRenderRanges(requestedRangeReady ? requested : [...committed, ...requested], itemCount);
}

/**
 * 可視範囲を指定項目数だけ前後へ広げ、データ範囲内へ収める。
 * @param range 基準となる可視範囲。
 * @param itemCount 全項目数。
 * @param radius 前後へ追加する項目数。
 * @returns 画像などの先読みを許可する範囲。
 */
export function expandVirtualizedRenderRange(
  range: VirtualizedRenderRange,
  itemCount: number,
  radius: number,
): VirtualizedRenderRange {
  const count = Math.max(0, Math.floor(itemCount));
  if (count === 0 || range.end < range.start) return EMPTY_VIRTUALIZED_RENDER_RANGE;
  const boundedRadius = Math.max(0, Math.floor(radius));
  return {
    start: Math.max(0, Math.floor(range.start) - boundedRadius),
    end: Math.min(count - 1, Math.floor(range.end) + boundedRadius),
  };
}

/**
 * 直近に見えた項目を、再表示時に再生成しないための高さ制限付きLRUへ追加する。
 * 極端に長い項目の計上値は高さ予算の半分へ丸め、隣接する長大項目を最大2件保持できるようにする。
 * @param currentKeys 現在保持しているキー。先頭が最も古い。
 * @param visibleKeys 今回画面と交差した項目のキー。
 * @param getItemHeight キーに対応する現在の実測高または推定高を返す関数。
 * @param maximumTotalHeight 保持項目へ割り当てる合計高の上限。
 * @param maximumItemCount 同時に保持する最大項目数。
 * @returns 可視項目を末尾へ移し、件数と高さの両上限へ収めた次のLRU。
 */
export function updateRetainedItemKeys(
  currentKeys: readonly string[],
  visibleKeys: readonly string[],
  getItemHeight: (key: string) => number | undefined,
  maximumTotalHeight: number,
  maximumItemCount: number,
): string[] {
  const boundedItemCount = Math.max(0, Math.floor(maximumItemCount));
  const boundedTotalHeight = Math.max(0, maximumTotalHeight);
  if (boundedItemCount === 0 || boundedTotalHeight === 0) return [];

  const ordered = new Set(currentKeys);
  for (const key of visibleKeys) {
    ordered.delete(key);
    ordered.add(key);
  }

  const next = Array.from(ordered);
  const maximumItemCost = boundedTotalHeight / 2;
  const getItemCost = (key: string) => {
    const height = getItemHeight(key);
    return Math.min(maximumItemCost, Number.isFinite(height) ? Math.max(1, height ?? 1) : 1);
  };
  let retainedHeight = next.reduce((total, key) => total + getItemCost(key), 0);
  // 小数の高さで境界が変わらないよう、全件を合計してから古い順に差し引く。
  let first = 0;
  while (next.length - first > 1 && (next.length - first > boundedItemCount || retainedHeight > boundedTotalHeight)) {
    retainedHeight -= getItemCost(next[first]);
    first += 1;
  }
  return first === 0 ? next : next.slice(first);
}

/**
 * Androidで実測済み項目を再生成する間だけ、瞬間的な本文欠落から守る最小高を返す。
 * @param stableHeight 同一レイアウト条件で確定済みの項目高。
 * @param stabilizationActive 再マウント直後の安定化期間中か。
 * @returns 適用する最小高。未確定または安定化終了後はundefined。
 */
export function getRemountLayoutMinimumHeight(stableHeight: number | undefined, stabilizationActive: boolean) {
  if (!stabilizationActive || !Number.isFinite(stableHeight) || (stableHeight ?? 0) <= 0) return undefined;
  return Math.max(1, stableHeight ?? 1);
}

/**
 * 同一レイアウトで実測済みの外寸だけを再マウント時に維持する。
 * 初回の推定高をViewへ強制すると、それ自体が実測として保存され、解除時に再び高さが変わる。
 * @param stableHeight 同一レイアウト条件で確定済みの項目高。
 * @returns 再マウント時の実測高。初回の未実測項目には下限を設けない。
 */
export function getMountLayoutMinimumHeight(stableHeight: number | undefined) {
  return getRemountLayoutMinimumHeight(stableHeight, true);
}

/**
 * 同じ項目をアンカーにした遷移で、縮小後の項目外へレス内位置がはみ出さないよう収める。
 *
 * @param offsetWithinItem 遷移前の項目内位置。
 * @param previousHeight 遷移前の項目高。
 * @param nextHeight 遷移後の項目高。
 * @returns 遷移前後のどちらの項目内にも入る位置。
 */
export function clampVirtualizedOffsetWithinItem(offsetWithinItem: number, previousHeight: number, nextHeight: number) {
  const maximumOffset = Math.max(0, Math.min(previousHeight, nextHeight) - 0.5);
  return Math.min(Math.max(0, offsetWithinItem), maximumOffset);
}

/**
 * 同じ項目へ付く固定高の装飾が移動した場合、実測済み本体高を維持したまま次の外寸を求める。
 * @param previousHeight 直前モデルで確定していた項目外寸。
 * @param previousAdjustment 直前モデルで項目へ加わっていた固定高。
 * @param nextAdjustment 次モデルで項目へ加わる固定高。
 * @returns 固定高の差を同じcommitで反映した項目外寸。
 */
export function resolveReusedItemHeightWithFixedAdjustment(
  previousHeight: number,
  previousAdjustment: number,
  nextAdjustment: number,
) {
  const safePreviousHeight = Number.isFinite(previousHeight) ? Math.max(1, previousHeight) : 1;
  const safePreviousAdjustment = Number.isFinite(previousAdjustment) ? Math.max(0, previousAdjustment) : 0;
  const safeNextAdjustment = Number.isFinite(nextAdjustment) ? Math.max(0, nextAdjustment) : 0;
  return Math.max(1, safePreviousHeight - safePreviousAdjustment + safeNextAdjustment);
}

/** 直前モデルが存在し、項目外の固定高が変わった場合だけレイアウト補間を止める。 */
export function hasFixedHeightAdjustmentChanged(
  hasPreviousModel: boolean,
  previousAdjustment: number,
  nextAdjustment: number,
) {
  return hasPreviousModel && previousAdjustment !== nextAdjustment;
}

type CalculateVirtualizedRenderRangeParams = {
  beforeItemLimit: number;
  drawDistance: number;
  /** 巨大な1行の中で距離を使い切る場合にも確保する前後の件数。 */
  minimumReserveItems?: number;
  drawDistanceAfter?: number;
  drawDistanceBefore?: number;
  indexAtOffset: (offset: number) => number;
  itemCount: number;
  logicalOffset: number;
  maxRenderedItems: number;
  viewportHeight: number;
};

/**
 * 現在モデルの高さ検索を使い、画面前後を含む描画範囲を同期的に求める。
 *
 * @param params 項目数、論理位置、表示高、前後描画距離とoffset検索関数。
 * @returns 表示範囲と、前後バッファを含めた描画範囲。
 */
export function calculateVirtualizedRenderRange(params: CalculateVirtualizedRenderRangeParams) {
  const visible = getVisibleRange(params);
  return { visible, rendered: calculateVirtualizedDrawRange(params, visible) };
}

/** 下端の次の行を含めず、実際に画面内に入った範囲を返す。 */
function getVisibleRange({
  itemCount,
  viewportHeight,
  logicalOffset,
  indexAtOffset,
}: CalculateVirtualizedRenderRangeParams) {
  if (itemCount <= 0 || viewportHeight <= 0) return EMPTY_VIRTUALIZED_RENDER_RANGE;
  const offset = Math.max(0, logicalOffset);
  return { start: indexAtOffset(offset), end: indexAtOffset(offset + viewportHeight - 1) };
}

/** 配置だけを求める場合、件数上限に達するまで可視範囲の座標検索を省く。 */
export function calculateVirtualizedDrawRange(
  params: CalculateVirtualizedRenderRangeParams,
  visibleRange?: VirtualizedRenderRange,
) {
  const {
    beforeItemLimit,
    drawDistance,
    drawDistanceAfter = drawDistance,
    drawDistanceBefore = drawDistance,
    indexAtOffset,
    itemCount,
    logicalOffset,
    maxRenderedItems,
    viewportHeight,
  } = params;
  if (itemCount <= 0 || viewportHeight <= 0) return EMPTY_VIRTUALIZED_RENDER_RANGE;
  const offset = Math.max(0, logicalOffset);
  let start = indexAtOffset(Math.max(0, offset - Math.max(0, drawDistanceBefore)));
  let end = indexAtOffset(offset + viewportHeight + Math.max(0, drawDistanceAfter));
  const reserve = params.minimumReserveItems ?? 0;
  if (reserve > 0) {
    visibleRange ??= getVisibleRange(params);
    start = Math.max(0, Math.min(start, visibleRange.start - reserve));
    end = Math.min(itemCount - 1, Math.max(end, visibleRange.end + reserve));
  }
  if (end - start + 1 > maxRenderedItems) {
    const visible = visibleRange ?? getVisibleRange(params);
    const beforeCount = Math.min(beforeItemLimit, visible.start - start);
    start = Math.max(0, visible.start - beforeCount);
    end = Math.min(itemCount - 1, start + maxRenderedItems - 1);
    if (end < visible.end) {
      end = visible.end;
      start = Math.max(0, end - maxRenderedItems + 1);
    }
  }
  return { start, end };
}

type VirtualizedScrollMotion = Readonly<{ offset: number; time: number; velocity: number }>;

/**
 * 近接する2件の座標から、先読み方向に使う速度を算出する。
 * @param preserveCommandVelocity 連続移動命令と同じ座標が端末から返った場合に速度を維持するか。
 */
export function getVirtualizedScrollVelocity(
  previous: VirtualizedScrollMotion,
  offset: number,
  time: number,
  preserveCommandVelocity = false,
): number {
  const elapsed = time - previous.time;
  if (!(previous.time > 0 && elapsed > 0 && elapsed < 160)) return 0;
  const distance = offset - previous.offset;
  if (preserveCommandVelocity && Math.abs(distance) < 0.5) return previous.velocity;
  return distance / elapsed;
}

export type AdaptiveVirtualizedDrawDistance = Readonly<{
  after: number;
  before: number;
  direction: -1 | 0 | 1;
}>;

/** 移動速度と方向から、進行方向を厚くした前後別の先読み距離を求める。 */
export function getAdaptiveVirtualizedDrawDistance(
  baseDistance: number,
  viewportHeight: number,
  velocity: number,
  bounds?: { offset: number; contentHeight: number },
): AdaptiveVirtualizedDrawDistance {
  const base = Number.isFinite(baseDistance) ? Math.max(0, baseDistance) : 0;
  const viewport = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  const safeVelocity = Number.isFinite(velocity) ? velocity : 0;
  const direction = Math.abs(safeVelocity) < 0.05 ? 0 : safeVelocity > 0 ? 1 : -1;
  const predictedTravel = Math.min(viewport * 3, Math.abs(safeVelocity) * 320);
  if (direction === 0) {
    // 端で使えない先読み距離を、静止中だけ反対側の半画面まで振り替える。
    if (bounds && Number.isFinite(bounds.offset) && Number.isFinite(bounds.contentHeight)) {
      const before = Math.max(0, bounds.offset);
      const after = Math.max(0, bounds.contentHeight - before - viewport);
      const transfer = Math.min(
        viewport / 2,
        Math.max(0, base - Math.min(before, after)),
        Math.max(0, Math.max(before, after) - base),
      );
      if (before < after) return { before: base - transfer, after: base + transfer, direction };
      return { before: base + transfer, after: base - transfer, direction };
    }
    return { before: base, after: base, direction };
  }
  const ahead = base + predictedTravel;
  const behind = Math.max(Math.min(base, viewport), base * 0.5);
  return direction > 0 ? { before: behind, after: ahead, direction } : { before: ahead, after: behind, direction };
}

type DirectionalVirtualizedPriorityRangeInput = Readonly<{
  direction: -1 | 0 | 1;
  indexAtOffset: (offset: number) => number;
  itemCount: number;
  logicalOffset: number;
  requestedAheadDistance: number;
  viewportHeight: number;
}>;

/** 現在の表示範囲に加え、進行方向の1〜3画面を通常優先度で配置する範囲を返す。 */
export function getDirectionalVirtualizedPriorityRange({
  direction,
  indexAtOffset,
  itemCount,
  logicalOffset,
  requestedAheadDistance,
  viewportHeight,
}: DirectionalVirtualizedPriorityRangeInput): VirtualizedRenderRange {
  const count = Math.max(0, Math.floor(itemCount));
  if (count === 0) return EMPTY_VIRTUALIZED_RENDER_RANGE;
  const viewport = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  const offset = Number.isFinite(logicalOffset) ? Math.max(0, logicalOffset) : 0;
  const requested = Number.isFinite(requestedAheadDistance) ? Math.max(0, requestedAheadDistance) : viewport;
  const ahead = viewport === 0 ? 0 : Math.min(viewport * 3, Math.max(viewport, requested));
  const startOffset = direction < 0 ? Math.max(0, offset - ahead) : offset;
  const endOffset = offset + viewport + (direction > 0 ? ahead : 0);
  return {
    start: Math.min(count - 1, Math.max(0, indexAtOffset(startOffset))),
    end: Math.min(count - 1, Math.max(0, indexAtOffset(endOffset))),
  };
}

type ResolveVirtualizedWindowRangeInput = Readonly<{
  currentRange: VirtualizedRenderRange;
  direction: -1 | 0 | 1;
  getItemEndOffset: (index: number) => number;
  getItemStartOffset: (index: number) => number;
  itemCount: number;
  logicalOffset: number;
  minimumReserve: number;
  nextRange: VirtualizedRenderRange;
  viewportHeight: number;
}>;

/** 描画済み帯の余裕が尽きるまで現在windowを保ち、項目境界ごとのReact更新を避ける。 */
export function resolveVirtualizedWindowRange({
  currentRange,
  direction,
  getItemEndOffset,
  getItemStartOffset,
  itemCount,
  logicalOffset,
  minimumReserve,
  nextRange,
  viewportHeight,
}: ResolveVirtualizedWindowRangeInput): VirtualizedRenderRange {
  const count = Math.max(0, Math.floor(itemCount));
  if (count === 0 || currentRange.start < 0 || currentRange.end < currentRange.start || currentRange.end >= count) {
    return nextRange;
  }
  return canKeepVirtualizedWindow(
    getItemStartOffset(currentRange.start),
    getItemEndOffset(currentRange.end),
    logicalOffset,
    viewportHeight,
    direction,
    minimumReserve,
  )
    ? currentRange
    : nextRange;
}

/**
 * 旧データ用の描画範囲を、切替後の項目数へ同期的に収める。
 *
 * @param range 直前の描画範囲。
 * @param itemCount 切替後の項目数。
 * @param fallbackIndex 旧範囲が完全に外れた場合に最低限描画する項目。
 * @returns 現在のデータから必ず描画可能な範囲。空配列の場合だけ空範囲。
 */
export function clampVirtualizedRenderRange(
  range: VirtualizedRenderRange,
  itemCount: number,
  fallbackIndex = 0,
): VirtualizedRenderRange {
  const count = Math.max(0, Math.floor(itemCount));
  if (count === 0) return EMPTY_VIRTUALIZED_RENDER_RANGE;

  const maximumIndex = count - 1;
  const requestedStart = Math.floor(range.start);
  const requestedEnd = Math.floor(range.end);
  if (requestedEnd >= 0 && requestedStart <= maximumIndex && requestedEnd >= requestedStart) {
    return {
      start: Math.max(0, requestedStart),
      end: Math.min(maximumIndex, requestedEnd),
    };
  }

  const fallback = Math.max(0, Math.min(maximumIndex, Math.floor(fallbackIndex)));
  return { start: fallback, end: fallback };
}

/**
 * 同じモデル上の描画範囲を、離れた窓を巨大化させずに重複だけ統合する。
 *
 * @param ranges 旧物理位置と遷移先など、同時に保持したい描画範囲。
 * @param itemCount 現在モデルの項目数。
 * @returns index順に並び、互いに重複しない描画範囲。
 */
export function mergeVirtualizedRenderRanges(
  ranges: readonly VirtualizedRenderRange[],
  itemCount: number,
): VirtualizedRenderRange[] {
  if (itemCount <= 0) return [];
  const maximumIndex = Math.floor(itemCount) - 1;
  // 大半は単一区間か昇順。入力を変更せず、有効な区間の配列をそのまま統合先にする。
  const merged: VirtualizedRenderRange[] = [];
  let sorted = true;
  for (const range of ranges) {
    if (!(range.end >= range.start && range.end >= 0 && range.start <= maximumIndex)) continue;
    const start = Math.max(0, Math.floor(range.start));
    const end = Math.min(maximumIndex, Math.floor(range.end));
    if (merged.length && merged[merged.length - 1].start > start) sorted = false;
    merged.push({ start, end });
  }
  if (merged.length < 2) return merged;
  if (!sorted) merged.sort((left, right) => left.start - right.start);
  let last = 0;
  for (let i = 1; i < merged.length; i++) {
    const range = merged[i];
    const previous = merged[last];
    if (range.start > previous.end + 1) merged[++last] = range;
    else if (range.end > previous.end) previous.end = range.end;
  }
  merged.length = last + 1;
  return merged;
}

/**
 * 移動先のバッファ範囲を一度だけ計算し、必要な旧位置と保持セルを同じ描画窓へまとめる。
 * @param currentOffset 現在の論理スクロール位置。
 * @param transitionOffset 初期表示・アンカー・検索などで次に表示する位置。
 * @param transitionOnly 新しい位置だけを描画する切り替えか。
 * @param retainedRanges 戻りスクロール用に保持するinclusiveな範囲。
 * @param itemCount 現在の全件数。
 * @param calculateRange 一つの論理位置からバッファ付き範囲を算出する処理。
 */
export function resolveVirtualizedTransitionRenderRanges(
  currentOffset: number,
  transitionOffset: number,
  transitionOnly: boolean,
  retainedRanges: readonly VirtualizedRenderRange[],
  itemCount: number,
  calculateRange: (offset: number) => VirtualizedRenderRange,
) {
  const targetRange = calculateRange(transitionOffset);
  const ranges = [targetRange, ...retainedRanges];
  if (!transitionOnly && currentOffset !== transitionOffset) ranges.unshift(calculateRange(currentOffset));
  return {
    targetRange,
    renderRanges: mergeVirtualizedRenderRanges(ranges, itemCount),
  };
}

/** レス一覧で配置を先行させ、Androidへ一度に許可する自走時間の上限。 */
export const NATIVE_AUTO_SCROLL_LOOKAHEAD_MS = 1200;

/**
 * レス一覧で次の配置を要求するために確保すべき、進行方向の余白を返す。
 * @param drawDistance 通常の先読み距離。
 * @param viewportHeight 表示領域の高さ。
 * @param adaptiveDistance 現在の速度で補正した前後の先読み距離と進行方向。
 * @param autoScrollVelocity 自走中の速度（dp/ms）。手動操作時は0。
 */
export function getThreadVirtualizedWindowMinimumReserve(
  drawDistance: number,
  viewportHeight: number,
  adaptiveDistance: ReturnType<typeof getAdaptiveVirtualizedDrawDistance>,
  autoScrollVelocity = 0,
) {
  const directionalDistance = adaptiveDistance.direction < 0 ? adaptiveDistance.before : adaptiveDistance.after;
  const minimum = Math.max(Math.min(drawDistance * 0.5, viewportHeight * 0.5), directionalDistance * 0.5);
  if (adaptiveDistance.direction !== 1 || !(autoScrollVelocity > 0)) return minimum;
  // Androidの最大自走区間1.2秒に配置待ち150msを足し、先読み距離の範囲内で補充を早める。
  return Math.max(minimum, Math.min(directionalDistance, autoScrollVelocity * (NATIVE_AUTO_SCROLL_LOOKAHEAD_MS + 150)));
}

/**
 * 端点ジャンプ中の先読み距離を、可視範囲だけの初期段階から通常値まで段階的に広げる。
 *
 * @param drawDistance 通常スクロール時の先読み距離。
 * @param phase 0から始まる展開段階。
 * @returns 現在段階で利用する非負の先読み距離。
 */
export function getEndpointJumpRenderDrawDistance(drawDistance: number, phase: number): number {
  const normalizedDistance = Number.isFinite(drawDistance) ? Math.max(0, drawDistance) : 0;
  const normalizedPhase = Number.isFinite(phase)
    ? Math.min(ENDPOINT_JUMP_RENDER_FINAL_PHASE, Math.max(0, Math.floor(phase)))
    : 0;
  return (normalizedDistance * normalizedPhase) / ENDPOINT_JUMP_RENDER_FINAL_PHASE;
}

/**
 * 初期位置の表示を解放するまでは画面外の先読みを止め、表示後だけ通常距離へ戻す。
 * @param drawDistance 通常スクロール時の先読み距離。
 * @param expanded 初期表示後の先読み展開が完了したか。
 * @returns 初期表示の現在段階で使う非負の先読み距離。
 */
export function getInitialMountRenderDrawDistance(drawDistance: number, expanded: boolean) {
  return expanded && Number.isFinite(drawDistance) ? Math.max(0, drawDistance) : 0;
}

export type EndpointJumpRenderProgress = Readonly<{ phase: number; targetOffset: number }>;

/**
 * 進行中の端点描画は展開段階を維持したまま、最新の端点座標だけへ追従させる。
 * @param current 現在の段階。未開始の場合はnull。
 * @param targetOffset 高さ確定後の最新端点座標。
 * @returns 既存段階を維持した端点描画状態。
 */
export function retargetEndpointJumpRender(
  current: EndpointJumpRenderProgress | null,
  targetOffset: number,
): EndpointJumpRenderProgress {
  const normalizedTargetOffset = Number.isFinite(targetOffset) ? Math.max(0, targetOffset) : 0;
  if (!current) return { phase: 0, targetOffset: normalizedTargetOffset };
  if (current.targetOffset === normalizedTargetOffset) return current;
  return { ...current, targetOffset: normalizedTargetOffset };
}
