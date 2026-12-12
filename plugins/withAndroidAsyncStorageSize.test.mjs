import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const {
  ANDROID_ASYNC_STORAGE_SIZE_MB,
  ASYNC_STORAGE_SIZE_PROPERTY,
  setGradleProperty,
} = require("./withAndroidAsyncStorageSize.js");

test("AsyncStorage上限を48MBへ追加する", () => {
  const properties = [];
  setGradleProperty(properties, ASYNC_STORAGE_SIZE_PROPERTY, String(ANDROID_ASYNC_STORAGE_SIZE_MB));

  assert.deepEqual(properties, [{ type: "property", key: "AsyncStorage_db_size_in_MB", value: "48" }]);
});

test("既存のAsyncStorage上限を重複させず更新する", () => {
  const properties = [
    { type: "comment", value: "cache" },
    { type: "property", key: ASYNC_STORAGE_SIZE_PROPERTY, value: "10" },
  ];
  setGradleProperty(properties, ASYNC_STORAGE_SIZE_PROPERTY, String(ANDROID_ASYNC_STORAGE_SIZE_MB));

  assert.equal(properties.filter((property) => property.key === ASYNC_STORAGE_SIZE_PROPERTY).length, 1);
  assert.equal(properties[1]?.value, "48");
});
