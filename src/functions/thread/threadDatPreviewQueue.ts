type Preview = { text: string; inline?: "preview" };

type PreviewQueueOptions = {
  coalesce: boolean;
  isActive: () => boolean;
  canDisplay: () => Promise<boolean>;
  parse: (text: string, inline?: "preview") => Promise<boolean>;
};

/**
 * 1回のDAT取得に属する先行解析を直列化する。先頭表示の候補を残し、
 * Androidでは後続の累積本文を最新の1件にまとめて古い文字列を解放する。
 */
export function createThreadDatPreviewQueue({ coalesce, isActive, canDisplay, parse }: PreviewQueueOptions) {
  let closed = false;
  let receivedFull = false;
  let published = false;
  let started = false;
  let eligibility: Promise<boolean> | undefined;
  let tail = Promise.resolve();
  let pending: Preview | undefined;

  /** 保存位置と取得の所有権を確認し、失敗した途中解析は全文の解析で回復する。 */
  async function processPreview(preview: Preview) {
    if (closed || !isActive()) return;
    eligibility ??= canDisplay();
    if (!(await eligibility) || closed || !isActive()) return;
    if (coalesce && published && (receivedFull || pending)) return;
    if (await parse(preview.text, preview.inline)) published = true;
  }

  return {
    get started() {
      return started;
    },
    get published() {
      return published;
    },
    get closed() {
      return closed;
    },
    enqueue(text: string, inline?: "preview") {
      // 途中通知がない一括応答では、受信後に初めて先頭64件を登録する。
      if (closed || (receivedFull && started)) return;
      if (pending) {
        if (text.length >= pending.text.length) {
          pending.text = text;
          pending.inline = inline;
        }
        return;
      }
      const preview = { text, inline };
      if (coalesce && started) pending = preview;
      started = true;
      tail = tail
        .then(() => {
          if (pending === preview) pending = undefined;
          return processPreview(preview);
        })
        .catch(() => undefined);
    },
    drain(full = false) {
      receivedFull ||= full;
      return tail;
    },
    close() {
      closed = true;
      pending = undefined;
    },
  };
}
