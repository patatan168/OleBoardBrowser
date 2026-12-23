import assert from "node:assert/strict";
import test from "node:test";
import { findNewOwnReplies } from "./ownReplyDetection.ts";

function createPost(index, body, anchorTargets = null) {
  return {
    index,
    name: "名無しさん",
    mail: "",
    body,
    date: "2026/08/24 12:00:00",
    id: `id-${index}`,
    secondaryId: "",
    hash: `hash-${index}`,
    wacchoi: "",
    donguri: "",
    anchorTargets,
  };
}

test("更新後に追加された自分宛ての返信だけを抽出する", () => {
  const ownPost = createPost(10, "自分のレス");
  const previous = [ownPost, createPost(11, ">>10 既存の返信", [10])];
  const current = [...previous, createPost(12, ">>9 他人への返信", [9]), createPost(13, ">>10 新しい返信", [10])];

  assert.deepEqual(findNewOwnReplies(previous, current, new Set([ownPost.hash])), [
    { index: 13, body: ">>10 新しい返信", ownResponseIndexes: [10] },
  ]);
});

test("初回取得では過去の返信を通知対象にしない", () => {
  const ownPost = createPost(1, "自分のレス");
  const reply = createPost(2, ">>1 過去の返信", [1]);
  assert.deepEqual(findNewOwnReplies([], [ownPost, reply], new Set([ownPost.hash])), []);
});

test("旧キャッシュのアンカー解析結果がなくても本文から自分宛てを判定する", () => {
  const ownPost = createPost(20, "自分のレス");
  const reply = { ...createPost(21, ">>20,30 新着"), anchorTargets: undefined };
  assert.deepEqual(findNewOwnReplies([ownPost], [ownPost, reply], new Set([ownPost.hash])), [
    { index: 21, body: ">>20,30 新着", ownResponseIndexes: [20] },
  ]);
});

test("自分自身へのアンカーだけの新着レスは返信として扱わない", () => {
  const previous = [createPost(1, "既存")];
  const ownPost = createPost(2, ">>2 自己参照", [2]);
  assert.deepEqual(findNewOwnReplies(previous, [...previous, ownPost], new Set([ownPost.hash])), []);
});

test("大量安価に単独指定が混ざっていても返信通知を出さず、解除時は有効にする", () => {
  const own = createPost(5, "自分のレス");
  const reply = createPost(6, ">>1-4000 >>5", [5]);
  const hashes = new Set([own.hash]);
  assert.deepEqual(findNewOwnReplies([own], [own, reply], hashes, 10), []);
  assert.equal(findNewOwnReplies([own], [own, reply], hashes, 0).length, 1);
});
