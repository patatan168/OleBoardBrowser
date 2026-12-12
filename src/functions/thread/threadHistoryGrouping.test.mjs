import assert from "node:assert/strict";
import test from "node:test";
import { groupThreadHistoryByOpenedAt } from "./threadHistoryGrouping.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function createEntry(title, lastOpenedAt) {
  return {
    url: `https://example.com/${title}`,
    title,
    boardUrl: "https://example.com/board/",
    responseCount: 1,
    lastOpenedAt,
    hasCache: false,
    cacheTextLength: 0,
    ended: false,
  };
}

test("最終閲覧時刻を1時間・3時間・6時間・半日の境界でまとめる", () => {
  const now = new Date(2026, 7, 31, 18, 0).getTime();
  const sections = groupThreadHistoryByOpenedAt(
    [
      createEntry("half-day", now - 12 * HOUR_MS),
      createEntry("recent", now - HOUR_MS + 1),
      createEntry("hour-6", now - 6 * HOUR_MS),
      createEntry("hour-1", now - HOUR_MS),
      createEntry("hour-3", now - 3 * HOUR_MS),
    ],
    now,
  );

  assert.deepEqual(
    sections.map((section) => [section.title, section.data.map((entry) => entry.title)]),
    [
      ["最近", ["recent"]],
      ["1時間以上前", ["hour-1"]],
      ["3時間以上前", ["hour-3"]],
      ["6時間以上前", ["hour-6"]],
      ["半日以上前", ["half-day"]],
    ],
  );
});

test("24時間以上はローカル日付別、14日以上は一つの帯にまとめる", () => {
  const now = new Date(2026, 7, 31, 18, 0).getTime();
  const sections = groupThreadHistoryByOpenedAt(
    [
      createEntry("old-15-days", now - 15 * DAY_MS),
      createEntry("same-date-late", new Date(2026, 7, 29, 20, 0).getTime()),
      createEntry("old-14-days", now - 14 * DAY_MS),
      createEntry("same-date-early", new Date(2026, 7, 29, 8, 0).getTime()),
      createEntry("different-date", new Date(2026, 7, 28, 12, 0).getTime()),
    ],
    now,
  );

  assert.deepEqual(
    sections.map((section) => [section.title, section.data.map((entry) => entry.title)]),
    [
      ["8月29日（土）", ["same-date-late", "same-date-early"]],
      ["8月28日（金）", ["different-date"]],
      ["2週間以上前", ["old-14-days", "old-15-days"]],
    ],
  );
});

test("未来時刻は最近とし、入力順にかかわらず新しい履歴から並べる", () => {
  const now = new Date(2026, 7, 31, 18, 0).getTime();
  const sections = groupThreadHistoryByOpenedAt(
    [createEntry("older", now - 30 * 60 * 1000), createEntry("future", now + HOUR_MS)],
    now,
  );

  assert.deepEqual(
    sections.map((section) => section.title),
    ["最近"],
  );
  assert.deepEqual(
    sections[0].data.map((entry) => entry.title),
    ["future", "older"],
  );
});
