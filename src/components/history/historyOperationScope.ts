/** 非同期操作を画面の表示期間と操作種別へ結び付ける。保存自体の直列化は保存APIが担う。 */
export function createHistoryOperationScope() {
  let visible = false;
  let generation = 0;
  const pending = new Map<string, object>();
  return {
    /** 表示期間が変わったら以前の結果を無効にする。 */
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      generation += 1;
      pending.clear();
    },
    /** 同じ操作の連打を抑え、結果を反映できるか確認するトークンを返す。 */
    begin(key: string) {
      if (!visible || pending.has(key)) return null;
      const token = {};
      const started = generation;
      pending.set(key, token);
      return {
        isCurrent: () => visible && generation === started && pending.get(key) === token,
        finish: () => {
          if (pending.get(key) === token) pending.delete(key);
        },
      };
    },
    /** 編集対象などが消えた操作だけを無効にする。 */
    invalidate(key: string) {
      pending.delete(key);
    },
    /** アンマウント時に全結果を無効にする。 */
    dispose() {
      visible = false;
      generation += 1;
      pending.clear();
    },
  };
}
export type HistoryOperationScope = ReturnType<typeof createHistoryOperationScope>;
