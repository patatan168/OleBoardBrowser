import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES,
  MAX_THREAD_LAYOUT_TRACE_BYTES,
  sanitizeThreadLayoutTraceEvent,
  sanitizeThreadLayoutTraceFields,
  shouldEnableThreadLayoutTrace,
} from "./threadLayoutTracePolicy.ts";

test("未保存トレースは保存ファイル上限より小さい固定容量に抑える", () => {
  assert.equal(MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES, 512 * 1024);
  assert.ok(MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES < MAX_THREAD_LAYOUT_TRACE_BYTES);
});

test("開発者モード外では保存値がtrueでも計測を有効にしない", () => {
  assert.equal(shouldEnableThreadLayoutTrace(false, true), false);
  assert.equal(shouldEnableThreadLayoutTrace(true, true), true);
  assert.equal(shouldEnableThreadLayoutTrace(true, false), false);
});

test("レス識別子だけを残し、本文やURLになり得る文字列を伏せる", () => {
  assert.deepEqual(
    sanitizeThreadLayoutTraceFields({
      body: "本文",
      height: 123.5,
      identity: "v2-0123456789abcdef",
      itemKey: "354",
      url: "https://example.com/thread",
    }),
    {
      body: "[redacted]",
      height: 123.5,
      identity: "v2-0123456789abcdef",
      itemKey: "354",
      url: "[redacted]",
    },
  );
});

test("想定外形式のイベント名と識別子をログへ残さない", () => {
  assert.equal(sanitizeThreadLayoutTraceEvent("item-layout"), "item-layout");
  assert.equal(sanitizeThreadLayoutTraceEvent("https://example.com"), "invalid-event");
  assert.deepEqual(sanitizeThreadLayoutTraceFields({ identity: "raw response", itemKey: "thread/354" }), {
    identity: "[redacted]",
    itemKey: "[redacted]",
  });
});
