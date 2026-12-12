import assert from "node:assert/strict";
import test from "node:test";
import {
  createThreadSearchResultIdentity,
  getThreadSearchQueryTransition,
  resolveThreadRenderedSearchQuery,
  resolveThreadSearchAnchorInterruption,
  resolveThreadSearchRestoreOffset,
  resolveThreadSearchRestoreTarget,
  shouldDeferThreadSearchNavigationUntilRelease,
  shouldPositionThreadSearchResultAtStart,
  shouldRestoreThreadSearchPosition,
} from "./threadSearchPosition.ts";

const items = [{ index: 10 }, { index: 20 }, { index: 30 }];
const layouts = [
  { y: 0, height: 80 },
  { y: 80, height: 120 },
  { y: 200, height: 60 },
];

test("検索解除は遅延中の検索語を待たず、通常一覧へ戻す", () => {
  assert.equal(resolveThreadRenderedSearchQuery("", "old query", "old query", true), "");
  assert.equal(resolveThreadRenderedSearchQuery("   ", "old query", "old query", true), "   ");
  assert.equal(resolveThreadRenderedSearchQuery("new", "new", "old query", true), "old query");
  assert.equal(resolveThreadRenderedSearchQuery("new", "new", "old query", false), "new");
});

test("検索結果の識別子は検索語とAND・OR条件が同じ場合だけ一致する", () => {
  assert.equal(createThreadSearchResultIdentity(false, []), null);
  assert.equal(createThreadSearchResultIdentity(false, ["apple"]), createThreadSearchResultIdentity(false, ["apple"]));
  assert.notEqual(
    createThreadSearchResultIdentity(false, ["apple"]),
    createThreadSearchResultIdentity(true, ["apple"]),
  );
  assert.notEqual(
    createThreadSearchResultIdentity(false, ["apple"]),
    createThreadSearchResultIdentity(false, ["orange"]),
  );
  assert.notEqual(
    createThreadSearchResultIdentity(false, ["apple"]),
    createThreadSearchResultIdentity(false, ["apple"], true),
  );
});

test("最初の有効な検索語では通常位置を一度だけ退避する", () => {
  assert.deepEqual(getThreadSearchQueryTransition(true, false, true), {
    captureReturnPosition: true,
    cancelResultStart: false,
    discardReturnPosition: false,
    restorePending: false,
    scheduleResultStart: true,
  });
  assert.deepEqual(getThreadSearchQueryTransition(true, true, true), {
    captureReturnPosition: false,
    cancelResultStart: false,
    discardReturnPosition: false,
    restorePending: false,
    scheduleResultStart: false,
  });
});

test("検索語の全消去では復元を予約し、明示レス移動では退避位置を破棄する", () => {
  assert.deepEqual(getThreadSearchQueryTransition(false, true, true), {
    captureReturnPosition: false,
    cancelResultStart: true,
    discardReturnPosition: false,
    restorePending: true,
    scheduleResultStart: false,
  });
  assert.deepEqual(getThreadSearchQueryTransition(false, true, false), {
    captureReturnPosition: false,
    cancelResultStart: true,
    discardReturnPosition: true,
    restorePending: false,
    scheduleResultStart: false,
  });
});

test("検索欄表示中の手動スクロールは復帰位置を残して表示固定だけを解除する", () => {
  assert.equal(resolveThreadSearchAnchorInterruption(true, "user"), "cancel-anchor");
  assert.equal(resolveThreadSearchAnchorInterruption(true, "budget"), "cancel-anchor");
  assert.equal(resolveThreadSearchAnchorInterruption(false, "budget"), "finish-restore");
  assert.equal(resolveThreadSearchAnchorInterruption(false, "user"), "discard-position");
});

test("検索結果の先頭移動は遅延描画が追いついた時と検索条件が変わった時だけ実行する", () => {
  assert.equal(shouldPositionThreadSearchResultAtStart(true, true, "and:apple", null), true);
  assert.equal(shouldPositionThreadSearchResultAtStart(true, true, null, null), false);
  assert.equal(shouldPositionThreadSearchResultAtStart(true, false, "and:apple", null), false);
  assert.equal(shouldPositionThreadSearchResultAtStart(false, true, "and:apple", null), true);
  assert.equal(shouldPositionThreadSearchResultAtStart(false, true, "and:apple", "and:apple"), false);
  assert.equal(shouldPositionThreadSearchResultAtStart(false, true, "and:orange", "and:apple"), true);
});

test("検索結果が未描画でも入力を消した時点で復元でき、遅延結果が残る間は待つ", () => {
  assert.equal(shouldRestoreThreadSearchPosition(true, false, false), true);
  assert.equal(shouldRestoreThreadSearchPosition(true, true, false), false);
  assert.equal(shouldRestoreThreadSearchPosition(true, false, true), false);
});

test("検索解除の遅延描画中だけ先頭・末尾への明示移動を待機する", () => {
  assert.equal(shouldDeferThreadSearchNavigationUntilRelease(false, true), true);
  assert.equal(shouldDeferThreadSearchNavigationUntilRelease(true, true), false);
  assert.equal(shouldDeferThreadSearchNavigationUntilRelease(false, false), false);
});

test("検索前と同じレス内位置へ復元する", () => {
  assert.equal(
    resolveThreadSearchRestoreOffset(
      { responseNumber: 20, offsetWithinResponse: 35, fallbackOffset: 999 },
      items,
      (index) => layouts[index],
    ),
    115,
  );
});

test("アンカー要求には同じレスを使い、消えていれば次レス先頭を選ぶ", () => {
  assert.deepEqual(
    resolveThreadSearchRestoreTarget({ responseNumber: 20, offsetWithinResponse: 35, fallbackOffset: 999 }, items),
    { index: 1, offsetWithinResponse: 35, responseNumber: 20 },
  );
  assert.deepEqual(
    resolveThreadSearchRestoreTarget({ responseNumber: 15, offsetWithinResponse: 35, fallbackOffset: 999 }, items),
    { index: 1, offsetWithinResponse: 0, responseNumber: 20 },
  );
});

test("元レスが消えた場合は次のレス先頭へ復元する", () => {
  assert.equal(
    resolveThreadSearchRestoreOffset(
      { responseNumber: 15, offsetWithinResponse: 35, fallbackOffset: 999 },
      items,
      (index) => layouts[index],
    ),
    80,
  );
});

test("元レスより後ろにレスがない場合は直前レス先頭へ復元する", () => {
  assert.equal(
    resolveThreadSearchRestoreOffset(
      { responseNumber: 40, offsetWithinResponse: 35, fallbackOffset: 999 },
      items,
      (index) => layouts[index],
    ),
    200,
  );
});

test("ツリー表示でレス番号順でなくても番号が最も近いレスへ復元する", () => {
  const treeItems = [{ index: 10 }, { index: 30 }, { index: 20 }];
  assert.equal(
    resolveThreadSearchRestoreOffset(
      { responseNumber: 15, offsetWithinResponse: 35, fallbackOffset: 999 },
      treeItems,
      (index) => layouts[index],
    ),
    200,
  );
});

test("レイアウトが得られない場合は退避した絶対位置へ戻す", () => {
  assert.equal(
    resolveThreadSearchRestoreOffset(
      { responseNumber: 20, offsetWithinResponse: 35, fallbackOffset: 144 },
      items,
      () => undefined,
    ),
    144,
  );
});
