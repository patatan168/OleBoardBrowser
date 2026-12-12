/** 復元の保存結果を収集し、全保存が終了してから実際の値を読み戻す。 */
export type RestoreStep = {
  label: string;
  write: () => Promise<unknown>;
  reload: () => Promise<void>;
};

/** 読み戻した値を保持する、項目単位の復元操作を作る。 */
export function createRestoreValue<T>(label: string, write: () => Promise<unknown>, read: () => Promise<T>) {
  const field = {
    label,
    value: undefined as T | undefined,
    write,
    async reload() {
      field.value = await read();
    },
  };
  return field;
}

/** 途中失敗で他の保存を放置せず、成功項目数と失敗箇所を返す。 */
export async function executeRestoreSteps(steps: readonly RestoreStep[]) {
  const writes = await Promise.allSettled(steps.map((step) => Promise.resolve().then(step.write)));
  const reads = await Promise.allSettled(steps.map((step) => Promise.resolve().then(step.reload)));
  const writeFailures = steps.filter((_, index) => writes[index].status === "rejected").map((step) => step.label);
  const readFailures = steps.filter((_, index) => reads[index].status === "rejected").map((step) => step.label);
  return { saved: steps.length - writeFailures.length, total: steps.length, writeFailures, readFailures };
}

/** 部分成功と再読み込み失敗を、利用者が確認できる文面へ変換する。 */
export function describeRestoreResult(result: Awaited<ReturnType<typeof executeRestoreSteps>>): string | null {
  const messages: string[] = [];
  if (result.writeFailures.length)
    messages.push(
      `${result.total}項目中${result.saved}項目を保存しました。保存できなかった項目：${result.writeFailures.join("、")}`,
    );
  if (result.readFailures.length)
    messages.push(
      `保存状態を確認できなかった項目：${result.readFailures.join("、")}。設定を開き直して確認してください。`,
    );
  return messages.length ? messages.join("\n") : null;
}
