/** 同じ描画周期の行高更新をまとめ、実測Mapのコピーと全行配置の再生成を減らす。 */
type Options = {
  schedule: (flush: () => void) => number;
  cancel: (id: number) => void;
  getModelId: () => number;
  commit: (heights: ReadonlyMap<string, number>) => void;
};

/**
 * 有効な計測の最新高だけを次の描画周期へ集約する。
 * @param options 予約・取消、確定する世代とReactへの反映処理。
 * @returns 行高の予約と、画面破棄時の解放処理。旧世代の通知は確定しない。
 */
export function createBoardMeasurementBatch({ schedule, cancel, getModelId, commit }: Options) {
  let frame: number | null = null;
  let generation = 0;
  const pending = new Map<string, { modelId: number; height: number }>();
  const awaitingCommit = new Map<string, { modelId: number; height: number }>();
  /** 待機中の通知だけをまとめ、配置commitでの照合は即時確定後も残す。 */
  function flush() {
    generation += 1;
    if (frame !== null) cancel(frame);
    frame = null;
    const currentModel = getModelId();
    const updates = new Map<string, number>();
    for (const [key, value] of pending) {
      if (value.modelId === currentModel) updates.set(key, value.height);
    }
    pending.clear();
    if (updates.size === 0) return;
    for (const [key, height] of updates) awaitingCommit.set(key, { modelId: currentModel, height });
    commit(updates);
  }
  return {
    flush,
    /** Reactの配置commitに入った値だけを確定し、予約直後の旧モデルで移動させない。 */
    acknowledge(heights: ReadonlyMap<string, number>) {
      const modelId = getModelId();
      for (const [key, value] of awaitingCommit) {
        if (value.modelId !== modelId || heights.get(key) === value.height) awaitingCommit.delete(key);
      }
    },
    /** 高さの配置モデルへ未反映の通知が残っているか返す。 */
    hasPending() {
      return pending.size > 0 || awaitingCommit.size > 0;
    },
    enqueue(key: string, modelId: number, height: number) {
      if (modelId !== getModelId()) return;
      pending.set(key, { modelId, height });
      if (frame !== null) return;
      const expectedGeneration = generation;
      frame = schedule(() => {
        if (expectedGeneration !== generation) return;
        frame = null;
        flush();
      });
    },
    cancel() {
      generation += 1;
      if (frame !== null) cancel(frame);
      frame = null;
      pending.clear();
      awaitingCommit.clear();
    },
  };
}
