import assert from "node:assert/strict";
import test from "node:test";
import { filterUploadHistoryEntriesByDateRange } from "./uploadHistoryPeriod.ts";

function localTimestamp(year, month, day, hour = 12) {
  return new Date(year, month - 1, day, hour).getTime();
}

const entries = [
  { id: "before", uploadedAt: localTimestamp(2026, 8, 29) },
  { id: "start", uploadedAt: localTimestamp(2026, 8, 30, 0) },
  { id: "end", uploadedAt: localTimestamp(2026, 8, 31, 23) },
  { id: "after", uploadedAt: localTimestamp(2026, 9, 1, 0) },
];

test("開始日と終了日の両端を含む履歴を抽出する", () => {
  assert.deepEqual(
    filterUploadHistoryEntriesByDateRange(entries, "2026-08-30", "2026-08-31").map((entry) => entry.id),
    ["start", "end"],
  );
});

test("開始日または終了日だけでも履歴を抽出できる", () => {
  assert.deepEqual(
    filterUploadHistoryEntriesByDateRange(entries, "2026-08-31", "").map((entry) => entry.id),
    ["end", "after"],
  );
  assert.deepEqual(
    filterUploadHistoryEntriesByDateRange(entries, "", "2026-08-30").map((entry) => entry.id),
    ["before", "start"],
  );
});

test("空欄・不正日付・逆転期間を拒否する", () => {
  assert.throws(() => filterUploadHistoryEntriesByDateRange(entries, "", ""), /開始日または終了日/);
  assert.throws(() => filterUploadHistoryEntriesByDateRange(entries, "2026-02-30", ""), /正しい日付/);
  assert.throws(() => filterUploadHistoryEntriesByDateRange(entries, "2026-09-01", "2026-08-31"), /開始日は終了日以前/);
});

test("深夜の夏時間移行日に終了日を指定しても翌日早朝を含めない", (t) => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  process.env.TZ = "America/Santiago";
  const times = [new Date(2024, 8, 8, 23, 59), new Date(2024, 8, 9, 0, 30)];
  const records = times.map((date) => ({ uploadedAt: date.getTime() }));
  assert.deepEqual(filterUploadHistoryEntriesByDateRange(records, "", "2024-09-08"), records.slice(0, 1));
});
