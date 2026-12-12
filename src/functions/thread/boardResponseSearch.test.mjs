/** 通信・保存境界を置き換え、実DAT解析を伴う横断検索の上限・失敗・中断を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture(fetchDat, loadThreadCache = async () => null) {
  return loadProjectModule(
    new URL("./boardResponseSearch.ts", import.meta.url),
    {
      "@/functions/dat/fetchDat": { fetchDat },
      "@/functions/thread/threadCache": { loadThreadCache },
    },
    { Error },
  );
}
const dat = (body = "対象の本文") => `検証名<><>2026/01/01 ID:ABC<>${body}<>題\n`;
const threads = Array.from({ length: 6 }, (_, i) => ({
  key: String(i),
  url: `https://example.test/thread/${i}`,
  title: `検証${i}`,
}));
const options = { threads, query: "対象", field: "body", orMode: false, regexMode: false };

test("本文の日本語・数字と、大文字から生じる文字や結合記号を同じ検索画面で照合できる", async () => {
  const { searchBoardResponses } = fixture(async () => dat("本文12 コーヒー İ ẞ"));
  for (const query of ["本文12 コーヒー", '"本文12 コーヒー"', "ß", "\u0307"]) {
    const result = await searchBoardResponses({ ...options, threads: threads.slice(0, 1), query });
    assert.equal(result.results.length, 1, query);
  }
});

test("保存DATを優先し、1件の取得失敗を数え、結果を元スレッド順へ戻す", async () => {
  const requests = [];
  const f = fixture(
    async (url) => {
      requests.push(url);
      if (url === threads[2].url) throw Error("network failure");
      return dat();
    },
    async (url) => (url === threads[0].url ? { datText: dat() } : null),
  );
  const progress = [];
  const result = await f.searchBoardResponses({ ...options, onProgress: (value) => progress.push(value) });
  assert.equal(requests.includes(threads[0].url), false);
  assert.deepEqual(
    Array.from(result.results, (m) => m.thread.url),
    threads.filter((_, i) => i !== 2).map((t) => t.url),
  );
  assert.equal(result.failedThreadCount, 1);
  assert.equal(result.completedThreadCount, 6);
  assert.equal(result.cancelled, false);
  assert.equal(progress.at(-1).failedThreadCount, 1);
});
test("上限500件で打ち切りを返し、先頭からのレス番号を保持する", async () => {
  const f = fixture(async () => dat().repeat(600));
  const result = await f.searchBoardResponses({ ...options, threads: threads.slice(0, 1) });
  assert.equal(result.results.length, 500);
  assert.equal(result.results[499].response.index, 500);
  assert.equal(result.truncated, true);
  assert.equal(result.cancelled, false);
});
test("先に完了したスレッドと後続スレッドで500件の結果枠を共有する", async () => {
  const f = fixture(async (url) => dat().repeat(url === threads[0].url ? 350 : 600));
  const result = await f.searchBoardResponses({ ...options, threads: threads.slice(0, 2) });
  assert.equal(result.results.length, 500);
  assert.equal(result.results[349].thread, threads[0]);
  assert.equal(result.results[349].response.index, 350);
  assert.equal(result.results[499].thread, threads[1]);
  assert.equal(result.results[499].response.index, 150);
  assert.equal(result.truncated, true);
});
test("開始前の中断は通信せず結果通知もしない", async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return dat();
  });
  const controller = new AbortController();
  controller.abort();
  const result = await f.searchBoardResponses({
    ...options,
    signal: controller.signal,
    onMatches: () => {
      calls++;
    },
  });
  assert.equal(result.cancelled, true);
  assert.equal(result.results.length, 0);
  assert.equal(calls, 0);
});
test("ID通常検索は接頭辞を外して完全一致し、空入力は一致させない", () => {
  const f = fixture(async () => dat());
  const item = { id: "ABC", secondaryId: "SECOND" };
  assert.equal(f.createBoardResponseMatcher("ID:abc", "id", false, false)(item), true);
  assert.equal(f.createBoardResponseMatcher("AB", "id", false, false)(item), false);
  assert.equal(f.createBoardResponseMatcher("", "id", false, false)(item), false);
  assert.equal(f.createBoardResponseMatcher("second", "id", false, false)(item), true);
});

test("全欄ANDは複数の欄をまたいで一致し、正規表現は欄ごとの境界を維持する", () => {
  const f = fixture(async () => dat());
  const item = { body: "本文 Alpha", name: "名前", id: "ABC", secondaryId: "DEF", wacchoi: "AA-bb", donguri: "Lv.12" };
  assert.equal(f.createBoardResponseMatcher("alpha ID:def 名前 Lv.12", "all", false)(item), true);
  assert.equal(f.createBoardResponseMatcher("alpha absent", "all", false)(item), false);
  assert.equal(f.createBoardResponseMatcher("missing id:a", "all", true)(item), true);
  assert.equal(f.createBoardResponseMatcher("^ID:ABC$", "all", false, true)(item), true);
  assert.equal(f.createBoardResponseMatcher("Alpha.*名前", "all", false, true)(item), false);
});
