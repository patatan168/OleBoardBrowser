export type ResponseBodyLayout = Readonly<{ height: number; y: number }>;

export type VisibleResponseBodyCandidate = Readonly<{ index: number }>;

export type ResponseItemLayout = Readonly<{ height: number; y: number }>;

/** 本文の最終行を読める状態とみなす最小表示高。既定本文の1行高に合わせる。 */
export const MIN_VISIBLE_RESPONSE_BODY_END_HEIGHT = 23;

export type LastVisibleResponseBodyOptions<T extends VisibleResponseBodyCandidate> = Readonly<{
  bodyLayouts: ReadonlyMap<number, ResponseBodyLayout>;
  firstVisibleListIndex: number;
  getItemLayout: (index: number) => ResponseItemLayout | undefined;
  items: readonly T[];
  lastVisibleListIndex: number;
  readMarkerHeight: number;
  readMarkerResponseNumber: number | null;
  scrollOffset: number;
  viewportHeight: number;
}>;

/**
 * 本文の最終行まで表示領域へ入ったレスだけから、最大のレス番号を返す。
 * ヘッダーや本文先頭だけが見えているレスと、本文位置をまだ実測できていないレスは除外する。
 * 固定操作フッターは呼び出し側のリスト表示高に含めない。NGレスはプレースホルダーを本文矩形として渡す。
 * @param options 表示範囲、セル・本文の実測値、既読線の配置。
 * @returns 本文末尾まで見えている最大レス番号。該当なしの場合は0。
 */
export function resolveLastVisibleResponseBodyNumber<T extends VisibleResponseBodyCandidate>(
  options: LastVisibleResponseBodyOptions<T>,
): number {
  const {
    bodyLayouts,
    firstVisibleListIndex,
    getItemLayout,
    items,
    lastVisibleListIndex,
    readMarkerHeight,
    readMarkerResponseNumber,
    scrollOffset,
    viewportHeight,
  } = options;
  if (items.length === 0 || viewportHeight <= 0) return 0;

  const startIndex = Math.max(0, Math.min(items.length - 1, firstVisibleListIndex));
  const endIndex = Math.max(startIndex, Math.min(items.length - 1, lastVisibleListIndex));
  const viewportEnd = scrollOffset + viewportHeight;
  let lastVisibleResponseNumber = 0;
  for (let listIndex = startIndex; listIndex <= endIndex; listIndex += 1) {
    const item = items[listIndex];
    if (!item) continue;
    const itemLayout = getItemLayout(listIndex);
    const bodyLayout = bodyLayouts.get(item.index);
    if (!itemLayout || !bodyLayout || bodyLayout.height <= 0) continue;
    const markerOffset = item.index === readMarkerResponseNumber ? Math.max(0, readMarkerHeight) : 0;
    const bodyTop = itemLayout.y + markerOffset + bodyLayout.y;
    const bodyBottom = bodyTop + bodyLayout.height;
    if (bodyBottom > viewportEnd) continue;
    const visibleBodyEndHeight = bodyBottom - Math.max(bodyTop, scrollOffset);
    const requiredBodyEndHeight = Math.min(bodyLayout.height, MIN_VISIBLE_RESPONSE_BODY_END_HEIGHT);
    if (visibleBodyEndHeight < requiredBodyEndHeight) continue;
    lastVisibleResponseNumber = Math.max(lastVisibleResponseNumber, item.index);
  }
  return lastVisibleResponseNumber;
}
