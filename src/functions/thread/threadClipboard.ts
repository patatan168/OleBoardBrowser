import type { Thread } from "@/functions/thread/fetchThreads";
import { getThreadViewUrl } from "@/functions/thread/responseUrl";

/**
 * スレッドタイトルと通常の閲覧URLを、空行なしのコピー用テキストへ整形する。
 * @param thread コピー対象のスレッド。
 * @returns 1行目がタイトル、2行目がDATではない閲覧URLのテキスト。
 */
export function formatThreadForClipboard(thread: Pick<Thread, "title" | "url">) {
  return `${thread.title}\n${getThreadViewUrl(thread.url)}`;
}
