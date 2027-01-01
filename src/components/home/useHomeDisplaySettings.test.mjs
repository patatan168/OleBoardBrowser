import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as queue from "../../functions/common/loadedSettingsQueue.ts";

/** 初回描画と保存値の反映後を分け、モデルを読み込まずに解放処理が登録されることを確認する。 */
async function countCleanups(OS, settings) {
  const states = [];
  let index = 0;
  let calls = 0;
  let releases = 0;
  let cleanup, onPressure;
  const { useHomeDisplaySettings: render } = loadTypeScriptModule(
    new URL("./useHomeDisplaySettings.ts", import.meta.url),
    {
      react: {
        startTransition: (fn) => fn(),
        useEffect(fn, deps) {
          const dispose = fn();
          if (deps.length === 1) cleanup = dispose;
        },
        useState(initial) {
          const key = index++;
          if (!(key in states)) states[key] = typeof initial === "function" ? initial() : initial;
          return [
            states[key],
            (value) => {
              states[key] = value;
            },
          ];
        },
      },
      "react-native": { Platform: { OS } },
      "@/functions/common/loadedSettingsQueue": queue,
      "@/functions/common/runtimeMemoryCleanup": {
        registerRuntimeMemoryCleanup: (_, fn) => {
          onPressure = fn;
          return () => {
            onPressure = undefined;
          };
        },
      },
      "@/functions/media/imageSafetyNative": {
        prepareImageSafety: () => calls++,
        releaseImageSafety: () => releases++,
      },
      "@/functions/media/mediaSettings": {
        DEFAULT_MEDIA_DISPLAY_SETTINGS: { hideGore: false, hideAdult: false },
        loadMediaDisplaySettings: async () => settings,
      },
      "@/functions/settings/interactionSettings": { loadInteractionSettings: async () => ({}) },
    },
  );
  const first = render(assert.fail);
  assert.equal(calls, 0);
  await first.mediaSettingsQueue.reload();
  index = 0;
  render(assert.fail);
  assert.equal(calls, 0);
  const registered = onPressure ? 1 : 0;
  onPressure?.();
  assert.equal(releases, registered);
  cleanup?.();
  assert.equal(releases, registered * 2);
  assert.equal(onPressure, undefined);
  return registered;
}

test("Android でグロまたはアダルトの保存設定が有効な場合だけホームで解放処理を登録する", async () => {
  assert.equal(await countCleanups("android", { hideGore: true }), 1);
  assert.equal(await countCleanups("android", { hideAdult: true }), 1);
  assert.equal(await countCleanups("android", { hideUnclassified: true }), 0);
  assert.equal(await countCleanups("ios", { hideAdult: true }), 0);
  assert.equal(await countCleanups("web", { hideGore: true }), 0);
});
