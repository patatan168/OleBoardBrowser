import assert from "node:assert/strict";
import test from "node:test";
import { setRecentEntry } from "./setRecentEntry.ts";

test("更新を末尾へ移し、上限が縮んだときは古い項目からまとめて外す", () => {
  const cache = new Map([
    ["a", 1],
    ["b", 2],
    ["c", 3],
  ]);
  assert.equal(setRecentEntry(cache, "a", 4, 3), 4);
  assert.deepEqual([...cache.keys()], ["b", "c", "a"]);
  setRecentEntry(cache, "d", 5, 2);
  assert.deepEqual(
    [...cache],
    [
      ["a", 4],
      ["d", 5],
    ],
  );
  setRecentEntry(cache, "d", 6, 0);
  assert.equal(cache.size, 0);
});
