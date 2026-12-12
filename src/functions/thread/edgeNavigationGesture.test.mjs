import assert from "node:assert/strict";
import test from "node:test";
import * as edgeNavigation from "./edgeNavigationGesture.ts";
import { EDGE_NAVIGATION_HORIZONTAL_DISTANCE, getEdgeNavigationTurnPhase } from "./edgeNavigationGesture.ts";

test("タップや小さな移動は曲げジェスチャーにしない", () => {
  assert.equal(getEdgeNavigationTurnPhase(0, 0, 32, false), null);
  assert.equal(getEdgeNavigationTurnPhase(EDGE_NAVIGATION_HORIZONTAL_DISTANCE - 1, -80, 32, true), null);
});

test("第一軌道のない斜め移動と、明確な横送りは曲げジェスチャーにしない", () => {
  assert.equal(getEdgeNavigationTurnPhase(32, 40, 32, false), null);
  assert.equal(getEdgeNavigationTurnPhase(100, 8, 32, true), null);
  assert.equal(getEdgeNavigationTurnPhase(100, -40, 32, true), null);
});

test("右移動後に上下優位で設定距離を超えた軌道だけ移動先を返す", () => {
  assert.equal(getEdgeNavigationTurnPhase(32, -40, 32, true), "up");
  assert.equal(getEdgeNavigationTurnPhase(32, 40, 32, true), "down");
});

test("縦スクロール後の右折は、新しい曲がり角から上下距離を測る", () => {
  let path = edgeNavigation.createEdgeNavigationPath(100, 800);
  for (const [x, y] of [
    [100, 760],
    [100, 720],
    [100, 680],
  ]) {
    path = edgeNavigation.advanceEdgeNavigationPath(path, x, y, 32);
    assert.equal(path.phase, "seeking");
  }
  path = edgeNavigation.advanceEdgeNavigationPath(path, 132, 680, 32);
  assert.equal(path.phase, "right", "右折前の縦移動だけでは末尾操作を成立させない");
  path = edgeNavigation.advanceEdgeNavigationPath(path, 132, 649, 32);
  assert.equal(path.phase, "right");
  path = edgeNavigation.advanceEdgeNavigationPath(path, 132, 648, 32);
  assert.equal(path.phase, "up");
});

test("縦スクロールの小さな横ぶれと斜め移動だけでは右折を成立させない", () => {
  for (const dx of [0, 4, 10]) {
    let path = edgeNavigation.createEdgeNavigationPath(100, 800);
    for (let step = 1; step <= 20; step++) {
      path = edgeNavigation.advanceEdgeNavigationPath(path, 100 + dx * step, 800 - 32 * step, 32);
      assert.equal(path.phase, "seeking");
    }
  }
});

test("曲がり角の後は小さな戻りで解除せず、反対方向の成立距離でだけ切り替える", () => {
  let path = edgeNavigation.createEdgeNavigationPath(0, 0);
  for (const [x, y] of [
    [32, 0],
    [32, -40],
    [32, -35],
  ])
    path = edgeNavigation.advanceEdgeNavigationPath(path, x, y, 32);
  assert.equal(path.phase, "up");
  path = edgeNavigation.advanceEdgeNavigationPath(path, 32, 40, 32);
  assert.equal(path.phase, "down");
});
