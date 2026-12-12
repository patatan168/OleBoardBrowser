/** メモ・履歴・お気に入り検索の公開読込が、先行する保存を追い越さないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const tick = () => new Promise((resolve) => setImmediate(resolve));
for (const spec of [
  {
    label: "メモ帳",
    path: "../memo/responseMemo.ts",
    load: "loadResponseMemos",
    write: (api) => api.saveManualResponseMemo("saved body", "saved title"),
  },
  {
    label: "アップロード履歴",
    path: "../upload/uploadHistory.ts",
    load: "loadUploadHistory",
    write: (api) =>
      api.recordUpload({
        id: "test",
        url: "https://example.test/image.png",
        serviceId: "catbox",
        fileName: "image.png",
        uploadedAt: Date.now(),
        mediaKind: "image",
      }),
  },
  {
    label: "履歴のお気に入り検索",
    path: "../upload/uploadHistoryFavoriteSearch.ts",
    load: "loadUploadHistoryFavoriteSearches",
    write: (api) => api.setUploadHistoryFavoriteSearch({ query: "saved", orMode: false }, true),
  },
]) {
  test(`${spec.label}の保存値が破損している間は、読込と差分更新を拒否する`, async () => {
    let stored;
    let writes = 0;
    const api = loadProjectModule(new URL(spec.path, import.meta.url), {
      "@react-native-async-storage/async-storage": {
        getItem: async () => stored,
        setItem: async (_key, next) => {
          writes += 1;
          stored = next;
        },
      },
    });
    for (const invalid of ["", "{private", "{}", "null"]) {
      stored = invalid;
      await assert.rejects(api[spec.load](), /保存データを読み込めません/u);
      await assert.rejects(spec.write(api), /保存データを読み込めません/u);
      assert.equal(stored, invalid);
      assert.equal(writes, 0);
    }
    stored = "[]";
    await spec.write(api);
    assert.equal((await api[spec.load]()).length, 1);
  });

  for (const failed of [false, true])
    test(`${spec.label}の読込は保存${failed ? "失敗" : "成功"}の確定を待つ`, async () => {
      let release,
        value = null,
        reads = 0;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const api = loadProjectModule(new URL(spec.path, import.meta.url), {
        "@react-native-async-storage/async-storage": {
          getItem: async () => {
            reads++;
            return value;
          },
          setItem: async (_key, next) => {
            await pending;
            if (failed) throw Error("disk");
            value = next;
          },
          removeItem: async () => {
            value = null;
          },
        },
      });
      const write = spec.write(api);
      const settled = failed ? assert.rejects(write, /disk/) : write;
      await tick();
      let readFinished = false;
      const read = api[spec.load]().then((entries) => {
        readFinished = true;
        return entries;
      });
      await tick();
      const before = { reads, readFinished };
      release();
      await settled;
      const entries = await read;
      assert.deepEqual(before, { reads: 1, readFinished: false });
      assert.equal(entries.length, failed ? 0 : 1);
    });
}
