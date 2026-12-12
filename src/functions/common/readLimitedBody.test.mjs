import assert from "node:assert/strict";
import test from "node:test";
import { BodyTooLargeError, readLimitedBody } from "./readLimitedBody.ts";

test("本文は分割数や申告サイズにかかわらず実バイト数で上限を守る", async () => {
  let canceled = false;
  let pulls = 0;
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-length": "1" },
    duplex: "half",
    body: new ReadableStream({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(3));
      },
      cancel() {
        canceled = true;
      },
    }),
  });
  await assert.rejects(readLimitedBody(request, 5), BodyTooLargeError);
  assert.equal(canceled, true);
  assert.ok(pulls <= 3);
  assert.equal(request.body.locked, false);
});

test("上限と同じ長さの本文はバイト列を変更せず返す", async () => {
  const expected = new Uint8Array([0, 255, 1, 128]);
  let index = 0;
  const request = new Request("https://example.test", {
    method: "POST",
    duplex: "half",
    body: new ReadableStream({
      pull(controller) {
        if (index === expected.length) controller.close();
        else controller.enqueue(expected.slice(index, ++index));
      },
    }),
  });
  assert.deepEqual(new Uint8Array(await readLimitedBody(request, 4)), expected);
  assert.equal((await readLimitedBody(new Request("https://example.test"), 4)).byteLength, 0);
});

test("多数の小さなチャンクでも本文の順序・内容・長さを維持する", async () => {
  const expected = Uint8Array.from({ length: 100003 }, (_, index) => index % 251);
  let offset = 0;
  const request = new Request("https://example.test", {
    method: "POST",
    duplex: "half",
    body: new ReadableStream({
      pull(controller) {
        if (offset >= expected.length) return controller.close();
        controller.enqueue(expected.slice(offset, offset + 17));
        offset += 17;
      },
    }),
  });
  assert.deepEqual(new Uint8Array(await readLimitedBody(request, 256 * 1024)), expected);
});
