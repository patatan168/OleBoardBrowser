import assert from "node:assert/strict";
import test from "node:test";
import { ThreadPreviewRequests } from "./ThreadPreviewRequests.ts";

test("再取得中のURLを含む行だけへ通知し、購読解除後も再生成された行へ状態を渡す", () => {
  const requests = new ThreadPreviewRequests();
  const target = { url: "image" };
  const row = requests.observe([target, target, { url: "another" }]);
  const duplicate = requests.observe([target]);
  const before = row.snapshot();
  let notifications = 0;
  const unsubscribe = row.subscribe(() => {
    notifications++;
  });
  let otherRow = 0;
  duplicate.subscribe(() => {
    otherRow++;
  });
  for (let i = 0; i < 1000; i++) {
    requests.observe([{ url: String(i) }]).subscribe(() => assert.fail("無関係な行への通知"));
  }
  assert.equal(requests.beginRefresh(target.url), true);
  const busy = row.snapshot();
  assert.equal(requests.beginRefresh(target.url), false);
  requests.requestPreview(target.url);
  assert.equal(notifications, 1);
  assert.equal(row.snapshot(), busy);
  assert.equal(before.size, 0);
  unsubscribe();
  requests.finishRefresh(target.url, true);
  assert.equal(notifications, 1);
  assert.equal(otherRow, 2);
  assert.equal(busy.get(target.url).refreshing, true);
  const restored = requests.observe([target]).snapshot();
  assert.deepEqual(restored.get(target.url), { version: 1, refreshing: false });
  const current = duplicate.snapshot();
  requests.requestPreview("another");
  assert.equal(duplicate.snapshot(), current);
  assert.equal(row.snapshot().size, 2);
});

test("取得操作前は空のスナップショットを共有し、同じURLが複数あっても1回だけ通知する", () => {
  const requests = new ThreadPreviewRequests();
  const a = requests.observe([{ url: "a" }, { url: "a" }]);
  const b = requests.observe([{ url: "b" }]);
  const empty = a.snapshot();
  assert.equal(b.snapshot(), empty);
  let count = 0;
  const stop = a.subscribe(() => count++);
  requests.requestPreview("a");
  assert.equal(count, 1);
  assert.equal(b.snapshot(), empty);
  assert.equal(a.snapshot().size, 1);
  stop();
  requests.beginRefresh("a");
  assert.equal(count, 1);
});

test("共有URLの通知中に購読し直しても重複通知せず、残った行だけに次の更新を届ける", () => {
  const requests = new ThreadPreviewRequests();
  const row = requests.observe([{ url: "a" }, { url: "a" }]);
  const calls = [];
  let stop;
  const first = () => {
    calls.push("first");
    if (calls.length === 1) {
      stop();
      stop = row.subscribe(first);
    }
  };
  stop = row.subscribe(first);
  const stopOther = row.subscribe(() => calls.push("other"));
  const stopThird = row.subscribe(() => calls.push("third"));
  requests.beginRefresh("a");
  assert.deepEqual(calls, ["first", "other", "third"]);
  stopOther();
  stopThird();
  requests.finishRefresh("a", true);
  stop();
  requests.beginRefresh("a");
  assert.deepEqual(calls, ["first", "other", "third", "first"]);
});

test("通知中に全行が購読を解除したら、未通知の行を呼び出さない", () => {
  const requests = new ThreadPreviewRequests();
  const row = requests.observe([{ url: "a" }]);
  const stopFirst = row.subscribe(() => {
    stopFirst();
    stopLast();
  });
  const stopLast = row.subscribe(() => assert.fail("解除した行への通知"));
  requests.requestPreview("a");
  requests.beginRefresh("a");
});
