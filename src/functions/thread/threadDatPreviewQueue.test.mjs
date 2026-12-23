import assert from "node:assert/strict";
import test from "node:test";
import { createThreadDatPreviewQueue } from "./threadDatPreviewQueue.ts";

test("先頭を残して後続の累積本文をまとめる場合と、順番に処理する場合を区別する", async () => {
  for (const coalesce of [true, false]) {
    const parsed = [];
    const queue = createThreadDatPreviewQueue({
      coalesce,
      isActive: () => true,
      canDisplay: async () => true,
      parse: async (text) => {
        parsed.push(text.length);
        return true;
      },
    });
    for (let n = 1; n <= 100; n++) queue.enqueue("a".repeat(n));
    await queue.drain();
    assert.deepEqual(parsed, coalesce ? [1, 100] : Array.from({ length: 100 }, (_, i) => i + 1));
    assert.equal(queue.published, true);
  }
});

test("保存位置の判定中に取得を終了したら、待機中と後着の本文を解析しない", async () => {
  let parses = 0;
  const queue = createThreadDatPreviewQueue({
    coalesce: true,
    isActive: () => true,
    canDisplay: async () => {
      queue.close();
      return true;
    },
    parse: async () => {
      parses++;
      return true;
    },
  });
  queue.enqueue("a");
  queue.enqueue("ab");
  await queue.drain();
  queue.enqueue("abc");
  await queue.drain();
  assert.equal(parses, 0);
  assert.equal(queue.published, false);
});
