/** DATと初期高さの永続キャッシュを、端末ストレージ境界で検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { isPuniBoardUrl } from "../board/puniThreadDefaultName.ts";
import * as boardEncoding from "../common/boardEncoding.ts";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { createThreadCacheReadTracker } from "./threadCacheReadTracker.ts";
import * as threadHistoryIndex from "./threadHistoryIndex.ts";
import * as layoutSnapshots from "./threadLayoutEstimateSnapshot.ts";
import * as memoryBudget from "./threadMemoryCacheBudget.ts";
import { normalizeStoredPostRows } from "./threadParsedCache.ts";

/** 端末ストレージとキャッシュの外部依存を差し替える。 */
function fixture(cache, memoryByUrl = new Map(), storage = {}, files) {
  const dependencies = {
    "@react-native-async-storage/async-storage": { getItem: async () => JSON.stringify(cache), ...storage },
    "@/functions/board/puniThreadDefaultName": { isPuniBoardUrl },
    "@/functions/common/parseStoredSettingsJson": { parseStoredSettingsJson },
    "@/functions/common/serialTaskQueue": { createSerialTaskQueue },
    "@/functions/common/responseTextMetrics": {},
    "@/functions/thread/threadCacheReadTracker": { createThreadCacheReadTracker },
    "@/functions/thread/responseLayoutCacheKey": { clearResponseLayoutCacheKeys() {} },
    "@/functions/thread/threadHistoryIndex": threadHistoryIndex,
    "@/functions/thread/threadDatMemoryCache": {
      clearThreadDatMemory: () => memoryByUrl.clear(),
      getThreadDatMemoryValue: (url) => memoryByUrl.get(url) ?? null,
      rememberThreadDatMemoryValue: (url, value) => memoryByUrl.set(url, value),
      forgetThreadDatMemory: (url) => memoryByUrl.delete(url),
    },
    "@/functions/thread/threadFileCache": {
      readThreadFileCacheText: async () => "名前<><>日付<>本文<>タイトル\n",
      clearThreadFileCache: async () => {},
      removeThreadFileCache: async () => {},
      ...files,
    },
    "@/functions/thread/threadFileCachePolicy": { shouldUseThreadFileCache: () => files !== undefined },
    "@/functions/thread/threadLayoutEstimateSnapshot": layoutSnapshots,
    "@/functions/thread/threadMemoryCacheBudget": memoryBudget,
    "@/functions/thread/threadParsedCache": {
      normalizeStoredPosts: () => undefined,
      normalizeStoredPostRows,
      encodeStoredPostRows: () => [],
    },
    "@/functions/thread/threadPresentationContentModels": { clearThreadPresentationContentModels() {} },
    "@/functions/thread/threadReadPosition": {
      clearThreadReadPositions: async () => {},
      deleteThreadReadPositions: async () => {},
    },
  };
  const layoutStorage = loadTypeScriptModule(
    new URL("./threadLayoutEstimateStorage.ts", import.meta.url),
    dependencies,
  );
  return {
    ...loadTypeScriptModule(new URL("./threadCache.ts", import.meta.url), {
      "../common/boardEncoding.ts": boardEncoding,
      ...dependencies,
      "@/functions/thread/threadLayoutEstimateStorage": layoutStorage,
    }),
    saveThreadLayoutEstimateSnapshot: layoutStorage.saveThreadLayoutEstimateSnapshot,
  };
}

for (const useFiles of [false, true]) {
  test(`${useFiles ? "ファイル" : "インライン"}保存では未解析DATの保存時に旧解析キャッシュを外す`, async () => {
    const url = "thread-a";
    const datKey = `thread-dat-cache-v1:${url}`;
    const parsedKey = `thread-parsed-cache-v1:${url}`;
    const stored = new Map();
    const kept = [];
    const api = fixture(
      null,
      new Map(),
      {
        getItem: async (key) => stored.get(key) ?? null,
        setItem: async (key, value) => stored.set(key, value),
        async multiSet(values) {
          for (const [key, value] of values) stored.set(key, value);
        },
        removeItem: async (key) => stored.delete(key),
      },
      useFiles
        ? {
            async writeThreadFileCache(_url, text, parsed) {
              return { datFileName: `${text}.dat`, parsedFileName: parsed === undefined ? undefined : `${text}.json` };
            },
            async removeThreadFileCache(_url, names) {
              kept.push([...names]);
            },
          }
        : undefined,
    );
    const input = { url, title: "スレッド", boardUrl: "board", responseCount: 1 };
    await api.saveThreadCache(input, { datText: "first", byteLength: 5, updatedAt: 1, posts: [] });
    assert.equal(JSON.parse(stored.get(parsedKey)).formatVersion, 4);
    assert.equal(api.getCachedThreadParsedDat(url)?.length, 0);
    await api.saveThreadCache(input, { datText: "next", byteLength: 4, updatedAt: 2 });
    const dat = JSON.parse(stored.get(datKey));
    assert.equal(dat.byteLength, 4);
    if (useFiles) {
      assert.equal(dat.fileName, "next.dat");
      assert.deepEqual(kept, [["first.dat", "first.json"], ["next.dat"]]);
    } else {
      assert.equal(dat.datText, "next");
    }
    assert.equal(stored.has(parsedKey), false);
    assert.equal(api.getCachedThreadParsedDat(url), null);
    assert.equal((await api.loadThreadHistory())[0].hasCache, true);
  });
}

test("破損した履歴索引は読込・記録・削除で保護し、修復後の読み込みは続けられる", async () => {
  const historyKey = "thread-history-v1";
  const input = { url: "thread-a", title: "スレッド", boardUrl: "board", responseCount: 1 };
  let stored = "{broken";
  const api = fixture(null, new Map(), {
    getItem: async (key) => (key === historyKey ? stored : null),
    setItem: async () => assert.fail("破損した索引を上書きした"),
    multiRemove: async () => assert.fail("破損した索引を元にキャッシュを削除した"),
  });
  for (const raw of ["{broken", "{}", "null", ""]) {
    stored = raw;
    await assert.rejects(api.loadThreadHistory(), /閲覧履歴の保存データ/u);
    await assert.rejects(api.recordThreadHistory(input), /閲覧履歴の保存データ/u);
    await assert.rejects(
      api.saveThreadCache(input, { datText: "本文", byteLength: 6, updatedAt: 1 }),
      /閲覧履歴の保存データ/u,
    );
    await assert.rejects(api.deleteSelectedThreadHistory([input.url]), /閲覧履歴の保存データ/u);
    assert.equal(stored, raw);
  }
  stored = JSON.stringify([{ ...input, lastOpenedAt: 1 }]);
  assert.equal((await api.loadThreadHistory())[0].url, input.url);
});

test("選択中に追加された履歴を残し、選択した全URLのDATと索引を一度ずつ更新する", async () => {
  const historyKey = "thread-history-v1";
  const entries = ["new", "selected-a", "selected-b"].map((url, index) => ({
    url,
    title: url,
    boardUrl: "board",
    lastOpenedAt: 10 - index,
  }));
  const calls = [];
  const stored = new Map([[historyKey, JSON.stringify(entries)]]);
  const api = fixture(null, new Map(), {
    getItem: async (key) => stored.get(key) ?? null,
    getAllKeys: async () => assert.fail("未選択の新着履歴を含めた全消去"),
    multiRemove: async (keys) => calls.push([...keys]),
    setItem: async (key, value) => {
      calls.push(key);
      stored.set(key, value);
    },
  });
  await api.deleteSelectedThreadHistory(["selected-a", "selected-b", "selected-a"]);
  assert.equal(calls.length, 2);
  assert.deepEqual(
    calls[0].filter((key) => key.startsWith("thread-dat-cache-")),
    ["thread-dat-cache-v1:selected-a", "thread-dat-cache-v1:selected-b"],
  );
  assert.equal(calls[1], historyKey);
  assert.deepEqual(
    [...(await api.loadThreadHistory())].map((entry) => entry.url),
    ["new"],
  );
});

test("メモリを解放しても予約済みの初期高さを端末へ保存する", async () => {
  const stored = new Map();
  const api = fixture(null, new Map(), {
    setItem: async (key, value) => stored.set(key, JSON.parse(value)),
  });
  const snapshot = { heights: [42, 80], identity: "fixture" };
  const save = api.saveThreadLayoutEstimateSnapshot("thread-a", snapshot);
  api.releaseThreadRuntimeMemory();
  await save;
  assert.deepEqual(stored.get("thread-layout-estimate-v1:thread-a"), { formatVersion: 1, ...snapshot });
});

test("復元上限を超える行高はメモリで再利用し、古い端末保存だけを削除する", async () => {
  const stored = new Map();
  const api = fixture(null, new Map(), {
    setItem: async (key, value) => stored.set(key, value),
    removeItem: async (key) => stored.delete(key),
  });
  const url = "large-layout";
  const atLimit = { heights: Array(12_000).fill(48), identity: "small" };
  const oversized = { heights: [...atLimit.heights, 60], identity: "large" };
  await api.saveThreadLayoutEstimateSnapshot(url, atLimit);
  assert.equal(stored.size, 1);
  await api.saveThreadLayoutEstimateSnapshot(url, oversized);
  assert.equal(stored.size, 0);
  assert.equal(layoutSnapshots.getThreadLayoutEstimateSnapshot(url, "large", 12_001), oversized);
  await api.saveThreadLayoutEstimateSnapshot(url, atLimit);
  assert.equal(stored.size, 1);
});

test("個別削除より前のDAT読込は、後から完了してもメモリへ復元しない", async () => {
  const key = "thread-dat-cache-v1:thread-a";
  const stored = new Map([[key, JSON.stringify({ formatVersion: 3, datText: "old", byteLength: 3 })]]);
  const readStarted = Promise.withResolvers();
  const finishRead = Promise.withResolvers();
  const api = fixture(null, new Map(), {
    async getItem(key) {
      const value = stored.get(key) ?? null;
      if (value) {
        readStarted.resolve();
        await finishRead.promise;
      }
      return value;
    },
    async multiRemove(keys) {
      for (const key of keys) stored.delete(key);
    },
    async removeItem(key) {
      stored.delete(key);
    },
  });
  const oldRead = api.loadThreadCache("thread-a");
  await readStarted.promise;
  await api.deleteThreadHistory("thread-a");
  finishRead.resolve();
  assert.equal(await oldRead, null);
  assert.equal(await api.loadThreadCache("thread-a"), null);
});

test("全削除中の解析キャッシュ読込は削除後の保存領域を読む", async () => {
  const key = "thread-parsed-cache-v1:thread-a";
  const removing = Promise.withResolvers();
  const finishRemoval = Promise.withResolvers();
  let removed = false;
  const api = fixture(null, new Map(), {
    getAllKeys: async () => [key],
    async multiRemove() {
      removing.resolve();
      await finishRemoval.promise;
      removed = true;
    },
    async multiGet() {
      assert.equal(removed, true);
      return [[key, null]];
    },
  });
  const deletion = api.clearThreadHistory();
  await removing.promise;
  const read = api.loadThreadParsedCache("thread-a");
  finishRemoval.resolve();
  await deletion;
  assert.equal(await read, null);
});

test("全削除より前に開始した解析キャッシュ読込は初期高さを復元しない", async () => {
  const url = "thread-old-layout";
  const historyKey = `thread-layout-estimate-v1:${url}`;
  const readStarted = Promise.withResolvers();
  const finishRead = Promise.withResolvers();
  const api = fixture(null, new Map(), {
    getAllKeys: async () => [historyKey],
    multiRemove: async () => {},
    async multiGet([parsedKey, layoutKey]) {
      readStarted.resolve();
      await finishRead.promise;
      return [
        [parsedKey, null],
        [layoutKey, JSON.stringify({ formatVersion: 1, heights: [42], identity: "old-layout" })],
      ];
    },
  });
  const oldRead = api.loadThreadParsedCache(url);
  await readStarted.promise;
  await api.clearThreadHistory();
  finishRead.resolve();
  assert.equal(await oldRead, null);
  assert.equal(layoutSnapshots.getThreadLayoutEstimateSnapshot(url, "old-layout", 1), null);
});

test("進行中の同一DAT読込を共有し、メモリ解放後は結果を再保持しない", async () => {
  const readStarted = Promise.withResolvers();
  const finishRead = Promise.withResolvers();
  const memory = new Map();
  let reads = 0;
  const api = fixture(null, memory, {
    async getItem() {
      reads++;
      readStarted.resolve();
      await finishRead.promise;
      return JSON.stringify({ formatVersion: 3, datText: "old", byteLength: 3 });
    },
  });
  const first = api.loadThreadCache("thread-a");
  await readStarted.promise;
  api.releaseThreadRuntimeMemory();
  const second = api.loadThreadCache("thread-a");
  finishRead.resolve();
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(firstResult.datText, "old");
  assert.equal(firstResult, secondResult);
  assert.equal(reads, 1);
  assert.equal(memory.size, 0);
  await api.loadThreadCache("thread-a");
  assert.equal(reads, 2);
  assert.equal(memory.size, 1);
});

test("履歴の全削除中に要求された初期高さは削除完了後に保存する", async () => {
  const events = [];
  const removing = Promise.withResolvers();
  const finishRemoval = Promise.withResolvers();
  const key = "thread-layout-estimate-v1:thread-a";
  const api = fixture(null, new Map(), {
    getAllKeys: async () => [key],
    async multiRemove(keys) {
      assert.deepEqual([...keys], [key]);
      removing.resolve();
      await finishRemoval.promise;
      events.push("removed");
    },
    async setItem(key, value) {
      events.push([key, JSON.parse(value).identity]);
    },
  });
  const deletion = api.clearThreadHistory();
  await removing.promise;
  const save = api.saveThreadLayoutEstimateSnapshot("thread-a", { heights: [60], identity: "new" });
  finishRemoval.resolve();
  await Promise.all([deletion, save]);
  assert.deepEqual(events, ["removed", [key, "new"]]);
});

test("初期描画の同期キャッシュは対象URLの保持済みレスだけを返す", () => {
  const posts = [{ index: 1, body: "保持済み本文" }];
  const api = fixture(
    null,
    new Map([
      ["thread-a", { posts }],
      ["thread-b", { datText: "未解析本文" }],
    ]),
  );
  assert.equal(api.getCachedThreadParsedDat("thread-a"), posts);
  assert.equal(api.getCachedThreadParsedDat("thread-b"), null);
  assert.equal(api.getCachedThreadParsedDat("thread-c"), null);
});
for (const storage of ["file", "inline"]) {
  test(`${storage}保存のHTML復元DATはbyteLength=0のまま復元し、不正値は拒否する`, async () => {
    const cache = {
      formatVersion: 3,
      byteLength: 0,
      updatedAt: 1,
      ...(storage === "file"
        ? { storage: "file", fileName: "fixture.dat", datTextLength: 20 }
        : { datText: "名前<><>日付<>本文<>タイトル\n" }),
    };
    const restored = await fixture(cache).loadThreadCache("url");
    assert.equal(restored.byteLength, 0);
    assert.match(restored.datText, /タイトル/u);
    for (const byteLength of [-1, null, 1.5])
      assert.equal(await fixture({ ...cache, byteLength }).loadThreadCache("url"), null);
  });
}

test("旧履歴に負の保存文字数があっても他のDATの保持容量を水増ししない", async () => {
  const entry = { title: "履歴", boardUrl: "board", responseCount: 1, hasCache: true };
  const stored = new Map([
    [
      "thread-history-v1",
      JSON.stringify([
        { ...entry, url: "invalid", cacheTextLength: -200, lastOpenedAt: 1 },
        { ...entry, url: "large", cacheTextLength: 5_000_100, lastOpenedAt: 2 },
      ]),
    ],
  ]);
  const api = fixture(null, new Map(), {
    getItem: async (key) => stored.get(key) ?? null,
    setItem: async (key, value) => stored.set(key, value),
    multiRemove: async (keys) => {
      for (const key of keys) stored.delete(key);
    },
  });
  await api.recordThreadHistory({ ...entry, url: "new" });
  const history = await api.loadThreadHistory();
  assert.equal(history.find((row) => row.url === "invalid").cacheTextLength, 0);
  assert.equal(history.find((row) => row.url === "large").hasCache, false);
});

test("ぷにぷに板の旧名前索引だけを元DATから再構築し、他板の既存レスは再利用する", async () => {
  const stored = JSON.stringify({ formatVersion: 4, bodySchemaVersion: 5, rows: [] });
  const api = fixture(null, new Map(), {
    multiGet: async (keys) => [
      [keys[0], stored],
      [keys[1], null],
    ],
  });
  assert.equal(await api.loadThreadParsedCache("https://bbs.punipuni.eu/test/read.cgi/vaporeon/123/"), null);
  assert.deepEqual(await api.loadThreadParsedCache("https://example.test/test/read.cgi/board/123/"), []);
});

for (const stored of [JSON.stringify({ formatVersion: 1, heights: [42], identity: "old" }), "{"]) {
  test(`初期高さの保存完了後に遅れて返った${stored === "{" ? "破損" : "旧"}データで最新の高さを失わない`, async () => {
    const url = `late-layout-${stored.length}`;
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const api = fixture(null, new Map(), {
      async multiGet([parsedKey, layoutKey]) {
        started.resolve();
        await finish.promise;
        return [
          [parsedKey, null],
          [layoutKey, stored],
        ];
      },
      setItem: async () => {},
    });
    const pending = api.loadThreadParsedCache(url);
    await started.promise;
    const latest = { heights: [99], identity: "new" };
    await api.saveThreadLayoutEstimateSnapshot(url, latest);
    finish.resolve();
    await pending;
    assert.equal(layoutSnapshots.getThreadLayoutEstimateSnapshot(url, "new", 1), latest);
  });
}

test("板内検索で読み込んだ保存DATは閲覧用メモリを消費せず通常の閲覧時に保持する", async () => {
  for (const cache of [
    { formatVersion: 3, datText: "本文", byteLength: 4 },
    { formatVersion: 3, storage: "file", fileName: "thread", datTextLength: 2, byteLength: 4 },
  ]) {
    const memory = new Map();
    const api = fixture(cache, memory, {}, { readThreadFileCacheText: async () => "本文" });
    assert.equal((await api.loadThreadCache("url", { remember: false })).datText, "本文");
    assert.equal(memory.size, 0);
    const opened = await api.loadThreadCache("url");
    assert.equal(memory.size, 1);
    assert.equal(await api.loadThreadCache("url", { remember: false }), opened);
  }
});
