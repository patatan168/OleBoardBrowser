/** お気に入り検索の追加・解除が重なっても、別の更新を失わないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as favoriteSearch from "../common/favoriteSearch.ts";
import * as storedJson from "../common/parseStoredSettingsJson.ts";
import * as queue from "../common/serialTaskQueue.ts";

test("お気に入り検索の同時追加と解除で更新が失われない", async () => {
  let stored = null;
  const api = loadTypeScriptModule(new URL("./uploadHistoryFavoriteSearch.ts", import.meta.url), {
    "../common/parseStoredSettingsJson.ts": storedJson,
    "../common/serialTaskQueue.ts": queue,
    "@/functions/common/favoriteSearch": favoriteSearch,
    "@react-native-async-storage/async-storage": {
      getItem: async () => stored,
      setItem: async (_, value) => {
        stored = value;
      },
      removeItem: async () => {
        stored = null;
      },
    },
  });
  const a = { query: "猫", orMode: false, regexMode: false };
  const b = { query: "犬", orMode: true, regexMode: false };
  const c = { query: "鳥", orMode: false, regexMode: false };
  await Promise.all([api.setUploadHistoryFavoriteSearch(a, true), api.setUploadHistoryFavoriteSearch(b, true)]);
  assert.equal((await api.loadUploadHistoryFavoriteSearches()).length, 2);
  await Promise.all([api.setUploadHistoryFavoriteSearch(a, false), api.setUploadHistoryFavoriteSearch(c, true)]);
  assert.deepEqual(
    Array.from(await api.loadUploadHistoryFavoriteSearches(), (x) => x.query),
    ["犬", "鳥"],
  );
});
