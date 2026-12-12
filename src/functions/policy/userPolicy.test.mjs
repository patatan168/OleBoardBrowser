/** 現行版への同意の保存と、不正値・保存失敗の扱いを実行する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

for (const initial of [null, "", "0", "999", "true"]) {
  test(`同意値${JSON.stringify(initial)}を現行版への同意とみなさず、同意操作後だけ許可する`, async () => {
    let stored = initial;
    const module = loadProjectModule(new URL("./userPolicy.ts", import.meta.url), {
      "@react-native-async-storage/async-storage": {
        getItem: async () => stored,
        setItem: async (_key, value) => {
          stored = value;
        },
      },
    });
    assert.equal(await module.hasAcceptedUserPolicy(), false);
    await module.acceptUserPolicy();
    assert.equal(await module.hasAcceptedUserPolicy(), true);
    assert.equal(stored, String(module.USER_POLICY_VERSION));
  });
}
test("同意の保存失敗を呼出元へ返し、次回読込も未同意のままにする", async () => {
  const module = loadProjectModule(new URL("./userPolicy.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => null,
      setItem: async () => {
        throw Error("write failure");
      },
    },
  });
  await assert.rejects(module.acceptUserPolicy(), /write failure/);
  assert.equal(await module.hasAcceptedUserPolicy(), false);
});
