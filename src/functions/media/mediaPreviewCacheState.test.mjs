/** 修復候補の確定、保存対象、非同期処理の順序とキャッシュ解放の境界を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createMediaPreviewCacheState } from "./mediaPreviewCacheState.ts";

test("表示に成功した修復だけを永続化し、別画像の未確定候補を保存しない", () => {
  const state = createMediaPreviewCacheState();
  const a = state.beginRepair("a"),
    b = state.beginRepair("b");
  state.stageRepair(a, "a-fixed");
  state.stageRepair(b, "b-pending");
  assert.equal(state.getEffectiveKey("b"), "b-pending");
  assert.equal(state.confirmImage("a"), true);
  assert.deepEqual(JSON.parse(state.serializeMappings()), [["a", "a-fixed"]]);
  state.rejectImage("b");
  assert.equal(state.getEffectiveKey("b"), "b");
});

test("遅れて完了した古い再取得が、新しい結果を上書きしない", () => {
  const state = createMediaPreviewCacheState();
  const old = state.beginRepair("a"),
    latest = state.beginRepair("a");
  assert.equal(state.stageRepair(latest, "latest"), true);
  state.finishRepair(latest);
  assert.equal(state.stageRepair(old, "old"), false);
  assert.equal(state.getEffectiveKey("a"), "latest");
});

test("次の再取得を開始した後でも、表示中候補の確定がその要求を取り消さない", () => {
  const state = createMediaPreviewCacheState();
  const first = state.beginRepair("a");
  state.stageRepair(first, "first");
  const next = state.beginRepair("a");
  state.confirmImage("a");
  assert.equal(state.isRepairCurrent(next), true);
  state.stageRepair(next, "next");
  state.rejectImage("a");
  assert.equal(state.getEffectiveKey("a"), "first");
});

test("一括削除の後に古い処理が完了しても修復結果を復活させない", () => {
  const state = createMediaPreviewCacheState();
  const ticket = state.beginRepair("a");
  const before = state.generation();
  state.clear();
  assert.equal(state.generation(), before + 1);
  assert.equal(state.stageRepair(ticket, "late"), false);
  assert.equal(state.getEffectiveKey("a"), "a");
});

test("確認済みキーにTTLとLRU上限を適用する", () => {
  let now = 10;
  const state = createMediaPreviewCacheState({ now: () => now, knownLimit: 2, confirmedTtlMs: 100 });
  state.rememberKnown("a");
  state.rememberKnown("b");
  state.isKnown("a");
  state.rememberKnown("c");
  assert.equal(state.isKnown("b"), false);
  assert.equal(state.isKnown("a"), true);
  now = 110;
  assert.equal(state.isKnown("a"), false);
});

test("保存済み対応表の不正値と件数超過を取り除く", () => {
  const state = createMediaPreviewCacheState({ repairLimit: 2 });
  state.restoreMappings([
    ["a", "a-fixed"],
    ["bad", 0],
    ["b", "b-fixed"],
    ["c", "c-fixed"],
  ]);
  assert.deepEqual(JSON.parse(state.serializeMappings()), [
    ["b", "b-fixed"],
    ["c", "c-fixed"],
  ]);
});

test("未確定候補は更新順で上限まで残し、除外後は確定済みの画像へ戻る", () => {
  const state = createMediaPreviewCacheState({ repairLimit: 2 });
  const stage = (key, value) => {
    const token = state.beginRepair(key);
    state.stageRepair(token, value);
    state.finishRepair(token);
  };
  stage("a", "saved");
  state.confirmImage("a");
  stage("b", "old");
  stage("a", "pending");
  stage("b", "latest");
  stage("c", "new");
  assert.equal(state.getEffectiveKey("a"), "saved");
  assert.equal(state.getEffectiveKey("b"), "latest");
  assert.equal(state.getEffectiveKey("c"), "new");
  assert.deepEqual(JSON.parse(state.serializeMappings()), [["a", "saved"]]);
});
