/** 保存済みの文字数と、Expoから受け取るUTF-8のバイト数を区別する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as policy from "./threadFileCachePolicy.ts";

test("同期・非同期で先頭のBOMやサロゲートペアを保持し、保存文字数と異なる場合は破棄する", async () => {
  const text = "\uFEFF名前<><>日付<>本文😀<>題名\n";
  const data = new TextEncoder().encode(text);
  const calls = [];
  class File {
    exists = true;
    bytesSync() {
      calls.push("sync");
      return data;
    }
    async bytes() {
      calls.push("async");
      return data;
    }
  }
  const { readThreadFileCacheText } = loadTypeScriptModule(
    new URL("./threadFileCache.native.ts", import.meta.url),
    {
      "expo-file-system": { File, Directory: class {}, Paths: { document: "test" } },
      "@/functions/thread/threadFileCachePolicy": policy,
    },
    { TextDecoder },
  );
  const name = "0123456789abcdef-abc-1.dat";
  assert.equal(await readThreadFileCacheText(name, text.length, true), text);
  assert.equal(await readThreadFileCacheText(name, text.length), text);
  assert.equal(await readThreadFileCacheText(name, data.length), null);
  assert.equal(await readThreadFileCacheText("../bad.dat", text.length), null);
  assert.deepEqual(calls, ["sync", "async", "async"]);
});
