/** 公式投稿フレームの先行読込・一度だけの送信・投稿確認を、表示の寿命へ結び付ける。 */
import { fetchDat } from "@/functions/dat/fetchDat";
import { formatDatBody } from "@/functions/dat/formatDatBody";
import type { BrowserPostRequest } from "@/functions/post/postBbs";
import { fetchThreads } from "@/functions/thread/fetchThreads";

export type BrowserPostCompletion = { baselineResponseCount: number; startedAt: number };
type Dependencies = {
  submit(request: BrowserPostRequest): void;
  onComplete(details: BrowserPostCompletion): void;
  onResultLoad(): void;
  onUnconfirmed(): void;
  now?: () => number;
};

/** 空行を除いて投稿前のレス数と照合対象を同じ規則で数える。 */
function getDatLines(datText: string) {
  return datText.split("\n").filter((line) => line.trim().length > 0);
}

/** 投稿前から存在した本文を除き、追加されたレスの整形済み本文だけを照合する。 */
function includesPostedMessage(datText: string, baselineCount: number, message: string) {
  const expected = message.replace(/\r\n?/g, "\n").trim();
  return getDatLines(datText)
    .slice(baselineCount)
    .some((line) => formatDatBody(line.split("<>")[3] ?? "").trim() === expected);
}

/** 確認間隔を待ち、離脱時はタイマーと中断listenerを同時に解除する。 */
function waitForCheck(delay: number, signal: AbortSignal): Promise<void> {
  if (!delay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      const error = new Error("投稿確認を中断しました");
      error.name = "AbortError";
      reject(error);
    };
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => {
      cleanup();
      resolve();
    }, delay);
  });
}

/**
 * 取得中の離脱後はPOSTと完了通知を行わず、同じフレームのloadイベントによる重複送信を防ぐ。
 * 送信済みPOSTを中断・再送する機能は持たず、離脱時は先行読込と投稿確認だけを中断する。
 */
export function createBrowserPostController(
  request: BrowserPostRequest,
  { submit, onComplete, onResultLoad, onUnconfirmed, now = Date.now }: Dependencies,
) {
  let active = false;
  let generation = 0;
  let controller = new AbortController();
  let ready = false;
  let submitted = false;
  let completed = false;
  let baselineCount: number | null = null;
  let baselineThreadKeys: Set<string> | null = null;
  let startedAt: number | null = null;
  let verification: Promise<void> | null = null;
  const current = (scope: number) => active && generation === scope && !completed;
  const complete = () => {
    if (!active || startedAt === null || completed) return;
    completed = true;
    controller.abort();
    onComplete({ baselineResponseCount: baselineCount ?? 0, startedAt });
  };

  /** 最新の表示期間でだけ確認を行い、各await後にも同じ要求であることを確かめる。 */
  const verify = async (scope: number, signal: AbortSignal) => {
    if (baselineCount === null && baselineThreadKeys === null) {
      onUnconfirmed();
      return;
    }
    for (const delay of [0, 600, 1_500, 3_000]) {
      try {
        await waitForCheck(delay, signal);
        if (!current(scope)) return;
        const replyWasPosted =
          baselineCount !== null &&
          includesPostedMessage(
            await fetchDat(request.preloadUrl, signal),
            baselineCount,
            request.fields.MESSAGE ?? "",
          );
        if (!current(scope)) return;
        const threadWasCreated =
          baselineThreadKeys !== null &&
          (await fetchThreads(request.preloadUrl, signal)).some(
            (thread) => !baselineThreadKeys?.has(thread.key) && thread.title === request.fields.subject?.trim(),
          );
        if (!current(scope)) return;
        if (replyWasPosted || threadWasCreated) {
          complete();
          return;
        }
      } catch {
        if (!current(scope)) return;
        // 公式の応答画面を残し、確認通信に失敗しても利用者が結果を確認できるようにする。
      }
    }
    if (current(scope)) onUnconfirmed();
  };

  return {
    /** StrictModeの再接続でも、既に送信したPOSTは再送しない。 */
    open() {
      if (active) return;
      active = true;
      generation += 1;
      controller = new AbortController();
    },
    /** 先行読込・待機・確認を中断し、古い結果からDOM送信や画面更新を行わせない。 */
    close() {
      active = false;
      generation += 1;
      controller.abort();
      if (!submitted) ready = false;
      verification = null;
    },
    isActive: () => active,
    complete,
    /** 照合の基準を先に取得し、公式ページの新規GETが送信直前になるようにする。 */
    async prepare() {
      const scope = generation;
      if (!current(scope) || submitted) return null;
      const signal = controller.signal;
      try {
        if (request.fields.key) {
          const text = await fetchDat(request.preloadUrl, signal);
          if (current(scope)) baselineCount = getDatLines(text).length;
        } else {
          const threads = await fetchThreads(request.preloadUrl, signal);
          if (current(scope)) baselineThreadKeys = new Set(threads.map((thread) => thread.key));
        }
      } catch {
        // 先行読込に失敗した場合も公式画面へ送信し、手動完了の導線を維持する。
      }
      if (!current(scope)) return null;
      ready = true;
      const formUrl = new URL(request.formUrl);
      formUrl.searchParams.set("_ore_post", String(now()));
      return formUrl.href;
    },
    /** 公式ページのload直後に1回送信し、以降のloadでは結果確認だけを実行する。 */
    async load() {
      const scope = generation;
      if (!current(scope) || !ready) return;
      if (submitted) {
        if (startedAt === null) return;
        onResultLoad();
        if (!verification) {
          const operation = verify(scope, controller.signal).finally(() => {
            if (verification === operation) verification = null;
          });
          verification = operation;
        }
        return verification;
      }
      submitted = true;
      const sentAt = now();
      submit(request);
      startedAt = sentAt;
    },
  };
}
