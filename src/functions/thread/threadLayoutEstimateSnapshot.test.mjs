import assert from "node:assert/strict";
import test from "node:test";
import { appendThreadResponseHashText } from "../common/getThreadResponseHash.ts";
import { getOrCreateResponseLayoutCacheKey } from "./responseLayoutCacheKey.ts";
import {
  clearThreadLayoutEstimateSnapshots,
  createThreadLayoutEstimateSnapshotIdentity,
  getThreadLayoutEstimateSnapshot,
  normalizeStoredThreadLayoutEstimateSnapshot,
  rememberThreadLayoutEstimateSnapshot,
} from "./threadLayoutEstimateSnapshot.ts";

test("追加走査の委譲後も全件計算・末尾追加・既読線移動で従来IDを維持する", () => {
  clearThreadLayoutEstimateSnapshots();
  const url = "https://example.com/delegated";
  const keys = Array.from({ length: 4000 }, (_, index) => `context:${index}:normal`);
  const starts = [];
  const append = (values, start, state) => {
    starts.push(start);
    appendThreadResponseHashText(
      state,
      values
        .slice(start)
        .map((key) => key.replace(/:marker-(before|after)$/u, ":normal"))
        .join("\n"),
    );
    return state;
  };
  assert.equal(
    createThreadLayoutEstimateSnapshotIdentity(keys, url, append),
    createThreadLayoutEstimateSnapshotIdentity(keys),
  );
  const moved = keys.map((key, index) => (index === 2000 ? key.replace(":normal", ":marker-after") : key));
  assert.equal(
    createThreadLayoutEstimateSnapshotIdentity(moved, url, append),
    createThreadLayoutEstimateSnapshotIdentity(keys),
  );
  const extended = [...moved, "new:marker-before"];
  assert.equal(
    createThreadLayoutEstimateSnapshotIdentity(extended, url, append),
    createThreadLayoutEstimateSnapshotIdentity(extended),
  );
  assert.deepEqual(starts, [0, 4000]);
});

test("委譲先が状態を変更してから未対応・例外を返しても元の状態で再計算する", () => {
  const keys = ["context:a:normal", "context:b:marker-before"];
  const expected = createThreadLayoutEstimateSnapshotIdentity(keys);
  for (const throws of [false, true]) {
    assert.equal(
      createThreadLayoutEstimateSnapshotIdentity(keys, undefined, (_values, _start, state) => {
        state.first = 0;
        if (throws) throw new Error("unavailable");
        return null;
      }),
      expected,
    );
  }
});

test("既読線だけが移動したレイアウトキー列は同じスナップショットIDになる", () => {
  const before = createThreadLayoutEstimateSnapshotIdentity(["context:a:marker-before", "context:b:normal"]);
  const after = createThreadLayoutEstimateSnapshotIdentity(["context:a:normal", "context:b:marker-after"]);
  assert.equal(before, after);
});

test("画面が作るキーで既読線を移動しても初期高を再利用し、長文展開では再計算する", () => {
  const url = "https://example.com/thread/read-marker";
  const key = (index, marker, expanded = false) =>
    getOrCreateResponseLayoutCacheKey({
      contextKey: "width-400",
      item: { index, hash: `hash-${index}` },
      expanded,
      marker,
      ngHidden: false,
      referenceCount: 0,
    });
  const identity = (...keys) => createThreadLayoutEstimateSnapshotIdentity(keys, url);
  const saved = { identity: identity(key(1, "marker-after"), key(2, "normal")), heights: [56, 82] };
  rememberThreadLayoutEstimateSnapshot(url, saved);
  assert.equal(getThreadLayoutEstimateSnapshot(url, identity(key(1, "normal"), key(2, "marker-before")), 2), saved);
  assert.equal(
    getThreadLayoutEstimateSnapshot(url, identity(key(1, "normal"), key(2, "marker-before", true)), 2),
    null,
  );
});

test("中間連結文字列を作らず従来の照合IDを維持する", () => {
  assert.equal(
    createThreadLayoutEstimateSnapshotIdentity([
      "context:a:marker-before",
      "context:b:normal",
      "context:c:marker-after",
    ]),
    "v2-48a571533060a755",
  );
});

test("同一スレッドの末尾追加は既存列を再計算せず同じ照合IDになる", () => {
  clearThreadLayoutEstimateSnapshots();
  const before = ["context:a:normal", "context:b:normal"];
  const after = [...before, "context:c:normal"];

  createThreadLayoutEstimateSnapshotIdentity(before, "https://example.com/thread/append");
  assert.equal(
    createThreadLayoutEstimateSnapshotIdentity(after, "https://example.com/thread/append"),
    createThreadLayoutEstimateSnapshotIdentity(after),
  );
});

test("保存された高さは形式・件数・有限値を検証してから復元する", () => {
  assert.deepEqual(
    normalizeStoredThreadLayoutEstimateSnapshot({ formatVersion: 1, heights: [120, 240.5], identity: "id" }),
    { heights: [120, 240.5], identity: "id" },
  );
  assert.equal(
    normalizeStoredThreadLayoutEstimateSnapshot({ formatVersion: 1, heights: [120, Number.NaN], identity: "id" }),
    null,
  );
  assert.equal(normalizeStoredThreadLayoutEstimateSnapshot({ formatVersion: 0, heights: [120], identity: "id" }), null);
});

test("URL・照合ID・件数がすべて一致する場合だけ高さを再利用する", () => {
  clearThreadLayoutEstimateSnapshots();
  const snapshot = { heights: [100, 200], identity: "layout-a" };
  rememberThreadLayoutEstimateSnapshot("https://example.com/thread/1", snapshot);
  assert.equal(getThreadLayoutEstimateSnapshot("https://example.com/thread/1", "layout-a", 2), snapshot);
  assert.equal(getThreadLayoutEstimateSnapshot("https://example.com/thread/1", "layout-b", 2), null);
  assert.equal(getThreadLayoutEstimateSnapshot("https://example.com/thread/1", "layout-a", 3), null);
  assert.equal(getThreadLayoutEstimateSnapshot("https://example.com/thread/2", "layout-a", 2), null);
});

test("保存候補のURLと行数が一致した場合だけ照合IDを計算する", () => {
  clearThreadLayoutEstimateSnapshots();
  const url = "https://example.com/lazy-layout-check";
  const snapshot = { heights: [100, 200], identity: "layout-a" };
  let builds = 0;
  const buildIdentity = () => {
    builds += 1;
    return "layout-a";
  };

  assert.equal(getThreadLayoutEstimateSnapshot(url, buildIdentity, 2), null);
  rememberThreadLayoutEstimateSnapshot(url, snapshot);
  assert.equal(getThreadLayoutEstimateSnapshot(url, buildIdentity, 3), null);
  assert.equal(builds, 0);
  assert.equal(getThreadLayoutEstimateSnapshot(url, buildIdentity, 2), snapshot);
  assert.equal(builds, 1);
});
