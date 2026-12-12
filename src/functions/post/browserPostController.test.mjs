/** 公式投稿フレームの重複送信・離脱・遅延完了・照合結果を通信境界だけ置き換えて検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const dat = (body) => `name<>mail<>date<>${body}<>title\n`;
const request = {
  endpoint: "https://example.test/bbs.cgi",
  formUrl: "https://example.test/test/read.cgi/b/1/l1",
  preloadUrl: "https://example.test/test/read.cgi/b/1/",
  fields: { key: "1", MESSAGE: "new body" },
};
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture({ read = async () => dat("old"), threads = async () => [], input = request } = {}) {
  const sent = [],
    completed = [],
    unconfirmed = [],
    signals = [],
    timers = new Map();
  let next = 0;
  const api = loadProjectModule(
    new URL("./browserPostController.ts", import.meta.url),
    {
      "@/functions/dat/fetchDat": {
        fetchDat: (url, signal) => {
          signals.push(signal);
          return read(url, signal);
        },
      },
      "@/functions/thread/fetchThreads": { fetchThreads: threads },
    },
    {
      setTimeout: (run) => {
        timers.set(++next, run);
        return next;
      },
      clearTimeout: (id) => timers.delete(id),
    },
  );
  const controller = api.createBrowserPostController(input, {
    submit: (value) => sent.push(value),
    onComplete: (value) => completed.push(value),
    onResultLoad: () => undefined,
    onUnconfirmed: () => unconfirmed.push(true),
    now: () => 123,
  });
  controller.open();
  return { controller, sent, completed, unconfirmed, signals, timers };
}

test("照合基準の取得後に公式ページを新規取得し、そのloadでだけ一度送信する", async () => {
  const pending = deferred();
  const f = fixture({ read: () => pending.promise });
  const first = f.controller.prepare();
  await f.controller.load();
  f.controller.complete();
  assert.equal(f.sent.length, 0);
  assert.equal(f.completed.length, 0);
  pending.resolve(dat("old"));
  assert.equal(await first, `${request.formUrl}?_ore_post=123`);
  assert.equal(f.sent.length, 0);
  await f.controller.load();
  assert.equal(f.sent.length, 1);
});

test("初期読込中に閉じたフレームから、遅れてPOSTしない", async () => {
  const pending = deferred();
  const f = fixture({ read: () => pending.promise });
  const operation = f.controller.prepare();
  f.controller.close();
  pending.resolve(dat("old"));
  assert.equal(await operation, null);
  await f.controller.load();
  assert.equal(f.signals[0].aborted, true);
  assert.equal(f.sent.length, 0);
});

test("照合通信中に閉じた場合、完了した古い投稿結果を画面へ返さない", async () => {
  let reads = 0;
  const pending = deferred();
  const f = fixture({ read: () => (++reads === 1 ? Promise.resolve(dat("old")) : pending.promise) });
  await f.controller.prepare();
  await f.controller.load();
  const verification = f.controller.load();
  await Promise.resolve();
  f.controller.close();
  pending.resolve(dat("old") + dat("new body"));
  await verification;
  assert.equal(f.completed.length, 0);
});

test("追加された本文だけを確認し、重複イベントや手動完了でも二度通知しない", async () => {
  let reads = 0;
  const f = fixture({ read: async () => (++reads === 1 ? dat("old") : dat("old") + dat("new body")) });
  await f.controller.prepare();
  await f.controller.load();
  await Promise.all([f.controller.load(), f.controller.load()]);
  f.controller.complete();
  assert.equal(f.sent.length, 1);
  assert.equal(f.completed.length, 1);
  assert.equal(f.completed[0].baselineResponseCount, 1);
  assert.equal(f.completed[0].startedAt, 123);
});

test("新規スレッドは同じタイトルの既存キーではなく追加キーで確認する", async () => {
  let reads = 0;
  const f = fixture({
    input: { ...request, fields: { subject: "new title", MESSAGE: "new body" } },
    threads: async () =>
      ++reads === 1
        ? [{ key: "old", title: "new title" }]
        : [
            { key: "old", title: "new title" },
            { key: "new", title: "new title" },
          ],
  });
  await f.controller.prepare();
  await f.controller.load();
  await f.controller.load();
  assert.equal(f.completed.length, 1);
});

test("再確認の待機タイマーを閉じると解除し、その後は取得も完了通知もしない", async () => {
  const f = fixture();
  await f.controller.prepare();
  await f.controller.load();
  const verification = f.controller.load();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(f.timers.size, 1);
  f.controller.close();
  await verification;
  assert.equal(f.timers.size, 0);
  assert.equal(f.completed.length, 0);
  assert.equal(f.unconfirmed.length, 0);
});

test("公式画面に応答があっても追加レスを確認できなければ、再送せず未確認を通知する", async () => {
  const f = fixture();
  await f.controller.prepare();
  await f.controller.load();
  const verification = f.controller.load();
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.timers.size, 1);
    const [[id, run]] = f.timers;
    f.timers.delete(id);
    run();
  }
  await verification;
  assert.equal(f.sent.length, 1);
  assert.equal(f.completed.length, 0);
  assert.equal(f.unconfirmed.length, 1);
});
