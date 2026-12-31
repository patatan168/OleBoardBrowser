/** nativeの可動域とフッター収納の競合を、実際のcallbackを実行して検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import {
  createPostedResponseEndSessionState,
  reducePostedResponseEndSession,
} from "../../functions/thread/postedResponseEndSession.ts";
import {
  createPullUpRefreshGesture,
  getPullUpScrollMetrics,
  measureResponseEndGeometry,
  observePullUpRefreshGesture,
  PULL_UP_RESPONSE_END_TOLERANCE,
  resolveCurrentRefreshReadBoundary,
  resolvePostedResponsePullUpAction,
  resolvePullUpRefreshRelease,
  resolvePullUpResponseEndGeometry,
  resolveRefreshReadBoundary,
} from "../../functions/thread/pullUpRefresh.ts";
import {
  createScrollGestureLifecycleState,
  reduceScrollGestureLifecycle,
} from "../../functions/thread/scrollGestureLifecycle.ts";

/** コメントや書式へ依存せずASTから対象のcallbackを読み、制御可能な画面境界で実行する。 */
function loadCallback(path, name, globals) {
  const source = ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name)
      initializer = node.initializer.getText(source);
    if (ts.isMethodDeclaration(node) && node.name.getText(source) === name)
      initializer = `({${node.getText(source)}}).${name}`;
    if (ts.isFunctionExpression(node) && node.name?.text === name) initializer = node.getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!initializer) throw Error(`callback missing: ${name}`);
  const output = ts.transpileModule(`const callback = ${initializer}; callback;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return runInNewContext(output, { useCallback: (run) => run, ...globals });
}

test("検索結果の途中から末尾を越える同じドラッグで引っ張り更新できる", () => {
  const snapshot = { offset: 1000, ready: true, revision: 2 };
  const pullUpGestureRef = { current: null };
  const begin = loadCallback("./useThreadNavigation.tsx", "handleThreadScrollBegin", {
    beginThreadScrollGesture: (enabled, offset) => {
      pullUpGestureRef.current = enabled ? createPullUpRefreshGesture(offset) : null;
      return enabled;
    },
    listRef: { current: { getResponseEndSnapshot: () => snapshot } },
    observePullUpRefreshGesture,
    pullUpGestureRef,
    pullUpRefreshEnabled: true,
    searchActive: true,
  });

  begin({ nativeEvent: { contentOffset: { y: 940 } } });
  assert.equal(pullUpGestureRef.current?.startOffset, 940);
  assert.equal(resolvePullUpRefreshRelease(pullUpGestureRef.current, snapshot, 1040).outcome, "settle");
  assert.equal(resolvePullUpRefreshRelease(pullUpGestureRef.current, snapshot, 1064).outcome, "refresh");
});

/** 再試行中に指を置いた場合も含め、ネイティブ離指後の即時再接触を再生する。 */
function finishQualifiedPullUpBeforeRetouch(postedSessionId, retryActiveAtStart = false, postInSearch = false) {
  const snapshot = { offset: 1000, ready: true, revision: 2 };
  const contentOffsetY = 1088;
  const scrollGestureLifecycleRef = { current: createScrollGestureLifecycleState() };
  const postedResponseEndSessionRef = {
    current: { ...createPostedResponseEndSessionState(), nextSessionId: postedSessionId ?? 1 },
  };
  const dispatchPostedEvent = (event) => {
    postedResponseEndSessionRef.current = reducePostedResponseEndSession(
      postedResponseEndSessionRef.current,
      event,
    ).state;
  };
  const finishRetry = () => dispatchPostedEvent({ sessionId: postedSessionId, type: "post-refresh-ended" });
  if (postedSessionId !== null) {
    if (postInSearch) dispatchPostedEvent({ type: "search-pause-changed", paused: true });
    dispatchPostedEvent({
      currentResponseCount: 24,
      type: "post-accepted",
      url: "https://example.com/test/read.cgi/a/1/",
    });
    if (postInSearch && !retryActiveAtStart) {
      dispatchPostedEvent({
        type: "response-observed",
        sessionId: postedSessionId,
        responseCount: 25,
        url: postedResponseEndSessionRef.current.session.url,
      });
    } else if (!retryActiveAtStart) finishRetry();
  }
  const finished = [];
  const dispatchScrollGestureEvent = (event) => {
    const next = reduceScrollGestureLifecycle(scrollGestureLifecycleRef.current, event);
    scrollGestureLifecycleRef.current = next.state;
    finished.push(...next.effects.filter((effect) => effect.type === "FINISH"));
  };
  const pullUpGestureRef = { current: null };
  const noop = () => {};
  const beginThreadScrollGesture = loadCallback("./useThreadNavigation.tsx", "beginThreadScrollGesture", {
    clearTimer: noop,
    createPullUpRefreshGesture,
    dispatchScrollGestureEvent,
    handleListMomentumBegin: noop,
    pendingLatestJumpOwnerRef: { current: "latest-jump" },
    pendingLatestJumpRef: { current: false },
    postedResponseDispatchRef: { current: dispatchPostedEvent },
    postedResponseEndSessionRef,
    postedResponseGestureSessionIdRef: { current: null },
    pullUpGestureRef,
    pullUpFooterRecovery: { cancel() {} },
    refreshLayoutFrameRef: { current: null },
    resolvePostedResponsePullUpAction,
  });
  const begin = loadCallback("./useThreadNavigation.tsx", "handleThreadScrollBegin", {
    beginThreadScrollGesture,
    listRef: { current: { getResponseEndSnapshot: () => snapshot } },
    observePullUpRefreshGesture,
    pullUpGestureRef,
    pullUpRefreshEnabled: true,
  });
  const end = loadCallback("./useThreadNavigation.tsx", "handleThreadScrollEnd", {
    dispatchScrollGestureEvent,
    getPullUpReleaseAtOffset: (offset) => resolvePullUpRefreshRelease(pullUpGestureRef.current, snapshot, offset),
    pullUpGestureRef,
    scrollGestureLifecycleRef,
  });

  begin({ nativeEvent: { contentOffset: { y: 1000 } } });
  if (retryActiveAtStart) finishRetry();
  end({ nativeEvent: { contentOffset: { y: contentOffsetY } } });
  dispatchScrollGestureEvent({ type: "MOMENTUM_BEGIN" });
  dispatchScrollGestureEvent({ type: "TOUCH_START" });
  dispatchScrollGestureEvent({ type: "MOMENTUM_END", offset: contentOffsetY });
  dispatchScrollGestureEvent({ type: "TOUCH_RELEASE" });
  return finished;
}

test("反応距離に達して離した操作は、直後に指を置き直しても一度だけ更新する", () => {
  for (const postedSessionId of [null, 7]) {
    const finished = finishQualifiedPullUpBeforeRetouch(postedSessionId);
    assert.equal(finished.length, 1, String(postedSessionId));
    assert.equal(finished[0].postedSessionId, postedSessionId);
    assert.equal(finished[0].pullUpRelease?.outcome, "refresh");
  }
});

test("ドラッグ中に投稿後の再試行が終わったら、離指時に一度だけ更新を確定する", () => {
  const finished = finishQualifiedPullUpBeforeRetouch(7, true);
  assert.equal(finished.length, 1);
  assert.equal(finished[0].pullUpRelease?.outcome, "refresh");
});

test("検索中の投稿が反映された後は、検索結果の引っ張り更新を投稿追従が占有しない", () => {
  const [release] = finishQualifiedPullUpBeforeRetouch(7, false, true);
  assert.equal(release.postedSessionId, null);
  assert.equal(release.pullUpRelease.outcome, "refresh");
});

test("離指時に投稿後の取得中は更新を抑え、反映後は検索一覧の更新を許可する", () => {
  const effect = finishQualifiedPullUpBeforeRetouch(7)[0];
  for (const [phase, postRefreshActive, searchPaused, allowRefresh] of [
    ["waiting", true, false, false],
    ["waiting", false, false, true],
    ["waiting", true, true, false],
    ["observed", false, true, true],
    ["observed", false, false, false],
  ]) {
    const noop = () => {};
    const settle = loadCallback("./useThreadNavigation.tsx", "settlePostedResponseEndGesture", {
      postedResponseEndSessionRef: { current: { searchPaused, session: { id: 7, phase, postRefreshActive } } },
      postedResponseGestureSessionIdRef: { current: 7 },
      postedResponseDispatchRef: { current: noop },
      genericContentEndRuntimeRef: { current: null },
      pullUpGestureRef: { current: null },
      pullUpRevealDistanceRef: { current: 88 },
      resolvePostedResponsePullUpAction,
      finishListScrollActivity: noop,
      scrollToLatestResponse: noop,
    });
    const releases = [];
    const finish = loadCallback("./useThreadNavigation.tsx", "finishScrollGesture", {
      listRef: { current: null },
      settlePostedResponseEndGesture: settle,
      finishPullUpScrollRelease: (offset, release) => releases.push([offset, release.outcome]),
      handleListScrollEnd: noop,
      releasePullUpDisplay: noop,
    });
    finish(effect);
    assert.deepEqual(releases, allowRefresh ? [[1088, "refresh"]] : []);
  }
});

test("検索結果を引いている途中に投稿が反映されても、そのドラッグの開始位置と引き量を保つ", () => {
  const pullUpGestureRef = { current: createPullUpRefreshGesture(1000) };
  const gesture = pullUpGestureRef.current;
  const pullUpRevealDistanceRef = { current: 70 };
  const noop = () => {};
  const prepare = loadCallback("./useThreadScreenCore.ts", "preparePostedResponseEndNavigation", {
    postedResponseEndSessionRef: { current: { searchPaused: true } },
    clearTimer: noop,
    discardReadPositionSave: noop,
    interruptInitialEndRestoreAtCurrentPosition: noop,
    pendingFirstJumpRef: { current: false },
    genericContentEndRuntimeRef: { current: null },
    pullUpFooterRecovery: { cancel() {} },
    pullUpGestureRef,
    pullUpRevealDistanceRef,
  });
  prepare();
  assert.equal(pullUpGestureRef.current, gesture);
  assert.equal(pullUpRevealDistanceRef.current, 70);
});

test("公開待ちは引っ張り領域がある間だけ登録し、取消や収納後には待機を残さない", async () => {
  for (const cancelled of [false, true]) {
    const gateRef = { current: null };
    const distanceRef = { current: 0 };
    const controller = new AbortController();
    const waitForDisplay = loadCallback("./useThreadNavigation.tsx", "waitForPullUpDisplay", {
      PULL_UP_RESPONSE_END_TOLERANCE,
      pullUpDisplayWaitRef: gateRef,
      pullUpGestureRef: { current: {} },
      postedResponseGestureSessionIdRef: { current: null },
      pullUpRevealDistanceRef: distanceRef,
    });
    const release = loadCallback("./useThreadNavigation.tsx", "releasePullUpDisplay", {
      pullUpDisplayWaitRef: gateRef,
    });
    assert.equal(waitForDisplay(controller.signal), undefined);
    distanceRef.current = 88;
    const ready = waitForDisplay(controller.signal);
    const waiting = gateRef.current;
    assert.equal(waiting.resume.size, 1);
    if (cancelled) controller.abort();
    else release();
    await ready;
    assert.equal(waiting.resume.size, 0);
    release();
    assert.equal(gateRef.current, null);
  }
});

test("引っ張り更新はフッターの収納を確認してから一度だけ開始し、その間の中断を尊重する", async () => {
  for (const outcome of ["settled", "interrupted", "superseded", "active-refresh"]) {
    const calls = [];
    const refreshGenerationRef = { current: 1 };
    const pendingRefresh = outcome === "active-refresh" ? { url: "fixture", position: "latest" } : null;
    const pendingRefreshRef = { current: pendingRefresh };
    const pullUpDisplayWaitRef = { current: null };
    const releases = [];
    const { promise, resolve } = Promise.withResolvers();
    const finish = loadCallback("./useThreadNavigation.tsx", "finishPullUpScrollRelease", {
      traceThreadLayout() {},
      PULL_UP_RESPONSE_END_TOLERANCE,
      pendingRefreshRef,
      pullUpDisplayWaitRef,
      releasePullUpDisplay: (wait) => releases.push(wait),
      pendingLatestJumpOwnerRef: { current: "refresh-latest" },
      pendingLatestJumpRef: { current: true },
      urlRef: { current: "fixture" },
      finishListScrollActivity() {},
      handleListScrollEnd() {},
      getPullUpReleaseAtOffset() {},
      scrollToLatestResponse() {},
      settlePullUpFooter() {},
      refreshResponses: (...args) => calls.push(args),
      refreshGenerationRef,
      listRef: {
        current: {
          settlePullUpRefresh: () => promise,
          getContentEndNavigationSnapshot: () => ({ status: "interrupted" }),
        },
      },
      pullUpGestureRef: { current: null },
      pullUpRevealDistanceRef: { current: 0 },
      interactionSettings: { refreshPosition: "stay" },
      parsedDatRef: { current: Array(24) },
    });
    finish(1088, { baselineOffset: 1000, revealDistance: 88, outcome: "refresh" });
    assert.deepEqual(calls, []);
    if (outcome === "superseded") refreshGenerationRef.current++;
    resolve(outcome !== "interrupted");
    await promise;
    assert.deepEqual(calls, outcome === "settled" ? [["stay", 24]] : []);
    assert.deepEqual(releases, [pullUpDisplayWaitRef.current]);
    if (pendingRefresh) assert.deepEqual(pendingRefresh, { url: "fixture", position: "stay", pullUpReadBoundary: 24 });
  }
});

test("更新結果を取得できなければ、その更新が予約した末尾移動だけを取り消す", async () => {
  for (const outcome of ["failure", "success", "new-jump", "appended-during-settle", "user-drag"]) {
    const noop = () => {};
    const pendingLatestJumpRef = { current: false };
    const pendingLatestJumpOwnerRef = { current: "latest-jump" };
    const refreshingRef = { current: false };
    const layoutChanges = [];
    let beginScroll;
    const refresh = loadCallback("./useThreadNavigation.tsx", "refreshResponses", {
      applyTreeUpdate: noop,
      cancelActiveScrollGesture: noop,
      pendingRefreshRef: { current: null },
      waitForPullUpDisplay: noop,
      interruptInitialEndRestoreAtCurrentPosition: noop,
      loadThread: async ({ onResponseCountResolved }) => {
        assert.equal(pendingLatestJumpRef.current, true);
        assert.equal(pendingLatestJumpOwnerRef.current, "refresh-latest");
        if (outcome === "success") onResponseCountResolved(24);
        if (outcome === "appended-during-settle") onResponseCountResolved(26);
        if (outcome === "user-drag") {
          beginScroll(false, 400);
          onResponseCountResolved(25);
        }
        if (outcome === "new-jump") pendingLatestJumpOwnerRef.current = "latest-jump";
        // 失敗時も保存済みのレス件数は返る。
        return 24;
      },
      offline: false,
      layoutTestRefreshDat: undefined,
      settleRefreshLayout: noop,
      storedReadPosition: null,
      displayedDatSourceRef: { current: { url: "fixture" } },
      setRefreshedReadBoundaryResponseNumber: (number) => layoutChanges.push(number),
      parsedDatRef: { current: Array(outcome === "appended-during-settle" ? 25 : 24) },
      setRefreshNotice: noop,
      searchReturnPositionRef: { current: null },
      postedResponseDispatchRef: { current: noop },
      listRef: {
        current: {
          interruptContentEndRequest: noop,
          preserveViewportEndOnRefresh: () => layoutChanges.push("capture"),
        },
      },
      refreshingRef,
      urlRef: { current: "fixture" },
      pendingReadPositionRef: { current: null },
      refreshNoticeIdRef: { current: 0 },
      postRefreshTimerRef: { current: null },
      refreshLayoutFrameRef: { current: null },
      pendingLatestJumpOwnerRef,
      setRefreshing: noop,
      pendingLatestJumpRef,
      refreshGenerationRef: { current: 0 },
      pendingFirstJumpRef: { current: false },
      getLastBodyVisibleResponseNumber: () => 20,
      onResponseCountChange: noop,
      resolveCurrentRefreshReadBoundary,
      resolveRefreshReadBoundary,
      clearTimer: noop,
    });

    beginScroll = loadCallback("./useThreadNavigation.tsx", "beginThreadScrollGesture", {
      pendingLatestJumpRef,
      pendingLatestJumpOwnerRef,
      postedResponseEndSessionRef: { current: { session: null } },
      postedResponseGestureSessionIdRef: { current: null },
      postedResponseDispatchRef: { current: noop },
      dispatchScrollGestureEvent: noop,
      pullUpGestureRef: { current: null },
      handleListMomentumBegin: noop,
      pullUpFooterRecovery: { cancel() {} },
      refreshLayoutFrameRef: { current: null },
      clearTimer: noop,
    });
    await refresh("latest", outcome === "user-drag" ? undefined : 24);
    assert.equal(refreshingRef.current, false);
    if (outcome === "user-drag") {
      assert.deepEqual(layoutChanges, ["capture", 20]);
    } else {
      assert.deepEqual(layoutChanges, ["success", "appended-during-settle"].includes(outcome) ? ["capture", 24] : []);
    }
    assert.equal(pendingLatestJumpRef.current, !["failure", "user-drag"].includes(outcome));
  }
});

test("途中のスクロールでは末尾の実測を照会せず、到達と戻りは従来通り観測する", () => {
  const snapshot = { offset: 1000, ready: true, revision: 2 };
  const gesture = createPullUpRefreshGesture(100);
  const pullUpGestureRef = { current: gesture };
  const scrollOffsetRef = { current: 0 };
  const listContentHeightRef = { current: 0 };
  let reads = 0;
  const noop = () => {};
  const scroll = loadCallback("./useThreadScrollController.ts", "handleListScroll", {
    Date,
    Platform: { OS: "android" },
    cancelIdleReadPositionFlush: noop,
    dispatchScrollGestureEvent: noop,
    updateActivityScrollbarMetrics: noop,
    EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE: 200,
    scrollMotionRef: { current: { offset: 0, measuredAt: 0 } },
    pullUpGestureRef,
    pullUpRevealDistanceRef: { current: 0 },
    scrollOffsetRef,
    listContentHeightRef,
    listViewportHeightRef: { current: 0 },
    getPullUpScrollMetrics,
    observePullUpRefreshGesture,
    PULL_UP_RESPONSE_END_TOLERANCE,
    listRef: {
      current: {
        getResponseEndOffset: () => snapshot.offset,
        getResponseEndSnapshot: () => {
          reads += 1;
          return snapshot;
        },
      },
    },
  });
  const move = (y) =>
    scroll({
      nativeEvent: { contentOffset: { y }, contentSize: { height: 1580 }, layoutMeasurement: { height: 500 } },
    });
  move(900);
  assert.equal(reads, 0);
  assert.equal(scrollOffsetRef.current, 900);
  assert.equal(listContentHeightRef.current, 1500);
  assert.equal(pullUpGestureRef.current, gesture);
  move(1020);
  assert.equal(reads, 1);
  assert.equal(scrollOffsetRef.current, 1000);
  assert.equal(pullUpGestureRef.current.responseEnd, snapshot);
  move(900);
  assert.equal(reads, 2);
  assert.equal(pullUpGestureRef.current.responseEnd, null);
  pullUpGestureRef.current = null;
  move(1020);
  assert.equal(reads, 2, "つまみの移動ではフッターの実測を照会しない");
});

test("末尾へ到達できる実寸なら描画待ちだけで更新を禁止せず、未反映補正があれば待つ", () => {
  const itemCorrection = { current: null };
  const boundaryLayouts = new Map();
  const getGeometry = loadCallback("./ThreadVirtualizedList.tsx", "getResponseEndGeometry", {
    modelRef: {
      current: {
        totalHeight: 2000,
        length: 20,
        indexAtOffset: () => 14,
        isRangeMeasured: () => true,
        isRangeLayoutObserved: () => true,
      },
    },
    viewportHeightRef: { current: 600 },
    getResponseEndOffset: () => 1400,
    layoutCommitFrameRef: { current: 123 },
    pendingBoundaryLayoutsRef: { current: boundaryLayouts },
    pendingItemContentCorrectionRef: itemCorrection,
    correctionDebtRef: { current: 0 },
    nativeContentHeightRef: { current: 2088 },
    footerHeightRef: { current: 88 },
    pullUpRefreshDistance: 64,
    CONTENT_BOTTOM_PADDING: 0,
    measureResponseEndGeometry,
  });
  assert.equal(resolvePullUpResponseEndGeometry(getGeometry().navigationGeometry).pullUpReady, true);
  itemCorrection.current = { itemKey: "19", bodyDelta: 18 };
  assert.equal(resolvePullUpResponseEndGeometry(getGeometry().navigationGeometry).pullUpReady, false);
  itemCorrection.current = null;
  boundaryLayouts.set("19", { delta: 18, applyLayout: () => true });
  assert.equal(resolvePullUpResponseEndGeometry(getGeometry().navigationGeometry).pullUpReady, false);
});
/** 収納を要求した直後に末尾の再計測や新しい操作が割り込む状況を再現する。 */
function createFooterRecovery() {
  const state = { end: 1000, ready: true, requestId: null, status: "idle", target: 1088 };
  const lastNativePhysicalOffsetRef = { current: 1088 };
  const scrollGestureLifecycleRef = { current: createScrollGestureLifecycleState() };
  const offsets = [];
  const timers = [];
  const restorePullUpFooter = loadCallback("./ThreadVirtualizedList.tsx", "restorePullUpFooter", {
    anchorRequestRef: { current: null },
    continuousProgrammaticScrollRef: { current: false },
    correctionDebtRef: { current: 0 },
    itemPositionTransitionSuppressionRef: { current: false },
    lastNativePhysicalOffsetRef,
    getLogicalOffset: () => state.target,
    getResponseEndState: () => state,
    getResponseEndOffset: () => state.end,
    getResponseEndGeometry: () => ({
      navigationGeometry: {
        layoutReady: state.ready,
        correctionPending: false,
        endOffset: state.end,
        maximumOffset: state.end + 52,
        footerHeight: 52,
      },
    }),
    resolvePullUpResponseEndGeometry,
    PULL_UP_RESPONSE_END_TOLERANCE,
    scrollToLogicalOffset: (offset, animated, reflectBeforeNative, synchronizeLayout) => {
      assert.equal(animated, false);
      assert.equal(reflectBeforeNative, false);
      assert.equal(synchronizeLayout, true);
      offsets.push(offset);
    },
  });
  const { createPullUpFooterRecovery } = loadTypeScriptModule(
    new URL("./pullUpFooterRecovery.ts", import.meta.url),
    {},
    {
      clearTimeout: () => {},
      setTimeout: (run) => {
        timers.push(run);
        return run;
      },
    },
  );
  const recovery = createPullUpFooterRecovery();
  const listRef = { current: { listId: Symbol(), restorePullUpFooter, getContentEndNavigationSnapshot: () => state } };
  const settle = (immediate) => recovery.schedule(listRef, scrollGestureLifecycleRef, immediate);
  return {
    listRef,
    cancel: recovery.cancel,
    settle,
    state,
    offsets,
    timers,
    lastNativePhysicalOffsetRef,
    scrollGestureLifecycleRef,
  };
}

test("末尾の再計測中は待機し、実測後に残った余白だけを最新座標で収納する", () => {
  const { settle, state, offsets, timers, lastNativePhysicalOffsetRef } = createFooterRecovery();
  settle(true);
  state.ready = false;
  timers.shift()();
  assert.deepEqual(offsets, [1000]);
  state.ready = true;
  state.end = 1034;
  timers.shift()();
  assert.deepEqual(offsets, [1000, 1034]);
  lastNativePhysicalOffsetRef.current = 1034;
  timers.shift()();
  assert.equal(timers.length, 0);
  assert.deepEqual(offsets, [1000, 1034]);
});

test("遅れた通知はまとめて処理し、収納確認が届かなくても再試行を打ち切る", () => {
  const { settle, timers, offsets } = createFooterRecovery();
  settle();
  settle();
  assert.equal(timers.length, 1);
  for (let i = 0; i < 5; i++) timers.shift()();
  assert.equal(timers.length, 0);
  assert.equal(offsets.length, 5);
});

for (const change of ["request", "touch", "moved", "appended", "seeking"]) {
  test(`フッター収納が新しい操作や新着を巻き戻さない (${change})`, () => {
    const { settle, state, timers, offsets, scrollGestureLifecycleRef } = createFooterRecovery();
    settle();
    if (change === "request") state.requestId = 7;
    if (change === "touch")
      scrollGestureLifecycleRef.current = { ...scrollGestureLifecycleRef.current, touchActive: true };
    if (change === "moved") state.target = 700;
    if (change === "appended") state.end = 1200;
    if (change === "seeking") state.status = "seeking";
    timers.shift()();
    assert.deepEqual(offsets, []);
    assert.equal(timers.length, 0);
  });
}

test("末尾追従のない検索切替では、確認済みのスクロール座標を失わない", () => {
  const path = "./ThreadVirtualizedList.tsx";
  let state = { status: "idle", requestId: null, nativeObservationFresh: false };
  const nativeObservationFreshRef = { current: true };
  const isContentEndNavigationActive = loadCallback(path, "isContentEndNavigationActive", {
    getResponseEndState: () => state,
  });
  const notify = loadCallback(path, "onStateChange", {
    isContentEndNavigationActive,
    nativeObservationFreshRef,
    onContentEndNavigationSnapshotChange: undefined,
    isExplicitEndpointJumpOwner: () => false,
  });
  notify(state);
  assert.equal(nativeObservationFreshRef.current, true);
  state = { ...state, requestId: 1, status: "seeking" };
  notify(state);
  assert.equal(nativeObservationFreshRef.current, false);
  state = { ...state, status: "settled", nativeObservationFresh: true };
  notify(state);
  assert.equal(nativeObservationFreshRef.current, true);
  state = { ...state, status: "interrupted", nativeObservationFresh: false };
  notify(state);
  assert.equal(nativeObservationFreshRef.current, true);
});

test("取り消したタイマーが遅れて発火しても新しい収納予約は一つだけ残る", () => {
  const { settle, cancel, offsets, timers } = createFooterRecovery();
  settle();
  cancel();
  settle();
  timers.shift()();
  settle();
  assert.deepEqual(offsets, []);
  assert.equal(timers.length, 1);
  timers.shift()();
  assert.deepEqual(offsets, [1000]);
});

test("再描画では余白の収納を継続し、別の一覧に切り替わったら古い予約を破棄する", () => {
  const { settle, listRef, timers, offsets } = createFooterRecovery();
  settle();
  listRef.current = { ...listRef.current };
  timers.shift()();
  assert.deepEqual(offsets, [1000]);
  listRef.current = { ...listRef.current, listId: Symbol() };
  settle();
  assert.equal(timers.length, 2);
  timers.shift()();
  assert.deepEqual(offsets, [1000]);
  timers.shift()();
  assert.deepEqual(offsets, [1000, 1000]);
});
