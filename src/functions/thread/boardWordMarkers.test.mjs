/** 板の分離、ワードの正規化、保存失敗と古い編集の拒否を実ストレージ境界で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture() {
  let value = null;
  let fail = false;
  const api = loadProjectModule(new URL("./boardWordMarkers.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => value,
      setItem: async (_key, next) => {
        if (fail) throw Error("disk");
        value = next;
      },
    },
  });
  return {
    api,
    setRaw: (next) => {
      value = next;
    },
    fail: () => {
      fail = true;
    },
  };
}
const setting = (boardUrl = "https://example.test/one/") => ({
  boardUrl,
  words: ["Apple", "日本語", "a+b"],
  enabled: true,
  color: "yellow",
});

test("板URL末尾とワードの空白・重複を正規化し、別の板の設定は混ぜない", async () => {
  const { api } = fixture();
  const saved = await api.saveBoardWordMarkers(
    [{ ...setting(), words: [" Apple ", "apple", "日本語"] }, setting("https://example.test/two")],
    [],
  );
  assert.deepEqual(JSON.parse(JSON.stringify(saved[0].words)), ["Apple", "日本語"]);
  assert.equal(api.getBoardWordMarkers(saved, "https://example.test/one///").words[0], "Apple");
  assert.equal(api.getBoardWordMarkers(saved, "https://example.test/other"), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(await api.loadBoardWordMarkers())), JSON.parse(JSON.stringify(saved)));
});

test("古い一覧からの保存と保存失敗で、保存済み設定を上書きしない", async () => {
  const f = fixture();
  const saved = await f.api.saveBoardWordMarkers([setting()], []);
  await assert.rejects(f.api.saveBoardWordMarkers([], []), /変更/);
  f.fail();
  await assert.rejects(f.api.saveBoardWordMarkers([], saved), /disk/);
  assert.equal((await f.api.loadBoardWordMarkers()).length, 1);
});

test("壊れた保存値と不正なワードを、空設定として扱わず拒否する", async () => {
  const f = fixture();
  for (const value of ["{broken", "{}", "[{}]"]) {
    f.setRaw(value);
    await assert.rejects(f.api.loadBoardWordMarkers());
  }
  f.setRaw(null);
  for (const invalid of [
    { ...setting(), words: [""] },
    { ...setting(), color: "invalid" },
    { ...setting(), words: ["x".repeat(201)] },
  ]) {
    await assert.rejects(f.api.saveBoardWordMarkers([invalid], []));
  }
});
