import assert from "node:assert/strict";
import test from "node:test";
import {
  reduceMediaPreviewDeferState,
  resolveMediaPreviewNetworkType,
  shouldDeferMediaPreviewsOnCellular,
} from "./mediaPreviewNetworkPolicy.ts";

test("ネイティブでは携帯回線と復帰途中の未確定状態を保留する", () => {
  for (const networkType of ["CELLULAR", "NONE", "UNKNOWN", undefined]) {
    assert.equal(shouldDeferMediaPreviewsOnCellular(true, "android", networkType), true);
    assert.equal(shouldDeferMediaPreviewsOnCellular(true, "ios", networkType), true);
  }
});

test("ネイティブの確定した非携帯回線では自動取得を許可する", () => {
  for (const networkType of ["WIFI", "ETHERNET", "VPN", "BLUETOOTH", "WIMAX", "OTHER"]) {
    assert.equal(shouldDeferMediaPreviewsOnCellular(true, "android", networkType), false);
  }
});

test("WebのUNKNOWNは仕様上の通常値なので自動取得を保留しない", () => {
  assert.equal(shouldDeferMediaPreviewsOnCellular(true, "web", "UNKNOWN"), false);
  assert.equal(shouldDeferMediaPreviewsOnCellular(true, "web", undefined), false);
});

test("設定がオフなら回線種別にかかわらず自動取得を許可する", () => {
  assert.equal(shouldDeferMediaPreviewsOnCellular(false, "android", "CELLULAR"), false);
  assert.equal(shouldDeferMediaPreviewsOnCellular(false, "android", undefined), false);
});

test("携帯回線の取得保留が変わらない通知では状態参照を維持する", () => {
  const current = { deferred: true, enabled: true };
  assert.equal(reduceMediaPreviewDeferState(current, true, "android", "CELLULAR"), current);
  assert.equal(reduceMediaPreviewDeferState(current, true, "android", "UNKNOWN"), current);
});

test("取得保留の意味が変わる回線切替だけ新しい状態を返す", () => {
  const current = { deferred: true, enabled: true };
  assert.deepEqual(reduceMediaPreviewDeferState(current, true, "android", "WIFI"), {
    deferred: false,
    enabled: true,
  });
});

test("疑似携帯回線はWi-Fi接続を携帯回線判定へ置き換える", () => {
  assert.equal(resolveMediaPreviewNetworkType("WIFI", true), "CELLULAR");
  assert.equal(resolveMediaPreviewNetworkType("WIFI", false), "WIFI");
  assert.equal(shouldDeferMediaPreviewsOnCellular(true, "android", resolveMediaPreviewNetworkType("WIFI", true)), true);
  assert.equal(
    shouldDeferMediaPreviewsOnCellular(false, "android", resolveMediaPreviewNetworkType("WIFI", true)),
    false,
  );
});
