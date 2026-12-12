import assert from "node:assert/strict";
import test from "node:test";
import iconv from "iconv-lite";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("UTF-8のBOMを優先し、旧来文字コードでは指定したバイト範囲だけを変換する", () => {
  const { decodeTextBuffer } = loadProjectModule(new URL("./fetchText.ts", import.meta.url), {
    "expo/fetch": {},
    "expo-modules-core": {},
    "iconv-lite": iconv,
    "react-native": { Platform: { OS: "web" } },
  });
  assert.equal(decodeTextBuffer(Uint8Array.of(0xef, 0xbb, 0xbf, 0xff)), "�");
  assert.equal(decodeTextBuffer(new TextEncoder().encode("本文😀").buffer), "本文😀");
  for (const encoding of ["Shift_JIS", "EUC-JP"]) {
    const bytes = iconv.encode("x掲示板y", encoding);
    assert.equal(decodeTextBuffer(bytes.subarray(1, -1), encoding), "掲示板");
  }
});
