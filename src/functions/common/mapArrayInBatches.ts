export type MapArrayInBatchesOptions = {
  /** 1回の同期処理で変換する最大件数。 */
  batchSize: number;
  /** falseを返した場合は残りの処理を中止する。 */
  shouldContinue?: () => boolean;
  /** バッチ間でイベントループへ制御を返す処理。 */
  yieldControl?: () => Promise<void>;
};

/** タイマーを1回進め、描画や入力処理へ制御を返す。 */
function yieldToEventLoop() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * 配列を小分けに変換し、各バッチ間でイベントループへ制御を返す。
 * @param items 変換元の配列。
 * @param mapper 各要素を変換する処理。
 * @param options バッチ件数、継続判定、制御移譲処理。
 * @returns 変換済み配列。途中で中止した場合はnull。
 */
export async function mapArrayInBatches<Input, Output>(
  items: readonly Input[],
  mapper: (item: Input, index: number) => Output,
  options: MapArrayInBatchesOptions,
): Promise<Output[] | null> {
  const batchSize = Math.max(1, Math.floor(options.batchSize));
  const shouldContinue = options.shouldContinue ?? (() => true);
  const yieldControl = options.yieldControl ?? yieldToEventLoop;
  const output = new Array<Output>(items.length);

  for (let batchStart = 0; batchStart < items.length; batchStart += batchSize) {
    if (!shouldContinue()) return null;
    const batchEnd = Math.min(items.length, batchStart + batchSize);
    for (let index = batchStart; index < batchEnd; index += 1) {
      output[index] = mapper(items[index] as Input, index);
    }
    if (batchEnd < items.length) await yieldControl();
  }

  return shouldContinue() ? output : null;
}

/**
 * 条件に一致する要素だけを小分けに更新し、それ以外の要素参照を維持する。
 * @param items 更新元の配列。
 * @param shouldMapItem 更新が必要な要素を判定する処理。
 * @param mapper 対象要素の変換処理。
 * @param options バッチ件数、継続判定、制御移譲処理。
 * @returns 更新済み配列。途中で中止した場合はnull。
 */
export async function mapSelectedArrayItemsInBatches<Item>(
  items: readonly Item[],
  shouldMapItem: (item: Item, index: number) => boolean,
  mapper: (item: Item, index: number) => Item,
  options: MapArrayInBatchesOptions,
): Promise<Item[] | null> {
  const batchSize = Math.max(1, Math.floor(options.batchSize));
  const shouldContinue = options.shouldContinue ?? (() => true);
  const yieldControl = options.yieldControl ?? yieldToEventLoop;
  const output = items.slice();
  let mappedCount = 0;

  if (!shouldContinue()) return null;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index] as Item;
    if (!shouldMapItem(item, index)) continue;
    if (mappedCount > 0 && mappedCount % batchSize === 0) {
      await yieldControl();
      if (!shouldContinue()) return null;
    }
    output[index] = mapper(item, index);
    mappedCount += 1;
  }

  return shouldContinue() ? output : null;
}
