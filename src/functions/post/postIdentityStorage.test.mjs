/** 板別設定の実ストレージ処理を競合・破損・保存失敗で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as favorites from "../common/favoriteSearch.ts";
import * as parser from "../common/parseStoredSettingsJson.ts";
import * as serial from "../common/serialTaskQueue.ts";

const plain = (v) => JSON.parse(JSON.stringify(v));
const legacyKey = "board-post-identities-v1";
const identitiesKey = "board-post-identities-v2";
const favoritesKey = "board-favorite-response-searches-v2";
const previousFavoritesKey = "board-favorite-response-searches-v1";
function fixture() {
  const data = {
    values: new Map(),
    writes: [],
    privateReads: [],
    failRead: false,
    failWrite: false,
    failDelete: false,
  };
  const read = async (key) => {
    if (data.failRead === true || data.failRead === key) throw Error("read");
    return data.values.get(key) ?? null;
  };
  const write = async (key, value) => {
    if (data.failWrite === true || data.failWrite === key) throw Error("write");
    data.values.set(key, value);
    data.writes.push(key);
  };
  const api = loadTypeScriptModule(
    new URL("./postIdentityStorage.ts", import.meta.url),
    {
      "./privatePostStorage": {
        POST_IDENTITIES_KEY: legacyKey,
        loadPrivatePostValue: async (key) => {
          assert.notEqual(key, favoritesKey);
          data.privateReads.push(key);
          return read(key);
        },
        savePrivatePostValue: async (key, value) => {
          assert.notEqual(key, favoritesKey);
          return write(key, value);
        },
        deletePrivatePostValue: async (key) => {
          if (data.failDelete) throw Error("delete");
          data.values.delete(key);
        },
      },
      "./postValueStorage": {
        loadFavoriteSearchJson: read,
        saveFavoriteSearchJson: write,
      },
      "@/functions/board/boardDisplay": { getBoardFallbackName: () => "board" },
      "@/functions/common/favoriteSearch": favorites,
      "../common/serialTaskQueue.ts": serial,
      "../common/parseStoredSettingsJson.ts": parser,
    },
    { URL },
  );
  return { api, data };
}
const a = "https://example.invalid/a/";
const b = "https://example.invalid/b/";
const favorite = { query: "keep", orMode: false, regexMode: false };
test("同時に別の板へ記録した名前とメールを両方保持する", async () => {
  const { api } = fixture();
  await Promise.all([api.recordPostIdentity(a, "A", "sage"), api.recordPostIdentity(b, "B", "mail")]);
  const values = plain(await api.loadPostIdentities());
  assert.deepEqual(
    values.map((v) => v.lastName),
    ["A", "B"],
  );
});
test("同じ板の投稿記録と検索お気に入りの同時保存を両方保持する", async () => {
  const { api, data } = fixture();
  await Promise.all([
    api.recordPostIdentity(a, "A", "sage"),
    api.setBoardFavoriteResponseSearch(a, "board", favorite, true),
  ]);
  const value = plain(await api.loadPostIdentities())[0];
  assert.deepEqual(value.names, ["A"]);
  assert.deepEqual(value.favoriteSearches, [favorite]);
  assert.equal(Object.hasOwn(JSON.parse(data.values.get(identitiesKey))[0], "favoriteSearches"), false);
  assert.deepEqual(JSON.parse(data.values.get(favoritesKey))[a].favoriteSearches, [favorite]);
  assert.equal(data.values.get(favoritesKey).includes("sage"), false);
});
for (const raw of ["", "{", "{}", "null", "[null]"])
  test(`破損した保存値 ${raw} を空一覧として上書きしない`, async () => {
    const { api, data } = fixture();
    data.values.set(legacyKey, raw);
    await assert.rejects(api.recordPostIdentity(a, "A", "sage"));
    await assert.rejects(api.setBoardFavoriteResponseSearch(a, "board", favorite, true));
    assert.equal(data.values.get(legacyKey), raw);
    assert.equal(data.writes.length, 0);
  });
test("読込失敗から復旧した後の更新は既存の別板を保持する", async () => {
  const { api, data } = fixture();
  await api.recordPostIdentity(a, "A", "sage");
  data.failRead = true;
  await assert.rejects(api.recordPostIdentity(b, "B", "mail"));
  data.failRead = false;
  await api.recordPostIdentity(b, "B", "mail");
  assert.equal((await api.loadPostIdentities()).length, 2);
});
test("表示後に別の処理が保存した場合は一覧の古い編集を拒否する", async () => {
  const { api, data } = fixture();
  await api.recordPostIdentity(a, "A", "sage");
  const expected = await api.loadPostIdentities();
  await api.setBoardFavoriteResponseSearch(a, "board", favorite, true);
  const before = [...data.values];
  await assert.rejects(api.savePostIdentities([], expected), /変更/);
  assert.deepEqual([...data.values], before);
});
test("保存失敗しても後続処理は保存できる", async () => {
  const { api, data } = fixture();
  data.failWrite = true;
  await assert.rejects(api.recordPostIdentity(a, "A", "sage"));
  data.failWrite = false;
  await api.recordPostIdentity(b, "B", "mail");
  assert.deepEqual(
    plain(await api.loadPostIdentities()).map((v) => v.boardUrl),
    [b],
  );
});
test("バックアップの全置換と投稿追記も同じ保存順に従う", async () => {
  const { api } = fixture();
  await api.recordPostIdentity(a, "A", "sage");
  await Promise.all([api.savePostIdentities([]), api.recordPostIdentity(b, "B", "mail")]);
  assert.deepEqual(
    plain(await api.loadPostIdentities()).map((v) => v.boardUrl),
    [b],
  );
});

test("メールなしの復元は端末のメール履歴を残し、名前と検索設定だけを置き換える", async () => {
  const { api } = fixture();
  await api.recordPostIdentity(a, "端末名A", "mail-a");
  await api.recordPostIdentity(b, "端末名B", "mail-b");
  const localA = await api.loadBoardPostIdentity(a);
  await api.restorePostIdentitiesWithoutMails([
    { ...localA, names: ["復元名"], lastName: "復元名", favoriteSearches: [favorite], mails: ["外部のメール"] },
  ]);
  const values = plain(await api.loadPostIdentities());
  assert.deepEqual(values[0].names, ["復元名"]);
  assert.deepEqual(values[0].favoriteSearches, [favorite]);
  assert.deepEqual(values[0].mails, ["mail-a"]);
  assert.equal(values[0].lastMail, "mail-a");
  assert.deepEqual(values[1].names, []);
  assert.deepEqual(values[1].mails, ["mail-b"]);
  assert.equal(values[1].lastMail, "mail-b");
});

test("旧形式の移行を中断しても、先に確定したお気に入りと元のメールを保持する", async () => {
  const { api, data } = fixture();
  data.values.set(
    legacyKey,
    JSON.stringify([
      { boardUrl: a, names: ["旧名"], mails: ["旧メール"], lastMail: "旧メール", favoriteSearches: ["旧検索"] },
    ]),
  );
  data.failWrite = identitiesKey;
  await assert.rejects(api.migrateBoardFavoriteSearches(), /write/);
  assert.equal(data.values.has(legacyKey), true);
  const [legacyFavorite] = await api.loadBoardFavoriteResponseSearches(a);
  assert.equal(legacyFavorite.query, "旧検索");
  await api.setBoardFavoriteResponseSearch(a, "板A", legacyFavorite, false);
  await api.setBoardFavoriteResponseSearch(b, "板B", favorite, true);

  data.failWrite = false;
  data.failDelete = true;
  await assert.rejects(api.migrateBoardFavoriteSearches(), /delete/);
  assert.equal((await api.loadBoardPostIdentity(a)).lastMail, "旧メール");
  data.failDelete = false;
  await api.migrateBoardFavoriteSearches();
  assert.equal(data.values.has(legacyKey), false);
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(a)), []);
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(b)), [favorite]);
});

test("分離後の検索と投稿は、もう一方の保存領域の読込失敗に影響されない", async () => {
  const { api, data } = fixture();
  await api.recordPostIdentity(a, "A", "sage");
  data.failRead = identitiesKey;
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(a)), []);
  await api.setBoardFavoriteResponseSearch(a, "板A", favorite, true);
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(a.replace(/\/$/u, ""))), [favorite]);
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(b)), []);
  data.failRead = favoritesKey;
  assert.equal((await api.loadBoardPostIdentity(a)).lastMail, "sage");
  await api.recordPostIdentity(a, "B", "test");
  assert.equal((await api.loadBoardPostIdentity(a)).lastMail, "test");
});

test("直前の暗号化済みお気に入りを参照せず、新しい条件を平文JSONで保存する", async () => {
  const { api, data } = fixture();
  data.values.set(previousFavoritesKey, "aes-gcm-v1:previous");
  data.failRead = previousFavoritesKey;
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(a)), []);
  await api.setBoardFavoriteResponseSearch(a, "板A", favorite, true);
  assert.deepEqual(JSON.parse(data.values.get(favoritesKey))[a].favoriteSearches, [favorite]);

  data.privateReads.length = 0;
  data.failRead = legacyKey;
  assert.deepEqual(plain(await api.loadBoardFavoriteResponseSearches(a)), [favorite]);
  assert.deepEqual(data.privateReads, []);
  assert.equal(data.values.get(previousFavoritesKey), "aes-gcm-v1:previous");
});

test("新形式の復元は同じ板とバックアップ外の板のトリップ付き投稿名を端末に保持する", async () => {
  const { api } = fixture();
  await api.recordPostIdentity(a, "通常の旧名", "");
  await api.recordPostIdentity(a, "端末#keyA", "");
  await api.recordPostIdentity(b, "#keyB", "");
  const local = await api.loadBoardPostIdentity(a);
  await api.restorePostIdentitiesWithoutMails([{ ...local, names: ["移行名"], lastName: "" }], true);
  const first = await api.loadBoardPostIdentity(a);
  assert.deepEqual(plain(first.names), ["移行名", "端末#keyA"]);
  assert.equal(first.lastName, "端末#keyA");
  assert.equal((await api.loadBoardPostIdentity(b)).lastName, "#keyB");
});
