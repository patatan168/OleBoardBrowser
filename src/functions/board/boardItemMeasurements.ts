/** ホーム行の計測通知を、確定済み世代と直前の観測値で照合する。 */
import type { BoardVirtualizedLayout } from "./boardVirtualizedList";

type MeasurementContext = {
  modelId: number;
  keys: readonly string[];
  layout: BoardVirtualizedLayout;
  measuredHeights: ReadonlyMap<string, number>;
  /** 配置完了の判定と揃える最小差分。省略時は従来の0.5dp。 */
  heightTolerance?: number;
};

/** 安定した通知関数から最新配置を参照し、同じcommit前の重複計測を二重補正しない。 */
export function createBoardItemMeasurements(initial: MeasurementContext) {
  let context = initial;
  const observed = new Map<string, number>();
  return {
    /** React commit後に配置条件を反映し、別世代の観測値を破棄する。 */
    commit(next: MeasurementContext) {
      if (context.modelId !== next.modelId) observed.clear();
      context = next;
    },
    /** 有効な行高差分だけを返す。旧世代・別キー・重複・無効高は更新しない。 */
    observe(key: string, index: number, modelId: number, height: number) {
      if (modelId !== context.modelId || context.keys[index] !== key || !Number.isFinite(height) || height <= 0)
        return null;
      const previous = observed.get(key) ?? context.measuredHeights.get(key) ?? context.layout.heights[index];
      if (previous === undefined || Math.abs(height - previous) < (context.heightTolerance ?? 0.5)) return null;
      observed.set(key, height);
      return { delta: height - previous, offset: context.layout.offsets[index] ?? 0 };
    },
  };
}
