import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { deletePrivatePostValue, loadPrivatePostValue, savePrivatePostValue } from "./privatePostStorage";

const STORAGE_KEY = "latest-post-draft-v1";
const MAX_DRAFTS = 3;
const enqueue = createSerialTaskQueue();
type Draft = { board: string; body: string };
let drafts: Draft[] | undefined;

/** 同じ板のスレッド間で共有し、クエリと末尾のスラッシュの違いは無視する。 */
function boardKey(boardUrl: string) {
  const url = new URL(boardUrl);
  return `${url.origin}${url.pathname.replace(/\/?$/, "/")}`;
}

/** 初回だけ、前回終了時に暗号化保存した最新の1件を読み込む。 */
async function readDrafts(): Promise<Draft[]> {
  if (drafts) return drafts;
  const stored = await loadPrivatePostValue(STORAGE_KEY);
  const item = stored ? JSON.parse(stored) : null;
  drafts = typeof item?.board === "string" && typeof item?.body === "string" ? [item] : [];
  return drafts;
}

/** 表示しただけでは更新順を変えず、指定した板の本文だけを返す。 */
export function loadBoardPostDraft(boardUrl: string) {
  return enqueue(async () => {
    const board = boardKey(boardUrl);
    return (await readDrafts()).find((item) => item.board === board)?.body ?? "";
  });
}

/** 同じ板の本文は置き換え、全体で直近3件を保持する。端末には常に先頭の1件だけを残す。 */
export function saveBoardPostDraft(boardUrl: string, body: string) {
  return enqueue(async () => {
    const board = boardKey(boardUrl);
    const previous = await readDrafts().catch(() => []);
    drafts = previous.filter((item) => item.board !== board);
    if (body.trim()) drafts.unshift({ board, body });
    if (drafts.length > MAX_DRAFTS) drafts.pop();
    const latest = drafts[0];
    if (latest) await savePrivatePostValue(STORAGE_KEY, JSON.stringify(latest));
    else await deletePrivatePostValue(STORAGE_KEY);
  });
}
