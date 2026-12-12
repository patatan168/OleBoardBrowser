import assert from "node:assert/strict";
import test from "node:test";
import { getThreadListHistoryState, updateThreadListResponseCount } from "./threadListHistory.ts";

test("DATキャッシュがない閲覧履歴でも新着レス数を表示する", () => {
  assert.deepEqual(getThreadListHistoryState(125, { responseCount: 120 }), {
    newResponseCount: 5,
    visited: true,
  });
});

test("一度閲覧したスレッドは新着がなくても既読背景の対象にする", () => {
  assert.deepEqual(getThreadListHistoryState(120, { responseCount: 120 }), {
    newResponseCount: 0,
    visited: true,
  });
});

test("DAT更新後のレス数をURL表記差にかかわらず板一覧へ反映する", () => {
  const threads = [{ key: "1", title: "スレ", responseCount: 120, url: "https://example.com/test/read.cgi/a/1/" }];
  const updated = updateThreadListResponseCount(threads, "https://example.com/test/read.cgi/a/1", 125);
  assert.notEqual(updated, threads);
  assert.equal(updated[0].responseCount, 125);
});

test("対象なし・同じレス数・不正値では板一覧の参照を維持する", () => {
  const threads = [{ key: "1", title: "スレ", responseCount: 120, url: "https://example.com/thread/1/" }];
  assert.equal(updateThreadListResponseCount(threads, "https://example.com/thread/2/", 125), threads);
  assert.equal(updateThreadListResponseCount(threads, "https://example.com/thread/1/", 120), threads);
  assert.equal(updateThreadListResponseCount(threads, "https://example.com/thread/1/", -1), threads);
});

test("未閲覧またはレス数が減ったスレッドでは新着を表示しない", () => {
  assert.deepEqual(getThreadListHistoryState(125, undefined), { newResponseCount: 0, visited: false });
  assert.deepEqual(getThreadListHistoryState(100, { responseCount: 120 }), {
    newResponseCount: 0,
    visited: true,
  });
  assert.deepEqual(getThreadListHistoryState(125, { responseCount: 0 }), {
    newResponseCount: 0,
    visited: true,
  });
});

// テスト登録漏れを避けるため、既存の入口から並び順も検証する。
import "./threadCreationOrder.test.mjs";
