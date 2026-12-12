/** DAT解析中の中断通知と、バッチ間の制御移譲を提供する。 */

/** DAT解析の中断理由を、実行環境に依存しないErrorへ正規化する。 */
export function createDatParseAbortError(signal?: AbortSignal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error("DAT解析を中断しました");
  error.name = "AbortError";
  return error;
}

/**
 * 呼び出し元から中断済みのDAT解析を直ちに終了する。
 * @param signal 画面遷移や検索終了を表す中断Signal。
 * @throws signalが中断済みの場合はAbortError。
 */
export function throwIfDatParseAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createDatParseAbortError(signal);
}

/** DAT解析のバッチ間で描画・入力へ制御を返し、対応ブラウザーでは連続タイマーの待機を省く。 */
export function yieldDatParseControl() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === "function") return scheduler.yield();
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}
