/** お気に入り板の読込失敗・復旧・連続編集を、実フックと保存境界で確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const equal = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const a = { name: "A", url: "https://example.invalid/a/" };
const b = { name: "B", url: "https://example.invalid/b/" };
function fixture() {
  const data = { stored: [a], failRead: false, failSave: false, writes: [], shown: [], errors: [] };
  const effects = [];
  const { useFavoriteBoards: createFavorites } = loadProjectModule(new URL("./useFavoriteBoards.ts", import.meta.url), {
    react: {
      useState: (v) => [typeof v === "function" ? v() : v, (v) => data.shown.push(v)],
      useCallback: (f) => f,
      useEffect: (f) => effects.push(f),
    },
    "@react-native-async-storage/async-storage": {
      getItem: async () => {
        if (data.failRead) throw Error("read");
        return JSON.stringify(data.stored);
      },
      setItem: async (_key, value) => {
        data.writes.push(JSON.parse(value));
        if (data.failSave) throw Error("write");
        data.stored = JSON.parse(value);
      },
    },
  });
  const api = createFavorites((...message) => data.errors.push(message));
  return {
    api,
    data,
    start: () =>
      effects.forEach((f) => {
        f();
      }),
    flush: () => new Promise((r) => setImmediate(r)),
  };
}
test("読込失敗後に板を追加しても既存のお気に入りを上書きしない", async () => {
  const f = fixture();
  f.data.failRead = true;
  f.start();
  await f.flush();
  await f.api.toggleBoardFavorite(b);
  equal(f.data.writes, []);
  equal(f.data.stored, [a]);
  assert.ok(f.data.errors.length > 0);
});
test("読込復旧時は保存済み一覧を表示し、古い表示からの操作は再操作を求める", async () => {
  const f = fixture();
  f.data.failRead = true;
  f.start();
  await f.flush();
  f.data.failRead = false;
  await f.api.toggleBoardFavorite(b);
  equal(f.data.writes, []);
  equal(f.api.favoriteBoardsQueue.getCurrent(), [a]);
  await f.api.toggleBoardFavorite(b);
  equal(f.data.stored, [a, b]);
});
test("連続する追加と削除は、両方の操作を保存する", async () => {
  const f = fixture();
  f.start();
  await f.flush();
  await Promise.all([f.api.toggleBoardFavorite(b), f.api.toggleBoardFavorite(a)]);
  equal(f.data.stored, [b]);
  equal(f.api.favoriteBoardsQueue.getCurrent(), [b]);
});
test("並べ替え・削除・正式名の更新を保存する", async () => {
  const f = fixture();
  f.data.stored = [a, b];
  f.start();
  await f.flush();
  await f.api.moveBoardFavorite(b.url, -1);
  equal(f.data.stored, [b, a]);
  f.api.refreshFavoriteBoardNames([{ ...b, name: "renamed" }]);
  await f.api.favoriteBoardsQueue.waitForPending();
  assert.equal(f.data.stored[0].name, "renamed");
  await f.api.deleteBoardFavorite(a.url);
  equal(f.data.stored, [{ ...b, name: "renamed" }]);
});
test("保存失敗後は確定値へ戻り、次の操作で保存を再開する", async () => {
  const f = fixture();
  f.start();
  await f.flush();
  f.data.failSave = true;
  await f.api.toggleBoardFavorite(b);
  equal(f.api.favoriteBoardsQueue.getCurrent(), [a]);
  f.data.failSave = false;
  await f.api.toggleBoardFavorite(b);
  equal(f.data.stored, [a, b]);
});
test("復元値が不明な場合は次の編集を保存せず、読込からやり直す", async () => {
  const f = fixture();
  f.start();
  await f.flush();
  f.api.favoriteBoardsQueue.invalidate();
  f.data.failRead = true;
  await f.api.toggleBoardFavorite(b);
  equal(f.data.writes, []);
});
