import assert from "node:assert/strict";
import test from "node:test";
import { RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS, waitForResponse } from "./waitForResponse.ts";

test("応答開始前の既定無通信期限は60秒にする", () => {
  assert.equal(RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS, 60_000);
});

test("応答開始前の無通信が期限を超えたら要求を中断する", async () => {
  let requestAborted = false;
  const request = waitForResponse(
    (signal) => {
      signal.addEventListener("abort", () => {
        requestAborted = true;
      });
      return new Promise(() => undefined);
    },
    undefined,
    10,
  );

  await assert.rejects(request, { name: "TimeoutError" });
  assert.equal(requestAborted, true);
});

test("呼び出し元の中断で応答待ちと内部要求を直ちに終了する", async () => {
  const controller = new AbortController();
  let requestAborted = false;
  const request = waitForResponse((signal) => {
    signal.addEventListener("abort", () => {
      requestAborted = true;
    });
    return new Promise(() => undefined);
  }, controller.signal);

  controller.abort();

  await assert.rejects(request, { name: "AbortError" });
  assert.equal(requestAborted, true);
});

test("応答開始後は期限タイマーで解決済み要求を中断しない", async () => {
  let requestAborted = false;
  const response = await waitForResponse(
    async (signal) => {
      signal.addEventListener("abort", () => {
        requestAborted = true;
      });
      return "ok";
    },
    undefined,
    10,
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(response, "ok");
  assert.equal(requestAborted, false);
});

test("応答ヘッダー到着後も呼び出し元の中断を本文の通信へ伝える", async () => {
  const controller = new AbortController();
  let requestSignal;
  assert.equal(
    await waitForResponse(async (signal) => {
      requestSignal = signal;
      return "headers";
    }, controller.signal),
    "headers",
  );
  assert.equal(requestSignal.aborted, false);
  controller.abort();
  assert.equal(requestSignal.aborted, true);
});
