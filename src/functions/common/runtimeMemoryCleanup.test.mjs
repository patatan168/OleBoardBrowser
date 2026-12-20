import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryPressureHandler } from "./runtimeMemoryCleanup.ts";

test("メモリ逼迫中は解放の重複を避け、回復後の再発時は直ちに解放する", async () => {
  let count = 0;
  const handle = createMemoryPressureHandler(async () => {
    count++;
  });
  await handle(false, 0);
  await handle(true, 100);
  await handle(true, 15100);
  assert.equal(count, 1);
  await handle(true, 60100);
  await handle(false, 60101);
  await handle(true, 60102);
  assert.equal(count, 3);
});

test("解放が遅い場合は並行実行せず、失敗後は次回に再試行する", async () => {
  const work = Promise.withResolvers();
  let count = 0;
  const handle = createMemoryPressureHandler(async () => {
    if (++count === 1) await work.promise;
  });
  const first = handle(true, 0);
  await handle(true, 70000);
  assert.equal(count, 1);
  work.reject(new Error("failed"));
  await first;
  await handle(true, 70001);
  assert.equal(count, 2);
});
