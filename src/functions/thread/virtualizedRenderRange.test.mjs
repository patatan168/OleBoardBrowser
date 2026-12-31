import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateVirtualizedDrawRange,
  calculateVirtualizedRenderRange,
  clampVirtualizedOffsetWithinItem,
  clampVirtualizedRenderRange,
  EMPTY_VIRTUALIZED_RENDER_RANGE,
  expandVirtualizedRenderRange,
  getAdaptiveVirtualizedDrawDistance,
  getDirectionalVirtualizedPriorityRange,
  getEndpointJumpRenderDrawDistance,
  getInitialItemViewPosition,
  getInitialMountRenderDrawDistance,
  getMountLayoutMinimumHeight,
  getPopupMountRange,
  getRemountLayoutMinimumHeight,
  getThreadVirtualizedWindowMinimumReserve,
  getVirtualizedScrollVelocity,
  hasFixedHeightAdjustmentChanged,
  mergeVirtualizedRenderRanges,
  resolveReusedItemHeightWithFixedAdjustment,
  resolveVirtualizedTransitionRenderRanges,
  resolveVirtualizedViewportHeight,
  resolveVirtualizedWindowRange,
  retargetEndpointJumpRender,
  trimVirtualizedRenderRange,
  updateRetainedItemKeys,
} from "./virtualizedRenderRange.ts";

test("通常の先読み速度には直前の移動量を使い、時刻の重複・逆転・160ms以上の間隔では初期化する", () => {
  const previous = { offset: 100, time: 10, velocity: 3 };
  assert.equal(getVirtualizedScrollVelocity(previous, 84, 18), -2);
  for (const time of [9, 10, 170, 200, Number.NaN]) {
    assert.equal(getVirtualizedScrollVelocity(previous, 200, time, true), 0);
  }
  assert.equal(getVirtualizedScrollVelocity({ ...previous, time: 0 }, 200, 10), 0);
});

test("連続移動では端末からの同座標通知だけが直前の命令速度を維持する", () => {
  const previous = { offset: 100, time: 10, velocity: 3 };
  assert.equal(getVirtualizedScrollVelocity(previous, 100.25, 20, true), 3);
  assert.equal(getVirtualizedScrollVelocity(previous, 100.25, 20), 0.025);
  assert.equal(getVirtualizedScrollVelocity(previous, 100.5, 20, true), 0.05);
});

test("データが空の場合だけ描画範囲を空にする", () => {
  assert.deepEqual(clampVirtualizedRenderRange({ start: 8, end: 14 }, 0), EMPTY_VIRTUALIZED_RENDER_RANGE);
});

test("メディア候補を含む範囲だけを保持し、候補以外の端が動いても同じ範囲を返す", () => {
  const includes = (index) => index === 4 || index === 12;
  assert.deepEqual(trimVirtualizedRenderRange({ start: 0, end: 16 }, includes), { start: 4, end: 12 });
  assert.deepEqual(trimVirtualizedRenderRange({ start: 3, end: 13 }, includes), { start: 4, end: 12 });
  assert.deepEqual(trimVirtualizedRenderRange({ start: 5, end: 13 }, includes), { start: 12, end: 12 });
  assert.equal(trimVirtualizedRenderRange({ start: 5, end: 11 }, includes), EMPTY_VIRTUALIZED_RENDER_RANGE);
  assert.equal(trimVirtualizedRenderRange(EMPTY_VIRTUALIZED_RENDER_RANGE, includes), EMPTY_VIRTUALIZED_RENDER_RANGE);
});

test("画面切替中の一時的な0高で可視範囲の基準を失わない", () => {
  assert.equal(resolveVirtualizedViewportHeight(812, 0), 812);
  assert.equal(resolveVirtualizedViewportHeight(812, Number.NaN), 812);
  assert.equal(resolveVirtualizedViewportHeight(812, 744), 744);
  assert.equal(resolveVirtualizedViewportHeight(0, 0), 0);
});

test("更新後に項目数が減っても最低1件を同期的に描画する", () => {
  assert.deepEqual(clampVirtualizedRenderRange({ start: 80, end: 90 }, 3, 1), { start: 1, end: 1 });
});

test("一部だけ範囲内に残る場合は現在の末尾へ収める", () => {
  assert.deepEqual(clampVirtualizedRenderRange({ start: 2, end: 8 }, 5), { start: 2, end: 4 });
});

test("未計測の初回描画でも指定した初期項目を1件表示する", () => {
  assert.deepEqual(clampVirtualizedRenderRange({ start: 0, end: -1 }, 20, 7), { start: 7, end: 7 });
});

test("並び替え後のアンカー位置から同じcommitの描画範囲を求める", () => {
  const result = calculateVirtualizedRenderRange({
    beforeItemLimit: 56,
    drawDistance: 100,
    indexAtOffset: (offset) => Math.min(99, Math.floor(offset / 50)),
    itemCount: 100,
    logicalOffset: 1_000,
    maxRenderedItems: 96,
    viewportHeight: 300,
  });
  assert.deepEqual(result.visible, { start: 20, end: 25 });
  assert.deepEqual(result.rendered, { start: 18, end: 28 });
});

test("画像取得範囲は可視レスの前後1件だけへ限定する", () => {
  assert.deepEqual(expandVirtualizedRenderRange({ start: 20, end: 25 }, 100, 1), { start: 19, end: 26 });
  assert.deepEqual(expandVirtualizedRenderRange({ start: 0, end: 2 }, 3, 1), { start: 0, end: 2 });
  assert.deepEqual(
    expandVirtualizedRenderRange(EMPTY_VIRTUALIZED_RENDER_RANGE, 100, 1),
    EMPTY_VIRTUALIZED_RENDER_RANGE,
  );
});

test("連続バー移動で先読みを止めても、途中から見えるレスと画面下端のレスを同じcommitへ含める", () => {
  const result = calculateVirtualizedRenderRange({
    beforeItemLimit: 56,
    drawDistance: 0,
    drawDistanceBefore: 0,
    drawDistanceAfter: 0,
    indexAtOffset: (offset) => Math.min(3999, Math.floor(offset / 230)),
    itemCount: 4000,
    logicalOffset: 460_090,
    maxRenderedItems: 96,
    viewportHeight: 712,
  });
  assert.deepEqual(result.rendered, { start: 2000, end: 2003 });
  assert.deepEqual(result.visible, result.rendered);
});

test("高速スクロールは進行方向の先読みだけを速度に応じて広げる", () => {
  assert.deepEqual(getAdaptiveVirtualizedDrawDistance(400, 800, 0), {
    before: 400,
    after: 400,
    direction: 0,
  });
  assert.deepEqual(getAdaptiveVirtualizedDrawDistance(400, 800, 2), {
    before: 400,
    after: 1_040,
    direction: 1,
  });
  assert.deepEqual(getAdaptiveVirtualizedDrawDistance(400, 800, -2), {
    before: 1_040,
    after: 400,
    direction: -1,
  });
});

test("レス一覧は速度予測に応じて進行方向の1〜3画面を通常優先度にする", () => {
  const indexAtOffset = (offset) => Math.min(99, Math.floor(offset / 100));
  assert.deepEqual(
    getDirectionalVirtualizedPriorityRange({
      direction: 1,
      indexAtOffset,
      itemCount: 100,
      logicalOffset: 1_000,
      requestedAheadDistance: 2_400,
      viewportHeight: 800,
    }),
    { start: 10, end: 42 },
  );
  assert.deepEqual(
    getDirectionalVirtualizedPriorityRange({
      direction: -1,
      indexAtOffset,
      itemCount: 100,
      logicalOffset: 1_000,
      requestedAheadDistance: 200,
      viewportHeight: 800,
    }),
    { start: 2, end: 18 },
  );
});

test("レス一覧は描画済み帯の余裕が残る間は項目境界ごとにwindowを動かさない", () => {
  const currentRange = { start: 5, end: 19 };
  const common = {
    currentRange,
    direction: 1,
    getItemEndOffset: (index) => (index + 1) * 100,
    getItemStartOffset: (index) => index * 100,
    itemCount: 100,
    minimumReserve: 200,
    nextRange: { start: 7, end: 21 },
    viewportHeight: 600,
  };
  assert.deepEqual(resolveVirtualizedWindowRange({ ...common, logicalOffset: 800 }), currentRange);
  assert.deepEqual(resolveVirtualizedWindowRange({ ...common, logicalOffset: 1_250 }), common.nextRange);
  assert.deepEqual(resolveVirtualizedWindowRange({ ...common, logicalOffset: 2_500 }), common.nextRange);
});

test("前後別の先読み距離を描画範囲へ反映する", () => {
  const result = calculateVirtualizedRenderRange({
    beforeItemLimit: 56,
    drawDistance: 100,
    drawDistanceBefore: 50,
    drawDistanceAfter: 250,
    indexAtOffset: (offset) => Math.min(99, Math.floor(offset / 50)),
    itemCount: 100,
    logicalOffset: 1_000,
    maxRenderedItems: 96,
    viewportHeight: 300,
  });
  assert.deepEqual(result.rendered, { start: 19, end: 31 });
});

test("通常高のレスも直近表示順でNative View LRUへ保持する", () => {
  const heights = new Map([
    ["351", 367],
    ["352", 416],
    ["353", 373],
    ["354", 989],
  ]);
  const getHeight = (key) => heights.get(key);

  assert.deepEqual(updateRetainedItemKeys([], ["351", "352", "353"], getHeight, 2_000, 24), ["351", "352", "353"]);
  assert.deepEqual(updateRetainedItemKeys(["351", "352", "353"], ["351"], getHeight, 2_000, 24), ["352", "353", "351"]);
  assert.deepEqual(updateRetainedItemKeys(["352", "353", "351"], ["354"], getHeight, 2_000, 24), ["353", "351", "354"]);
});

test("高さ予算内で隣接する長大レスを2件保持し、件数上限も適用する", () => {
  const heights = new Map([
    ["354", 4_000],
    ["355", 3_000],
    ["356", 120],
  ]);
  const getHeight = (key) => heights.get(key);

  assert.deepEqual(updateRetainedItemKeys([], ["354", "355"], getHeight, 1_600, 24), ["354", "355"]);
  assert.deepEqual(updateRetainedItemKeys(["354", "355"], ["356"], getHeight, 1_600, 2), ["355", "356"]);
});

test("再マウント直後だけ同じキャッシュキーの実測高を下限にする", () => {
  assert.equal(getRemountLayoutMinimumHeight(367.390625, true), 367.390625);
  assert.equal(getRemountLayoutMinimumHeight(367.390625, false), undefined);
  assert.equal(getRemountLayoutMinimumHeight(undefined, true), undefined);
  assert.equal(getRemountLayoutMinimumHeight(Number.NaN, true), undefined);
});

test("初回の未実測レスへ推定高を強制せず、nativeの内容高を測る", () => {
  assert.equal(getMountLayoutMinimumHeight(undefined), undefined);
  assert.equal(getMountLayoutMinimumHeight(Number.NaN), undefined);
  assert.equal(getMountLayoutMinimumHeight(0), undefined);
});

test("実測済みレスは短くても再マウント時の確定高を優先する", () => {
  assert.equal(getMountLayoutMinimumHeight(273.234375), 273.234375);
  assert.equal(getMountLayoutMinimumHeight(Number.NaN), undefined);
});

test("離れた旧位置と遷移先は巨大な一範囲にせず2窓で保持する", () => {
  assert.deepEqual(
    mergeVirtualizedRenderRanges(
      [
        { start: 8, end: 20 },
        { start: 800, end: 820 },
      ],
      1_000,
    ),
    [
      { start: 8, end: 20 },
      { start: 800, end: 820 },
    ],
  );
});

test("重複する旧位置と遷移先は同じ項目を二重描画しない", () => {
  assert.deepEqual(
    mergeVirtualizedRenderRanges(
      [
        { start: 8, end: 20 },
        { start: 18, end: 30 },
      ],
      100,
    ),
    [{ start: 8, end: 30 }],
  );
});

test("検索解除の明示アンカー中は復元先のみ描画する", () => {
  const targetRange = { start: 800, end: 810 };
  const plan = resolveVirtualizedTransitionRenderRanges(0, 80_000, true, [], 1_000, (offset) => {
    assert.equal(offset, 80_000);
    return targetRange;
  });
  assert.equal(plan.targetRange, targetRange);
  assert.deepEqual(plan.renderRanges, [targetRange]);
});

test("通常のモデル切替は旧位置と遷移先を保持し、同じ位置の範囲は一度だけ計算する", () => {
  const offsets = [];
  const calculateRange = (offset) => {
    offsets.push(offset);
    return { start: offset / 100, end: offset / 100 + 3 };
  };
  const plan = resolveVirtualizedTransitionRenderRanges(
    1_000,
    8_000,
    false,
    [{ start: 79, end: 80 }],
    100,
    calculateRange,
  );
  assert.deepEqual(offsets, [8_000, 1_000]);
  assert.deepEqual(plan.targetRange, { start: 80, end: 83 });
  assert.deepEqual(plan.renderRanges, [
    { start: 10, end: 13 },
    { start: 79, end: 83 },
  ]);
  offsets.length = 0;
  assert.deepEqual(
    resolveVirtualizedTransitionRenderRanges(1_000, 1_000, false, [], 100, calculateRange).renderRanges,
    [{ start: 10, end: 13 }],
  );
  assert.deepEqual(offsets, [1_000]);
});

test("端点ジャンプは可視範囲から通常の先読み距離まで段階的に展開する", () => {
  assert.equal(getEndpointJumpRenderDrawDistance(1_200, 0), 0);
  assert.equal(getEndpointJumpRenderDrawDistance(1_200, 1), 400);
  assert.equal(getEndpointJumpRenderDrawDistance(1_200, 2), 800);
  assert.equal(getEndpointJumpRenderDrawDistance(1_200, 3), 1_200);
  assert.equal(getEndpointJumpRenderDrawDistance(1_200, 20), 1_200);
});

test("初期位置の表示前は画面外先読みを止め、表示後に通常距離へ戻す", () => {
  assert.equal(getInitialMountRenderDrawDistance(1_600, false), 0);
  assert.equal(getInitialMountRenderDrawDistance(1_600, true), 1_600);
  assert.equal(getInitialMountRenderDrawDistance(-100, true), 0);
});

test("端点の高さ確定中は先読み展開段階を戻さず最新座標だけへ追従する", () => {
  assert.deepEqual(retargetEndpointJumpRender(null, 1_200), { phase: 0, targetOffset: 1_200 });
  assert.deepEqual(retargetEndpointJumpRender({ phase: 2, targetOffset: 1_200 }, 1_204), {
    phase: 2,
    targetOffset: 1_204,
  });
  assert.deepEqual(retargetEndpointJumpRender({ phase: 4, targetOffset: 1_204 }, 1_208), {
    phase: 4,
    targetOffset: 1_208,
  });
});

test("長い一覧の端点ジャンプ初期描画は旧位置と移動先の可視セルだけに絞る", () => {
  const rangeAt = (logicalOffset, drawDistance) =>
    calculateVirtualizedRenderRange({
      beforeItemLimit: 56,
      drawDistance,
      indexAtOffset: (offset) => Math.min(999, Math.floor(offset / 20)),
      itemCount: 1_000,
      logicalOffset,
      maxRenderedItems: 96,
      viewportHeight: 400,
    }).rendered;
  const countItems = (ranges) => ranges.reduce((total, range) => total + range.end - range.start + 1, 0);
  const jumpDistance = getEndpointJumpRenderDrawDistance(1_600, 0);

  assert.equal(
    countItems(mergeVirtualizedRenderRanges([rangeAt(0, jumpDistance), rangeAt(18_000, jumpDistance)], 1_000)),
    42,
  );
  assert.equal(countItems(mergeVirtualizedRenderRanges([rangeAt(0, 1_600), rangeAt(18_000, 1_600)], 1_000)), 192);
});

test("末尾マーカーが外れて項目が縮んでもアンカー位置を項目内に収める", () => {
  assert.equal(clampVirtualizedOffsetWithinItem(130, 160, 124), 123.5);
  assert.equal(clampVirtualizedOffsetWithinItem(-10, 160, 124), 0);
});

test("固定高マーカーの付け替えを実測待ちにせず項目高へ反映する", () => {
  assert.equal(resolveReusedItemHeightWithFixedAdjustment(156, 36, 0), 120);
  assert.equal(resolveReusedItemHeightWithFixedAdjustment(120, 0, 36), 156);
  assert.equal(resolveReusedItemHeightWithFixedAdjustment(120, 0, 0), 120);
});

test("既読線の付け替えがあるモデル更新だけをレイアウト補間対象外と判定する", () => {
  assert.equal(hasFixedHeightAdjustmentChanged(false, 0, 36), false);
  assert.equal(hasFixedHeightAdjustmentChanged(true, 36, 0), true);
  assert.equal(hasFixedHeightAdjustmentChanged(true, 0, 36), true);
  assert.equal(hasFixedHeightAdjustmentChanged(true, 36, 36), false);
});

test("負のoffsetを先頭へ収め、長い一覧の描画数を上限内にする", () => {
  const result = calculateVirtualizedRenderRange({
    beforeItemLimit: 56,
    drawDistance: 500,
    indexAtOffset: (offset) => Math.min(999, Math.floor(offset / 10)),
    itemCount: 1_000,
    logicalOffset: -200,
    maxRenderedItems: 96,
    viewportHeight: 400,
  });
  assert.deepEqual(result.visible, { start: 0, end: 39 });
  assert.equal(result.rendered.start, 0);
  assert.ok(result.rendered.end - result.rendered.start + 1 <= 96);
});

test("保持行の重複は初出順、再表示は最後の出現順に揃えてから件数で絞る", () => {
  const keys = updateRetainedItemKeys(["a", "b", "a", "c", "d"], ["b", "e", "b"], () => 10, 100, 4);
  assert.deepEqual(keys, ["c", "d", "e", "b"]);
});

test("静止時だけスレッドの端で余る先読み距離を反対側へ振り替える", () => {
  const distance = (offset, contentHeight = 5000, velocity = 0) =>
    getAdaptiveVirtualizedDrawDistance(900, 600, velocity, { offset, contentHeight });
  assert.deepEqual(distance(0), { before: 600, after: 1200, direction: 0 });
  assert.deepEqual(distance(820), { before: 820, after: 980, direction: 0 });
  assert.deepEqual(distance(2200), { before: 900, after: 900, direction: 0 });
  assert.deepEqual(distance(4400), { before: 1200, after: 600, direction: 0 });
  assert.deepEqual(distance(0, 1600), { before: 800, after: 1000, direction: 0 });
  assert.deepEqual(distance(0, 700), { before: 900, after: 900, direction: 0 });
  assert.deepEqual(distance(0, 5000, 4), getAdaptiveVirtualizedDrawDistance(900, 600, 4));
  assert.deepEqual(distance(Number.NaN), getAdaptiveVirtualizedDrawDistance(900, 600, 0));
});

test("配置だけの計算は通常2回の座標検索で済み、描画件数の上限と可視範囲の優先順を保つ", () => {
  let calls = 0;
  const params = {
    beforeItemLimit: 4,
    drawDistance: 200,
    itemCount: 4000,
    logicalOffset: 20000,
    maxRenderedItems: 96,
    viewportHeight: 800,
    indexAtOffset: (offset) => {
      calls++;
      return Math.floor(offset / 50);
    },
  };
  assert.deepEqual(calculateVirtualizedDrawRange(params), { start: 396, end: 420 });
  assert.equal(calls, 2);
  for (const maxRenderedItems of [1, 16, 20, 96]) {
    const input = { ...params, maxRenderedItems };
    const { rendered, visible } = calculateVirtualizedRenderRange(input);
    assert.deepEqual(calculateVirtualizedDrawRange(input), rendered);
    assert.ok(rendered.end - rendered.start + 1 <= maxRenderedItems);
    if (maxRenderedItems < visible.end - visible.start + 1) {
      assert.equal(rendered.end, visible.end, "可視行すべてが収まらない場合は従来どおり下端を優先する");
    } else {
      assert.ok(rendered.start <= visible.start && rendered.end >= visible.end);
    }
  }
});

test("ポップアップは上下半画面を確保し、端と短い行の大量生成を抑える", () => {
  const row = (offset) => Math.floor(offset / 100);
  const target = { start: 0, end: 59 };
  assert.deepEqual(getPopupMountRange({ start: 0, end: 5 }, target, 0, 600, row), { start: 0, end: 9 });
  assert.deepEqual(getPopupMountRange({ start: 10, end: 15 }, target, 1000, 600, row), { start: 7, end: 19 });
  assert.deepEqual(getPopupMountRange({ start: 54, end: 59 }, target, 5400, 600, row), { start: 51, end: 59 });
  assert.deepEqual(
    getPopupMountRange({ start: 10, end: 15 }, target, 1000, 600, (y) => (y < 1000 ? 0 : 50)),
    { start: 4, end: 21 },
  );
  const empty = { start: 0, end: -1 };
  assert.equal(getPopupMountRange(empty, empty, 0, 600, assert.fail), empty);
  assert.equal(getInitialItemViewPosition("start", 100, 600), 0);
  assert.equal(getInitialItemViewPosition("center", 100, 600), 0.5);
  assert.equal(getInitialItemViewPosition("end", 900, 600), 1);
});

test("巨大なAAの途中でも前後のレスを確保し、初期配置・末尾・合計件数の制限を守る", () => {
  const params = {
    beforeItemLimit: 56,
    drawDistance: 2400,
    indexAtOffset: (offset) => Math.floor(offset / 10000),
    itemCount: 100,
    logicalOffset: 504000,
    maxRenderedItems: 96,
    viewportHeight: 700,
  };
  assert.deepEqual(calculateVirtualizedDrawRange(params), { start: 50, end: 50 });
  const popup = { ...params, minimumReserveItems: 6 };
  assert.deepEqual(calculateVirtualizedDrawRange(popup), { start: 44, end: 56 });
  assert.deepEqual(calculateVirtualizedDrawRange({ ...popup, logicalOffset: 0 }), { start: 0, end: 6 });
  assert.deepEqual(calculateVirtualizedDrawRange({ ...popup, logicalOffset: 994000 }), { start: 93, end: 99 });
  assert.deepEqual(calculateVirtualizedDrawRange({ ...popup, maxRenderedItems: 9, beforeItemLimit: 4 }), {
    start: 46,
    end: 54,
  });
  let lookups = 0;
  calculateVirtualizedDrawRange(
    {
      ...popup,
      indexAtOffset: (offset) => {
        lookups++;
        return params.indexAtOffset(offset);
      },
    },
    { start: 50, end: 50 },
  );
  assert.equal(lookups, 2, "可視範囲を再検索しない");
});

test("自走の補充は高速時だけ早め、元の先読み距離と手動・逆方向の予算を守る", () => {
  const reserve = (speed, draw = 1000) => {
    const distance = getAdaptiveVirtualizedDrawDistance(draw, 560, speed);
    return [
      getThreadVirtualizedWindowMinimumReserve(draw, 560, distance),
      getThreadVirtualizedWindowMinimumReserve(draw, 560, distance, speed),
    ];
  };
  assert.deepEqual(reserve(0.6), [596, 810]);
  assert.deepEqual(reserve(0.6, 400), [296, 592]);
  for (const speed of [0, 0.12, 0.36, -0.6]) {
    const [manual, auto] = reserve(speed);
    assert.equal(auto, manual);
  }
});
