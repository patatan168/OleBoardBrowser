/** 実際の関数を実行して状態遷移を検証する。 */
import assert from "node:assert/strict";

import test from "node:test";

import {
  clearThreadPresentationLazyCaches,
  getPopupBodyTokens,
  getThreadPresentationLazyCache,
  hasSameKnownStrings,
  rememberThreadLazyCacheEntry,
  syncBodyTokenContext,
  THREAD_LAZY_CACHE_ENTRY_LIMIT,
} from "../src/components/thread/threadPresentationLazyCache.ts";

import {
  registerRuntimeMemoryCleanup,
  releaseRegisteredRuntimeMemory,
} from "../src/functions/common/runtimeMemoryCleanup.ts";

test("登録済みキャッシュをすべて解放し、一つの失敗後も残りを継続する", () => {
  const calls = [];
  const unregisterFirst = registerRuntimeMemoryCleanup("runtime-test-first", () => calls.push("first"));
  const unregisterFailure = registerRuntimeMemoryCleanup("runtime-test-failure", () => {
    throw new Error("cleanup failed");
  });
  const unregisterLast = registerRuntimeMemoryCleanup("runtime-test-last", () => calls.push("last"));

  releaseRegisteredRuntimeMemory();

  assert.deepEqual(calls, ["first", "last"]);
  unregisterFirst();
  unregisterFailure();
  unregisterLast();
});

test("同じキーの再登録では新しい解放処理だけを実行する", () => {
  const calls = [];
  const unregisterOld = registerRuntimeMemoryCleanup("runtime-test-reload", () => calls.push("old"));
  const unregisterCurrent = registerRuntimeMemoryCleanup("runtime-test-reload", () => calls.push("current"));

  unregisterOld();
  releaseRegisteredRuntimeMemory();

  assert.deepEqual(calls, ["current"]);
  unregisterCurrent();
});

test("本文派生キャッシュは直近レスだけをLRU順で保持する", () => {
  const entries = new Map();
  for (let index = 0; index <= THREAD_LAZY_CACHE_ENTRY_LIMIT; index += 1) {
    rememberThreadLazyCacheEntry(entries, `response-${index}`, index);
  }
  assert.equal(entries.size, THREAD_LAZY_CACHE_ENTRY_LIMIT);
  assert.equal(entries.has("response-0"), false);

  rememberThreadLazyCacheEntry(entries, "response-1", 1);
  rememberThreadLazyCacheEntry(entries, "new-response", 999);
  assert.equal(entries.has("response-1"), true);
  assert.equal(entries.has("response-2"), false);
});

test("再マウント後も同じスレッドと同内容の板URL集合を再利用する", () => {
  const first = getThreadPresentationLazyCache("thread-lazy-cache-test");
  first.mediaLinks.set("hash", { body: "body", links: [] });
  first.responseRenderModels.set("hash", { marker: "render-model" });
  assert.equal(getThreadPresentationLazyCache("thread-lazy-cache-test"), first);
  assert.deepEqual(first.responseRenderModels.get("hash"), { marker: "render-model" });
  assert.equal(hasSameKnownStrings(new Set(["a", "b"]), new Set(["b", "a"])), true);
  assert.equal(hasSameKnownStrings(new Set(["a"]), new Set(["b"])), false);
});

test("本文派生キャッシュは実行時メモリ解放後に新しく生成される", () => {
  const previous = getThreadPresentationLazyCache("thread-lazy-release-test");

  clearThreadPresentationLazyCaches();

  assert.notEqual(getThreadPresentationLazyCache("thread-lazy-release-test"), previous);
});

test("同一の解析条件はレスごとの全件走査を省き、別の集合では内容の変更を検知する", () => {
  let visits = 0;
  class ObservedSet extends Set {
    *[Symbol.iterator]() {
      for (const value of super[Symbol.iterator]()) {
        visits++;
        yield value;
      }
    }
  }
  const values = Array.from({ length: 4000 }, (_, index) => String(index));
  const known = new ObservedSet(values);
  for (let response = 0; response < 96; response++) assert.equal(hasSameKnownStrings(known, known), true);
  assert.equal(visits, 0, "保持レスの更新ごとに板・ワッチョイ全体を走査しない");
  assert.equal(hasSameKnownStrings(new Set(values), known), true, "別インスタンスでも同内容なら再利用する");
  assert.equal(visits, values.length);
  const changed = new Set(values);
  changed.delete("0");
  changed.add("new");
  assert.equal(hasSameKnownStrings(known, changed), false, "要素数が同じ更新も検出する");
  assert.equal(hasSameKnownStrings(null, known), false);
  assert.equal(hasSameKnownStrings(known, new Set()), false);
});

test("本文の判定条件が同値なら再利用し、URLまたはﾜｯﾁｮｲが変われば描画モデルも解放する", () => {
  const { bodyTokens, responseRenderModels } = getThreadPresentationLazyCache("context-test");
  const sync = (url, id) => syncBodyTokenContext(bodyTokens, responseRenderModels, new Set([url]), new Set([id]));
  sync("a", "x");
  for (const [url, id] of [
    ["b", "x"],
    ["b", "y"],
  ]) {
    bodyTokens.entries.set("row", {});
    responseRenderModels.set("row", {});
    sync(...[...bodyTokens.knownBoardUrls, ...bodyTokens.knownWacchois]);
    assert.equal(bodyTokens.entries.size, 1);
    assert.equal(responseRenderModels.size, 1);
    sync(url, id);
    assert.equal(bodyTokens.entries.size, 0);
    assert.equal(responseRenderModels.size, 0);
  }
});

test("ポップアップ用本文は単一配列を共有し、複数区間の改行は一度だけ復元する", () => {
  const a = [{ type: "text", text: "前" }],
    b = [{ type: "text", text: "後" }];
  assert.equal(getPopupBodyTokens({ chunks: [a] }), a);
  const entry = { chunks: [a, b] };
  const tokens = getPopupBodyTokens(entry);
  assert.deepEqual(tokens, [...a, { type: "text", text: "\n" }, ...b]);
  assert.equal(getPopupBodyTokens(entry), tokens);
});
