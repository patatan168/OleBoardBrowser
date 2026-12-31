/** 画像の再取得や一括削除をまたぐ形式判定を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { invalidateAnimatedImageFormats, readAnimatedImageFormat } from "./animatedImageFormatCache.ts";

test("静止画の判定も共有し、512件を超えた古いURLだけを再判定する", async () => {
  invalidateAnimatedImageFormats();
  let calls = 0;
  const read = (url) =>
    readAnimatedImageFormat(
      url,
      async () => {
        calls++;
        return null;
      },
      assert.fail,
    );
  const first = read("0");
  assert.equal(read("0"), first);
  await first;
  for (let i = 1; i <= 512; i++) await read(String(i));
  await read("1");
  assert.equal(calls, 513);
  await read("0");
  assert.equal(calls, 514);
});

test("修復前の判定が完了しても、修復後の同じURLの処理と別URLの結果を保持する", async () => {
  const old = Promise.withResolvers();
  const next = Promise.withResolvers();
  const read = (detect) => readAnimatedImageFormat("repaired", detect, assert.fail);
  const pending = read(() => old.promise);
  await readAnimatedImageFormat("other", async () => "gif", assert.fail);
  invalidateAnimatedImageFormats("repaired");
  const fresh = read(() => next.promise);
  old.resolve("gif");
  assert.equal(await pending, null);
  assert.equal(read(assert.fail), fresh);
  next.resolve("apng");
  assert.equal(await fresh, "apng");
  assert.equal(await read(assert.fail), "apng");
  assert.equal(await readAnimatedImageFormat("other", assert.fail, assert.fail), "gif");
});

test("全削除前の失敗は記録せず、削除後の一時的な失敗は再判定できる", async () => {
  const errors = [];
  const read = (detect) => readAnimatedImageFormat("deleted", detect, (reason) => errors.push(reason));
  const old = Promise.withResolvers();
  const pending = read(() => old.promise);
  await Promise.resolve();
  invalidateAnimatedImageFormats();
  old.reject("old");
  assert.equal(await pending, null);
  assert.equal(await read(() => Promise.reject("new")), null);
  assert.deepEqual(errors, ["new"]);
  assert.equal(await read(async () => "webp"), "webp");
});
