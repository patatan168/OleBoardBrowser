/** オフライン用一覧の上限、索引の破損、保存失敗からの復帰を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const indexKey = "navigation-cache-index-v1";

/** ストレージ境界だけを置き換え、実際に残ったキーを確認する。 */
function fixture() {
  const data = new Map();
  const storage = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => data.set(key, value),
    multiSet: async (entries) => {
      for (const [key, value] of entries) data.set(key, value);
    },
    multiRemove: async (keys) => {
      for (const key of keys) data.delete(key);
    },
  };
  const api = loadProjectModule(new URL("./navigationCache.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": storage,
  });
  return { data, storage, api, index: () => JSON.parse(data.get(indexKey)) };
}

test("同時に保存しても板メニュー12件とスレ一覧30件を独立して保持する", async () => {
  const { data, api, index } = fixture();
  await Promise.all(
    Array.from({ length: 31 }, (_, i) =>
      Promise.all([api.saveBoardMenuCache(String(i), []), api.saveThreadListCache(String(i), [])]),
    ),
  );
  assert.equal(index().length, 42);
  assert.equal(data.size, 43);
  assert.equal(await api.loadBoardMenuCache("18"), null);
  assert.ok(await api.loadBoardMenuCache("19"));
  assert.equal(await api.loadThreadListCache("0"), null);
  assert.ok(await api.loadThreadListCache("1"));
});

test("索引末尾の重複、他の設定キー、種類の不一致を削除対象にしない", async () => {
  const { data, api, index } = fixture();
  for (let i = 0; i < 12; i++) await api.saveBoardMenuCache(String(i), []);
  const recent = index()[0];
  const other = [
    "settings",
    "navigation-cache-v1:threads:00000abc",
    "navigation-cache-v1:boards:abc",
    "navigation-cache-v1:boards:invalid",
  ];
  for (const key of other) data.set(key, "keep");
  data.set(indexKey, JSON.stringify([...index(), recent, ...other.map((key) => ({ ...recent, key }))]));
  await api.saveBoardMenuCache("new", []);
  assert.ok(await api.loadBoardMenuCache("11"));
  assert.equal(await api.loadBoardMenuCache("0"), null);
  for (const key of other) assert.equal(data.get(key), "keep");
  assert.equal(index().length, 12);
});

test("古い項目の削除に失敗した後、次の保存で索引と実データを上限に戻す", async () => {
  const { data, storage, api, index } = fixture();
  for (let i = 0; i < 12; i++) await api.saveBoardMenuCache(String(i), []);
  const remove = storage.multiRemove;
  storage.multiRemove = async () => {
    throw Error("storage");
  };
  await assert.rejects(api.saveBoardMenuCache("12", []), /storage/);
  for (let i = 0; i < 5; i++) await assert.rejects(api.saveBoardMenuCache(`pending-${i}`, []), /storage/);
  assert.equal(index().length, 13);
  assert.equal(data.size, 14);
  storage.multiRemove = remove;
  await api.saveBoardMenuCache("13", []);
  assert.equal(index().length, 12);
  assert.equal(data.size, 13);
  assert.ok(await api.loadBoardMenuCache("12"));
  assert.ok(await api.loadBoardMenuCache("13"));
});
