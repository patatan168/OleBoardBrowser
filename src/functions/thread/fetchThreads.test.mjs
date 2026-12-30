/** 一覧取得の改行、重複、掲示板別のタイトルと件数を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function parse(subject, url = "https://example.invalid/list/") {
  const { fetchThreads } = loadProjectModule(new URL("./fetchThreads.ts", import.meta.url), {
    "@/functions/common/fetchText": { fetchText: async () => subject },
  });
  return fetchThreads(url);
}

test("改行混在と不正行を含むsubjectの末尾まで、タイトル内の括弧や重複を保つ", async () => {
  const rows = await parse("\r\n12.dat<> A&amp;B (前編) (1)\r\ninvalid\n\n12.dat<>別行 (21)\n13.dat<>末尾(0)");
  assert.deepEqual(
    Array.from(rows, (row) => [row.key, row.title, row.responseCount]),
    [
      ["12", "A&B (前編)", 1],
      ["12", "別行", 21],
      ["13", "末尾", 0],
    ],
  );
  assert.equal(rows[2].url, "https://example.invalid/test/read.cgi/list/13/");
  assert.equal((await parse("")).length, 0);
  await assert.rejects(parse("  <html>error"), /HTML/);
});

test("CGI形式はしたらばだけ同じキーの2行目を除く", async () => {
  const subject = "123.cgi,先頭 (12)\r\n123.cgi,重複 (14)\n456.cgi,最後(15)\n";
  const first = await parse(subject, "https://jbbs.shitaraba.net/test/1234/");
  const second = await parse(subject, "https://machi.to/sample/");
  assert.deepEqual(
    Array.from(first, (row) => row.title),
    ["先頭", "最後"],
  );
  assert.deepEqual(
    Array.from(second, (row) => row.title),
    ["先頭", "重複", "最後"],
  );
});
