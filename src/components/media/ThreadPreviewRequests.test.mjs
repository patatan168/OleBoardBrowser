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
