import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("Androidの先行表示後の復元は、返信情報と注意画像を後から補完した場合と一致する", async () => {
  const bodies = ["本文", ">>2, 3 グロ", ">>1-11", ">>1 >>2 >>1", ">>2-4", ">>1,2,3,4,5,6"];
  const native = {
    beginDatParse() {},
    finishDatParse() {},
    parseDat: async (_text, start) =>
      JSON.stringify({
        posts: bodies.map((body, i) => [
          start + i + 1,
          "名前",
          "",
          "日付",
          "ID",
          "",
          body,
          false,
          1,
          String(i),
          "",
          "",
        ]),
      }),
  };
  const { parseDatNative } = loadProjectModule(new URL("./parseDatNative.ts", import.meta.url), {
    "expo-modules-core": { requireOptionalNativeModule: () => native },
    "react-native": { Platform: { OS: "android" } },
    "@/functions/thread/threadLayoutTrace": { traceThreadLayout() {} },
  });
  const { enrichParsedDatMetadata } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const light = await parseDatNative("test", 64);
  const complete = await parseDatNative("test", 64, undefined, true);
  assert.equal(light.posts[0].anchorTargets, undefined);
  assert.equal(complete.posts[0].index, 65);
  assert.deepEqual(Array.from(complete.posts[1].negativeWarningTargets), [2, 3]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(complete.posts)),
    JSON.parse(JSON.stringify(enrichParsedDatMetadata(light.posts))),
  );
  assert.equal(light.posts[1].negativeWarningTargets, undefined);
});
