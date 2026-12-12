import assert from "node:assert/strict";
import test from "node:test";
import { getMediaSwipeDirection } from "./mediaViewerSwipe.ts";

test("明確な横スワイプで前後のメディアを選ぶ", () => {
  assert.equal(getMediaSwipeDirection(-60, 8, -300, 20), 1);
  assert.equal(getMediaSwipeDirection(60, -8, 300, -20), -1);
});

test("短くても横方向の速度が十分ならメディアを切り替える", () => {
  assert.equal(getMediaSwipeDirection(-20, 2, -620, 40), 1);
  assert.equal(getMediaSwipeDirection(20, 2, 620, 40), -1);
  assert.equal(getMediaSwipeDirection(2, 1, -620, 40), 1);
});

test("縦移動が優勢な操作と小さな操作は動画側へ残す", () => {
  assert.equal(getMediaSwipeDirection(70, 80, 700, 820), null);
  assert.equal(getMediaSwipeDirection(20, 4, 200, 30), null);
});
