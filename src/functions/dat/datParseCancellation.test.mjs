import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createDatParseAbortError, throwIfDatParseAborted } from "./datParseCancellation.ts";

test("DAT解析の中断をAbortErrorとして通知する", () => {
  const controller = new AbortController();
  controller.abort();

  assert.throws(() => throwIfDatParseAborted(controller.signal), { name: "AbortError" });
});

test("呼び出し元が指定したErrorを中断理由として維持する", () => {
  const reason = new Error("画面を切り替えました");
  const controller = new AbortController();
  controller.abort(reason);

  assert.equal(createDatParseAbortError(controller.signal), reason);
  assert.throws(() => throwIfDatParseAborted(controller.signal), reason);
});

test("バッチの継続を対応ブラウザーのスケジューラーへ渡し、未対応時はタイマーへ渡す", async () => {
  const path = new URL("./datParseCancellation.ts", import.meta.url);
  let schedulerCalls = 0;
  let timerCalls = 0;
  const setTimeout = (resume) => {
    timerCalls++;
    resume();
  };
  const scheduler = {
    async yield() {
      assert.equal(this, scheduler);
      schedulerCalls++;
    },
  };
  await loadTypeScriptModule(path, {}, { setTimeout, scheduler }).yieldDatParseControl();
  assert.equal(schedulerCalls, 1);
  assert.equal(timerCalls, 0);
  await loadTypeScriptModule(path, {}, { setTimeout }).yieldDatParseControl();
  assert.equal(timerCalls, 1);
});
