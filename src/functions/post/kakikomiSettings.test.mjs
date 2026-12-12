import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { normalizeKakikomiSettings } from "./kakikomiSettings.ts";

test("旧環境と不正な保存値では書き込み履歴の保存を無効にする", () => {
  assert.deepEqual(normalizeKakikomiSettings(undefined), { saveHistory: false });
  assert.deepEqual(normalizeKakikomiSettings({}), { saveHistory: false });
  assert.deepEqual(normalizeKakikomiSettings({ saveHistory: "true" }), { saveHistory: false });
});

test("書き込み履歴の保存は明示的なfalseだけを無効として保持する", () => {
  assert.deepEqual(normalizeKakikomiSettings({ saveHistory: false }), { saveHistory: false });
  assert.deepEqual(normalizeKakikomiSettings({ saveHistory: true }), { saveHistory: true });
});

for (const raw of ["", "{", "[]", "null"]) {
  test(`破損した書き込み履歴設定 ${raw} は保存無効として扱わない`, async () => {
    const { loadKakikomiSettings } = loadProjectModule(new URL("./kakikomiSettings.ts", import.meta.url), {
      "@react-native-async-storage/async-storage": { getItem: async () => raw },
    });
    await assert.rejects(loadKakikomiSettings(), /読み込めません/);
  });
}
