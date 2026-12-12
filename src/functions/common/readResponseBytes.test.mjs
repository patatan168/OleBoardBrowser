import assert from "node:assert/strict";
import test from "node:test";
import { readResponseBytes } from "./readResponseBytes.ts";

test("複数のstream chunkを順番どおり1つのバイト列へ結合する", async () => {
  const response = {
    arrayBuffer: () => assert.fail("streamがある場合はbuffered readerを使わない"),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4, 5]));
        controller.close();
      },
    }),
  };

  assert.deepEqual(await readResponseBytes(response), new Uint8Array([1, 2, 3, 4, 5]));
});

test("stream chunkごとに新しいバイト列と累積受信量を通知する", async () => {
  const chunks = [];
  const response = {
    arrayBuffer: () => assert.fail("streamがある場合はbuffered readerを使わない"),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3]));
        controller.close();
      },
    }),
  };

  await readResponseBytes(response, undefined, undefined, (chunk, receivedByteLength) => {
    chunks.push({ chunk: [...chunk], receivedByteLength });
  });

  assert.deepEqual(chunks, [
    { chunk: [1, 2], receivedByteLength: 2 },
    { chunk: [3], receivedByteLength: 3 },
  ]);
});

test("stream途中の通信エラーを保留せず呼び出し元へ返す", async () => {
  const response = {
    arrayBuffer: () => assert.fail("streamがある場合はbuffered readerを使わない"),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1]));
        controller.error(new Error("connection lost"));
      },
    }),
  };

  await assert.rejects(readResponseBytes(response), /connection lost/);
});

test("streamのreadが応答しなくてもAbortSignalで直ちに待機を解除する", async () => {
  let cancelled = false;
  const response = {
    arrayBuffer: () => assert.fail("streamがある場合はbuffered readerを使わない"),
    body: new ReadableStream({
      cancel() {
        cancelled = true;
      },
      pull: () => new Promise(() => undefined),
    }),
  };
  const controller = new AbortController();
  const request = readResponseBytes(response, controller.signal);

  controller.abort();

  await assert.rejects(request, { name: "AbortError" });
  assert.equal(cancelled, true);
});

test("stream非対応環境のbuffered readerもAbortSignalで待機を解除する", async () => {
  const response = {
    arrayBuffer: () => new Promise(() => undefined),
    body: null,
  };
  const controller = new AbortController();
  const request = readResponseBytes(response, controller.signal);

  controller.abort();

  await assert.rejects(request, { name: "AbortError" });
});

test("streamが無通信のまま停止した場合は期限内にreaderを破棄する", async () => {
  let cancelled = false;
  const response = {
    arrayBuffer: () => assert.fail("streamがある場合はbuffered readerを使わない"),
    body: new ReadableStream({
      cancel() {
        cancelled = true;
      },
      pull: () => new Promise(() => undefined),
    }),
  };

  await assert.rejects(readResponseBytes(response, undefined, 10), { name: "TimeoutError" });
  assert.equal(cancelled, true);
});
