/** ジェスチャー完了と競合する予告の取り消しを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { updateGestureFeedback } from "./gestureFeedbackState.ts";

test("別の認識器の取り消しや画面離脱が、成立済みの表示を消さない", () => {
  const owner = Symbol();
  const preview = { owner, action: "back", completed: false };
  assert.equal(updateGestureFeedback(preview, Symbol(), null), preview);
  assert.equal(updateGestureFeedback(preview, owner, null), null);
  const completed = updateGestureFeedback(preview, owner, "back", true);
  assert.equal(updateGestureFeedback(completed, owner, null), completed);
  const repeated = updateGestureFeedback(completed, owner, "back", true);
  assert.notEqual(completed, repeated);
  assert.deepEqual(repeated, completed);
});
