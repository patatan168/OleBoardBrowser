import assert from "node:assert/strict";
import test from "node:test";
import { applyThreadEndStates } from "./threadHistoryIndex.ts";

test("終了状態に差分がなく、削除済みのURLだけが更新された場合は元の履歴を保つ", () => {
  const history = [{ url: "a", ended: false }];
  assert.equal(applyThreadEndStates(history, []), history);
  assert.equal(
    applyThreadEndStates(history, [
      { url: "a", ended: false },
      { url: "removed", ended: true },
    ]),
    history,
  );
});

test("同じURLの最後の状態を使い、履歴順と未変更行を保ったまま終了を解除する", () => {
  const history = [
    { url: "a", ended: true },
    { url: "b", ended: false },
  ];
  const next = applyThreadEndStates(history, [
    { url: "a", ended: true },
    { url: "a", ended: false },
  ]);
  assert.deepEqual(next, [{ url: "a", ended: false }, history[1]]);
  assert.equal(next[1], history[1]);
  assert.equal(history[0].ended, true);
});
