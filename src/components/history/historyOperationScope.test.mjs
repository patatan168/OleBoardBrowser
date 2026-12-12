/** 閉じた画面の非同期完了と、同じ操作の二重開始を遮断する契約。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHistoryOperationScope } from "./historyOperationScope.ts";

test("同じ操作の二重開始を抑止し、失敗後の再試行は受け付ける", () => {
  const scope = createHistoryOperationScope();
  scope.setVisible(true);
  const first = scope.begin("save");
  assert.ok(first);
  assert.equal(scope.begin("save"), null);
  first.finish();
  assert.ok(scope.begin("save"));
});
test("閉じて再表示した画面へ古い保存完了を反映しない", () => {
  const scope = createHistoryOperationScope();
  scope.setVisible(true);
  const first = scope.begin("save");
  scope.setVisible(false);
  scope.setVisible(true);
  const second = scope.begin("save");
  assert.equal(first.isCurrent(), false);
  first.finish();
  assert.equal(second.isCurrent(), true);
  assert.equal(scope.begin("save"), null);
});
test("対象消失は編集だけを無効化し、別の操作は継続する", () => {
  const scope = createHistoryOperationScope();
  scope.setVisible(true);
  const edit = scope.begin("title"),
    other = scope.begin("delete");
  scope.invalidate("title");
  assert.equal(edit.isCurrent(), false);
  assert.equal(other.isCurrent(), true);
  scope.dispose();
  assert.equal(other.isCurrent(), false);
  assert.equal(scope.begin("save"), null);
});
