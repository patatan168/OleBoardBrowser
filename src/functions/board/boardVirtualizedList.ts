/** 板一覧の可変高仮想スクロールで使う配置とつまみ位置を計算する。 */

import { estimateResponseTextUnits } from "../common/responseTextMetrics.ts";
import { canKeepVirtualizedWindow } from "../common/virtualizedWindow.ts";

/** バーと本文操作を切り替える時、両側に確保する画面数。 */
export const HOME_SCROLL_RESERVE_VIEWPORTS = 1.5;

export type BoardListKeyIndex = {
  keys: readonly string[];
  indexByKey: ReadonlyMap<string, number>;
};

/** 行の内容だけが更新された時は、表示順と逆引き索引をそのまま使う。 */
export function createBoardListKeyIndex(
  items: readonly { key: string }[],
  previous?: BoardListKeyIndex,
): BoardListKeyIndex {
  if (previous && previous.keys.length === items.length && items.every((item, i) => item.key === previous.keys[i])) {
    return previous;
  }
  const keys: string[] = [];
  const indexByKey = new Map<string, number>();
  for (const item of items) {
    indexByKey.set(item.key, keys.length);
    keys.push(item.key);
  }
  return { keys, indexByKey };
}

export type BoardVirtualizedLayout = {
  offsets: number[];
  heights: number[];
  totalHeight: number;
};

export type BoardVirtualizedRange = Readonly<{ start: number; end: number }>;

type ResolveBoardVirtualizedWindowRangeParams = {
  currentRange: BoardVirtualizedRange;
  direction: -1 | 0 | 1;
  layout: BoardVirtualizedLayout;
  minimumReserve: number;
  nextRange: BoardVirtualizedRange;
  scrollOffset: number;
  viewportHeight: number;
};

const THREAD_ROW_HORIZONTAL_CHROME = 46;
const THREAD_ROW_FONT_SIZE = 15;
const THREAD_ROW_LINE_HEIGHT = 20;
/** 描画側も同じ寸法を使い、初回推定と実測の系統的な差を防ぐ。 */
export const THREAD_LIST_ROW_LAYOUT = {
  titleLineHeight: THREAD_ROW_LINE_HEIGHT,
  metaLineHeight: 18,
  metaPaddingVertical: 3,
  contentPaddingVertical: 8,
  contentGap: 1,
} as const;
const THREAD_ROW_SPACING =
  THREAD_LIST_ROW_LAYOUT.metaPaddingVertical * 2 +
  THREAD_LIST_ROW_LAYOUT.contentPaddingVertical * 2 +
  THREAD_LIST_ROW_LAYOUT.contentGap;

/**
 * スレッド名の全角・半角幅から初回行高を概算する。
 * @param androidDensity Androidの標準文字倍率で使う物理ピクセル密度。省略時はdp単位で計算する。
 */
export function estimateThreadListRowHeight(
  title: string,
  viewportWidth: number,
  separatorHeight = 1,
  androidDensity?: number,
) {
  const contentWidth = Math.max(1, viewportWidth - THREAD_ROW_HORIZONTAL_CHROME);
  let lines = 1;
  // 全て全角と見積もっても収まるタイトルは、文字ごとの幅判定を省ける。
  if (title.length * THREAD_ROW_FONT_SIZE > contentWidth) {
    // タイトルのタブは本文と異なり、行内の半角空白として描画する。
    const widthUnits = estimateResponseTextUnits(title.includes("\t") ? title.replaceAll("\t", " ") : title);
    lines = Math.max(1, Math.ceil((widthUnits * THREAD_ROW_FONT_SIZE) / 100 / contentWidth));
  }
  const spacing = THREAD_ROW_SPACING + separatorHeight;
  if (androidDensity && androidDensity > 0) {
    // AndroidのTextは各行の高さを物理pxへ切り上げる。余白を含む外寸は最後に丸める。
    const titlePixels = Math.ceil(THREAD_ROW_LINE_HEIGHT * androidDensity) * lines;
    const metaPixels = Math.ceil(THREAD_LIST_ROW_LAYOUT.metaLineHeight * androidDensity);
    return Math.round(spacing * androidDensity + titlePixels + metaPixels) / androidDensity;
  }
  return spacing + THREAD_LIST_ROW_LAYOUT.metaLineHeight + lines * THREAD_ROW_LINE_HEIGHT;
}

/** 画面より完全に上にある行だけ補正し、途中まで見えている行は開始位置を保つ。 */
export function resolveBoardHeightCorrection(
  currentDebt: number,
  itemEndOffset: number,
  logicalScrollOffset: number,
  heightDelta: number,
) {
  return itemEndOffset <= logicalScrollOffset ? currentDebt + heightDelta : currentDebt;
}

/** スクロール中に表示対象の行境界が変わったかを判定する。 */
export function areBoardVirtualizedRangesEqual(left: BoardVirtualizedRange, right: BoardVirtualizedRange) {
  return left.start === right.start && left.end === right.end;
}

/** 重複・隣接する半開区間をまとめ、離れた保持行を巨大な1区間にしない。 */
export function mergeBoardVirtualizedRanges(
  ranges: readonly Readonly<{ start: number; end: number }>[],
  itemCount: number,
) {
  const maximum = Math.max(0, Math.floor(itemCount));
  const normalized = ranges
    .map(({ start, end }) => ({ start: Math.max(0, Math.floor(start)), end: Math.min(maximum, Math.ceil(end)) }))
    .filter(({ start, end }) => start < end)
    .sort((left, right) => left.start - right.start || left.end - right.end);
  const merged: { start: number; end: number }[] = [];
  for (const range of normalized) {
    const previous = merged.at(-1);
    if (!previous || range.start > previous.end) merged.push(range);
    else previous.end = Math.max(previous.end, range.end);
  }
  return merged;
}

/** 実測値がない行は推定値を使い、各行の先頭位置を作る。 */
export function createBoardVirtualizedLayout(
  keys: readonly string[],
  measuredHeights: ReadonlyMap<string, number>,
  estimateHeight:
    | ((index: number) => number)
    | { estimates: readonly number[]; indexByKey: ReadonlyMap<string, number> },
): BoardVirtualizedLayout {
  const offsets = new Array<number>(keys.length);
  // 実測が少ない間は既存の逆引き索引を使い、全タイトルのキー照合を省く。
  const sparse =
    typeof estimateHeight !== "function" &&
    estimateHeight.indexByKey.size === keys.length &&
    measuredHeights.size < keys.length / 2;
  const heights = sparse ? estimateHeight.estimates.slice() : new Array<number>(keys.length);
  if (sparse) {
    for (const [key, height] of measuredHeights) {
      const index = estimateHeight.indexByKey.get(key);
      if (index !== undefined && height > 0) heights[index] = height;
    }
  }
  let totalHeight = 0;
  for (let index = 0; index < keys.length; index += 1) {
    offsets[index] = totalHeight;
    if (!sparse) {
      const measured = measuredHeights.get(keys[index]);
      heights[index] =
        measured !== undefined && measured > 0
          ? measured
          : Math.max(1, typeof estimateHeight === "function" ? estimateHeight(index) : estimateHeight.estimates[index]);
    }
    totalHeight += heights[index];
  }
  return { offsets, heights, totalHeight };
}
/** 表示領域と前後余白に重なる行番号の半開区間を返す。 */
export function getBoardVirtualizedRange(
  layout: BoardVirtualizedLayout,
  scrollOffset: number,
  viewportHeight: number,
  overscan: number | Readonly<{ after: number; before: number }>,
) {
  const count = layout.heights.length;
  if (count === 0) return { start: 0, end: 0 };
  const before = typeof overscan === "number" ? overscan : overscan.before;
  const after = typeof overscan === "number" ? overscan : overscan.after;
  const startY = Math.max(0, scrollOffset - Math.max(0, before));
  const endY = Math.max(startY, scrollOffset + viewportHeight + Math.max(0, after));
  // 行高は正で末端・先頭位置が単調増加するため、両境界を二分探索できる。
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (layout.offsets[middle] + layout.heights[middle] <= startY) low = middle + 1;
    else high = middle;
  }
  const start = Math.min(count - 1, low);
  low = start;
  high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (layout.offsets[middle] < endY) low = middle + 1;
    else high = middle;
  }
  const end = low;
  return { start, end: Math.max(start + 1, end) };
}

/** 一覧本体や行高配列を保持せず、戻り先の先頭行と行内のずれだけを記録する。 */
export type BoardListPosition = { key: string; withinRow: number };

/** 表示領域の上端を含む行を、一覧の並べ替え後にも探せるキーで記録する。 */
export function captureBoardListPosition(keys: readonly string[], layout: BoardVirtualizedLayout, offset: number) {
  if (!keys.length || offset <= 0) return null;
  const { start } = getBoardVirtualizedRange(layout, offset, 0, 0);
  return { index: start, key: keys[start], withinRow: offset - layout.offsets[start] };
}

/** 行高や表示領域が変わった場合も、対象行とスクロール可能範囲の両方に収める。 */
export function resolveBoardListPosition(
  position: BoardListPosition,
  layout: BoardVirtualizedLayout,
  indexByKey: ReadonlyMap<string, number>,
  viewportHeight: number,
) {
  const index = indexByKey.get(position.key);
  if (index === undefined) return undefined;
  const withinRow = Math.min(position.withinRow, Math.max(0, layout.heights[index] - 1));
  return Math.min(Math.max(0, layout.totalHeight - viewportHeight), layout.offsets[index] + withinRow);
}

/** 一覧の差し替え前に見えていた行と行内の位置を、新しい配置へ対応付ける。 */
export function getBoardListReplacementOffset(
  previous: { keys: readonly string[]; layout: BoardVirtualizedLayout },
  next: BoardVirtualizedLayout,
  nextIndexByKey: ReadonlyMap<string, number>,
  offset: number,
  viewportHeight: number,
) {
  const position = captureBoardListPosition(previous.keys, previous.layout, offset);
  if (!position || next.heights.length === 0) return 0;
  const restored = resolveBoardListPosition(position, next, nextIndexByKey, viewportHeight);
  if (restored !== undefined) return restored;
  const maxOffset = Math.max(0, next.totalHeight - viewportHeight);
  const start = position.index;
  for (let distance = 1; distance < previous.keys.length; distance += 1) {
    const neighbor =
      nextIndexByKey.get(previous.keys[start + distance]) ?? nextIndexByKey.get(previous.keys[start - distance]);
    if (neighbor !== undefined) return Math.min(maxOffset, next.offsets[neighbor]);
  }
  return Math.min(maxOffset, offset);
}

/** 100ms未満で1画面を通過する場合、配置通知を待たずに進行方向の行を補充する。 */
export function isFastBoardScroll(velocity: number, viewportHeight: number) {
  return viewportHeight > 0 && Number.isFinite(velocity) && Math.abs(velocity) * 100 > viewportHeight;
}

/** 速度予測距離を、通常優先度で安全に配置できる1〜3画面へ収める。 */
export function getBoardPriorityAheadDistance(viewportHeight: number, requestedDistance: number) {
  const viewport = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  if (viewport === 0) return 0;
  const requested = Number.isFinite(requestedDistance) ? Math.max(0, requestedDistance) : viewport;
  return Math.min(viewport * 3, Math.max(viewport, requested));
}

/** 現在の表示範囲に加え、速度予測に応じた進行方向の近傍を通常優先度で配置する。 */
export function getBoardDirectionalPriorityRange(
  layout: BoardVirtualizedLayout,
  scrollOffset: number,
  viewportHeight: number,
  direction: -1 | 0 | 1,
  requestedAheadDistance = viewportHeight,
): BoardVirtualizedRange {
  const viewport = Math.max(0, viewportHeight);
  const ahead = getBoardPriorityAheadDistance(viewport, requestedAheadDistance);
  if (direction > 0) return getBoardVirtualizedRange(layout, scrollOffset, viewport + ahead, 0);
  if (direction < 0) return getBoardVirtualizedRange(layout, Math.max(0, scrollOffset - ahead), viewport + ahead, 0);
  return getBoardVirtualizedRange(layout, scrollOffset, viewport, 0);
}

/** 速度連動の先読みを半分消費する前に、次の描画帯を準備する境界を求める。 */
export function getBoardVirtualizedWindowMinimumReserve(
  baseDistance: number,
  viewportHeight: number,
  directionalDistance: number,
): number {
  const viewport = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  if (viewport === 0) return 0;
  const base = Number.isFinite(baseDistance) ? Math.max(0, baseDistance) : 0;
  const directional = Number.isFinite(directionalDistance) ? Math.max(0, directionalDistance) : base;
  return Math.max(Math.min(base * 0.5, viewport * 0.5), directional * 0.5);
}

/** 描画済み帯の余裕が尽きるまで現在windowを保ち、行境界ごとのReact更新を避ける。 */
export function resolveBoardVirtualizedWindowRange({
  currentRange,
  direction,
  layout,
  minimumReserve,
  nextRange,
  scrollOffset,
  viewportHeight,
}: ResolveBoardVirtualizedWindowRangeParams): BoardVirtualizedRange {
  const itemCount = layout.heights.length;
  if (
    itemCount === 0 ||
    currentRange.start < 0 ||
    currentRange.end > itemCount ||
    currentRange.start >= currentRange.end
  ) {
    return nextRange;
  }

  const lastIndex = currentRange.end - 1;
  const windowStart = layout.offsets[currentRange.start] ?? 0;
  const windowEnd = (layout.offsets[lastIndex] ?? 0) + (layout.heights[lastIndex] ?? 0);
  return canKeepVirtualizedWindow(windowStart, windowEnd, scrollOffset, viewportHeight, direction, minimumReserve)
    ? currentRange
    : nextRange;
}

/** 現在commitした板行の物理範囲を、画面側の仮表示へ渡す。 */
export function getBoardPlaceholderCoverage(
  layout: BoardVirtualizedLayout,
  rangeOrRanges: Readonly<{ start: number; end: number }> | readonly Readonly<{ start: number; end: number }>[],
) {
  const requestedRanges = Array.isArray(rangeOrRanges) ? rangeOrRanges : [rangeOrRanges];
  return {
    contentEnd: layout.totalHeight,
    ranges: requestedRanges.flatMap((range) => {
      const start = Math.max(0, Math.min(layout.heights.length, range.start));
      const end = Math.max(start, Math.min(layout.heights.length, range.end));
      if (start >= end) return [];
      const lastIndex = end - 1;
      return [{ start: layout.offsets[start], end: layout.offsets[lastIndex] + layout.heights[lastIndex] }];
    }),
  };
}

/** スクロール量からつまみの高さと上端を算出する。 */
export function getBoardScrollbarMetrics(
  contentHeight: number,
  viewportHeight: number,
  scrollOffset: number,
  minimumThumbHeight = 24,
) {
  if (contentHeight <= viewportHeight || viewportHeight <= 0) {
    return { visible: false, thumbHeight: 0, thumbTop: 0, maxScrollOffset: 0 };
  }
  const thumbHeight = Math.min(
    viewportHeight,
    Math.max(minimumThumbHeight, (viewportHeight * viewportHeight) / contentHeight),
  );
  const maxScrollOffset = Math.max(0, contentHeight - viewportHeight);
  const travel = Math.max(0, viewportHeight - thumbHeight);
  const thumbTop = travel * (Math.min(maxScrollOffset, Math.max(0, scrollOffset)) / maxScrollOffset);
  return { visible: true, thumbHeight, thumbTop, maxScrollOffset };
}
