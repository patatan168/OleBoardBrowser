import assert from "node:assert/strict";
import test from "node:test";
import {
  createPullUpRefreshGesture,
  createPullUpResponseEndSnapshot,
  getPullUpScrollMetrics,
  isPullUpResponseEndUnchanged,
  measureResponseEndGeometry,
  observePullUpRefreshGesture,
  PULL_UP_REFRESH_DISTANCE,
  resolveCurrentRefreshReadBoundary,
  resolvePostedResponsePullUpAction,
  resolvePullUpRefreshRelease,
  resolvePullUpResponseEndGeometry,
  resolveRefreshReadBoundary,
  shouldEnablePullUpRefresh,
} from "./pullUpRefresh.ts";
import { runPullUpRefreshDiagnostics } from "./pullUpRefreshDiagnostics.ts";

test("同一末尾で再レイアウト世代だけが進んでも更新を取り消さない", () => {
  const geometry = {
    maximumOffset: 412822.48553466797,
    offset: 412733.32928466797,
    pullUpReady: true,
    responseEndReachable: true,
  };
  const start = createPullUpResponseEndSnapshot({ geometry, itemCount: 3000, modelRevision: 1 });
  const current = createPullUpResponseEndSnapshot({ geometry: { ...geometry }, itemCount: 3000, modelRevision: 1 });
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(412733.46875), start, 412733.46875);
  assert.equal(resolvePullUpRefreshRelease(gesture, current, 412821.1875).outcome, "refresh");
  // 実機の旧判定は実寸が同じでも、レイアウト世代15204→15293だけで更新を取り消した。
  assert.equal(
    resolvePullUpRefreshRelease(
      { ...gesture, responseEnd: { ...start, revision: 15204 } },
      { ...current, revision: 15293 },
      412821.1875,
    ).outcome,
    "recover",
  );
  assert.equal(createPullUpResponseEndSnapshot({ geometry, itemCount: 0, modelRevision: 1 }).ready, false);
});

test("開発者向けの擬似検証は再レイアウトを許可し、本当の末尾変更と引っ張り不足を拒否する", () => {
  const results = runPullUpRefreshDiagnostics();
  assert.deepEqual(
    results.map((result) => result.actual),
    ["refresh", "refresh", "recover", "recover", "recover", "settle"],
  );
  assert.ok(results.every((result) => result.passed));
});

const viewportHeight = 600;
const responseContentHeight = 2_000;
const baselineOffset = responseContentHeight - viewportHeight;

const settledEnd = { offset: baselineOffset, ready: true, revision: 7 };

test("ネイティブでDATを更新できる場合に引っ張り更新を許可する", () => {
  assert.equal(shouldEnablePullUpRefresh("android", false), true);
  assert.equal(shouldEnablePullUpRefresh("ios", false), true);
  assert.equal(shouldEnablePullUpRefresh("android", true), false);
  assert.equal(shouldEnablePullUpRefresh("web", false), false);
});

const responseEndGeometry = (overrides = {}) =>
  resolvePullUpResponseEndGeometry(
    measureResponseEndGeometry({
      correctionPending: false,
      footerHeight: PULL_UP_REFRESH_DISTANCE + 24,
      logicalCorrection: 0,
      nativeContentHeight: responseContentHeight + PULL_UP_REFRESH_DISTANCE + 24,
      responseContentHeight,
      tailLayoutReady: true,
      viewportHeight,
      ...overrides,
    }),
  );

test("nativeコンテンツ高に端数差があっても、末尾と更新距離へ到達できれば準備完了にする", () => {
  assert.deepEqual(responseEndGeometry({ nativeContentHeight: responseContentHeight + 87.25 }), {
    maximumOffset: baselineOffset + 87.25,
    offset: baselineOffset,
    pullUpReady: true,
    responseEndReachable: true,
  });
});

test("短いスレッドでもviewport後方に64px以上の実可動域があれば更新できる", () => {
  assert.deepEqual(
    responseEndGeometry({
      nativeContentHeight: viewportHeight + PULL_UP_REFRESH_DISTANCE + 24,
      responseContentHeight: 420,
    }),
    {
      maximumOffset: PULL_UP_REFRESH_DISTANCE + 24,
      offset: 0,
      pullUpReady: true,
      responseEndReachable: true,
    },
  );
});

test("更新可能と判定した寸法では、native最大位置まで引けば必ず更新が成立する", () => {
  const cases = [
    responseEndGeometry(),
    responseEndGeometry({ nativeContentHeight: responseContentHeight + 63 }),
    responseEndGeometry({ nativeContentHeight: responseContentHeight + 63.5 }),
    responseEndGeometry({
      nativeContentHeight: viewportHeight + PULL_UP_REFRESH_DISTANCE - 1,
      responseContentHeight: 420,
    }),
  ];
  for (const [index, geometry] of cases.entries()) {
    assert.equal(geometry.pullUpReady, true, `case ${index} must be ready`);
    const snapshot = { offset: geometry.offset, ready: true, revision: index + 1 };
    const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), snapshot, geometry.offset);
    assert.equal(
      resolvePullUpRefreshRelease(gesture, snapshot, geometry.maximumOffset).outcome,
      "refresh",
      `case ${index} must be committable`,
    );
  }
});

test("レス末尾へ届いても更新領域が64px未満なら、末尾補正だけを許可する", () => {
  assert.deepEqual(
    responseEndGeometry({
      footerHeight: PULL_UP_REFRESH_DISTANCE - 2,
      nativeContentHeight: responseContentHeight + PULL_UP_REFRESH_DISTANCE - 2,
    }),
    {
      maximumOffset: baselineOffset + PULL_UP_REFRESH_DISTANCE - 2,
      offset: baselineOffset,
      pullUpReady: false,
      responseEndReachable: true,
    },
  );
});

test("native側の可動域がレス末尾に届かない間は末尾補正を確定しない", () => {
  const geometry = responseEndGeometry({
    nativeContentHeight: responseContentHeight - 2,
  });
  assert.equal(geometry.maximumOffset, baselineOffset - 2);
  assert.equal(geometry.responseEndReachable, false);
  assert.equal(geometry.pullUpReady, false);
});

test("末尾セル未実測または高さ補正中は、可動域があっても更新を開始しない", () => {
  assert.equal(responseEndGeometry({ tailLayoutReady: false }).pullUpReady, false);
  assert.equal(responseEndGeometry({ correctionPending: true }).pullUpReady, false);
});

test("末尾より手前で始めても、同じドラッグで実測末尾を通過すれば更新を準備する", () => {
  const started = createPullUpRefreshGesture();
  const beforeEnd = observePullUpRefreshGesture(started, settledEnd, baselineOffset - 120);
  assert.deepEqual(beforeEnd, { pendingResponseEnd: null, responseEnd: null, startOffset: 0 });

  const reachedEnd = observePullUpRefreshGesture(beforeEnd, settledEnd, baselineOffset);
  assert.deepEqual(reachedEnd, { pendingResponseEnd: null, responseEnd: settledEnd, startOffset: 0 });
  assert.deepEqual(resolvePullUpRefreshRelease(reachedEnd, settledEnd, baselineOffset + PULL_UP_REFRESH_DISTANCE), {
    baselineOffset,
    outcome: "refresh",
    revealDistance: PULL_UP_REFRESH_DISTANCE,
  });
});

test("末尾レイアウトが未確定の間は通過扱いにせず、確定後の同じドラッグで観測する", () => {
  const started = createPullUpRefreshGesture();
  const pendingSnapshot = { ...settledEnd, ready: false };
  const pending = observePullUpRefreshGesture(started, pendingSnapshot, baselineOffset + 80);
  assert.deepEqual(pending, { pendingResponseEnd: pendingSnapshot, responseEnd: null, startOffset: 0 });
  assert.deepEqual(observePullUpRefreshGesture(pending, settledEnd, baselineOffset + 80), {
    pendingResponseEnd: null,
    responseEnd: settledEnd,
    startOffset: 0,
  });
});

test("未実測末尾から通常レス側へ離れた操作を末尾回復へ戻さない", () => {
  const pendingSnapshot = { ...settledEnd, ready: false };
  const pending = observePullUpRefreshGesture(
    createPullUpRefreshGesture(baselineOffset),
    pendingSnapshot,
    baselineOffset,
  );
  const movedAway = observePullUpRefreshGesture(pending, settledEnd, baselineOffset - 800);

  assert.deepEqual(movedAway, {
    pendingResponseEnd: null,
    responseEnd: null,
    startOffset: baselineOffset,
  });
  assert.deepEqual(resolvePullUpRefreshRelease(movedAway, settledEnd, baselineOffset - 800), {
    baselineOffset,
    outcome: "settle",
    revealDistance: 0,
  });
});

test("実測済み末尾から通常レス側へ離れた操作も末尾回復へ戻さない", () => {
  const observed = observePullUpRefreshGesture(createPullUpRefreshGesture(baselineOffset), settledEnd, baselineOffset);
  const movedAway = observePullUpRefreshGesture(observed, { ...settledEnd, revision: 8 }, baselineOffset - 800);

  assert.deepEqual(movedAway, {
    pendingResponseEnd: null,
    responseEnd: null,
    startOffset: baselineOffset,
  });
  assert.equal(
    resolvePullUpRefreshRelease(movedAway, { ...settledEnd, revision: 8 }, baselineOffset - 800).outcome,
    "settle",
  );
});

test("収納前に次のドラッグを始めても前回の引き量を感度判定へ加算しない", () => {
  const firstGesture = observePullUpRefreshGesture(
    createPullUpRefreshGesture(baselineOffset),
    settledEnd,
    baselineOffset,
  );
  assert.equal(resolvePullUpRefreshRelease(firstGesture, settledEnd, baselineOffset + 80, 160).outcome, "settle");

  const secondGesture = observePullUpRefreshGesture(
    createPullUpRefreshGesture(baselineOffset + 80),
    settledEnd,
    baselineOffset + 80,
  );
  assert.equal(resolvePullUpRefreshRelease(secondGesture, settledEnd, baselineOffset + 160, 160).outcome, "settle");
  assert.equal(resolvePullUpRefreshRelease(firstGesture, settledEnd, baselineOffset + 160, 160).outcome, "refresh");
});

test("残ったフッターから末尾へ戻り、指を離さず十分に引き直せば更新する", () => {
  for (const offset of [0, baselineOffset]) {
    const end = { ...settledEnd, offset };
    const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(offset + 40), end, offset + 40);
    assert.equal(resolvePullUpRefreshRelease(gesture, end, offset + 88).outcome, "settle");

    const returned = observePullUpRefreshGesture(gesture, end, Math.max(0, offset - 12));
    assert.equal(resolvePullUpRefreshRelease(returned, end, offset + 62).outcome, "settle");
    assert.equal(resolvePullUpRefreshRelease(returned, end, offset + 64).outcome, "refresh");
  }
});

test("フッターの途中まで戻して引き直す場合も今回の引き量で判定する", () => {
  const gesture = observePullUpRefreshGesture(
    createPullUpRefreshGesture(baselineOffset + 60),
    settledEnd,
    baselineOffset + 60,
  );
  const returned = observePullUpRefreshGesture(gesture, settledEnd, baselineOffset + 20);
  assert.equal(resolvePullUpRefreshRelease(returned, settledEnd, baselineOffset + 82).outcome, "settle");
  assert.equal(resolvePullUpRefreshRelease(returned, settledEnd, baselineOffset + 84).outcome, "refresh");
});

test("前回の余白にいる間に末尾が伸びただけでは引き直したとみなさない", () => {
  const initialOffset = baselineOffset + 36;
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(initialOffset), settledEnd, initialOffset);
  const grownEnd = { ...settledEnd, offset: initialOffset };
  const held = observePullUpRefreshGesture(gesture, grownEnd, initialOffset);
  assert.equal(resolvePullUpRefreshRelease(held, grownEnd, grownEnd.offset + 88).outcome, "recover");
});

test("末尾を通過しても更新距離未満なら通常末尾へ収納する", () => {
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), settledEnd, baselineOffset);
  assert.deepEqual(resolvePullUpRefreshRelease(gesture, settledEnd, baselineOffset + 62), {
    baselineOffset,
    outcome: "settle",
    revealDistance: 62,
  });
});

test("同じレス一覧で末尾セルの高さが変わっても、実測した両方の末尾から十分に引けば更新する", () => {
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(baselineOffset), settledEnd, baselineOffset);
  const tallerEnd = { ...settledEnd, offset: baselineOffset + 8 };
  const shorterEnd = { ...settledEnd, offset: baselineOffset - 18 };

  assert.deepEqual(resolvePullUpRefreshRelease(gesture, tallerEnd, baselineOffset + 88), {
    baselineOffset: tallerEnd.offset,
    outcome: "refresh",
    revealDistance: 80,
  });
  assert.equal(resolvePullUpRefreshRelease(gesture, tallerEnd, baselineOffset + 70).outcome, "recover");
  assert.equal(resolvePullUpRefreshRelease(gesture, shorterEnd, baselineOffset + 55).outcome, "recover");
  assert.equal(resolvePullUpRefreshRelease(gesture, shorterEnd, baselineOffset + 69).outcome, "refresh");
});

test("フッターが残っている位置から引く場合は、末尾の成長分でも反応距離を稼げない", () => {
  const startOffset = baselineOffset + 12;
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(startOffset), settledEnd, startOffset);
  const current = { ...settledEnd, offset: baselineOffset + 8 };
  assert.equal(resolvePullUpRefreshRelease(gesture, current, current.offset + 74).outcome, "recover");
  assert.equal(resolvePullUpRefreshRelease(gesture, current, current.offset + 75).outcome, "refresh");
});

test("到達可能判定と同じ1px許容で更新距離を成立させる", () => {
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), settledEnd, baselineOffset - 1);
  assert.deepEqual(resolvePullUpRefreshRelease(gesture, settledEnd, baselineOffset + 63), {
    baselineOffset,
    outcome: "refresh",
    revealDistance: 63,
  });
});

test("設定した反応距離まで引いた場合だけ更新を成立させる", () => {
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), settledEnd, baselineOffset);
  assert.equal(resolvePullUpRefreshRelease(gesture, settledEnd, baselineOffset + 159, 160).outcome, "refresh");
  assert.equal(resolvePullUpRefreshRelease(gesture, settledEnd, baselineOffset + 158, 160).outcome, "settle");
  assert.equal(
    responseEndGeometry({
      footerHeight: 160,
      nativeContentHeight: responseContentHeight + 160,
      pullUpDistance: 160,
    }).pullUpReady,
    true,
  );
  assert.equal(
    responseEndGeometry({
      footerHeight: 159,
      nativeContentHeight: responseContentHeight + 159,
      pullUpDistance: 160,
    }).pullUpReady,
    true,
  );
  assert.equal(
    responseEndGeometry({
      footerHeight: 158,
      nativeContentHeight: responseContentHeight + 158,
      pullUpDistance: 160,
    }).pullUpReady,
    false,
  );
});

test("末尾へ達した時点でレイアウト未確定なら、黙って収納せず最新末尾へ回復する", () => {
  const pendingSnapshot = { ...settledEnd, ready: false };
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), pendingSnapshot, baselineOffset + 80);
  assert.deepEqual(resolvePullUpRefreshRelease(gesture, pendingSnapshot, baselineOffset + 80), {
    baselineOffset,
    outcome: "recover",
    revealDistance: 80,
  });
});

test("末尾を通過していないドラッグは大きな開始許容値で更新扱いにしない", () => {
  assert.deepEqual(resolvePullUpRefreshRelease(createPullUpRefreshGesture(), settledEnd, baselineOffset - 1), {
    baselineOffset,
    outcome: "settle",
    revealDistance: 0,
  });
});

test("通常末尾では更新領域を表示済みと判定しない", () => {
  assert.deepEqual(getPullUpScrollMetrics({ contentOffsetY: baselineOffset, responseEndOffset: baselineOffset }), {
    baselineOffset,
    revealDistance: 0,
  });
});

test("通常末尾より上へ引き出した距離を計測する", () => {
  assert.deepEqual(
    getPullUpScrollMetrics({
      contentOffsetY: baselineOffset + PULL_UP_REFRESH_DISTANCE,
      responseEndOffset: baselineOffset,
    }),
    { baselineOffset, revealDistance: PULL_UP_REFRESH_DISTANCE },
  );
});

test("レスが画面より短い場合も負の位置を返さない", () => {
  assert.deepEqual(getPullUpScrollMetrics({ contentOffsetY: 0, responseEndOffset: -300 }), {
    baselineOffset: 0,
    revealDistance: 0,
  });
});

test("レスが画面より短くても画面高の後ろに更新領域があれば引き出せる", () => {
  assert.deepEqual(
    getPullUpScrollMetrics({
      contentOffsetY: PULL_UP_REFRESH_DISTANCE,
      responseEndOffset: 0,
    }),
    { baselineOffset: 0, revealDistance: PULL_UP_REFRESH_DISTANCE },
  );
});

test("古いnative寸法上の末尾では、最新レス末尾の通過を観測しない", () => {
  const oldNativeEndOffset = baselineOffset - 400;
  assert.deepEqual(observePullUpRefreshGesture(createPullUpRefreshGesture(), settledEnd, oldNativeEndOffset), {
    pendingResponseEnd: null,
    responseEnd: null,
    startOffset: 0,
  });
});

test("ドラッグ中にレス末尾の世代が変わった場合は更新を成立させない", () => {
  const start = { offset: baselineOffset, ready: true, revision: 7 };
  assert.equal(isPullUpResponseEndUnchanged(start, { ...start }), true);
  assert.equal(isPullUpResponseEndUnchanged(start, { ...start, revision: 8 }), false);
  assert.equal(isPullUpResponseEndUnchanged(start, { ...start, ready: false }), false);
  assert.equal(isPullUpResponseEndUnchanged(start, { ...start, offset: baselineOffset + 1 }), false);
  const gesture = { pendingResponseEnd: null, responseEnd: start };
  assert.deepEqual(resolvePullUpRefreshRelease(gesture, { ...start, revision: 8 }, baselineOffset + 64), {
    baselineOffset,
    outcome: "recover",
    revealDistance: 64,
  });
});

test("投稿レスの取得再試行中は通常の引っ張り更新を始めない", () => {
  assert.equal(
    resolvePostedResponsePullUpAction({
      currentPhase: "waiting",
      retryActive: true,
      startedWithIntent: true,
    }),
    "suppress",
  );
});

test("ドラッグ中に投稿レスが観測された場合は通常更新ではなく末尾追従へ戻す", () => {
  assert.equal(
    resolvePostedResponsePullUpAction({
      currentPhase: "observed",
      retryActive: false,
      startedWithIntent: true,
    }),
    "resume-end",
  );
});

test("投稿待ちが終了した後の新しいドラッグは通常の引っ張り更新を許可する", () => {
  assert.equal(
    resolvePostedResponsePullUpAction({
      currentPhase: "waiting",
      retryActive: false,
      startedWithIntent: true,
    }),
    "allow",
  );
  assert.equal(
    resolvePostedResponsePullUpAction({
      currentPhase: null,
      retryActive: false,
      startedWithIntent: false,
    }),
    "allow",
  );
});

test("更新後に末尾へ移動する場合は、新しい末尾まで既読にする", () => {
  assert.equal(resolveRefreshReadBoundary("latest", 100, 105, 80), 105);
  assert.equal(resolveRefreshReadBoundary("latest", 100, 100, 80), 100);
});

test("引っ張り更新では移動設定にかかわらず更新前の末尾を既読境界にする", () => {
  assert.equal(resolveRefreshReadBoundary("stay", 100, 105, 80, 100), 100);
  assert.equal(resolveRefreshReadBoundary("latest", 100, 105, 80, 100), 100);
});

test("フッターの収納を待つ間に別の更新が追記しても、引っ張った時点の旧末尾を使う", () => {
  assert.equal(resolveRefreshReadBoundary("stay", 105, 108, 100, 100), 100);
  assert.equal(resolveRefreshReadBoundary("latest", 105, 108, 100, 100), 100);
});

test("引っ張り更新でレス数が減った場合は存在する末尾へ境界を戻す", () => {
  assert.equal(resolveRefreshReadBoundary("stay", 100, 90, 80, 100), 90);
});

test("現在位置を保つ場合は、更新前に読んでいた位置を維持する", () => {
  assert.equal(resolveRefreshReadBoundary("stay", 100, 105, 80), 80);
  assert.equal(resolveRefreshReadBoundary("stay", 100, 100, 100), 100);
});

test("レス数が減った場合は、存在する新しい末尾まで既読位置を戻す", () => {
  assert.equal(resolveRefreshReadBoundary("stay", 100, 90, 95), 90);
});

test("通常更新は保存済み境界より現在見えている位置を優先する", () => {
  assert.equal(resolveCurrentRefreshReadBoundary(130, 120, 100), 120);
  assert.equal(resolveCurrentRefreshReadBoundary(130, 80, 100), 80);
});

test("通常更新の可視情報がまだなければ保存済み境界へフォールバックする", () => {
  assert.equal(resolveCurrentRefreshReadBoundary(130, 0, 100), 100);
  assert.equal(resolveCurrentRefreshReadBoundary(90, 0, 100), 90);
});
