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
  assert.equal(complete.posts[0].headerLayoutHint, complete.posts[1].headerLayoutHint);
  assert.deepEqual(Array.from(complete.posts[1].negativeWarningTargets), [2, 3]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(complete.posts)),
    JSON.parse(JSON.stringify(enrichParsedDatMetadata(light.posts))),
  );
  assert.equal(light.posts[1].negativeWarningTargets, undefined);
});

test("Androidの原文参照はUTF-16位置から本文を戻し、安価・改行・画像と従来の文字列行を混在できる", async () => {
  const text = "😀を含む本文".repeat(480);
  const original = `先頭😀\n名前<><>日付<> &gt;&gt;${text}<br>末尾 <>題名\n`;
  const start = original.indexOf(text);
  const end = start + text.length;
  const suffix = "\nhttps://example.test/photo.png";
  const row = (id, body) => [id, "名前", "", "日付", "ID", "", body, id === 2, 10, String(id), "", ""];
  const rows = [row(1, [start, end]), row(2, [start, end, ">>1 ", suffix]), row(3, "短文")];
  const native = {
    beginDatParse() {},
    finishDatParse() {},
    parseDat: async () => JSON.stringify({ posts: [row(1, "短文")] }),
    parseDatWithBodySources: async () => JSON.stringify({ posts: rows }),
  };
  const { parseDatNative } = loadProjectModule(new URL("./parseDatNative.ts", import.meta.url), {
    "expo-modules-core": { requireOptionalNativeModule: () => native },
    "react-native": { Platform: { OS: "android" } },
    "@/functions/thread/threadLayoutTrace": { traceThreadLayout() {} },
  });
  const short = await parseDatNative("名前<><>日付<>短文<>題名\n".repeat(400));
  assert.deepEqual(
    Array.from(short.posts, (post) => post.body),
    ["短文"],
  );
  const result = await parseDatNative(original, 0, undefined, true);
  assert.deepEqual(
    Array.from(result.posts, (post) => post.body),
    [text, `>>1 ${text}${suffix}`, "短文"],
  );
  assert.deepEqual(Array.from(result.posts[1].anchorTargets), [1]);
  assert.equal(result.posts[1].mediaLayoutHint, 2);
  for (const invalid of [
    [-1, end],
    [start, original.length + 1],
    [end, start],
    [0, 1, "x"],
    [0, 1, null, ""],
  ]) {
    rows[1] = row(2, invalid);
    assert.equal(await parseDatNative(original), null);
  }
});
