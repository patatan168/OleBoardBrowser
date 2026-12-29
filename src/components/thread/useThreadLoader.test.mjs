/** オフラインDAT読み込みの完了・失敗・競合を、ローダー本体と実際の実行キューで確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as puniNames from "../../functions/board/puniThreadDefaultName.ts";
import { runDatParseScheduled } from "../../functions/dat/datParseScheduler.ts";
import { getDatTitle } from "../../functions/dat/datTitle.ts";
import {
  createPostedResponseEndSessionState,
  reducePostedResponseEndSession,
} from "../../functions/thread/postedResponseEndSession.ts";
import { createThreadDatPreviewQueue } from "../../functions/thread/threadDatPreviewQueue.ts";
import { runThreadDatUpdateExclusive } from "../../functions/thread/threadDatUpdateCoordinator.ts";
import {
  createCompleteDatPreview,
  createInitialDatPreview,
  createInlineInitialDatPreview,
  resolveInitialDatPreviewResponseCount,
} from "../../functions/thread/threadInitialDatPreview.ts";
import { hasSameKnownStrings } from "./threadPresentationLazyCache.ts";
import { clearTimer, POST_DAT_REFRESH_RETRY_DELAYS } from "./threadScreenTiming.ts";

const noop = () => {};
const posts = [{ index: 1, hash: "one", anchorTargets: [], negativeWarningTargets: [] }];
let nextId = 0;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture(
  parse = async () => ({ posts }),
  online = false,
  layoutTestRefreshDat,
  layoutTestPost,
  overrides = {},
) {
  const effects = [];
  const state = {
    loading: true,
    posts: [],
    errors: [],
    counts: [],
    networkCalls: 0,
    cacheCalls: 0,
    ownPostStorageCalls: 0,
    ownPostHashes: new Set(),
    history: [],
    parsedMemoryWrites: [],
  };
  const runtime = {
    url: `offline-loader-test-${++nextId}`,
    offlineDatText: online ? undefined : "fixture DAT",
    layoutTestRefreshDat,
    layoutTestPost,
    parsedDatRef: { current: [] },
    loadRequestRef: { current: 0 },
    loadAbortControllerRef: { current: null },
    titleRef: { current: "検証" },
    boardUrlRef: { current: "" },
    urlRef: { current: "" },
    initialThreadLoadResolvedRef: { current: false },
    initialThreadScopeUrlRef: { current: null },
    displayedDatSourceRef: { current: null },
    postedResponseRefreshContextRef: { current: null },
    startPostedResponseRefreshRef: { current: null },
    storedReadPositionRef: { current: null },
    restoreCompletedRef: { current: false },
    initialContentVisibleUrlRef: { current: null },
    setDatTitleResolution: (value) => {
      state.datTitle = typeof value === "function" ? value(state.datTitle ?? null) : value;
    },
    setLoading: (value) => {
      state.loading = value;
    },
    setparsedDat: (value) => {
      state.posts = value;
      runtime.parsedDatRef.current = value;
    },
    setOwnPostHashes: (hashes) => {
      const next = typeof hashes === "function" ? hashes(state.ownPostHashes) : hashes;
      if (next !== state.ownPostHashes) state.ownPostStateCommits = (state.ownPostStateCommits ?? 0) + 1;
      state.ownPostHashes = next;
    },
    ...overrides,
  };
  if (!overrides.urlRef) runtime.urlRef.current = runtime.url;
  const { useThreadLoader: createLoader } = loadTypeScriptModule(
    new URL("./useThreadLoader.ts", import.meta.url),
    {
      react: { useCallback: (fn) => fn, useEffect: (effect) => effects.push(effect), useEffectEvent: (fn) => fn },
      "react-native": { Platform: { OS: overrides.platform ?? "web" } },
      "@/functions/dat/datParseScheduler": { runDatParseScheduled },
      "@/functions/board/puniThreadDefaultName": puniNames,
      "@/functions/dat/datTitle": { getDatTitle },
      "@/functions/dat/fetchDat": {
        fetchDatUpdate: async (...args) => {
          state.networkCalls++;
          if (state.networkFailure) throw state.networkFailure;
          state.updateArgs = args;
          if (state.respond) return state.respond(args[4]);
          if (args[5]) await args[5];
          state.networkDecoded = true;
          state.postsAtDecode = state.posts;
          if (state.update) return state.update;
          if (online) return { mode: "not-modified", byteLength: 0 };
          throw new Error("unexpected network");
        },
      },
      "@/functions/dat/parseDat": { parseDat: (...args) => state.parseDat(...args) },
      "@/functions/dat/parseDatNative": { parseDatNative: parse },
      "@/functions/dat/yieldDatNativeControl": { yieldDatNativeControl: async () => {} },
      "@/functions/post/ownPostStorage": {
        resolveOwnPostHashes: async () => {
          state.ownPostStorageCalls++;
          return new Set(state.savedOwnPostHashes);
        },
      },
      "@/functions/thread/initialScrollbarVisibility": {},
      "@/functions/thread/threadCache": {
        loadThreadParsedCache: async () => {
          state.cacheCalls++;
          return state.parsedCacheRequest ?? null;
        },
        loadThreadCache: async () => {
          state.cacheCalls++;
          state.datCacheStarted = true;
          if (state.cacheRequest) return state.cacheRequest;
          if (state.cache) return state.cache;
          if (online) throw new Error("保存キャッシュ破損");
          return null;
        },
        recordThreadHistory: async (input) => {
          state.history.push(input);
        },
        saveThreadCache: async (input) => {
          state.history.push(input);
        },
      },
      "@/functions/thread/threadDatMemoryCache": {
        getParsedThreadDatMemory: () => null,
        getParsedThreadDatPrefix: () => state.memoryPrefix ?? null,
        reuseParsedThreadDatForUnchangedText: () => null,
        rememberParsedThreadDatMemory: (_url, datText, posts) => {
          state.parsedMemoryWrites.push({ datText, posts });
        },
      },
      "@/functions/thread/threadDatPreviewQueue": { createThreadDatPreviewQueue },
      "@/functions/thread/threadDatUpdateCoordinator": { runThreadDatUpdateExclusive },
      "@/functions/thread/threadInitialDatPreview": {
        createCompleteDatPreview,
        createInitialDatPreview,
        createInlineInitialDatPreview,
        resolveInitialDatPreviewResponseCount,
      },
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: noop },
      "@/functions/thread/threadReadPosition": {},
      "./threadPresentationLazyCache": { hasSameKnownStrings },
      "./threadScreenTiming": { clearTimer, POST_DAT_REFRESH_RETRY_DELAYS },
    },
    {
      AbortController,
      performance,
      console,
      Error,
      setTimeout: (fn, delay) => {
        state.nextRetry = { fn, delay };
        return 1;
      },
      requestAnimationFrame: (fn) => {
        state.requestedFrames = (state.requestedFrames ?? 0) + 1;
        return setImmediate(fn);
      },
    },
  );
  const loader = createLoader(runtime, {
    dismissError: () => {
      state.activeError = null;
    },
    reportError: (summary, detail) => {
      state.activeError = { summary, detail };
      state.errors.push(state.activeError);
    },
    observePostedResponseCount: (count) => {
      state.counts.push(count);
      state.onPostedCount?.(count);
    },
  });
  return { state, runtime, effects, ...loader };
}

test("初回描画の同一URLモデルは保持し、URL変更時は表示・投稿状態を初期化する", async () => {
  for (const previousUrl of [null, "previous-thread"]) {
    let resets = 0;
    const initialModel = {};
    const f = fixture(undefined, false, undefined, undefined, {
      initialThreadScopeUrlRef: { current: previousUrl },
      displayedResponseCacheRef: { current: new Map([["one", initialModel]]) },
      normalDisplayedDatCacheRef: { current: initialModel },
      asciiArtDetectionCacheRef: { current: new Map([["one", true]]) },
      ownPostMutationTokensRef: { current: new Map([["one", {}]]) },
      setAsciiArtOverrides: () => resets++,
      setRevealedWarningMediaUrls: () => resets++,
      setRefreshNotice: () => resets++,
      setResponseActionTarget: () => resets++,
      setPopupHistory: () => resets++,
    });
    const cleanup = f.effects[0]();
    assert.equal(f.runtime.initialThreadScopeUrlRef.current, f.runtime.url);
    if (previousUrl === null) {
      assert.equal(resets, 0);
      assert.equal(f.runtime.displayedResponseCacheRef.current.get("one"), initialModel);
      assert.equal(f.runtime.normalDisplayedDatCacheRef.current, initialModel);
      assert.equal(f.runtime.ownPostMutationTokensRef.current.size, 1);
    } else {
      assert.equal(resets, 5);
      assert.equal(f.runtime.displayedResponseCacheRef.current.size, 0);
      assert.equal(f.runtime.normalDisplayedDatCacheRef.current, null);
      assert.equal(f.runtime.ownPostMutationTokensRef.current.size, 0);
    }
    cleanup();
    await new Promise((resolve) => setImmediate(resolve));
  }
});

test("オフラインDATの成功後に読み込み状態を解除し、レス数を返す", async () => {
  const f = fixture();
  assert.equal(await f.loadThread(), 1);
  assert.equal(f.state.loading, false);
  assert.equal(f.state.posts, posts);
  assert.deepEqual(f.state.counts, [1]);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.cacheCalls, 0);
  assert.deepEqual(f.state.parsedMemoryWrites, [{ datText: "fixture DAT", posts }]);
});

test("自分のレス判定が同じならSetを再利用し、初期表示を再生成しない", async () => {
  const f = fixture();
  const original = f.state.ownPostHashes;
  await f.loadThread();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.ownPostHashes, original);
  assert.equal(f.state.ownPostStateCommits ?? 0, 0);
});

test("背景保存で進んだキャッシュは、サーバーに新着がなくても表示へ取り込む", async () => {
  const nextPosts = [...posts, { index: 2, hash: "two", anchorTargets: [], negativeWarningTargets: [] }];
  const f = fixture(async () => {
    throw new Error("保存済みの新着レスを再解析しない");
  }, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  f.runtime.displayedDatSourceRef.current = { url: f.runtime.url, byteLength: 100 };
  f.state.cache = { datText: "one\ntwo\n", byteLength: 110, posts: nextPosts };
  f.state.update = { mode: "not-modified", datText: "", byteLength: 110 };
  const visibleAtResolution = [];
  assert.equal(
    await f.loadThread({
      preserveVisiblePosts: true,
      onResponseCountResolved: (count) => visibleAtResolution.push({ count, posts: f.state.posts }),
    }),
    2,
  );
  assert.deepEqual(visibleAtResolution, [{ count: 2, posts }]);
  assert.equal(f.state.posts.length, 2);
  assert.equal(f.state.posts[0], posts[0]);
  assert.equal(f.state.posts[1], nextPosts[1]);
  assert.equal(f.state.history.at(-1).responseCount, 2);
});

test("表示より古い保存DATに差分がなければ、全文取得で実際のレス件数を確認する", async () => {
  const visiblePosts = [...posts, { ...posts[0], index: 2, hash: "two" }];
  for (const nextPosts of [visiblePosts, posts, null]) {
    const f = fixture(async () => ({ posts: nextPosts }), true);
    f.runtime.parsedDatRef.current = visiblePosts;
    f.state.posts = visiblePosts;
    f.state.cache = { datText: "one\n", byteLength: 100, posts };
    f.state.respond = () => {
      if (f.state.updateArgs[1] > 0) return { mode: "not-modified", datText: "", byteLength: 100 };
      if (!nextPosts) throw new Error("HTTP 503");
      return { mode: "full", datText: "取得し直したDAT\n", byteLength: 108 };
    };
    const counts = [];
    const count = await f.loadThread({
      preserveVisiblePosts: true,
      onResponseCountResolved: (value) => counts.push(value),
    });
    const expectedPosts = nextPosts ?? visiblePosts;
    assert.deepEqual(f.state.posts, expectedPosts);
    assert.equal(f.state.networkCalls, 2);
    assert.equal(f.state.updateArgs[1], 0);
    assert.equal(count, expectedPosts.length);
    assert.deepEqual(counts, nextPosts ? [nextPosts.length] : []);
    if (!nextPosts) assert.match(f.state.activeError.detail, /HTTP 503/);
  }
});

test("取得失敗時に画面へ反映していない保存済みレスを投稿後の取得件数に含めない", async () => {
  const f = fixture(undefined, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  f.state.cache = {
    datText: "one\ntwo\n",
    byteLength: 110,
    posts: [...posts, { ...posts[0], index: 2, hash: "two" }],
  };
  const url = f.runtime.url;
  let postedState = reducePostedResponseEndSession(createPostedResponseEndSessionState(), {
    currentResponseCount: posts.length,
    type: "post-accepted",
    url,
  }).state;
  f.state.onPostedCount = (responseCount) => {
    postedState = reducePostedResponseEndSession(postedState, {
      responseCount,
      sessionId: postedState.session.id,
      type: "response-observed",
      url,
    }).state;
  };
  f.state.networkFailure = new Error("HTTP 503");
  assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 1);
  assert.deepEqual(f.state.counts, [1]);
  assert.equal(f.state.posts, posts);
  assert.equal(postedState.session.phase, "waiting");
  assert.equal(postedState.session.postRefreshActive, true);
});

for (const outcome of ["unchanged", "failure", "updated"]) {
  test(`投稿後の最後の再取得結果に応じて通知する (${outcome})`, async () => {
    const newerPosts = [...posts, { ...posts[0], index: 2, hash: "two" }];
    const sessionRef = { current: createPostedResponseEndSessionState() };
    const dispatchRef = {
      current: (event) => {
        sessionRef.current = reducePostedResponseEndSession(sessionRef.current, event).state;
      },
    };
    const f = fixture(async () => ({ posts: newerPosts }), true, undefined, undefined, {
      postRefreshTimerRef: { current: null },
      postedResponseEndSessionRef: sessionRef,
      postedResponseDispatchRef: dispatchRef,
    });
    const { url } = f.runtime;
    f.runtime.urlRef.current = url;
    f.runtime.parsedDatRef.current = posts;
    f.state.posts = posts;
    f.state.cache = { datText: "one\n", byteLength: 100, posts };
    dispatchRef.current({ currentResponseCount: posts.length, type: "post-accepted", url });
    const sessionId = sessionRef.current.session.id;
    f.runtime.postedResponseRefreshContextRef.current = { url, sessionId, persistence: Promise.resolve() };
    f.state.onPostedCount = (responseCount) =>
      dispatchRef.current({ responseCount, sessionId, type: "response-observed", url });

    const flush = () => new Promise((resolve) => setImmediate(resolve));
    f.runtime.startPostedResponseRefreshRef.current(sessionId);
    for (const delay of POST_DAT_REFRESH_RETRY_DELAYS) {
      await flush();
      assert.equal(f.state.errors.length, 0);
      assert.equal(f.state.nextRetry?.delay, delay);
      if (delay === POST_DAT_REFRESH_RETRY_DELAYS.at(-1)) {
        if (outcome === "failure") f.state.networkFailure = new Error("HTTP 503");
        if (outcome === "updated") f.state.update = { mode: "full", datText: "one\ntwo\n", byteLength: 110 };
      }
      const { fn } = f.state.nextRetry;
      f.state.nextRetry = null;
      fn();
    }
    await flush();
    assert.equal(f.state.networkCalls, POST_DAT_REFRESH_RETRY_DELAYS.length + 1);
    assert.equal(f.state.nextRetry, null);
    assert.equal(sessionRef.current.session.postRefreshActive, false);
    if (outcome === "unchanged") {
      assert.equal(f.state.errors.length, 1);
      assert.match(f.state.activeError.summary, /書き込みを確認できませんでした/);
    } else if (outcome === "failure") {
      assert.equal(f.state.errors.length, 1);
      assert.match(f.state.activeError.detail, /HTTP 503/);
    } else {
      assert.equal(f.state.errors.length, 0);
      assert.equal(f.state.posts.length, 2);
    }
  });
}

test("投稿後の保存中に手動更新が差分なしで完了しても、保存後に自分のレスを反映する", async () => {
  const persistence = deferred();
  const f = fixture(undefined, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  const newerPosts = [...posts, { ...posts[0], index: 2, hash: "mine" }];
  f.state.cache = { datText: "one\nmine\n", byteLength: 110, posts: newerPosts };
  f.state.update = { mode: "not-modified", datText: "", byteLength: 110 };
  f.runtime.postedResponseRefreshContextRef.current = { url: f.runtime.url, persistence: persistence.promise };
  const pending = f.loadThread({ preserveVisiblePosts: true });
  await new Promise((resolve) => setImmediate(resolve));
  const beforePersistence = { posts: f.state.posts, counts: [...f.state.counts] };
  f.state.savedOwnPostHashes = ["mine"];
  persistence.resolve();
  assert.equal(await pending, 2);
  assert.equal(beforePersistence.posts, posts);
  assert.deepEqual(beforePersistence.counts, []);
  assert.deepEqual(f.state.ownPostHashes, new Set(["mine"]));
});

test("取得失敗の直後に差分が変更なしで成功すると、古いエラーが消える", async () => {
  const f = fixture(undefined, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  f.state.cache = { datText: "one\n", byteLength: 100, posts };
  const resolved = [];
  const options = { preserveVisiblePosts: true, onResponseCountResolved: (count) => resolved.push(count) };

  f.state.networkFailure = new Error("HTTP 503");
  assert.equal(await f.loadThread(options), 1);
  assert.match(f.state.activeError.detail, /HTTP 503/);
  assert.deepEqual(resolved, []);

  f.state.networkFailure = null;
  f.state.update = { mode: "not-modified", datText: "", byteLength: 100 };
  assert.equal(await f.loadThread(options), 1);
  assert.equal(f.state.activeError, null);
  assert.deepEqual(resolved, [1]);
  assert.deepEqual(f.state.posts, posts);
});

test("取得位置0のHTMLキャッシュも、背景保存した全文の解析結果から更新する", async () => {
  const nextPosts = [...posts, { index: 2, hash: "two", anchorTargets: [], negativeWarningTargets: [] }];
  const f = fixture(async () => {
    throw new Error("更新済みキャッシュを古い表示配列で置換しない");
  }, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  f.runtime.displayedDatSourceRef.current = { url: f.runtime.url, byteLength: 0 };
  f.state.cache = { datText: "one\ntwo\n", byteLength: 0, posts: nextPosts };
  f.state.update = { mode: "full", datText: "one\ntwo\n", byteLength: 0 };
  assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 2);
  assert.equal(f.state.posts.length, 2);
  assert.equal(f.state.posts[0], posts[0]);
});

test("同じバイト数のキャッシュ置換でも、保存済みの新しい解析結果を使う", async () => {
  const replacement = [{ ...posts[0], hash: "replacement" }];
  const f = fixture(async () => {
    throw new Error("有効な解析済みキャッシュを再解析しない");
  }, true);
  f.runtime.parsedDatRef.current = posts;
  f.state.posts = posts;
  f.runtime.displayedDatSourceRef.current = { url: f.runtime.url, byteLength: 100 };
  f.state.cache = { datText: "replacement\n", byteLength: 100 };
  f.state.parsedCacheRequest = Promise.resolve(replacement);
  f.state.update = { mode: "not-modified", datText: "", byteLength: 100 };
  assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 1);
  assert.equal(f.state.posts[0], replacement[0]);
});

test("レス指定・検索結果・閲覧位置復元では表示されない全文先行変換を要求しない", async () => {
  for (const overrides of [{ initialResponseNumber: 1000 }, { initialHighlightQuery: "確認" }]) {
    const f = fixture(undefined, true, undefined, undefined, overrides);
    f.state.update = { mode: "full", byteLength: 100, datText: "新しい本文\n" };
    assert.equal(await f.loadThread(), 1);
    assert.equal(f.state.updateArgs[4], undefined);
    assert.equal(f.state.posts, posts);
  }
  const position = { current: { url: "restore", position: { index: 1000 } } };
  const f = fixture(undefined, true, undefined, undefined, { url: "restore", storedReadPositionRef: position });
  f.state.update = { mode: "full", byteLength: 100, datText: "新しい本文\n" };
  assert.equal(await f.loadThread(), 1);
  assert.equal(f.state.updateArgs[4], undefined);
});

test("空のオフラインDATも読み込みを終了する", async () => {
  const f = fixture(async () => ({ posts: [] }));
  assert.equal(await f.loadThread(), 0);
  assert.equal(f.state.loading, false);
  assert.equal(f.state.posts.length, 0);
});

test("オフライン解析失敗はネットワーク取得へ進まず通知して読み込みを終了する", async () => {
  const f = fixture(async () => {
    throw new Error("DAT解析失敗");
  });
  assert.equal(await f.loadThread(), 0);
  assert.equal(f.state.loading, false);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.cacheCalls, 0);
  assert.equal(f.state.errors.length, 1);
  assert.match(f.state.errors[0].detail, /DAT解析失敗/);
  assert.equal(f.state.errors[0].summary, "保存したスレッドを開けませんでした");
});

test("中断された解析は本文を反映せず、ネットワーク取得も開始しない", async () => {
  const started = deferred(),
    pending = deferred();
  const f = fixture(() => {
    started.resolve();
    return pending.promise;
  });
  const task = f.loadThread();
  await started.promise;
  f.runtime.loadAbortControllerRef.current.abort();
  pending.resolve({ posts });
  assert.equal(await task, null);
  assert.equal(f.state.posts.length, 0);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.errors.length, 0);
});

test("古い読み込みの中断完了が、次の読み込み状態を解除しない", async () => {
  const firstStarted = deferred(),
    secondStarted = deferred();
  const first = deferred(),
    second = deferred();
  let calls = 0;
  const f = fixture(() => {
    calls++;
    (calls === 1 ? firstStarted : secondStarted).resolve();
    return (calls === 1 ? first : second).promise;
  });
  const oldTask = f.loadThread();
  await firstStarted.promise;
  const newTask = f.loadThread();
  first.resolve({ posts });
  assert.equal(await oldTask, null);
  await secondStarted.promise;
  assert.equal(f.state.loading, true);
  assert.equal(f.state.posts.length, 0);
  second.resolve({ posts });
  assert.equal(await newTask, 1);
  assert.equal(f.state.loading, false);
  assert.equal(f.state.networkCalls, 0);
});

test("通常スレッドはキャッシュ読み込み失敗後もネットワーク取得を続ける", async () => {
  const f = fixture(undefined, true);
  assert.equal(await f.loadThread(), 0);
  assert.equal(f.state.networkCalls, 1);
  assert.equal(f.state.cacheCalls, 2);
  assert.equal(f.state.loading, false);
  assert.equal(f.state.errors.length, 0);
});

test("Androidの先行解析は最初の表示後に待機中の区間をまとめ、解析した行を全文で再利用する", async () => {
  const first = deferred();
  const firstStarted = deferred();
  const lastPreview = deferred();
  const download = deferred();
  const calls = [];
  const allPosts = ["one", "two", "three", "four"].map((hash, index) => ({ ...posts[0], index: index + 1, hash }));
  const f = fixture(
    async (text, start) => {
      calls.push([text, start]);
      if (start === 1) lastPreview.resolve(f.state.posts[0]);
      return { posts: allPosts.slice(start, start + text.trimEnd().split("\n").length) };
    },
    true,
    undefined,
    undefined,
    {
      url: "coalesced-preview",
      platform: "android",
      initialCacheAbsent: true,
      storedReadPositionRef: { current: { url: "coalesced-preview", position: null } },
    },
  );
  f.state.parseDat = async (text, start) => {
    calls.push([text, start]);
    firstStarted.resolve();
    return (await first.promise).posts;
  };
  let sendPreview;
  f.state.respond = (onPreview) => {
    sendPreview = onPreview;
    const resume = sendPreview("one\n");
    assert.equal(resume(), false);
    f.runtime.initialContentVisibleUrlRef.current = f.runtime.url;
    assert.equal(resume(), true);
    return download.promise;
  };
  const loading = f.loadThread();
  await firstStarted.promise;
  sendPreview("one\ntwo\n");
  sendPreview("one\ntwo\nthree\n");
  first.resolve({ posts: allPosts.slice(0, 1) });
  assert.equal(await lastPreview.promise, allPosts[0]);
  download.resolve({ mode: "full", datText: "one\ntwo\nthree\nfour\n", byteLength: 19 });
  assert.equal(await loading, 4);
  assert.deepEqual(calls, [
    ["one\n", 0],
    ["two\nthree\n", 1],
    ["four\n", 3],
  ]);
});

test("Androidで途中区間の解析中に全文が届くと、未着手の区間を全文へまとめる", async () => {
  const previewStarted = deferred();
  const previewFinished = deferred();
  const download = deferred();
  const calls = [];
  const lines = ["one\n", "two\n", "three\n", "four\n", "five\n"];
  const allPosts = lines.map((line, index) => ({ ...posts[0], index: index + 1, hash: line }));
  const url = "completed-download-preview";
  const f = fixture(
    async (text, start) => {
      calls.push([text, start]);
      if (start === 1) {
        previewStarted.resolve();
        await previewFinished.promise;
      }
      return { posts: allPosts.slice(start, start + text.trimEnd().split("\n").length) };
    },
    true,
    undefined,
    undefined,
    { url, platform: "android", initialCacheAbsent: true, storedReadPositionRef: { current: { url, position: null } } },
  );
  f.state.parseDat = async () => allPosts.slice(0, 1);
  let sendPreview;
  f.state.respond = (onPreview) => {
    sendPreview = onPreview;
    sendPreview(lines[0]);
    sendPreview(lines.slice(0, 2).join(""));
    return download.promise;
  };
  const loading = f.loadThread();
  await previewStarted.promise;
  sendPreview(lines.slice(0, 4).join(""));
  download.resolve({ mode: "full", datText: lines.join(""), byteLength: lines.join("").length });
  await new Promise((resolve) => setImmediate(resolve));
  previewFinished.resolve();
  assert.equal(await loading, 5);
  assert.deepEqual(calls, [
    [lines[1], 1],
    [lines.slice(2).join(""), 2],
  ]);
  assert.deepEqual(Array.from(f.state.posts), allPosts);
});

test("Androidの最初の通知が大きくても、先頭64レスを先に表示し受信済み部分と全文で再利用する", async () => {
  const received = deferred();
  const remainderStarted = deferred();
  const lines = Array.from({ length: 300 }, (_, index) => `${String(index + 1).padStart(3, "0")}\n`);
  const allPosts = lines.map((line, index) => ({ ...posts[0], index: index + 1, hash: line }));
  const nativeStarts = [];
  const f = fixture(
    async (text, start) => {
      nativeStarts.push(start);
      if (start === 64) remainderStarted.resolve(f.state.posts[0]);
      return { posts: allPosts.slice(start, start + text.trimEnd().split("\n").length) };
    },
    true,
    undefined,
    undefined,
    {
      url: "large-first-preview",
      platform: "android",
      initialCacheAbsent: true,
      storedReadPositionRef: { current: { url: "large-first-preview", position: null } },
    },
  );
  f.state.parseDat = async (text, start, options) => {
    assert.equal(text, lines.slice(0, 64).join(""));
    assert.equal(start, 0);
    assert.equal(options.includeInitialLayoutHints, true);
    assert.equal(options.includeExpensiveMetadata, true);
    return allPosts.slice(0, 64);
  };
  f.state.respond = (onPreview) => {
    onPreview(lines.slice(0, 256).join(""));
    return received.promise;
  };
  const loading = f.loadThread();
  assert.equal(await remainderStarted.promise, allPosts[0]);
  assert.equal(f.state.posts.length, 64);
  received.resolve({ mode: "full", datText: lines.join(""), byteLength: 1200 });
  assert.equal(await loading, 300);
  assert.deepEqual(nativeStarts, [64, 256]);
  assert.equal(f.state.posts[0], allPosts[0]);
});

test("Androidの長い先行レスは、位置復元から本文表示が完了するまで途中解析を保留する", async () => {
  const download = deferred();
  const getResume = deferred();
  const url = "dense-first-preview";
  const lines = Array.from({ length: 64 }, () => `名前<><>日付<>${"あ".repeat(600)} https://example.com/<>\n`);
  const datText = lines.join("");
  const f = fixture(async () => ({ posts }), true, undefined, undefined, {
    url,
    platform: "android",
    initialCacheAbsent: true,
    storedReadPositionRef: { current: { url, position: null } },
  });
  f.state.respond = (onPreview) => {
    getResume.resolve(onPreview(datText));
    return download.promise;
  };
  const loading = f.loadThread();
  const canResume = await getResume.promise;
  assert.equal(canResume(), false);
  f.runtime.restoreCompletedRef.current = true;
  assert.equal(canResume(), false);
  f.runtime.initialContentVisibleUrlRef.current = "other-thread";
  assert.equal(canResume(), false);
  f.runtime.initialContentVisibleUrlRef.current = url;
  assert.equal(canResume(), true);
  download.resolve({ mode: "full", datText, byteLength: datText.length });
  assert.equal(await loading, 1);
});

test("保存DAT読込は解析キャッシュの復元待ちと並行し、表示は保存済みレスから始める", async () => {
  const parsed = deferred();
  const dat = deferred();
  const f = fixture(undefined, true);
  f.state.parsedCacheRequest = parsed.promise;
  f.state.cacheRequest = dat.promise;
  const pending = f.loadThread();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.datCacheStarted, true);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.posts.length, 0);
  parsed.resolve(posts);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.posts, posts);
  assert.equal(f.state.networkCalls, 0);
  dat.resolve({ datText: "saved\n", byteLength: 100, posts });
  assert.equal(await pending, 1);
  assert.equal(f.state.networkCalls, 1);
  assert.equal(f.state.errors.length, 0);
});

test("キャッシュの読込中に差分通信を始め、本文変換は保存済みレスの初期描画後に行う", async () => {
  const parsed = deferred();
  const f = fixture(undefined, true);
  f.state.parsedCacheRequest = parsed.promise;
  f.state.cache = { datText: "old\n", byteLength: 100, posts };
  const pending = f.loadThread();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.networkCalls, 1);
  assert.equal(f.state.networkDecoded, undefined);
  assert.equal(f.state.updateArgs[1], 100);
  assert.equal(f.state.posts.length, 0);
  parsed.resolve(posts);
  assert.equal(await pending, 1);
  assert.equal(f.state.postsAtDecode, posts);
  assert.equal(f.state.networkDecoded, true);
});

test("圧縮全文が保存DATを完全な行のまま含む場合、既存レスを保持して末尾だけ解析する", async () => {
  const appended = { ...posts[0], index: 2, hash: "new" };
  const calls = [];
  const f = fixture(async (text, start) => {
    calls.push({ text, start });
    return { posts: [appended] };
  }, true);
  f.state.parsedCacheRequest = Promise.resolve(posts);
  f.state.cache = { datText: "old\n", byteLength: 100, posts };
  f.state.update = { mode: "full", datText: "old\nnew\n", byteLength: 110 };
  assert.equal(await f.loadThread(), 2);
  assert.deepEqual(calls, [{ text: "new\n", start: 1 }]);
  assert.equal(f.state.posts[0], posts[0]);
  assert.equal(f.state.posts[1], appended);
  assert.equal(f.state.requestedFrames, 3);
});

test("Androidで保存位置の復元中は既存の描画待ちを維持し、復元できれば1フレーム短縮する", async () => {
  for (const restored of [false, true]) {
    const f = fixture(undefined, true, undefined, undefined, {
      platform: "android",
      restoreCompletedRef: { current: restored },
    });
    f.state.parsedCacheRequest = Promise.resolve(posts);
    f.state.cache = { datText: "old\n", byteLength: 100, posts };
    f.state.update = { mode: "full", datText: "new\n", byteLength: 100 };
    assert.equal(await f.loadThread(), 1);
    assert.equal(f.state.requestedFrames, restored ? 3 : 4);
  }
});

test("短い差分は既存レスを保持し、追加分のメタデータを初回反映までに揃える", async () => {
  for (const preserveVisiblePosts of [true, false]) {
    const f = fixture(async () => assert.fail("短い差分はnative解析を経由しない"), true, undefined, undefined, {
      platform: "android",
    });
    const appended = { index: 2, hash: "new", anchorTargets: [1], negativeWarningTargets: null };
    f.state.cache = { datText: "old\n", byteLength: 100, posts };
    f.state.parsedCacheRequest = Promise.resolve(posts);
    f.state.update = { mode: "partial", datText: "new\n", byteLength: 104 };
    f.state.parseDat = async (text, start, options) => {
      assert.equal(text, "new\n");
      assert.equal(start, 1);
      assert.equal(options.includeExpensiveMetadata, true);
      assert.equal(options.includeInitialLayoutHints, true);
      return [appended];
    };
    assert.equal(await f.loadThread({ preserveVisiblePosts }), 2);
    assert.equal(f.state.posts[0], posts[0]);
    assert.equal(f.state.posts[1], appended);
    if (!preserveVisiblePosts) assert.equal(f.state.requestedFrames, 6);
  }
});

test("大きい差分はnative解析を利用する", async () => {
  const datText = `${"x".repeat(8 * 1024)}\n`;
  const appended = { index: 2, hash: "new", anchorTargets: null, negativeWarningTargets: null };
  const f = fixture(async (text, start) => {
    assert.equal(text, datText);
    assert.equal(start, 1);
    return { posts: [appended] };
  }, true);
  f.state.cache = { datText: "old\n", byteLength: 100, posts };
  f.state.update = { mode: "partial", datText, byteLength: 100 + datText.length };
  assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 2);
  assert.equal(f.state.posts[1], appended);
});

test("先行DAT読込の失敗も解析キャッシュ待ち中に未処理rejectionを出さない", async () => {
  const parsed = deferred();
  const f = fixture(undefined, true);
  f.state.parsedCacheRequest = parsed.promise;
  f.state.cacheRequest = Promise.reject(new Error("DATファイル読取失敗"));
  const pending = f.loadThread();
  await new Promise((resolve) => setImmediate(resolve));
  parsed.resolve(null);
  assert.equal(await pending, 0);
  assert.equal(f.state.networkCalls, 1);
});

test("検証用DATの更新も世代管理を通り、既存セルを保持して通信せずレスを追加する", async () => {
  const seen = [];
  const f = fixture(
    async (text) => {
      seen.push(text);
      return {
        posts:
          text === "updated" ? [...posts.map((post) => ({ ...post })), { ...posts[0], index: 2, hash: "two" }] : posts,
      };
    },
    false,
    () => "updated",
  );
  await f.loadThread();
  const original = f.state.posts[0];
  assert.equal(f.runtime.displayedDatSourceRef.current.url, f.runtime.url);
  let count = 0;
  assert.equal(
    await f.loadThread({
      preserveVisiblePosts: true,
      onResponseCountResolved: (value) => {
        count = value;
      },
    }),
    2,
  );
  assert.equal(f.state.posts[0], original);
  assert.equal(count, 2);
  assert.deepEqual(seen, ["fixture DAT", "updated"]);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.cacheCalls, 0);
});

test("再現投稿も保存完了を待ってレスを公開し、自分のレスは一時状態から取得する", async () => {
  const persistence = deferred();
  const next = [...posts, { ...posts[0], index: 2, hash: "mine" }];
  const f = fixture(
    async () => ({ posts: next }),
    false,
    () => "posted DAT",
    {
      resolveOwnPostHashes: () => new Set(["mine"]),
    },
  );
  const pending = f.loadThread({ preserveVisiblePosts: true, ownPostPersistence: persistence.promise });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.posts.length, 0);
  persistence.resolve();
  assert.equal(await pending, 2);
  assert.deepEqual(f.state.ownPostHashes, new Set(["mine"]));
  assert.deepEqual(f.state.counts, [2]);
  assert.equal(f.state.networkCalls, 0);
  assert.equal(f.state.cacheCalls, 0);
  assert.equal(f.state.ownPostStorageCalls, 0);
});

test("URLから開いたスレッドのDATタイトルを画面と履歴へ反映する", async () => {
  const f = fixture(undefined, true);
  f.runtime.urlRef.current = f.runtime.url;
  f.runtime.titleRef.current = f.runtime.url;
  f.state.update = { mode: "full", byteLength: 100, datText: "名無し<><>日付<>本文<>取得タイトル\n" };
  assert.equal(await f.loadThread(), 1);
  assert.equal(f.state.datTitle.title, "取得タイトル");
  assert.equal(f.runtime.titleRef.current, "取得タイトル");
  assert.equal(f.state.history.at(-1).title, "取得タイトル");
  assert.deepEqual(f.state.parsedMemoryWrites, [{ datText: f.state.update.datText, posts }]);
});
test("解析中に別のスレッドへ移ったら、旧レスと既読線の更新を破棄する", async () => {
  const parsing = deferred();
  const pending = deferred();
  const f = fixture(async () => {
    parsing.resolve();
    return pending.promise;
  }, true);
  f.runtime.urlRef.current = f.runtime.url;
  f.state.update = { mode: "full", byteLength: 100, datText: "名無し<><>日付<>本文<>古いタイトル\n" };
  const resolved = [];
  const request = f.loadThread({ onResponseCountResolved: (count) => resolved.push(count) });
  await parsing.promise;
  f.runtime.urlRef.current = "another-thread";
  pending.resolve({ posts });
  assert.equal(await request, null);
  assert.deepEqual(resolved, []);
  assert.deepEqual(f.state.posts, []);
  assert.equal(f.state.datTitle, undefined);
  assert.equal(f.runtime.displayedDatSourceRef.current, null);
});

test("表示側が待機を要求している間は、取得済みのレスと既読境界を公開しない", async () => {
  const f = fixture(undefined, false, () => "updated");
  await f.loadThread();
  const entered = deferred();
  const footer = deferred();
  const counts = [];
  const previousPosts = f.state.posts;
  const update = f.loadThread({
    preserveVisiblePosts: true,
    waitForResponseDisplay: () => {
      entered.resolve();
      return footer.promise;
    },
    onResponseCountResolved: (count) => counts.push(count),
  });
  const first = await Promise.race([entered.promise.then(() => "waiting"), update.then(() => "published")]);
  assert.equal(first, "waiting");
  assert.equal(f.state.posts, previousPosts);
  assert.deepEqual(counts, []);
  footer.resolve();
  assert.equal(await update, 1);
  assert.deepEqual(counts, [1]);
});

test("件数通知から再取得が始まっても、取り消された旧レスを公開しない", async () => {
  const parsingNext = deferred();
  const nextResult = deferred();
  let parseCalls = 0;
  const nextPosts = [{ ...posts[0], hash: "latest" }];
  const f = fixture(async () => {
    if (++parseCalls === 1) return { posts };
    parsingNext.resolve();
    return nextResult.promise;
  });
  let nextRequest;
  const request = f.loadThread({
    onResponseCountResolved: () => {
      nextRequest = f.loadThread();
    },
  });
  await parsingNext.promise;
  assert.equal(await request, null);
  assert.deepEqual(f.state.posts, []);
  nextResult.resolve({ posts: nextPosts });
  assert.equal(await nextRequest, 1);
  assert.deepEqual(f.state.posts, nextPosts);
});

test("保存DATしか読めない場合もタイトルを復元して履歴へ渡す", async () => {
  const f = fixture(undefined, true);
  f.runtime.urlRef.current = f.runtime.url;
  f.runtime.parsedDatRef.current = posts;
  f.state.cache = { datText: "名無し<><>日付<>本文<>保存タイトル\n", byteLength: 100 };
  assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 1);
  assert.equal(f.state.datTitle.title, "保存タイトル");
  assert.equal(f.state.history.at(-1).title, "保存タイトル");
  assert.deepEqual(f.state.parsedMemoryWrites, [{ datText: f.state.cache.datText, posts }]);
});

for (const cached of [false, true]) {
  test(`通信失敗は接続不可を短く通知し、保存済みレスの表示を維持する（cache=${cached}）`, async () => {
    const f = fixture(undefined, true);
    f.state.networkFailure = new Error("取得に失敗しました (HTTP 503)");
    if (cached) {
      f.state.parsedCacheRequest = posts;
      f.state.cache = { datText: "saved\n", byteLength: 100, posts };
    }
    await f.loadThread();
    assert.equal(
      f.state.errors[0].summary,
      `スレッドに接続できませんでした${cached ? "。\n保存済みのレスを表示しています" : ""}`,
    );
    assert.match(f.state.errors[0].detail, /HTTP 503/);
    assert.equal(f.state.loading, false);
    if (cached) assert.equal(f.state.posts, posts);
  });
}

test("全文に短い追記がある場合はメモリと保存DATのどちらでも追記だけを補完済みで表示する", async () => {
  for (const memory of [true, false]) {
    const f = fixture(async () => assert.fail("先頭を再解析しない"), true, undefined, undefined, {
      platform: "android",
    });
    const prefix = { datText: "old\n", byteLength: 4, posts };
    if (memory) f.state.memoryPrefix = prefix;
    else f.state.cache = prefix;
    f.state.update = { mode: "full", datText: "old\nnew\n", byteLength: 8 };
    const appended = { index: 2, hash: "new", anchorTargets: [1], negativeWarningTargets: null };
    f.state.parseDat = async (text, start, options) => {
      assert.equal(text, "new\n");
      assert.equal(start, 1);
      assert.equal(options.includeExpensiveMetadata, true);
      return [appended];
    };
    assert.equal(await f.loadThread({ preserveVisiblePosts: true }), 2);
    assert.equal(f.state.posts[0], posts[0]);
    assert.equal(f.state.posts[1], appended);
  }
});

test("Androidの一括DATは先頭64件を先に表示し、残りだけを返信情報付きで復元する", async () => {
  const line = `${"本文".repeat(100)}\n`;
  const rows = Array.from({ length: 400 }, (_, i) => ({ ...posts[0], index: i + 1, hash: String(i) }));
  const url = "complete-dat";
  for (const skip of [
    {},
    { initialResponseNumber: 100 },
    { initialHighlightQuery: "検索" },
    { initialReadBoundaryResponseNumber: 7 },
    { storedReadPositionRef: { current: { url, position: { responseNumber: 200 } } } },
  ]) {
    const preview = !Object.keys(skip).length;
    const f = fixture(
      async (text, start, _signal, metadata) => {
        assert.equal(start, preview ? 64 : 0);
        assert.equal(text, line.repeat(rows.length - start));
        assert.equal(metadata, preview);
        assert.equal(f.state.posts.length, start);
        return { posts: rows.slice(start) };
      },
      false,
      undefined,
      undefined,
      {
        platform: "android",
        url,
        offlineDatText: line.repeat(rows.length),
        storedReadPositionRef: { current: { url, position: null } },
        ...skip,
      },
    );
    f.state.parseDat = async (text, start, options) => {
      assert.equal(start, 0);
      assert.equal(text, line.repeat(64));
      assert.equal(options.includeExpensiveMetadata, true);
      return rows.slice(0, 64);
    };
    assert.equal(await f.loadThread(), rows.length);
    assert.deepEqual(Array.from(f.state.posts), rows);
  }
});

test("通信失敗の後で途中解析が完了してもレスを公開しない", async () => {
  const started = deferred();
  const finish = deferred();
  const url = "lost-connection";
  const f = fixture(undefined, true, undefined, undefined, {
    url,
    platform: "android",
    initialCacheAbsent: true,
    storedReadPositionRef: { current: { url, position: null } },
  });
  f.state.parseDat = async () => {
    started.resolve();
    await finish.promise;
    return posts;
  };
  f.state.respond = async (onPreview) => {
    onPreview("one\n");
    await started.promise;
    throw new Error("通信断");
  };
  assert.equal(await f.loadThread(), 0);
  finish.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.errors.length, 1);
  assert.equal(f.state.posts.length, 0);
});

test("途中通知のないAndroidのHTTP全文でも受信後に先頭64件を再利用する", async () => {
  const url = "single-chunk";
  const line = `${"本文".repeat(100)}\n`;
  const rows = Array.from({ length: 400 }, (_, i) => ({ ...posts[0], index: i + 1, hash: String(i) }));
  const f = fixture(
    async (text, start) => {
      assert.equal(start, 64);
      assert.equal(f.state.posts.length, 64);
      assert.equal(text, line.repeat(336));
      return { posts: rows.slice(start) };
    },
    true,
    undefined,
    undefined,
    {
      url,
      platform: "android",
      initialCacheAbsent: true,
      storedReadPositionRef: { current: { url, position: null } },
    },
  );
  f.state.parseDat = async () => rows.slice(0, 64);
  f.state.respond = async () => ({ mode: "full", datText: line.repeat(400), byteLength: 240400 });
  assert.equal(await f.loadThread(), 400);
  assert.deepEqual(Array.from(f.state.posts), rows);
});

test("Webの長文DATは先頭の描画を待ち、表示通知が来なくても未解析部分だけで全文を完成する", async () => {
  const url = "web-preview";
  const line = `${"長".repeat(4095)}\n`;
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...posts[0], index: i + 1, hash: String(i) }));
  for (const visible of [true, false]) {
    const f = fixture(async () => null, true, undefined, undefined, {
      url,
      platform: "web",
      initialCacheAbsent: true,
      storedReadPositionRef: { current: { url, position: null } },
    });
    f.state.parseDat = async (text, start) => {
      if (!start) {
        assert.equal(text, line.repeat(4));
        if (visible)
          setImmediate(() => {
            f.runtime.initialContentVisibleUrlRef.current = url;
          });
        return rows.slice(0, 4);
      }
      assert.equal(start, 4);
      assert.equal(f.state.posts.length, 4);
      assert.equal(text, line.repeat(16));
      assert.ok(visible ? f.state.requestedFrames === 1 : f.state.requestedFrames > 1);
      return rows.slice(start);
    };
    f.state.respond = async () => ({ mode: "full", datText: line.repeat(20), byteLength: 245720 });
    assert.equal(await f.loadThread(), rows.length);
    assert.deepEqual(Array.from(f.state.posts), rows);
  }
});
