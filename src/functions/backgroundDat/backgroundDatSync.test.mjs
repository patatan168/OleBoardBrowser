/** 背景DAT更新の差分解析・保存・通知と、前面取得による中断を実処理で確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { runDatParseScheduled } from "../dat/datParseScheduler.ts";
import { runThreadDatUpdateExclusive } from "../thread/threadDatUpdateCoordinator.ts";

let sequence = 0;
const oldPosts = [{ index: 1, hash: "old" }];
const newPosts = [{ index: 2, hash: "new" }];
function fixture({
  cache = { datText: "old\n", byteLength: 100, posts: oldPosts },
  storedPosts = null,
  update = { mode: "partial", datText: "new\n", byteLength: 110 },
  notify = false,
  parseImpl,
  catalog,
  history = [],
  titleRules = [{ pattern: "対象", regex: false }],
} = {}) {
  const state = { parsed: [], saved: [], notified: [], fetchArgs: [], history: [], endStates: [] };
  const boardUrl = `https://example.invalid/background-${++sequence}/`;
  const thread = { url: `${boardUrl}thread/1/`, title: "対象", responseCount: 2 };
  const api = loadTypeScriptModule(
    new URL("./backgroundDatSync.ts", import.meta.url),
    {
      "@/functions/dat/datParseScheduler": { runDatParseScheduled },
      "@/functions/dat/fetchDat": {
        fetchDatUpdate: async (...args) => {
          state.fetchArgs.push(args);
          return update;
        },
      },
      "@/functions/dat/parseDat": {
        parseDat: async (text, start = 0, options) => {
          assert.equal(options.signal.aborted, false);
          state.parsed.push({ text, start });
          if (parseImpl) return parseImpl(text, start, options);
          return start ? newPosts : text === "old\n" ? oldPosts : [...oldPosts, ...newPosts];
        },
      },
      "@/functions/settings/interactionSettings": {
        loadInteractionSettings: async () => ({ anchorTargetLimitEnabled: true, anchorTargetLimit: 10 }),
      },
      "@/functions/notification/notificationSettings": {
        loadNotificationSettings: async () => ({ notifyOwnReplies: notify }),
      },
      "@/functions/notification/ownReplyDetection": {
        findNewOwnReplies: (previous, posts) => {
          state.previous = previous;
          return posts.slice(previous.length);
        },
      },
      "@/functions/notification/ownReplyNotification": {
        presentOwnReplyNotification: async (value) => state.notified.push(value),
      },
      "@/functions/post/ownPostStorage": { resolveOwnPostHashes: async () => new Set(["old"]) },
      "@/functions/thread/fetchThreads": {
        fetchThreadCatalog: async () => catalog ?? { threads: [thread], responseLimit: 1000 },
      },
      "@/functions/thread/threadCache": {
        loadThreadCache: async () => cache,
        loadThreadParsedCache: async () => storedPosts,
        loadThreadHistory: async () => history.map((entry) => ({ boardUrl, ...entry })),
        recordThreadHistory: async (input) => state.history.push(input),
        saveThreadCache: async (input, value) => state.saved.push({ input, value }),
        setThreadHistoryEndStates: async (states) => state.endStates.push(...states),
      },
      "@/functions/thread/threadDatUpdateCoordinator": { runThreadDatUpdateExclusive },
      "@/functions/thread/threadEndDetection": {
        ...loadProjectModule(new URL("../thread/threadEndDetection.ts", import.meta.url)),
      },
      "./backgroundDatPolicy": loadProjectModule(new URL("./backgroundDatPolicy.ts", import.meta.url)),
      "./backgroundDatSettings": {},
      "@/functions/dat/yieldDatNativeControl": { yieldDatNativeControl: async () => {} },
    },
    { AbortController, Date },
  );
  return { state, run: () => api.runBackgroundDatSync({ enabled: true, boards: [{ boardUrl, titleRules }] }) };
}

test("背景取得はURL別名の保存件数を優先し、終了済み・条件外を取得しない", async () => {
  const thread = (key) => ({
    url: `https://example.invalid/test/read.cgi/board/${key}/`,
    title: "対象",
    key,
    responseCount: 1001,
  });
  const f = fixture({
    catalog: {
      threads: [thread("1"), thread("2"), thread("3"), { ...thread("4"), title: "条件外" }],
      responseLimit: 1000,
    },
    history: [
      { url: "https://example.invalid/board/dat/1.dat", responseCount: 1001, title: "対象", hasCache: true },
      { url: thread("1").url, responseCount: 999, title: "対象", hasCache: true },
      { url: "https://example.invalid/board/dat/2.dat", responseCount: 1000, title: "対象", hasCache: true },
      { url: thread("9").url, responseCount: 12, title: "対象", hasCache: true },
    ],
  });
  const result = await f.run();
  assert.equal(result.matchedThreads, 2);
  assert.equal(result.savedThreads, 2);
  assert.equal(result.failedThreads, 0);
  assert.deepEqual(
    f.state.fetchArgs.map((args) => args[0]),
    [thread("2").url, thread("3").url],
  );
  assert.deepEqual(
    f.state.endStates.map((entry) => entry.ended),
    [true, false, false, true],
  );
});
test("背景差分は保存済みレスを保持し、新着だけ既存レス数から解析する", async () => {
  const f = fixture({ notify: true });
  assert.equal((await f.run()).savedThreads, 1);
  assert.deepEqual(f.state.parsed, [{ text: "new\n", start: 1 }]);
  assert.equal(f.state.saved[0].value.posts[0], oldPosts[0]);
  assert.equal(f.state.saved[0].value.posts[1], newPosts[0]);
  assert.equal(f.state.saved[0].value.datText, "old\nnew\n");
  assert.equal(f.state.saved[0].value.byteLength, 110);
  assert.equal(f.state.previous, oldPosts);
  assert.equal(f.state.notified[0].replies[0], newPosts[0]);
});

test("通常DAT・したらば・まちBBSの実解析で、差分追加と全文解析の全表示項目が一致する", async () => {
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const date = "2026/10/14(水) 20:00:00 ID:TEST";
  for (const lines of [
    [
      `名無し<>sage<>${date}<>先頭 &amp; 😀<>検証\r\n`,
      `名無し<><>${date}<>削除の次の本文<br>&gt;&gt;1<>検証\r\n`,
      `名無し<><>${date}<>追記 &gt;&gt;2<>\r\n`,
    ],
    [
      `1<>名無し<>sage<>${date}<>先頭<>検証<>TEST\n`,
      `3<>名無し<><>${date}<>削除の次の本文<>検証<>OTHER\n`,
      `7<>名無し<><>${date}<>追記 &gt;&gt;3<>検証<>NEW\n`,
    ],
    [
      `1<>名無し<>sage<>${date}<>先頭\n`,
      `3<>名無し<><>${date}<>削除の次の本文\n`,
      `7<>名無し<><>${date}<>追記 &gt;&gt;3\n`,
    ],
  ]) {
    const cachedText = lines.slice(0, 2).join("");
    const cachedPosts = await parseDat(cachedText);
    const f = fixture({
      cache: { datText: cachedText, byteLength: 100, posts: cachedPosts },
      update: { mode: "partial", datText: lines[2], byteLength: 110 },
      parseImpl: parseDat,
    });
    await f.run();
    const actual = f.state.saved[0].value.posts;
    assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(await parseDat(lines.join("")))));
    assert.equal(actual[0], cachedPosts[0]);
    assert.equal(actual[1], cachedPosts[1]);
    assert.equal(f.state.parsed[0].text, lines[2]);
  }
});
test("メモリにない解析済みキャッシュも差分解析へ使う", async () => {
  const f = fixture({ cache: { datText: "old\n", byteLength: 100 }, storedPosts: oldPosts });
  await f.run();
  assert.deepEqual(f.state.parsed, [{ text: "new\n", start: 1 }]);
});
test("解析済みキャッシュ欠落・不完全な行境界・全文置換では全文を解析する", async () => {
  for (const options of [
    { cache: { datText: "old\n", byteLength: 100 } },
    { cache: { datText: "old", byteLength: 100, posts: oldPosts } },
    { update: { mode: "full", datText: "replaced\nnew\n", byteLength: 110 } },
  ]) {
    const f = fixture(options);
    await f.run();
    assert.equal(f.state.parsed.length, 1);
    assert.equal(f.state.parsed[0].start, 0);
  }
});
test("背景全文も完全に一致する保存済み先頭を再利用し、通知は新着だけにする", async () => {
  const f = fixture({ update: { mode: "full", datText: "old\nnew\n", byteLength: 110 }, notify: true });
  await f.run();
  assert.deepEqual(f.state.parsed, [{ text: "new\n", start: 1 }]);
  assert.equal(f.state.saved[0].value.posts[0], oldPosts[0]);
  assert.equal(f.state.saved[0].value.datText, "old\nnew\n");
  assert.equal(f.state.previous, oldPosts);
  assert.equal(f.state.notified[0].replies[0], newPosts[0]);
});

test("同じ本文の背景全文は、再解析せず保存済みレスを保存する", async () => {
  const f = fixture({ update: { mode: "full", datText: "old\n", byteLength: 100 } });
  await f.run();
  assert.equal(f.state.parsed.length, 0);
  assert.equal(f.state.saved[0].value.posts, oldPosts);
});
test("更新なしは保存済みレスの再解析・DAT再保存・通知を行わない", async () => {
  const f = fixture({ update: { mode: "not-modified", datText: "", byteLength: 100 }, notify: true });
  await f.run();
  assert.equal(f.state.parsed.length, 0);
  assert.equal(f.state.saved.length, 0);
  assert.equal(f.state.history.length, 1);
  assert.equal(f.state.notified.length, 0);
});
test("旧形式DATの取得位置を背景取得でも使用しない", async () => {
  const f = fixture({
    cache: { datText: "old\n", byteLength: 100, posts: oldPosts, requiresFullRefresh: true },
    update: { mode: "full", datText: "old\nnew\n", byteLength: 110 },
  });
  await f.run();
  assert.equal(f.state.fetchArgs[0][1], 0);
  assert.equal(f.state.parsed[0].start, 0);
});
