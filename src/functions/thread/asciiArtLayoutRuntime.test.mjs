/** 実際のAAレイアウト入口で、OSの描画単位・文字設定・メモリー解放の接続を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as core from "./asciiArtLayoutCore.ts";
import { getTextarAdvanceRatio } from "./textarAdvance.ts";

test("Androidだけ端末密度で寸法を求め、再表示でも設定サイズを固定せず解放後は再生成する", () => {
  const platform = { OS: "android" };
  let cleanup;
  let calls = 0;
  const { getAsciiArtLayout } = loadTypeScriptModule(new URL("./asciiArtLayout.ts", import.meta.url), {
    "react-native": { Platform: platform, PixelRatio: { get: () => 2.625 } },
    "../common/runtimeMemoryCleanup": {
      registerRuntimeMemoryCleanup: (_key, run) => {
        cleanup = run;
      },
    },
    "./asciiArtLayoutCore": core,
    "./textarAdvance": {
      getTextarAdvanceRatio: (character) => {
        calls += 1;
        return getTextarAdvanceRatio(character);
      },
    },
  });
  const body = "─".repeat(30);
  const android = getAsciiArtLayout(body, 300, 24);
  assert.deepEqual(
    android,
    core.calculateAsciiArtLayout(body, Math.round(300 * 2.625) / 2.625, getTextarAdvanceRatio, 24, 2.625),
  );
  const once = calls;
  assert.equal(getAsciiArtLayout(body, 600, 10).fontSize, 10);
  assert.equal(calls, once);
  for (const os of ["web", "ios"]) {
    platform.OS = os;
    assert.deepEqual(
      getAsciiArtLayout(body, 300, 24),
      core.calculateAsciiArtLayout(body, 300, getTextarAdvanceRatio, 24),
    );
    assert.equal(calls, once);
  }
  cleanup();
  getAsciiArtLayout(body, 300, 24);
  assert.equal(calls, once * 2);
});
