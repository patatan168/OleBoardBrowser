import assert from "node:assert/strict";
import test from "node:test";
import { sortThreadsByCreationTime } from "./threadCreationOrder.ts";

test("新着順は元のスレ順・レス数・タイトルにかかわらず作成日時だけで並べる", () => {
  const threads = [
    { key: "1700000000", title: "A", responseCount: 999, url: "old" },
    { key: "1700000002", title: "Z", responseCount: 1, url: "new" },
    { key: "1700000001", title: "B", responseCount: 100, url: "middle" },
  ];
  const original = [...threads];
  const sorted = sortThreadsByCreationTime(threads);

  assert.deepEqual(
    sorted.map((thread) => thread.url),
    ["new", "middle", "old"],
  );
  assert.deepEqual(
    [...sorted].reverse().map((thread) => thread.url),
    ["old", "middle", "new"],
  );
  assert.deepEqual(threads, original);
});

test("同日時の順番を維持し、数値の桁数が違っても日時として比較する", () => {
  const threads = [
    { key: "999999999", title: "old", responseCount: 999, url: "old" },
    { key: "1000000000", title: "first", responseCount: 1, url: "first" },
    { key: "1000000000", title: "second", responseCount: 999, url: "second" },
  ];

  assert.deepEqual(
    sortThreadsByCreationTime(threads).map((thread) => thread.url),
    ["first", "second", "old"],
  );
});

test("作成日時が不明なスレッドは末尾に置き、空一覧も扱える", () => {
  const threads = ["invalid", "1700000000", "", "Infinity", "-1"].map((key) => ({
    key,
    title: key,
    responseCount: 1,
    url: key,
  }));

  assert.deepEqual(
    sortThreadsByCreationTime(threads).map((thread) => thread.key),
    ["1700000000", "invalid", "", "Infinity", "-1"],
  );
  assert.deepEqual(sortThreadsByCreationTime([]), []);
});
