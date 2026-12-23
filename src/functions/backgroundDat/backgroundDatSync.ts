/** 背景取得したDATを保存し、新着返信の通知と閲覧履歴を更新する。 */
import { runDatParseScheduled } from "@/functions/dat/datParseScheduler";
import { type DatUpdate, fetchDatUpdate } from "@/functions/dat/fetchDat";
import { parseDat } from "@/functions/dat/parseDat";
import { yieldDatNativeControl } from "@/functions/dat/yieldDatNativeControl";
import { loadNotificationSettings } from "@/functions/notification/notificationSettings";
import { findNewOwnReplies } from "@/functions/notification/ownReplyDetection";
import { presentOwnReplyNotification } from "@/functions/notification/ownReplyNotification";
import { resolveOwnPostHashes } from "@/functions/post/ownPostStorage";
import { loadInteractionSettings } from "@/functions/settings/interactionSettings";
import { fetchThreadCatalog, type Thread } from "@/functions/thread/fetchThreads";
import {
  loadThreadCache,
  loadThreadHistory,
  loadThreadParsedCache,
  recordThreadHistory,
  saveThreadCache,
  setThreadHistoryEndStates,
} from "@/functions/thread/threadCache";
import { runThreadDatUpdateExclusive } from "@/functions/thread/threadDatUpdateCoordinator";
import { createThreadEndStateUpdates, getThreadUrlIdentity } from "@/functions/thread/threadEndDetection";
import { createBackgroundDatTitleMatcher } from "./backgroundDatPolicy";
import { type BackgroundDatSettings, loadBackgroundDatSettings } from "./backgroundDatSettings";

export type BackgroundDatSyncResult = {
  matchedThreads: number;
  savedThreads: number;
  failedBoards: number;
  failedThreads: number;
};

/** 全文・差分DATを保存用の全文へ統合する。 */
export function mergeBackgroundDatUpdate(cachedDatText: string, update: DatUpdate): string {
  if (update.mode === "not-modified") return cachedDatText;
  return update.mode === "partial" ? cachedDatText + update.datText : update.datText;
}

/** 比較用に板URLの末尾スラッシュを統一する。 */
function normalizeBoardUrl(boardUrl: string) {
  return boardUrl.replace(/\/+$/u, "");
}

/** 一致した1スレッドのDATを更新し、未閲覧でも閲覧履歴へ記録する。 */
async function syncMatchedThread(
  boardUrl: string,
  thread: { url: string; title: string; responseCount: number },
  notifyOwnReplies: boolean,
  targetLimit: number | undefined,
  signal?: AbortSignal,
) {
  return runThreadDatUpdateExclusive(thread.url, "background", async (preemptionSignal) => {
    const requestController = new AbortController();
    const abortRequest = () => requestController.abort();
    if (signal?.aborted || preemptionSignal.aborted) abortRequest();
    signal?.addEventListener("abort", abortRequest);
    preemptionSignal.addEventListener("abort", abortRequest);
    try {
      /** 前面表示と競合しないバックグラウンド優先度でDATを解析する。 */
      const parseBackgroundDat = (datText: string, startingIndex = 0) =>
        runDatParseScheduled("background", requestController.signal, (parseSignal) =>
          parseDat(datText, startingIndex, { signal: parseSignal, yieldControl: yieldDatNativeControl }),
        );
      const parsedCacheRequest = loadThreadParsedCache(thread.url).catch(() => null);
      const cache = await loadThreadCache(thread.url);
      const update = await fetchDatUpdate(
        thread.url,
        cache?.requiresFullRefresh ? 0 : (cache?.byteLength ?? 0),
        cache?.datText ?? "",
        requestController.signal,
        undefined,
        undefined,
        cache?.encoding,
      );
      if (preemptionSignal.aborted && !signal?.aborted) return false;
      const historyInput = {
        url: thread.url,
        title: thread.title,
        boardUrl,
        responseCount: thread.responseCount,
        ended: false,
      };
      if (update.mode === "not-modified" && cache) {
        const storedPosts = cache.posts ?? (await parsedCacheRequest);
        const cachedPosts = storedPosts ?? (await parseBackgroundDat(cache.datText));
        const cachedResponseCount = cachedPosts.length;
        if (!cache.posts && !storedPosts)
          await saveThreadCache(
            { ...historyInput, responseCount: cachedResponseCount },
            { ...cache, posts: cachedPosts },
          );
        else await recordThreadHistory({ ...historyInput, responseCount: cachedResponseCount });
        return true;
      }
      const datText = mergeBackgroundDatUpdate(cache?.datText ?? "", update);
      const hasUnchangedFullPrefix =
        update.mode === "full" &&
        cache !== null &&
        !cache.requiresFullRefresh &&
        cache.datText.endsWith("\n") &&
        update.datText.startsWith(cache.datText);
      const cachedPosts =
        cache && (update.mode === "partial" || hasUnchangedFullPrefix || notifyOwnReplies)
          ? (cache.posts ?? (await parsedCacheRequest))
          : null;
      const canAppend =
        cache !== null &&
        cachedPosts !== null &&
        cachedPosts.length > 0 &&
        ((update.mode === "partial" && (cache.datText.endsWith("\n") || /^\r?\n/u.test(update.datText))) ||
          hasUnchangedFullPrefix);
      const appendedText = hasUnchangedFullPrefix ? update.datText.slice(cache?.datText.length) : update.datText;
      const posts = canAppend
        ? appendedText.length === 0
          ? cachedPosts
          : [...cachedPosts, ...(await parseBackgroundDat(appendedText, cachedPosts.length))]
        : await parseBackgroundDat(datText);
      const responseCount = posts.length;
      const previousPosts = notifyOwnReplies
        ? (cachedPosts ?? (cache ? await parseBackgroundDat(cache.datText) : []))
        : [];
      if (preemptionSignal.aborted && !signal?.aborted) return false;
      await saveThreadCache(
        { ...historyInput, responseCount },
        { datText, encoding: update.encoding, byteLength: update.byteLength, updatedAt: Date.now(), posts },
      );
      if (notifyOwnReplies) {
        await resolveOwnPostHashes(thread.url, posts)
          .then((ownPostHashes) => findNewOwnReplies(previousPosts, posts, ownPostHashes, targetLimit))
          .then((replies) => presentOwnReplyNotification({ threadUrl: thread.url, threadTitle: thread.title, replies }))
          .catch(() => undefined);
      }
      return true;
    } catch (reason) {
      if (preemptionSignal.aborted && !signal?.aborted) return false;
      throw reason;
    } finally {
      signal?.removeEventListener("abort", abortRequest);
      preemptionSignal.removeEventListener("abort", abortRequest);
    }
  });
}

/** 保存設定に一致する各板のスレッドを取得し、DATキャッシュと閲覧履歴を更新する。 */
export async function runBackgroundDatSync(
  settings?: BackgroundDatSettings,
  signal?: AbortSignal,
): Promise<BackgroundDatSyncResult> {
  const resolvedSettings = settings ?? (await loadBackgroundDatSettings());
  const result: BackgroundDatSyncResult = { matchedThreads: 0, savedThreads: 0, failedBoards: 0, failedThreads: 0 };
  if (!resolvedSettings.enabled) return result;
  const { notifyOwnReplies } = await loadNotificationSettings();
  const targetLimit = notifyOwnReplies
    ? await loadInteractionSettings()
        .then((s) => (s.anchorTargetLimitEnabled ? s.anchorTargetLimit : 0))
        .catch(() => undefined)
    : undefined;
  const history = await loadThreadHistory();
  let savedResponseCounts: Map<string, number> | undefined;

  for (const board of resolvedSettings.boards) {
    if (signal?.aborted) break;
    let threads: Thread[];
    let responseLimit: number | null;
    const matchesTitle = createBackgroundDatTitleMatcher(board.titleRules);
    const boardKey = normalizeBoardUrl(board.boardUrl);
    try {
      const catalog = await fetchThreadCatalog(board.boardUrl, signal);
      threads = catalog.threads;
      responseLimit = catalog.responseLimit;
      const trackedHistory = history.filter(
        (entry) => entry.hasCache && normalizeBoardUrl(entry.boardUrl) === boardKey && matchesTitle(entry.title),
      );
      await setThreadHistoryEndStates(createThreadEndStateUpdates(trackedHistory, catalog));
    } catch {
      result.failedBoards += 1;
      continue;
    }
    const matchedThreads = threads.filter((thread) => {
      if (!matchesTitle(thread.title)) return false;
      // このスレは取得した現行一覧に含まれているため、保存済み件数と上限だけを照合する。
      if (responseLimit === null) return true;
      if (!savedResponseCounts) {
        savedResponseCounts = new Map();
        for (const entry of history) {
          const identity = getThreadUrlIdentity(entry.url);
          if (!savedResponseCounts.has(identity)) savedResponseCounts.set(identity, entry.responseCount);
        }
      }
      const savedResponseCount = savedResponseCounts.get(getThreadUrlIdentity(thread.url)) ?? 0;
      return !(savedResponseCount > responseLimit);
    });
    result.matchedThreads += matchedThreads.length;
    for (const thread of matchedThreads) {
      if (signal?.aborted) break;
      try {
        const saved = await syncMatchedThread(board.boardUrl, thread, notifyOwnReplies, targetLimit, signal);
        if (saved) result.savedThreads += 1;
      } catch {
        result.failedThreads += 1;
      }
    }
  }
  return result;
}
