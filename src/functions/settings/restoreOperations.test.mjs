/** 復元途中の失敗でも、保存が完了した実値を反映することを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createRestoreValue, describeRestoreResult, executeRestoreSteps } from "./restoreOperations.ts";

test("1項目が失敗しても遅い保存の完了を待ってから全項目を読み直す", async () => {
  let finish;
  let saved = "old";
  const reads = [];
  const steps = [
    createRestoreValue(
      "失敗設定",
      async () => {
        throw new Error("failed");
      },
      async () => {
        reads.push("failed");
        return "unchanged";
      },
    ),
    createRestoreValue(
      "遅い設定",
      () =>
        new Promise((resolve) => {
          finish = () => {
            saved = "new";
            resolve();
          };
        }),
      async () => {
        reads.push("slow");
        return saved;
      },
    ),
  ];
  const operation = executeRestoreSteps(steps);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(reads, []);
  finish();
  const result = await operation;
  assert.equal(steps[0].value, "unchanged");
  assert.equal(steps[1].value, "new");
  assert.deepEqual(result.writeFailures, ["失敗設定"]);
  assert.match(describeRestoreResult(result), /2項目中1項目/);
});

test("書き込み後にエラーになった項目も保存済みの実値を採用する", async () => {
  let stored = "old";
  const field = createRestoreValue(
    "設定",
    async () => {
      stored = "new";
      throw new Error("after write");
    },
    async () => stored,
  );
  const result = await executeRestoreSteps([field]);
  assert.equal(field.value, "new");
  assert.deepEqual(result.writeFailures, ["設定"]);
});

test("読み込み障害を未設定と扱わず、項目名を通知する", async () => {
  const field = createRestoreValue(
    "表示",
    async () => {},
    async () => {
      throw new Error("read failed");
    },
  );
  const result = await executeRestoreSteps([field]);
  assert.equal(field.value, undefined);
  assert.match(describeRestoreResult(result), /確認できなかった項目：表示/);
});

test("全成功と同期例外の両方を扱う", async () => {
  assert.equal(
    describeRestoreResult(
      await executeRestoreSteps([
        createRestoreValue(
          "theme",
          async () => {},
          async () => 1,
        ),
      ]),
    ),
    null,
  );
  const result = await executeRestoreSteps([
    {
      label: "theme",
      write() {
        throw new Error("sync");
      },
      reload: async () => {},
    },
  ]);
  assert.deepEqual(result.writeFailures, ["theme"]);
});
