import assert from "node:assert/strict";
import test from "node:test";
import * as boardLayout from "./boardVirtualizedList.ts";

const {
  areBoardVirtualizedRangesEqual,
  createBoardVirtualizedLayout,
  getBoardDirectionalPriorityRange,
  getBoardListReplacementOffset,
  getBoardPriorityAheadDistance,
  getBoardPlaceholderCoverage,
  getBoardScrollbarMetrics,
  getBoardVirtualizedWindowMinimumReserve,
  getBoardVirtualizedRange,
  isFastBoardScroll,
  estimateThreadListRowHeight,
  resolveBoardVirtualizedWindowRange,
  resolveBoardHeightCorrection,
} = boardLayout;

test("一覧更新で上に行が増えても表示中のスレッドと行内位置を保持する", () => {
  const keys = ["a", "b", "c", "d", "e"];
  const previous = { keys, layout: createBoardVirtualizedLayout(keys, new Map([["a", 70]]), () => 50) };
  const nextKeys = ["new", ...keys];
  const next = createBoardVirtualizedLayout(nextKeys, new Map([["a", 90]]), () => 50);
  const indexes = new Map(nextKeys.map((key, index) => [key, index]));

  assert.equal(getBoardListReplacementOffset(previous, next, indexes, 88, 100), 158);
  assert.equal(getBoardListReplacementOffset(previous, next, indexes, 0, 100), 0);
});

test("表示中のスレッドが消えたら近くに残る行へ移り、一覧末尾を越えない", () => {
  const keys = ["a", "b", "c", "d", "e"];
  const previous = { keys, layout: createBoardVirtualizedLayout(keys, new Map(), () => 50) };
  const nextKeys = ["a", "c", "d", "e"];
  const next = createBoardVirtualizedLayout(nextKeys, new Map(), () => 50);
  const indexes = new Map(nextKeys.map((key, index) => [key, index]));

  assert.equal(getBoardListReplacementOffset(previous, next, indexes, 62, 100), 50);
  assert.equal(getBoardListReplacementOffset(previous, next, indexes, 190, 100), 100);
  assert.equal(getBoardListReplacementOffset(previous, next, new Map(), 62, 100), 62);
});

test("板一覧は描画範囲が同じ間はReact更新を要求しない", () => {
  assert.equal(areBoardVirtualizedRangesEqual({ start: 3, end: 12 }, { start: 3, end: 12 }), true);
  assert.equal(areBoardVirtualizedRangesEqual({ start: 2, end: 12 }, { start: 3, end: 12 }), false);
  assert.equal(areBoardVirtualizedRangesEqual({ start: 3, end: 13 }, { start: 3, end: 12 }), false);
});

test("板一覧は実測高を優先して可変高の配置を作る", () => {
  const layout = createBoardVirtualizedLayout(["a", "b", "c"], new Map([["b", 80]]), () => 52);
  assert.deepEqual(JSON.parse(JSON.stringify(layout)), {
    offsets: [0, 52, 132],
    heights: [52, 80, 52],
    totalHeight: 184,
  });
});

test("板一覧は表示領域の前後だけを描画対象にする", () => {
  const layout = createBoardVirtualizedLayout(["a", "b", "c", "d", "e"], new Map(), () => 50);
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardVirtualizedRange(layout, 100, 50, 25))), { start: 1, end: 4 });
});

test("一覧の高速判定は向きに依存せず、表示領域を100ms未満で通過するときだけ先読みを広げる", () => {
  for (const direction of [-1, 1]) {
    assert.equal(isFastBoardScroll(direction * 6, 600), false);
    assert.equal(isFastBoardScroll(direction * 6.1, 600), true);
    assert.equal(isFastBoardScroll(direction * 6.1, 900), false);
  }
  assert.equal(isFastBoardScroll(10, 0), false);
  assert.equal(isFastBoardScroll(Number.NaN, 600), false);
  assert.equal(isFastBoardScroll(Infinity, 600), false);
});

test("板一覧は速度予測に応じて進行方向の1〜3画面を通常優先度の配置対象にする", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 60 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );

  assert.equal(getBoardPriorityAheadDistance(200, 100), 200);
  assert.equal(getBoardPriorityAheadDistance(200, 1_000), 600);
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardDirectionalPriorityRange(layout, 1_000, 200, 1, 100))), {
    start: 20,
    end: 28,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardDirectionalPriorityRange(layout, 1_000, 200, 1, 1_000))), {
    start: 20,
    end: 36,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardDirectionalPriorityRange(layout, 1_000, 200, -1, 1_000))), {
    start: 8,
    end: 24,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardDirectionalPriorityRange(layout, 1_000, 200, 0, 1_000))), {
    start: 20,
    end: 24,
  });
});

test("板一覧は描画済み帯の余裕が残る間は行境界ごとにwindowを動かさない", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 20 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );
  const currentRange = { start: 0, end: 10 };
  const nextRange = { start: 1, end: 12 };

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        resolveBoardVirtualizedWindowRange({
          currentRange,
          direction: 1,
          layout,
          minimumReserve: 100,
          nextRange,
          scrollOffset: 100,
          viewportHeight: 200,
        }),
      ),
    ),
    currentRange,
  );
});

test("板一覧は高速移動の先読み距離に合わせてwindow更新境界を早める", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 60 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );
  const currentRange = getBoardVirtualizedRange(layout, 0, 800, { before: 420, after: 420 });
  const nextRange = getBoardVirtualizedRange(layout, 32, 800, { before: 400, after: 1_040 });
  const minimumReserve = getBoardVirtualizedWindowMinimumReserve(420, 800, 1_040);

  assert.equal(minimumReserve, 520);
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        resolveBoardVirtualizedWindowRange({
          currentRange,
          direction: 1,
          layout,
          minimumReserve,
          nextRange,
          scrollOffset: 32,
          viewportHeight: 800,
        }),
      ),
    ),
    JSON.parse(JSON.stringify(nextRange)),
  );
});

test("板一覧は進行方向の余裕が少なくなった時だけ次の帯へ進める", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 20 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );

  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        resolveBoardVirtualizedWindowRange({
          currentRange: { start: 0, end: 10 },
          direction: 1,
          layout,
          minimumReserve: 100,
          nextRange: { start: 3, end: 15 },
          scrollOffset: 250,
          viewportHeight: 200,
        }),
      ),
    ),
    { start: 3, end: 15 },
  );
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        resolveBoardVirtualizedWindowRange({
          currentRange: { start: 4, end: 14 },
          direction: -1,
          layout,
          minimumReserve: 100,
          nextRange: { start: 1, end: 12 },
          scrollOffset: 250,
          viewportHeight: 200,
        }),
      ),
    ),
    { start: 1, end: 12 },
  );
});

test("板一覧は遠距離移動でviewportが現在の帯を外れたら即座に移動先を要求する", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 20 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        resolveBoardVirtualizedWindowRange({
          currentRange: { start: 0, end: 6 },
          direction: 1,
          layout,
          minimumReserve: 100,
          nextRange: { start: 12, end: 20 },
          scrollOffset: 700,
          viewportHeight: 200,
        }),
      ),
    ),
    { start: 12, end: 20 },
  );
});

test("板一覧の連続移動では行境界より十分少ない回数だけwindowを更新する", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 347 }, (_, index) => String(index)),
    new Map(),
    (index) => (index % 12 === 0 ? 34 : 52),
  );
  const viewportHeight = 800;
  let currentRange = getBoardVirtualizedRange(layout, 0, viewportHeight, { before: 420, after: 740 });
  let desiredRangeChanges = 0;
  let previousDesiredRange = currentRange;
  let windowChanges = 0;

  for (let scrollOffset = 16; scrollOffset <= layout.totalHeight - viewportHeight; scrollOffset += 16) {
    const desiredRange = getBoardVirtualizedRange(layout, scrollOffset, viewportHeight, { before: 420, after: 740 });
    if (!areBoardVirtualizedRangesEqual(previousDesiredRange, desiredRange)) desiredRangeChanges += 1;
    previousDesiredRange = desiredRange;
    const nextRange = resolveBoardVirtualizedWindowRange({
      currentRange,
      direction: 1,
      layout,
      minimumReserve: getBoardVirtualizedWindowMinimumReserve(420, viewportHeight, 740),
      nextRange: desiredRange,
      scrollOffset,
      viewportHeight,
    });
    if (!areBoardVirtualizedRangesEqual(currentRange, nextRange)) windowChanges += 1;
    currentRange = nextRange;
  }

  assert.ok(desiredRangeChanges > 500);
  assert.ok(windowChanges < desiredRangeChanges / 10);
});

test("板一覧のつまみは一覧の先頭と末尾に正しく追従する", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardScrollbarMetrics(1000, 200, 0))), {
    visible: true,
    thumbHeight: 40,
    thumbTop: 0,
    maxScrollOffset: 800,
  });
  assert.equal(getBoardScrollbarMetrics(1000, 200, 800).thumbTop, 160);
  assert.equal(getBoardScrollbarMetrics(180, 200, 0).visible, false);
});

test("板一覧の仮表示は現在commitした行範囲だけを実表示済みとして扱う", () => {
  const layout = createBoardVirtualizedLayout(["a", "b", "c", "d"], new Map([["b", 80]]), () => 50);
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardPlaceholderCoverage(layout, { start: 1, end: 3 }))), {
    contentEnd: 230,
    ranges: [{ start: 50, end: 180 }],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(getBoardPlaceholderCoverage(layout, { start: 0, end: 0 }))), {
    contentEnd: 230,
    ranges: [],
  });
});

test("スレッド一覧はタイトルの表示幅から初期行高を見積もる", () => {
  assert.equal(estimateThreadListRowHeight("短いタイトル", 360), 62);
  assert.equal(estimateThreadListRowHeight("😀".repeat(22), 360), 82);
  assert.equal(estimateThreadListRowHeight("\t".repeat(38), 360), 62);
  assert.equal(estimateThreadListRowHeight("あ".repeat(22), 360), 82);
  assert.equal(estimateThreadListRowHeight("a".repeat(38), 360), 62);
});

test("行高の実測差分は表示位置より完全に上にある行だけ描画補正へ積む", () => {
  assert.equal(resolveBoardHeightCorrection(10, 100, 200, -20), -10);
  assert.equal(resolveBoardHeightCorrection(10, 200, 200, -20), -10);
  assert.equal(resolveBoardHeightCorrection(10, 201, 200, -20), 10);
});

test("可変高の範囲検索は行境界とリスト外のoffsetを従来と一致させる", () => {
  let seed = 71;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const keys = Array.from({ length: 4000 }, (_, index) => String(index));
  const layout = createBoardVirtualizedLayout(keys, new Map(), () => 20 + Math.floor(random() * 150));
  const reference = (offset, viewport, before, after) => {
    const startY = Math.max(0, offset - Math.max(0, before));
    const endY = Math.max(startY, offset + viewport + Math.max(0, after));
    let start = 0;
    while (start < keys.length - 1 && layout.offsets[start] + layout.heights[start] <= startY) start++;
    let end = start;
    while (end < keys.length && layout.offsets[end] < endY) end++;
    return { start, end: Math.max(start + 1, end) };
  };
  const offsets = [-100, 0, ...layout.offsets.slice(0, 30), layout.totalHeight, layout.totalHeight + 100];
  for (let i = 0; i < 500; i++) offsets.push(random() * layout.totalHeight);
  for (const offset of offsets) {
    const viewport = Math.floor(random() * 1000),
      before = Math.floor(random() * 400),
      after = Math.floor(random() * 2000);
    assert.deepEqual(
      JSON.parse(JSON.stringify(getBoardVirtualizedRange(layout, offset, viewport, { before, after }))),
      reference(offset, viewport, before, after),
    );
  }
});

test("4000行の末尾検索でも配列の参照回数が行数に比例しない", () => {
  const layout = createBoardVirtualizedLayout(
    Array.from({ length: 4096 }, (_, i) => String(i)),
    new Map(),
    () => 52,
  );
  let reads = 0;
  const counted = (array) =>
    new Proxy(array, {
      get(target, key) {
        if (/^\d+$/.test(String(key))) reads++;
        return target[key];
      },
    });
  const range = getBoardVirtualizedRange(
    { ...layout, offsets: counted(layout.offsets), heights: counted(layout.heights) },
    layout.totalHeight - 900,
    800,
    420,
  );
  assert.equal(range.end, 4096);
  assert.ok(reads < 80, `末尾検索に${reads}回の参照を使った`);
});

test("板一覧を開き直しても先頭行と行内のずれを復元し、高さの変化と消えた行を扱う", () => {
  const keys = ["category", "a", "b", "c", "d"];
  const layout = createBoardVirtualizedLayout(keys, new Map(), () => 52);
  const position = boardLayout.captureBoardListPosition(keys, layout, 122);
  assert.equal(position.key, "b");
  const next = ["a", "b", "c", "d"];
  const index = new Map(next.map((key, i) => [key, i]));
  const updated = createBoardVirtualizedLayout(next, new Map([["a", 67]]), () => 52);
  assert.equal(boardLayout.resolveBoardListPosition(position, updated, index, 90), 85);
  assert.equal(boardLayout.resolveBoardListPosition(position, updated, index, 200), 23);
  assert.equal(boardLayout.resolveBoardListPosition(position, updated, new Map(), 90), undefined);
  assert.equal(boardLayout.captureBoardListPosition(keys, layout, 0), null);
});

test("一覧の索引は行の内容だけが変われば再利用し、順序や件数の変更で作り直す", () => {
  const index = (keys, previous) =>
    boardLayout.createBoardListKeyIndex(
      keys.map((key) => ({ key })),
      previous,
    );
  const initial = index(["a", "b"]);
  assert.equal(index(["a", "b"], initial), initial);
  const reordered = index(["b", "a"], initial);
  assert.deepEqual(reordered.keys, ["b", "a"]);
  assert.equal(reordered.indexByKey.get("a"), 1);
  assert.equal(initial.indexByKey.get("a"), 0);
  assert.equal(index([], reordered).indexByKey.size, 0);
  const embedded = index(["a\0b", "c"]);
  assert.equal(index(["a", "b\0c"], embedded).indexByKey.get("b\0c"), 1);
});
