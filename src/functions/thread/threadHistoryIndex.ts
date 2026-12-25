/** 閲覧順・履歴件数・DAT容量を合わせて更新し、保存側が削除するURLを決める。 */
import { trimThreadCacheEntries } from "./threadCacheRetention.ts";

const MAX_HISTORY_ENTRIES = 100;

export type ThreadHistoryEntry = {
  url: string;
  title: string;
  boardUrl: string;
  responseCount: number;
  lastOpenedAt: number;
  hasCache: boolean;
  cacheTextLength: number;
  ended: boolean;
};

export type ThreadHistoryInput = Pick<ThreadHistoryEntry, "url" | "title" | "boardUrl" | "responseCount"> & {
  openedAt?: number;
  ended?: boolean;
};

/** 現在の履歴順を保ち、終了状態が変わった項目だけを置き換える。 */
export function applyThreadEndStates(
  current: ThreadHistoryEntry[],
  states: readonly { url: string; ended: boolean }[],
) {
  if (!states.length || !current.length) return current;
  const byUrl = new Map(states.map(({ url, ended }) => [url, ended]));
  let next = current;
  for (const [index, entry] of current.entries()) {
    const ended = byUrl.get(entry.url);
    if (ended === undefined || ended === entry.ended) continue;
    if (next === current) next = current.slice();
    next[index] = { ...entry, ended };
  }
  return next;
}

/** 不正な保存値を除外して履歴一覧へ変換する。 */
export function normalizeHistory(value: unknown[]): ThreadHistoryEntry[] {
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const entry = item as Partial<ThreadHistoryEntry>;
    if (
      typeof entry.url !== "string" ||
      typeof entry.title !== "string" ||
      typeof entry.boardUrl !== "string" ||
      typeof entry.lastOpenedAt !== "number"
    ) {
      return [];
    }
    return [
      {
        url: entry.url,
        title: entry.title,
        boardUrl: entry.boardUrl,
        responseCount: typeof entry.responseCount === "number" ? entry.responseCount : 0,
        lastOpenedAt: entry.lastOpenedAt,
        hasCache: entry.hasCache === true,
        cacheTextLength:
          typeof entry.cacheTextLength === "number" &&
          Number.isSafeInteger(entry.cacheTextLength) &&
          entry.cacheTextLength >= 0
            ? entry.cacheTextLength
            : 0,
        ended: entry.ended === true,
      },
    ];
  });
}

/**
 * 閲覧時刻順に履歴を更新し、件数・DAT容量の上限を超えたキャッシュのURLを返す。
 * @param cacheTextLength 新しく保存するDATの文字数。省略時は既存キャッシュの有無と容量を引き継ぐ。
 */
export function updateThreadHistoryIndex(
  entries: readonly ThreadHistoryEntry[],
  input: ThreadHistoryInput,
  cacheTextLength?: number,
) {
  const current = entries.find((entry) => entry.url === input.url);
  const { openedAt, ...metadata } = input;
  const sorted = [
    {
      ...metadata,
      responseCount: input.responseCount > 0 ? input.responseCount : (current?.responseCount ?? 0),
      lastOpenedAt: Math.max(openedAt ?? Date.now(), current?.lastOpenedAt ?? 0),
      hasCache: cacheTextLength !== undefined || (current?.hasCache ?? false),
      cacheTextLength: cacheTextLength ?? current?.cacheTextLength ?? 0,
      ended: input.ended ?? current?.ended ?? false,
    },
    ...entries.filter((entry) => entry.url !== input.url),
  ].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);

  const kept = sorted.slice(0, MAX_HISTORY_ENTRIES);
  const removedUrls = sorted
    .slice(MAX_HISTORY_ENTRIES)
    .filter((entry) => entry.hasCache)
    .map((entry) => entry.url);
  const trimmed = trimThreadCacheEntries(kept);
  removedUrls.push(...trimmed.removedUrls);
  return { entries: trimmed.entries, removedUrls };
}
