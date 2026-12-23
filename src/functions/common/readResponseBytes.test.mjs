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

test("無通信期限は最後に本文が進んだ時点から数え、空のchunkでは延長しない", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  t.mock.method(performance, "now", () => Date.now());
  let stream;
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      stream = controller;
    },
    cancel() {
      cancelled = true;
    },
  });
  const progress = [];
  const request = readResponseBytes({ body }, undefined, 100, (_, count) => progress.push(count));
  t.mock.timers.tick(80);
  stream.enqueue(Uint8Array.of(1));
  await Promise.resolve();
  t.mock.timers.tick(80);
  assert.equal(cancelled, false);
  stream.enqueue(new Uint8Array());
  await Promise.resolve();
  t.mock.timers.tick(20);
  await assert.rejects(request, { name: "TimeoutError" });
  assert.deepEqual(progress, [1]);
  assert.equal(cancelled, true);
});

test("途中通知で中断されたら受信済みの次のchunkを通知しない", async () => {
  const controller = new AbortController();
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(Uint8Array.of(1));
      stream.enqueue(Uint8Array.of(2));
    },
  });
  const progress = [];
  const request = readResponseBytes({ body }, controller.signal, undefined, (_, count) => {
    progress.push(count);
    controller.abort();
  });
  await assert.rejects(request, { name: "AbortError" });
  assert.deepEqual(progress, [1]);
  assert.equal(body.locked, false);
});

test("受信の途中通知が失敗しても元のエラーを返し、readerを解放する", async () => {
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(Uint8Array.of(1));
      stream.enqueue(Uint8Array.of(2));
      stream.close();
    },
  });
  const error = new Error("途中通知に失敗");
  await assert.rejects(
    readResponseBytes({ body }, undefined, undefined, () => {
      throw error;
    }),
    (reason) => reason === error,
  );
  assert.equal(body.locked, false);
});

test("途中通知の失敗で通信元を中断し、破棄の失敗でも元の例外を保つ", async () => {
  let cancelled = 0;
  const body = new ReadableStream({
    start(stream) {
      stream.enqueue(Uint8Array.of(1));
    },
    cancel() {
      cancelled++;
      throw new Error("破棄失敗");
    },
  });
  await assert.rejects(
    readResponseBytes({ body }, undefined, undefined, () => {
      throw new Error("本文の上限超過");
    }),
    /本文の上限超過/,
  );
  assert.equal(cancelled, 1);
  assert.equal(body.locked, false);
});

test("一括取得の開始中と通知中の中断も成功扱いしない", async () => {
  for (const atStart of [true, false]) {
    const controller = new AbortController();
    let calls = 0;
    const response = {
      body: null,
      arrayBuffer: async () => {
        if (atStart) controller.abort();
        return Uint8Array.of(1).buffer;
      },
    };
    await assert.rejects(
      readResponseBytes(response, controller.signal, undefined, () => {
        calls++;
        controller.abort();
      }),
      { name: "AbortError" },
    );
    assert.equal(calls, atStart ? 0 : 1);
  }
});
