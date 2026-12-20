import { createDatParseAbortError, throwIfDatParseAborted } from "./datParseCancellation.ts";

export type DatParsePriority = "background" | "foreground";

type ScheduledDatParseRequest = {
  priority: DatParsePriority;
  signal?: AbortSignal;
  operation: (signal: AbortSignal) => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  handleAbort: () => void;
  settled: boolean;
};

type ActiveDatParseAttempt = {
  request: ScheduledDatParseRequest;
  controller: AbortController;
  preempted: boolean;
};

const pendingRequests: ScheduledDatParseRequest[] = [];
let activeAttempt: ActiveDatParseAttempt | null = null;

/** 前面解析を待機中のバックグラウンド解析より前へ挿入する。 */
function enqueueRequest(request: ScheduledDatParseRequest) {
  if (request.priority === "foreground") {
    const firstBackgroundIndex = pendingRequests.findIndex((item) => item.priority === "background");
    if (firstBackgroundIndex >= 0) {
      pendingRequests.splice(firstBackgroundIndex, 0, request);
      return;
    }
  }
  pendingRequests.push(request);
}

/** 完了した要求の中断監視を解除し、Promiseを一度だけ確定する。 */
function settleRequest(request: ScheduledDatParseRequest, result: { value: unknown } | { reason: unknown }) {
  if (request.settled) return;
  request.settled = true;
  request.signal?.removeEventListener("abort", request.handleAbort);
  if ("value" in result) request.resolve(result.value);
  else request.reject(result.reason);
}

/** 現在の解析完了後に次の要求を開始する。 */
function startNextRequest() {
  if (activeAttempt) return;
  const request = pendingRequests.shift();
  if (!request) return;
  if (request.signal?.aborted) {
    settleRequest(request, { reason: createDatParseAbortError(request.signal) });
    startNextRequest();
    return;
  }

  const attempt: ActiveDatParseAttempt = {
    request,
    controller: new AbortController(),
    preempted: false,
  };
  activeAttempt = attempt;
  void Promise.resolve()
    .then(() => {
      const { signal } = attempt.controller;
      throwIfDatParseAborted(signal);
      return request.operation(signal);
    })
    .then(
      (value) => finishAttempt(attempt, { value }),
      (reason) => finishAttempt(attempt, { reason }),
    );
}

/** 前面優先で中断したバックグラウンド解析だけを、先頭から安全に再実行する。 */
function finishAttempt(attempt: ActiveDatParseAttempt, result: { value: unknown } | { reason: unknown }) {
  if (activeAttempt === attempt) activeAttempt = null;
  const { request } = attempt;
  if (attempt.preempted && !request.signal?.aborted) enqueueRequest(request);
  else if (request.signal?.aborted) settleRequest(request, { reason: createDatParseAbortError(request.signal) });
  else settleRequest(request, result);
  startNextRequest();
}

/**
 * DAT解析をプロセス内で1件ずつ実行し、前面要求時は実行中のバックグラウンド解析を中断・再開する。
 * @param priority 画面表示を優先するforeground、または検索・自動取得用のbackground。
 * @param signal 呼び出し元の解析が不要になったことを通知するSignal。
 * @param operation スケジューラが払い出す試行単位のSignalで実行する純粋な解析処理。
 * @returns 解析処理の結果。
 * @throws 呼び出し元のsignalが中断された場合、または解析処理が失敗した場合。
 */
export function runDatParseScheduled<T>(
  priority: DatParsePriority,
  signal: AbortSignal | undefined,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(createDatParseAbortError(signal));

  return new Promise<T>((resolve, reject) => {
    const request: ScheduledDatParseRequest = {
      priority,
      signal,
      operation,
      resolve: (value) => resolve(value as T),
      reject,
      handleAbort: () => {
        const pendingIndex = pendingRequests.indexOf(request);
        if (pendingIndex >= 0) {
          pendingRequests.splice(pendingIndex, 1);
          settleRequest(request, { reason: createDatParseAbortError(signal) });
          startNextRequest();
          return;
        }
        if (activeAttempt?.request === request) activeAttempt.controller.abort(signal?.reason);
      },
      settled: false,
    };
    signal?.addEventListener("abort", request.handleAbort, { once: true });
    enqueueRequest(request);
    if (priority === "foreground" && activeAttempt?.request.priority === "background") {
      activeAttempt.preempted = true;
      activeAttempt.controller.abort(new Error("前面のDAT解析を優先します"));
    }
    startNextRequest();
  });
}

/** 診断用に、解析中の優先度と待機件数だけを返す。 */
export function getDatParseSchedulerStatus() {
  return {
    activePriority: activeAttempt?.request.priority ?? null,
    pendingBackgroundCount: pendingRequests.filter((request) => request.priority === "background").length,
    pendingForegroundCount: pendingRequests.filter((request) => request.priority === "foreground").length,
  };
}
