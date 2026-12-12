/** 横スワイプと縦スクロール、曲げ操作の競合を座標列で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { advanceHistorySwipePath, createHistorySwipePath, resolveHistorySwipeDirection } = loadProjectModule(
  new URL("./historySwipePath.ts", import.meta.url),
);

function trace(points, bendDistance) {
  let path = createHistorySwipePath(0, 0, bendDistance);
  for (const [x, y] of points) {
    path = advanceHistorySwipePath(path, x, y, bendDistance);
    if (!path) return null;
  }
  return path;
}

test("短い横初動で方向を確定し、斜めに流れても左右へ移動できる", () => {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? "left" : "right";
    assert.equal(trace([[8 * sign, 4]], 8)?.direction, direction);
    const path = trace(
      [
        [8 * sign, 4],
        [32 * sign, 12],
        [80 * sign, 34],
      ],
      8,
    );
    assert.equal(resolveHistorySwipeDirection(path, 96 * sign, 40, 44, 8), direction);
  }
});

test("縦スクロールと横から縦へ折れた操作を履歴移動から外す", () => {
  assert.equal(
    trace([
      [5, 9],
      [90, 20],
    ]),
    null,
  );
  assert.equal(
    trace([
      [10, 9],
      [21, 20],
      [80, 30],
    ]),
    null,
  );
  assert.equal(
    trace([
      [12, 0],
      [60, 0],
      [60, 45],
    ]),
    null,
  );
  const path = trace([
    [12, 0],
    [60, 0],
  ]);
  assert.equal(resolveHistorySwipeDirection(path, 60, 45, 44), null);
});

test("感度に応じて離指時の必要距離を変え、逆方向への折り返しを除外する", () => {
  const path = trace([
    [8, 0],
    [30, 3],
  ]);
  assert.equal(resolveHistorySwipeDirection(path, 32, 4, 24), "right");
  assert.equal(resolveHistorySwipeDirection(path, 32, 4, 44), null);
  assert.equal(resolveHistorySwipeDirection(path, -80, 4, 24), null);
});

test("右へ動いた直後の上下曲げを、感度が高い場合も曲げ操作へ譲る", () => {
  for (const sign of [-1, 1]) {
    const path = trace(
      [
        [10, 0],
        [24, 0],
      ],
      8,
    );
    assert.equal(resolveHistorySwipeDirection(path, 26, 8 * sign, 24, 8), null);
  }
});
