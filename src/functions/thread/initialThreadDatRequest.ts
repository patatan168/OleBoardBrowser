import type { FullDatPreviewHandler } from "../dat/fetchDat.ts";

type HoldUntil = (completion: Promise<unknown>) => void;
type Operation<T> = (signal: AbortSignal, holdUntil: HoldUntil) => Promise<T>;
type RunExclusive = <T>(url: string, priority: "foreground", operation: Operation<T>) => Promise<T>;

export type InitialThreadDatRequest<T> = {
  readonly url: string;
  cancel: () => void;
  claim: (
    signal: AbortSignal,
    onPreview: FullDatPreviewHandler,
  ) => { result: Promise<T>; cancel: () => void; run: <R>(operation: Operation<R>) => Promise<R> } | null;
};

/**
 * タップ時に前面更新の排他権を取り、開始済み取得と同じ排他区間を画面へ一度だけ渡す。
 * 未接続の画面は期限切れで中断する。最初と最新の途中本文だけを接続まで保持する。
 * @param startFetch 同一の中断Signalで全文取得を開始する処理。
 * @param claimTimeoutMs 画面が取得を引き取るまでの上限。取得自体のタイムアウトではない。
 */
export function startInitialThreadDatRequest<T>(
  url: string,
  runExclusive: RunExclusive,
  startFetch: (signal: AbortSignal, onPreview: FullDatPreviewHandler) => Promise<T>,
  claimTimeoutMs = 15_000,
): InitialThreadDatRequest<T> {
  const controller = new AbortController();
  let claimed = false;
  let firstPreview: string | null = null;
  let latestPreview: string | null = null;
  let listener: FullDatPreviewHandler | null = null;
  let canResumePreviews: (() => boolean) | undefined;
  let detach = () => {};
  let handoff!: (operation: Operation<unknown> | null) => void;
  const consumer = new Promise<Operation<unknown> | null>((resolve) => {
    handoff = resolve;
  });
  let resolveResult!: (value: T | PromiseLike<T>) => void;
  let rejectResult!: (reason: unknown) => void;
  const result = new Promise<T>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  void result.catch(() => undefined);

  /** 取得を中断し、画面に引き取られなかった排他権も解放する。 */
  const cancel = () => {
    clearTimeout(expiry);
    controller.abort();
    firstPreview = latestPreview = null;
    listener = null;
    canResumePreviews = undefined;
    handoff(null);
  };
  const expiry = setTimeout(cancel, claimTimeoutMs);
  /** 画面接続前は最初と最新だけ保持し、接続後は画面からの途中通知の保留を取得側に伝える。 */
  const forwardPreview: FullDatPreviewHandler = (text) => {
    if (controller.signal.aborted) return;
    if (!listener) {
      firstPreview ??= text;
      latestPreview = text;
      return;
    }
    if (!canResumePreviews || canResumePreviews()) {
      const resume = listener(text);
      canResumePreviews = typeof resume === "function" ? resume : undefined;
    }
    return canResumePreviews;
  };
  const completion = runExclusive(url, "foreground", async (signal, holdUntil) => {
    try {
      if (controller.signal.aborted) throw new Error("初回DAT取得は中断済みです");
      const fetching = startFetch(controller.signal, forwardPreview);
      resolveResult(fetching);
      holdUntil(fetching.catch(() => undefined));
    } catch (reason) {
      rejectResult(reason);
    }
    const operation = await consumer;
    if (!operation) throw new Error("初回DAT取得の引き継ぎは中断されました");
    return operation(signal, holdUntil);
  });
  /** 終了時に所有者のイベント購読と未接続プレビューを解放する。 */
  const finish = () => {
    clearTimeout(expiry);
    detach();
    listener = null;
    canResumePreviews = undefined;
    firstPreview = latestPreview = null;
  };
  void completion.then(finish, (reason) => {
    rejectResult(reason);
    cancel();
    finish();
  });
  return {
    url,
    cancel,
    claim(signal, onPreview) {
      if (claimed || controller.signal.aborted) return null;
      if (signal.aborted) {
        cancel();
        return null;
      }
      claimed = true;
      clearTimeout(expiry);
      signal.addEventListener("abort", cancel, { once: true });
      detach = () => signal.removeEventListener("abort", cancel);
      listener = onPreview;
      if (firstPreview !== null) forwardPreview(firstPreview);
      if (latestPreview !== null && latestPreview !== firstPreview) forwardPreview(latestPreview);
      firstPreview = latestPreview = null;
      let running = false;
      return {
        result,
        cancel,
        run<R>(operation: Operation<R>): Promise<R> {
          if (running) return Promise.reject(new Error("初回DAT取得は既に引き継がれています"));
          running = true;
          handoff(operation);
          return completion as Promise<R>;
        },
      };
    },
  };
}
