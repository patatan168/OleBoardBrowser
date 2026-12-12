/** 実際のメモ保存処理を使い、同時保存・削除・復元の整合性を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture() {
  let value = null;
  let fail = false;
  const api = loadProjectModule(new URL("./responseMemo.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => value,
      setItem: async (_, next) => {
        if (fail) {
          fail = false;
          throw new Error("failed");
        }
        value = next;
      },
      removeItem: async () => {
        value = null;
      },
    },
  });
  return {
    ...api,
    failNext: () => {
      fail = true;
    },
  };
}

test("同時追加の両方を保存し、削除と編集で古いメモを復活させない", async () => {
  const api = fixture();
  await Promise.all([api.saveManualResponseMemo("a", "a"), api.saveManualResponseMemo("b", "b")]);
  const entries = await api.loadResponseMemos();
  assert.equal(entries.length, 2);
  const a = entries.find((entry) => entry.body === "a");
  const b = entries.find((entry) => entry.body === "b");
  await Promise.all([api.removeResponseMemo(a.id), api.updateResponseMemo(b.id, "edited body", "edited")]);
  const remaining = await api.loadResponseMemos();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].title, "edited");
  assert.equal(remaining[0].body, "edited body");
});

test("HTTPの板で保存したレスメモは再読込とバックアップ復元後も残る", async () => {
  const api = fixture();
  const threadUrl = "http://example.invalid/test/read.cgi/news/123/";
  const responseUrl = `${threadUrl}2`;
  await api.saveResponseMemo({
    threadUrl,
    responseUrl,
    boardName: "ニュース",
    threadTitle: "スレッド",
    body: "本文",
    responseHeader: "2 名無しさん",
    responseNumber: 2,
  });
  const entries = await api.loadResponseMemos();
  assert.equal(entries[0]?.responseUrl, responseUrl);
  await api.replaceResponseMemos(entries);
  assert.equal((await api.loadResponseMemos())[0]?.responseUrl, responseUrl);
});

test("レス由来のメモを編集しても保存元と追加日時を保持し、削除済みのメモは復活させない", async () => {
  const api = fixture();
  await api.saveResponseMemo({
    body: "元の本文",
    responseHeader: "名前：名無しさん",
    responseNumber: 1,
    responseUrl: "https://example.invalid/test/read.cgi/board/123/1",
    threadTitle: "元スレッド",
    threadUrl: "https://example.invalid/test/read.cgi/board/123/",
    boardName: "板名",
  });
  const [original] = structuredClone(await api.loadResponseMemos());
  const [manual] = structuredClone(await api.saveManualResponseMemo("手入力メモ", ""));
  const body = "修正した本文\n2行目";
  await api.updateResponseMemo(original.id, body, "  検索  タイトル  ");
  assert.deepEqual(
    structuredClone(await api.loadResponseMemos()).find((entry) => entry.id === original.id),
    { ...original, body, title: "検索 タイトル" },
  );
  await assert.rejects(api.updateResponseMemo(original.id, " \n ", ""), /本文を入力/u);
  await api.updateResponseMemo(original.id, body, "");
  assert.deepEqual(
    structuredClone(await api.loadResponseMemos()).find((entry) => entry.id === original.id),
    { ...original, body },
  );
  const [, remaining] = await Promise.all([
    api.removeResponseMemo(original.id),
    api.updateResponseMemo(original.id, "削除後に届いた編集", ""),
  ]);
  assert.deepEqual(structuredClone(remaining), [manual]);
  assert.deepEqual(structuredClone(await api.loadResponseMemos()), [manual]);
});

test("保存失敗後も次のメモは保存できる", async () => {
  const api = fixture();
  api.failNext();
  const first = assert.rejects(api.saveManualResponseMemo("a", "a"), /failed/);
  const second = api.saveManualResponseMemo("b", "b");
  await Promise.all([first, second]);
  const entries = await api.loadResponseMemos();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].body, "b");
});

test("復元は先行操作の後、後続の追加の前に適用される", async () => {
  const api = fixture();
  await Promise.all([
    api.saveManualResponseMemo("old", "old"),
    api.replaceResponseMemos([]),
    api.saveManualResponseMemo("new", "new"),
  ]);
  const entries = await api.loadResponseMemos();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].body, "new");
});
