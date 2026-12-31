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

test("全欄検索で別欄のAND、ID接頭辞、Unicode小文字化と欄の境界を保つ", () => {
  const { createBoardResponseMatcher } = fixture(async () => "");
  const response = { body: "本文İ", name: "名前", donguri: "木", id: "ABC123", secondaryId: "Z789", wacchoi: "猫" };
  for (const [query, orMode, expected] of [
    ["本文 名前 123 789 木 猫", false, true],
    ["本文 不在", false, false],
    ["不在 猫", true, true],
    ["名前木", false, false],
    ["ID:ABC id:z789", false, true],
    ["\u0307", false, true],
    ["123 789", true, true],
  ]) {
    assert.equal(createBoardResponseMatcher(query, "all", orMode)(response), expected, query);
  }
  assert.equal(createBoardResponseMatcher("id:", "all", false)({ ...response, id: "", secondaryId: "" }), false);
});

test("全欄のID・URL照合で本文中の表記とコロンを含まない別の検索語を取りこぼさない", () => {
  const { createBoardResponseMatcher } = fixture(async () => "");
  const response = {
    body: "ID:xYz https://EXAMPLE.test/",
    name: "",
    donguri: "",
    id: "ABC",
    secondaryId: "",
    wacchoi: "",
  };
  assert.equal(createBoardResponseMatcher("ID:XYZ HTTPS://example.test", "all", false)(response), true);
  const plain = { ...response, body: "Test" };
  assert.equal(createBoardResponseMatcher("ID:abc test", "all", false)(plain), true);
  assert.equal(createBoardResponseMatcher("ID:xyz test", "all", true)(plain), true);
  assert.equal(createBoardResponseMatcher("ID:xyz", "all", false)(plain), false);
});

test("全欄検索のIDは接頭辞を含めて小文字化し、文脈で変わるギリシャ文字も照合する", () => {
  const { createBoardResponseMatcher } = fixture(async () => "");
  const response = { body: "", name: "", donguri: "", id: "", secondaryId: "", wacchoi: "" };
  const matches = createBoardResponseMatcher("id:ς", "all", false);
  assert.equal(matches({ ...response, id: "Σ" }), true);
  assert.equal(matches({ ...response, secondaryId: "Σ" }), true);
});

test("行の事前判定でレス番号、タグをまたぐ語、数値参照、混在ORと正規表現を保つ", async () => {
  const source = `${dat("なし")}\r\n${dat("検<b>索</b>")}${dat("&amp;#x691c;索")}${dat("ABC")}`;
  const { searchBoardResponses } = fixture(async () => source);
  for (const [query, field, orMode, regexMode, expected] of [
    ["検索", "body", false, false, [2, 3]],
    ["検索 検証名", "all", false, false, [2, 3]],
    ["検索 abc", "body", true, false, [2, 3, 4]],
    ["検索 なし", "body", true, false, [1, 2, 3]],
    ["検索|ABC", "body", false, true, [2, 3, 4]],
  ]) {
    const result = await searchBoardResponses({ threads: threads.slice(0, 1), query, field, orMode, regexMode });
    assert.deepEqual(
      Array.from(result.results, (item) => item.response.index),
      expected,
    );
  }
});

test("DAT単位の除外でも大小文字、数値参照、ID接頭辞とORの一致を保つ", async () => {
  const source = "名前<><>2026/01/01(木) 12:34:56.11 ID:XYZ<> Ａ K İ A<b>B</b>C &#x691c;索 😀 <>題\n";
  const { searchBoardResponses } = fixture(async () => source);
  for (const [query, field, orMode] of [
    ["xyz", "id", false],
    ["ID:xyz", "all", false],
    ["abc", "body", false],
    ["k", "body", false],
    ["i", "body", false],
    ["検索", "all", false],
    ["存在しない 😀", "all", true],
  ]) {
    const result = await searchBoardResponses({ ...options, threads: threads.slice(0, 1), query, field, orMode });
    assert.equal(result.results.length, 1, query);
    assert.equal(result.results[0].response.date, "2026/01/01(木) 12:34:56.11");
    assert.equal(result.results[0].response.body, "Ａ K İ ABC 検索 😀");
  }
});

test("通常ID検索では構成文字が全行にあっても並びが異なるDATを解析前に除外する", async () => {
  let parses = 0;
  const { searchBoardResponses } = loadProjectModule(new URL("./boardResponseSearch.ts", import.meta.url), {
    "@/functions/dat/fetchDat": { fetchDat: async () => dat().repeat(1000) },
    "@/functions/thread/threadCache": { loadThreadCache: async () => null },
    "@/functions/dat/datParseScheduler": {
      runDatParseScheduled: async (_, signal, parse) => {
        parses++;
        return parse(signal);
      },
    },
  });
  const result = await searchBoardResponses({ ...options, field: "id", query: "ID:cBa" });
  assert.equal(result.completedThreadCount, threads.length);
  assert.equal(result.failedThreadCount, 0);
  assert.equal(result.results.length, 0);
  assert.equal(parses, 0);
});

test("IDの事前判定は追加ID、したらば、まちBBS、大小文字と完全一致を維持する", async () => {
  const source = [
    "名</b> (ﾜｯﾁｮｲ abcd-1234)<b></b> (abC1234)<b><><>日 ID:ABC<>本文<>題",
    "名<><>日 ID:XCBA<>CBA<>題",
    "17<>名<><>日<>本文<>題<>cBa",
    "21<>名<><>2026/01/01 ID:K9+/<>本文<>題",
    "名<><>日 ID:a.b<>本文<>題",
  ].join("\n");
  const { searchBoardResponses } = fixture(async () => source);
  for (const [query, orMode, expected] of [
    ["ID:CBA", false, [17]],
    ["abc ABC1234", false, [1]],
    ["abc1234", false, [1]],
    ["id:abc1234 id:cba", true, [1, 17]],
    ["k9+/", false, [21]],
    ["a.b", false, [5]],
  ]) {
    const result = await searchBoardResponses({ ...options, threads: threads.slice(0, 1), field: "id", query, orMode });
    assert.deepEqual(
      Array.from(result.results, (item) => item.response.index),
      expected,
      query,
    );
  }
});

test("欄別の検索語を強調表示・解析済みレス・DAT検索で同じように扱う", async () => {
  const source = "名</b> (ﾜｯﾁｮｲ abcd-1234)<b></b> (abC1234)<b><><>日 ID:ABC<>Foo Bar<>題";
  const api = fixture(async () => source);
  for (const [field, query, highlight, regexMode = false] of [
    ["id", "ID:ABC id:abc1234", "abc abc1234"],
    ["wacchoi", "(ﾜｯﾁｮｲ：abcd-1234)", "abcd-1234"],
    ["body", '"Foo Bar"', "foo bar"],
    ["name", "名", "名"],
    ["all", "ID:abc Bar", "id:abc bar"],
    ["id", "^ABC$", "^ABC$", true],
  ]) {
    assert.equal(api.getBoardResponseSearchHighlightQuery(query, field, regexMode), highlight);
    const result = await api.searchBoardResponses({
      ...options,
      threads: threads.slice(0, 1),
      field,
      query,
      regexMode,
    });
    assert.equal(result.results.length, 1, query);
    assert.equal(api.matchesBoardResponse(result.results[0].response, query, field, false, regexMode), true);
  }
});
