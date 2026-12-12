import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import { getSecureStorageKey } from "./sensitiveStorageKey.ts";

test("SecureStoreキーを未対応のエンコード指定なしでURL安全な形式へ変換する", () => {
  const legacyKey = "post-cookie:https://example.com/掲示板/";
  const expected = `ore-sensitive-v1.${Buffer.from(legacyKey, "utf8").toString("base64url")}`;

  assert.equal(getSecureStorageKey(legacyKey), expected);
  assert.match(getSecureStorageKey(legacyKey), /^ore-sensitive-v1\.[A-Za-z0-9_-]+$/u);
});
