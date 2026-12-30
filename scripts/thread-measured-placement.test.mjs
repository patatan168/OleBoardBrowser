/** 実測でセルの外寸が変わった場合、後続レスの位置だけを遅れて補間しない。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/components/thread/ThreadVirtualizedList.tsx", import.meta.url), "utf8");
const start = source.indexOf("  const handleItemLayout = useCallback(");
const end = source.indexOf("\n    [", start);
const callback = source
  .slice(start + "  const handleItemLayout = useCallback(".length, end)
  .trim()
  .replace(/,$/, "");
const output = ts.transpileModule(`(${callback})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
for (const index of [2, 5, 8]) {
  test(`実測レス${index}がアンカー5の上下どちらでも即時配置し、上だけをアンカー補正する`, () => {
    const suppression = { current: false },
      debt = { current: 0 };
    let commits = 0;
    const noop = () => {};
    const context = {
      Platform: { OS: "android" },
      initialScrollAlignment: undefined,
      PixelRatio: { roundToNearestPixel: (x) => x },
      contentReadyCacheKeysRef: { current: { has: () => true } },
      scheduleInitialReadiness() {},
      rememberMeasuredHeight: noop,
      modelRef: {
        current: {
          indexForItemKey: () => index,
          getCacheKey: () => "cache",
          indexAtOffset: () => 5,
          heights: Array(10).fill(100),
          isRangeLayoutObserved: () => true,
          isRangeMeasured: () => true,
          update: () => 50,
          getItemKey: () => "item",
        },
      },
      measuredLayoutRevisionRef: { current: 0 },
      pendingItemContentCorrectionRef: { current: null },
      getVisibleReadBoundary: () => null,
      getRefreshViewportOffset: () => null,
      getLogicalOffset: () => 500,
      onItemLayoutMeasured: noop,
      traceThreadLayout: noop,
      isThreadLayoutTraceEnabled: () => false,
      getThreadLayoutAuditModelId: () => 1,
      scrollActiveRef: { current: false },
      invalidateResponseEndGeometry: noop,
      invalidateAnchorSettlement: noop,
      isContentEndNavigationActive: () => false,
      updateResponseEndNavigationLayout: noop,
      correctionDebtRef: debt,
      itemPositionTransitionSuppressionRef: suppression,
      scheduleVisualCorrectionDebt: noop,
      scheduleMeasuredLayoutCommit: () => {
        commits++;
      },
    };
    vm.runInNewContext(output, context)("item", "cache", { nativeEvent: { layout: { height: 150 } } });
    assert.equal(suppression.current, true);
    assert.equal(debt.current, index < 5 ? 50 : 0);
    assert.equal(commits, 1);
  });
}
