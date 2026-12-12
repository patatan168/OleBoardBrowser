import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TWO_WEEKS_MS = 14 * DAY_MS;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

export type ThreadHistorySection = {
  key: string;
  title: string;
  data: ThreadHistoryEntry[];
};

/** 24時間以上2週間未満の履歴に使うローカル日付キーを作る。 */
function createDateSection(timestamp: number): Pick<ThreadHistorySection, "key" | "title"> {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return {
    key: `date:${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    title: `${month}月${day}日（${WEEKDAYS[date.getDay()]}）`,
  };
}

/** 最終閲覧からの経過時間に応じた履歴帯を返す。 */
function resolveSection(timestamp: number, now: number): Pick<ThreadHistorySection, "key" | "title"> {
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < HOUR_MS) return { key: "recent", title: "最近" };
  if (elapsed < 3 * HOUR_MS) return { key: "hour-1", title: "1時間以上前" };
  if (elapsed < 6 * HOUR_MS) return { key: "hour-3", title: "3時間以上前" };
  if (elapsed < 12 * HOUR_MS) return { key: "hour-6", title: "6時間以上前" };
  if (elapsed < DAY_MS) return { key: "half-day", title: "半日以上前" };
  if (elapsed >= TWO_WEEKS_MS) return { key: "two-weeks", title: "2週間以上前" };
  return createDateSection(timestamp);
}

/**
 * 閲覧履歴を最終閲覧の新しい順に並べ、経過時間帯と日付でまとめる。
 * @param entries 閲覧履歴。
 * @param now 時間帯の判定基準時刻。
 * @returns 閲覧時刻順のセクション。
 */
export function groupThreadHistoryByOpenedAt(
  entries: readonly ThreadHistoryEntry[],
  now = Date.now(),
): ThreadHistorySection[] {
  const sections: ThreadHistorySection[] = [];
  const sectionByKey = new Map<string, ThreadHistorySection>();
  const sortedEntries = [...entries].sort((left, right) => right.lastOpenedAt - left.lastOpenedAt);

  for (const entry of sortedEntries) {
    const resolved = resolveSection(entry.lastOpenedAt, now);
    let section = sectionByKey.get(resolved.key);
    if (!section) {
      section = { ...resolved, data: [] };
      sectionByKey.set(resolved.key, section);
      sections.push(section);
    }
    section.data.push(entry);
  }
  return sections;
}
