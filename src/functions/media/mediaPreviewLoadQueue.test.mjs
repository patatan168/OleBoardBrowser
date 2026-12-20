import assert from "node:assert/strict";
import test from "node:test";
import { MediaPreviewLoadQueue } from "./mediaPreviewLoadQueue.ts";

test("同時読み込み数を上限内に保ち、完了順に待機処理を開始する", () => {
  const queue = new MediaPreviewLoadQueue(2);
  const started = [];
  const first = queue.request(() => started.push("first"));
  const second = queue.request(() => started.push("second"));
  queue.request(() => started.push("third"));

  assert.deepEqual(started, ["first", "second"]);
  first.finish();
  assert.deepEqual(started, ["first", "second", "third"]);
  second.finish();
});

test("待機中の処理を取り消すと後続だけを開始する", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const started = [];
  const first = queue.request(() => started.push("first"));
  const canceled = queue.request(() => started.push("canceled"));
  queue.request(() => started.push("last"));

  canceled.cancel();
  first.finish();
  assert.deepEqual(started, ["first", "last"]);
});

test("遅い画像が枠を占有していても、画面外へ出た1万件の待機処理を保持しない", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const started = [];
  const active = queue.request(() => started.push("slow"));
  for (let index = 0; index < 10_000; index += 1) {
    queue.request(() => assert.fail("画面外の画像を取得した")).cancel();
  }
  assert.equal([...queue.waiting].length, 0, "遅い画像の完了前に旧セルの参照を解放する");
  queue.request(() => started.push("visible"));
  active.finish();
  assert.deepEqual(started, ["slow", "visible"]);
});

test("完了通知が重複しても枠を二重解放しない", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const started = [];
  const first = queue.request(() => started.push("first"));
  const second = queue.request(() => started.push("second"));
  queue.request(() => started.push("third"));

  first.finish();
  first.finish();
  assert.deepEqual(started, ["first", "second"]);
  second.finish();
  assert.deepEqual(started, ["first", "second", "third"]);
});

test("不正な同時実行数を拒否する", () => {
  assert.throws(() => new MediaPreviewLoadQueue(0), RangeError);
  assert.throws(() => new MediaPreviewLoadQueue(1.5), RangeError);
});

test("枠を増やさず、画面内へ移動した画像を先読みより先に開始する", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const started = [];
  const active = queue.request(() => started.push("active"));
  const first = queue.request(() => started.push("first"));
  const promoted = queue.request(() => started.push("promoted"));
  const demoted = queue.request(() => started.push("demoted"), true);
  const visible = queue.request(() => started.push("visible"), true);
  const canceled = queue.request(() => assert.fail("取消済み画像を開始した"), true);

  demoted.setPriority(false);
  promoted.setPriority(true);
  canceled.cancel();
  canceled.setPriority(false);
  assert.deepEqual(started, ["active"]);
  active.finish();
  assert.deepEqual(started, ["active", "visible"]);
  visible.finish();
  assert.deepEqual(started, ["active", "visible", "promoted"]);
  promoted.finish();
  first.finish();
  assert.deepEqual(started, ["active", "visible", "promoted", "first", "demoted"]);
});

test("開始時に失敗した画像の枠を後続に渡し、遅れた取消で二重解放しない", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const active = queue.request(() => {});
  const failed = queue.request(() => {
    throw new Error("start");
  });
  const started = [];
  const next = queue.request(() => started.push("next"));
  queue.request(() => started.push("last"));
  assert.throws(() => active.finish(), /start/);
  assert.deepEqual(started, ["next"]);
  failed.cancel();
  assert.deepEqual(started, ["next"]);
  next.finish();
  assert.deepEqual(started, ["next", "last"]);
});

test("待機画像が開始と同時に完了しても再帰せずに最後まで進む", () => {
  const queue = new MediaPreviewLoadQueue(1);
  const active = queue.request(() => {});
  let count = 0;
  for (let index = 0; index < 5000; index++) {
    const ticket = queue.request(() => {
      count++;
      ticket.finish();
    });
  }
  active.finish();
  assert.equal(count, 5000);
});
