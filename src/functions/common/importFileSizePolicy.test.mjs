import assert from "node:assert/strict";
import test from "node:test";
import { assertImportFileSize, MAX_DAT_IMPORT_BYTES, MAX_JSON_IMPORT_BYTES } from "./importFileSizePolicy.ts";

test("DATとJSONの読込上限を固定する", () => {
  assert.equal(MAX_DAT_IMPORT_BYTES, 25 * 1024 * 1024);
  assert.equal(MAX_JSON_IMPORT_BYTES, 8 * 1024 * 1024);
});

test("上限以下と不明なサイズは許可する", () => {
  assert.doesNotThrow(() => assertImportFileSize(MAX_DAT_IMPORT_BYTES, MAX_DAT_IMPORT_BYTES, "too large"));
  assert.doesNotThrow(() => assertImportFileSize(undefined, MAX_DAT_IMPORT_BYTES, "too large"));
  assert.doesNotThrow(() => assertImportFileSize(null, MAX_DAT_IMPORT_BYTES, "too large"));
});

test("上限を1バイトでも超えたファイルを拒否する", () => {
  assert.throws(
    () => assertImportFileSize(MAX_JSON_IMPORT_BYTES + 1, MAX_JSON_IMPORT_BYTES, "JSONが大きすぎます"),
    /JSONが大きすぎます/u,
  );
});

test("JSONはASCII・日本語・絵文字でも同じバイト上限で判定する", async () => {
  const { assertJsonFileContentsSize } = await import("./importFileSizePolicy.ts");
  for (const token of ["a", "あ", "😀"]) {
    const width = new TextEncoder().encode(token).byteLength;
    const base = token.repeat(Math.floor(MAX_JSON_IMPORT_BYTES / width));
    const exact = base + "a".repeat(MAX_JSON_IMPORT_BYTES % width);
    assert.doesNotThrow(() => assertJsonFileContentsSize(exact.slice(0, -1)));
    assert.doesNotThrow(() => assertJsonFileContentsSize(exact));
    assert.throws(() => assertJsonFileContentsSize(`${exact}a`), /大きすぎ/);
  }
});
