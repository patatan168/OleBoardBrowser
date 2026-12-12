import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function fixture(platform, native) {
  const state = { timers: 0, moduleLoads: 0 };
  const api = loadTypeScriptModule(new URL("./yieldDatNativeControl.ts", import.meta.url), {
    "expo-modules-core": {
      requireOptionalNativeModule: () => {
        state.moduleLoads++;
        return native;
      },
    },
    "react-native": { Platform: { OS: platform } },
    "@/functions/dat/datParseCancellation": {
      yieldDatParseControl: async () => {
        state.timers++;
      },
    },
  });
  return { state, ...api };
}

test("Androidの背景解析は、停止中のJSタイマーを使わずnativeの非同期完了へ制御を返す", async () => {
  let calls = 0;
  const f = fixture("android", {
    yieldDatControl: async () => {
      calls++;
    },
  });
  await f.yieldDatNativeControl();
  assert.equal(calls, 1);
  assert.equal(f.state.timers, 0);
});

test("旧native・iOS・Webは従来の制御返却を維持し、対応外でnativeを要求しない", async () => {
  for (const [platform, native] of [
    ["android", null],
    ["android", {}],
    ["ios", null],
    ["web", null],
  ]) {
    const f = fixture(platform, native);
    await f.yieldDatNativeControl();
    assert.equal(f.state.timers, 1);
    assert.equal(f.state.moduleLoads, platform === "android" ? 1 : 0);
  }
});

test("nativeの失敗は保留するタイマーへ隠さず、背景処理の失敗として伝える", async () => {
  const f = fixture("android", {
    yieldDatControl: async () => {
      throw new Error("native stopped");
    },
  });
  await assert.rejects(f.yieldDatNativeControl(), /native stopped/);
  assert.equal(f.state.timers, 0);
});
