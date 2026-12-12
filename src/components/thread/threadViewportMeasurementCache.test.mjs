import assert from "node:assert/strict";
import test from "node:test";
import { getCachedThreadViewportWidth, rememberThreadViewportWidth } from "./threadViewportMeasurementCache.ts";

test("実測幅を同じウィンドウへ再利用し、回転・倍率・スクロールバー変更では捨てる", () => {
  const window = { width: 411, height: 891, scale: 2.625, fontScale: 1 };
  rememberThreadViewportWidth(window, 10, 401);
  assert.equal(getCachedThreadViewportWidth({ ...window }, 10), 401);
  for (const changed of [
    { ...window, width: 891, height: 411 },
    { ...window, height: 500 },
    { ...window, scale: 3 },
    { ...window, fontScale: 1.25 },
  ]) {
    assert.equal(getCachedThreadViewportWidth(changed, 10), 0);
  }
  assert.equal(getCachedThreadViewportWidth(window, 0), 0);
  rememberThreadViewportWidth(window, 10, 0);
  rememberThreadViewportWidth(window, 10, Number.NaN);
  assert.equal(getCachedThreadViewportWidth(window, 10), 401);
});
