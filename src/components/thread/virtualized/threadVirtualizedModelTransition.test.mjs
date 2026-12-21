import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../../scripts/helpers/loadProjectModule.mjs";

const { createThreadVirtualizedModelTransition: transition } = loadProjectModule(
  new URL("./threadVirtualizedModelTransition.ts", import.meta.url),
);

/** 行の並べ替えで、閲覧中のレスが末尾へ移動する状況を作る。 */
function switchOrder(data, switchingMode = true) {
  const options = {
    data: ["1", "2", "3", "4", "5"],
    keyExtractor: (key) => key,
    getItemLayoutCacheKey: (key) => key,
    estimatedItemHeight: () => 100,
    viewportHeight: 250,
    logicalOffset: 125,
    previousModel: null,
    refreshViewportAnchor: null,
    switchingMode: false,
  };
  const previousModel = transition(options).model;
  return transition({ ...options, previousModel, data, switchingMode }).anchorOffset;
}

test("ツリー切り替えで閲覧中のレスが末尾へ移っても引っ張り更新の領域へ入らない", () => {
  assert.equal(switchOrder(["1", "3", "4", "5", "2"]), 250);
  assert.equal(switchOrder(["1", "2"]), 0);
  assert.equal(switchOrder(["1", "3", "4"]), 50, "引用元の行が消えても本文末尾までに収める");
});

test("途中なら同じレス内の相対位置を維持し、通常のモデル更新には制限を加えない", () => {
  assert.equal(switchOrder(["1", "3", "2", "4", "5"]), 225);
  assert.equal(switchOrder(["1", "3", "4", "5", "2"], false), 425);
});
