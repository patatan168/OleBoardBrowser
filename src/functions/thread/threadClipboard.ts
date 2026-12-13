import type { Thread } from "@/functions/thread/fetchThreads";
import { getThreadViewUrl } from "@/functions/thread/responseUrl";

/**
 * 選択した形式でスレッドの閲覧URLをコピー用テキストへ整形する。
 * @param thread コピー対象のスレッド。
 * @param target URLだけ、またはタイトルとURLの2行を指定する。
 */
export function formatThreadForClipboard(
  thread: Pick<Thread, "title" | "url">,
  target: "url" | "titleAndUrl" = "titleAndUrl",
) {
  const url = getThreadViewUrl(thread.url);
  return target === "url" ? url : `${thread.title}\n${url}`;
}
