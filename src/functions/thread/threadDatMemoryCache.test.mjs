import assert from "node:assert/strict";
import test from "node:test";
import {
  clearThreadDatMemory,
  forgetThreadDatMemory,
  getParsedThreadDatMemory,
  getParsedThreadDatPrefix,
  getThreadDatMemoryValue,
  rememberParsedThreadDatMemory,
  rememberThreadDatMemoryValue,
  reuseParsedThreadDatForUnchangedText,
} from "./threadDatMemoryCache.ts";
import { configureThreadMemoryCacheLimit } from "./threadMemoryCacheBudget.ts";

const createPost = (index) => ({
  body: `本文${index}`,
  date: "2026/08/19 12:00:00",
  donguri: "",
  hash: `hash-${index}`,
  id: `id-${index}`,
  index,
  mail: "",
  name: "名無しさん",
  secondaryId: "",
  wacchoi: "",
});

test.afterEach(() => {
  clearThreadDatMemory();
  configureThreadMemoryCacheLimit(8 * 1024 ** 3);
});

test("4GiB端末では古いスレッドから2件に絞る", () => {
  configureThreadMemoryCacheLimit(4 * 1024 ** 3);
  for (const id of ["thread-1", "thread-2", "thread-3"]) {
    rememberThreadDatMemoryValue(id, { byteLength: 1, datText: id, updatedAt: 1 });
  }
  assert.equal(getThreadDatMemoryValue("thread-1"), null);
  assert.ok(getThreadDatMemoryValue("thread-2"));
  assert.ok(getThreadDatMemoryValue("thread-3"));
});

test("DAT本文が一致する間だけ解析済みレスを再利用する", () => {
  const posts = [createPost(1)];
  const cache = { byteLength: 12, datText: "first-dat", updatedAt: 1 };

  rememberThreadDatMemoryValue("thread-1", cache);
  rememberParsedThreadDatMemory("thread-1", cache.datText, posts);

  assert.equal(getThreadDatMemoryValue("thread-1"), cache);
  assert.equal(getParsedThreadDatMemory("thread-1", "first-" + "dat"), posts);
  assert.equal(getParsedThreadDatMemory("thread-1", "changed-dat"), null);

  rememberThreadDatMemoryValue("thread-1", { ...cache, datText: "changed-dat", updatedAt: 2 });
  assert.equal(getParsedThreadDatMemory("thread-1", "changed-dat"), null);
});

test("直近4スレッドだけを保持し、参照したスレッドをLRU末尾へ移す", () => {
  for (let index = 1; index <= 4; index += 1) {
    rememberThreadDatMemoryValue(`thread-${index}`, {
      byteLength: index,
      datText: `dat-${index}`,
      updatedAt: index,
    });
  }
  assert.ok(getThreadDatMemoryValue("thread-1"));
  rememberThreadDatMemoryValue("thread-5", { byteLength: 5, datText: "dat-5", updatedAt: 5 });

  assert.equal(getThreadDatMemoryValue("thread-2"), null);
  assert.ok(getThreadDatMemoryValue("thread-1"));
  assert.ok(getThreadDatMemoryValue("thread-5"));
});

test("読み込み中のDATとレスはグローバルLRUから退避されても同一本文なら再利用する", () => {
  const posts = [createPost(1)];
  for (let index = 1; index <= 5; index += 1) {
    rememberThreadDatMemoryValue(`other-${index}`, {
      byteLength: index,
      datText: `other-dat-${index}`,
      updatedAt: index,
    });
  }

  assert.equal(getParsedThreadDatMemory("thread-1", "same-dat"), null);
  assert.equal(reuseParsedThreadDatForUnchangedText("same-dat", posts, "same-" + "dat"), posts);
  assert.equal(reuseParsedThreadDatForUnchangedText("same-dat", posts, "changed-dat"), null);
  assert.equal(reuseParsedThreadDatForUnchangedText("same-dat", [], "same-dat"), null);
});

test("個別削除と全削除でDATと解析結果を同時に破棄する", () => {
  rememberThreadDatMemoryValue("thread-1", { byteLength: 1, datText: "dat-1", updatedAt: 1 });
  rememberParsedThreadDatMemory("thread-1", "dat-1", [createPost(1)]);
  forgetThreadDatMemory("thread-1");
  assert.equal(getThreadDatMemoryValue("thread-1"), null);
  assert.equal(getParsedThreadDatMemory("thread-1", "dat-1"), null);

  rememberThreadDatMemoryValue("thread-2", { byteLength: 2, datText: "dat-2", updatedAt: 2 });
  clearThreadDatMemory();
  assert.equal(getThreadDatMemoryValue("thread-2"), null);
});

test("本文量またはレス数が上限を超えたら最終参照順に外し、大きな最新スレッドは残す", () => {
  const text = "あ".repeat(1024 ** 2 * 2);
  for (const key of ["a", "b"]) rememberParsedThreadDatMemory(key, text, [createPost(1)]);
  assert.ok(getParsedThreadDatMemory("a", text));
  rememberParsedThreadDatMemory("c", "small", [createPost(1)]);
  assert.equal(getParsedThreadDatMemory("b", text), null);
  assert.ok(getParsedThreadDatMemory("a", text));
  const posts = Array(9000).fill(createPost(1));
  rememberParsedThreadDatMemory("large", "large", posts);
  assert.equal(getParsedThreadDatMemory("a", text), null);
  assert.equal(getParsedThreadDatMemory("large", "large"), posts);
});

test("全文再取得では改行で確定した同一スレッドの先頭だけを再利用する", () => {
  const posts = [createPost(1)];
  const datText = "本文1\n";
  const next = `${datText}本文2\n`;
  rememberParsedThreadDatMemory("a", datText, posts);
  assert.equal(getParsedThreadDatPrefix("a", next).posts, posts);
  assert.equal(getParsedThreadDatPrefix("a", next).datText, datText);
  assert.equal(getParsedThreadDatPrefix("b", next), null);
  assert.equal(getParsedThreadDatPrefix("a", datText), null);
  assert.equal(getParsedThreadDatPrefix("a", "訂正1\n本文2\n"), null);
  rememberParsedThreadDatMemory("a", "本文1", posts);
  assert.equal(getParsedThreadDatPrefix("a", next), null);
  rememberThreadDatMemoryValue("a", { datText, byteLength: 8, updatedAt: 1, posts, requiresFullRefresh: true });
  assert.equal(getParsedThreadDatPrefix("a", next), null);
});
