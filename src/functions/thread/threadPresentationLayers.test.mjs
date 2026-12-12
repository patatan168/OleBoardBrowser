import assert from "node:assert/strict";
import test from "node:test";
import { resolveThreadPresentationLayers } from "./threadPresentationLayers.ts";

test("スレッドの有無と準備状態の全組み合わせで表示レイヤーを一つに保つ", () => {
  for (const threadOpen of [false, true]) {
    for (const threadReady of [false, true]) {
      const layers = resolveThreadPresentationLayers(threadOpen, threadReady);
      assert.equal(Number(layers.showRetainedList) + Number(layers.showThreadOverlay), 1);
    }
  }
});

test("スレッド準備前は一覧を保持し、準備完了後だけスレッドへ切り替える", () => {
  assert.deepEqual(resolveThreadPresentationLayers(true, false), {
    showRetainedList: true,
    showThreadOverlay: false,
  });
  assert.deepEqual(resolveThreadPresentationLayers(true, true), {
    showRetainedList: false,
    showThreadOverlay: true,
  });
});

test("スレッドを閉じたら古い準備状態にかかわらず一覧を表示する", () => {
  assert.deepEqual(resolveThreadPresentationLayers(false, true), {
    showRetainedList: true,
    showThreadOverlay: false,
  });
});
