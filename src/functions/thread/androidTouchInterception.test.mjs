import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

for (const platform of ["web", "ios", "android"]) {
  test(`${platform}: Android以外やネイティブ実装がない場合はノードを解決しない`, () => {
    const { disallowAndroidAncestorTouchInterception } = loadProjectModule(
      new URL("./androidTouchInterception.ts", import.meta.url),
      {
        "expo-modules-core": { requireOptionalNativeModule: () => null },
        "react-native": {
          Platform: { OS: platform },
          findNodeHandle: () => {
            throw Error("unsupported");
          },
        },
      },
    );
    assert.doesNotThrow(() => disallowAndroidAncestorTouchInterception({}));
  });
}

test("Androidでは有効なビュー番号だけをネイティブへ渡す", () => {
  const calls = [];
  const { disallowAndroidAncestorTouchInterception } = loadProjectModule(
    new URL("./androidTouchInterception.ts", import.meta.url),
    {
      "expo-modules-core": {
        requireOptionalNativeModule: () => ({ disallowAncestorInterception: (tag) => calls.push(tag) }),
      },
      "react-native": { Platform: { OS: "android" }, findNodeHandle: (target) => target },
    },
  );
  for (const tag of [null, undefined, "1", -1, 0, 1.5, 12]) disallowAndroidAncestorTouchInterception(tag);
  assert.deepEqual(calls, [12]);
});
