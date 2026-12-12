/** 暗号化保存への移行を成功・失敗させ、旧値の保持と先読みの解放を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture({ secure = null, legacy = "legacy", failWrite = false } = {}) {
  const calls = [];
  const storage = new Map([["token", legacy]]);
  const encrypted = new Map();
  const module = loadProjectModule(new URL("./sensitiveStorage.native.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async (key) => {
        calls.push("legacy-read");
        return storage.get(key) ?? null;
      },
      removeItem: async (key) => {
        calls.push("legacy-delete");
        storage.delete(key);
      },
    },
    "expo-secure-store": {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: "device-only",
      getItemAsync: async (key) => {
        calls.push("secure-read");
        return encrypted.get(key) ?? secure;
      },
      setItemAsync: async (key, value, options) => {
        calls.push("secure-write");
        assert.equal(options.keychainAccessible, "device-only");
        if (failWrite) throw Error("secure failure");
        encrypted.set(key, value);
      },
      deleteItemAsync: async (key) => {
        encrypted.delete(key);
      },
    },
  });
  return { ...module, calls, storage, encrypted };
}
test("移行は暗号化保存の完了後にだけ平文を削除し、再読込は暗号化値を使う", async () => {
  const f = fixture();
  assert.equal(await f.loadSensitiveValue("token"), "legacy");
  assert.deepEqual(f.calls, ["secure-read", "legacy-read", "secure-write", "legacy-delete"]);
  assert.equal(f.storage.has("token"), false);
  assert.equal(await f.loadSensitiveValue("token"), "legacy");
  assert.deepEqual(f.calls.slice(-2), ["secure-read", "legacy-delete"]);
});
test("暗号化保存に失敗したら平文を残し、成功として返さない", async () => {
  const f = fixture({ failWrite: true });
  await assert.rejects(f.loadSensitiveValue("token"), /secure failure/);
  assert.equal(f.storage.get("token"), "legacy");
  assert.equal(f.calls.includes("legacy-delete"), false);
});
test("暗号化済みなら旧平文を読まず、欠損値を勝手に保存しない", async () => {
  const f = fixture({ secure: "encrypted" });
  assert.equal(await f.loadSensitiveValue("token"), "encrypted");
  assert.deepEqual(f.calls, ["secure-read", "legacy-delete"]);
  assert.equal(f.storage.has("token"), false);
  const empty = fixture({ legacy: null });
  assert.equal(await empty.loadSensitiveValue("token"), null);
  assert.equal(empty.calls.includes("secure-write"), false);
});
test("先読みを共有し、保存後は新値を返し、解放後は保存先を再読込する", async () => {
  const f = fixture({ secure: "original" });
  const release = f.preloadSensitiveValue("token");
  assert.equal(await f.loadSensitiveValue("token"), "original");
  assert.equal(await f.loadSensitiveValue("token"), "original");
  assert.equal(f.calls.filter((v) => v === "secure-read").length, 1);
  await f.saveSensitiveValue("token", "new");
  assert.equal(await f.loadSensitiveValue("token"), "new");
  release();
  assert.equal(await f.loadSensitiveValue("token"), "new");
  assert.equal(f.calls.filter((v) => v === "secure-read").length, 2);
  await f.deleteSensitiveValue("token");
  assert.equal(f.encrypted.size, 0);
  assert.equal(f.storage.size, 0);
});

test("旧Cookieの読込と同時にログアウトしても両方の保存先が空になる", async () => {
  const f = fixture();
  const read = f.loadSensitiveValue("token");
  const logout = f.deleteSensitiveValue("token");
  await Promise.all([read, logout]);
  assert.equal(await f.loadSensitiveValue("token"), null);
});

test("移行と重なった新しいCookieの保存が最後に確定する", async () => {
  const f = fixture();
  const release = f.preloadSensitiveValue("token");
  await f.saveSensitiveValue("token", "new");
  release();
  assert.equal(await f.loadSensitiveValue("token"), "new");
});
