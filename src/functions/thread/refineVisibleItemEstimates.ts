/** 表示直前に、可視セルの推定高を実際の表示条件へ近づける。 */
export type EstimateModel = {
  length: number;
  heights: readonly number[];
  indexAtOffset: (offset: number) => number;
  offsetForIndex: (index: number) => number;
  isRangeMeasured: (start: number, end: number) => boolean;
  updateEstimate: (index: number, height: number) => number;
};

/**
 * 可視セルだけ表示条件付きの推定を準備し、縮小で新たに可視になるセルも同じcommitへ含める。
 * @param model 推定更新では実測・配置済みフラグを立てない高さモデル。
 * @param offset 現在の表示開始位置。途中まで読んでいる先頭セルの高さは動かさない。
 * @param viewportHeight 表示領域高。
 * @param prepare 未実測セルの表示条件付き推定。更新不要の場合はundefined。
 * @param maximumItems 1回の表示前準備の上限。
 */
export function refineVisibleItemEstimates(
  model: EstimateModel,
  offset: number,
  viewportHeight: number,
  prepare: (index: number) => number | undefined,
  maximumItems = 96,
) {
  if (model.length === 0 || viewportHeight <= 0) return;
  const start = model.indexAtOffset(Math.max(0, offset));
  const viewportEnd = offset + viewportHeight;
  let itemTop = model.offsetForIndex(start);
  for (let index = start; index < model.length && index < start + maximumItems && itemTop < viewportEnd; index += 1) {
    if (itemTop + 1 >= offset && !model.isRangeMeasured(index, index)) {
      const height = prepare(index);
      if (height !== undefined) model.updateEstimate(index, height);
    }
    // 更新後の高さを足し、推定が縮んで表示範囲に入った次のセルも準備する。
    itemTop += model.heights[index] ?? 0;
  }
}

/** バーの小数indexを座標へ変換する前に、中心セルと前後1画面のAA推定を準備する。 */
export function prepareVirtualizedScrollTarget(
  model: EstimateModel,
  position: number,
  viewportHeight: number,
  prepare: (index: number) => number | undefined,
  maximumItems = 96,
) {
  if (model.length === 0 || !Number.isFinite(position) || viewportHeight <= 0) return;
  const target = Math.min(model.length - 1, Math.max(0, position));
  const lower = Math.floor(target);
  const upper = Math.ceil(target);
  let prepared = 0;
  const prepareIndex = (index: number) => {
    prepared += 1;
    if (model.isRangeMeasured(index, index)) return;
    const height = prepare(index);
    if (height !== undefined) model.updateEstimate(index, height);
  };
  prepareIndex(lower);
  if (upper !== lower) prepareIndex(upper);
  let beforeDistance = 0;
  for (let index = lower - 1; index >= 0 && prepared < maximumItems && beforeDistance < viewportHeight; index -= 1) {
    prepareIndex(index);
    beforeDistance += model.heights[index] ?? 0;
  }
  let afterDistance = 0;
  for (
    let index = upper + 1;
    index < model.length && prepared < maximumItems && afterDistance < viewportHeight;
    index += 1
  ) {
    prepareIndex(index);
    afterDistance += model.heights[index] ?? 0;
  }
}
