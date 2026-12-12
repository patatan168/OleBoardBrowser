/** 保存の直列実行と失敗後の継続を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createSerialTaskQueue } from "./serialTaskQueue.ts";

test("先行処理の完了まで次の読み込みを開始しない", async () => {
  const queue = createSerialTaskQueue();
  let finish;
  const events = [];
  const first = queue(
    () =>
      new Promise((resolve) => {
        events.push("first");
        finish = resolve;
      }),
  );
  const second = queue(async () => {
    events.push("second");
    return 2;
  });
  await Promise.resolve();
  assert.deepEqual(events, ["first"]);
  finish(1);
  assert.equal(await first, 1);
  assert.equal(await second, 2);
});

test("同期例外と保存失敗が後続の操作を止めない", async () => {
  const queue = createSerialTaskQueue();
  const failed = assert.rejects(
    queue(() => {
      throw new Error("failed");
    }),
    /failed/,
  );
  const next = queue(async () => "saved");
  await failed;
  assert.equal(await next, "saved");
});
