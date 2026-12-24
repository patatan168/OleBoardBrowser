/** レス単位でURLの混在、投稿者、返信のORと検索語とのANDを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { filterThreadResponses } = loadProjectModule(new URL("./threadSearchFilters.ts", import.meta.url), {});
const items = [
  "猫 https://example.test/cat.jpg",
  "鳥 https://example.test/bird.mp4",
  "猫 https://example.test/page",
  "犬 ttps://example.test/dog.png https://example.test/page",
  "猫",
  "猫 >>5",
  "犬 >>3",
  "https://youtu.be/abcdefghijk",
].map((body, i) => ({ body, index: i + 1 }));
const select = (...filters) => filterThreadResponses(items, filters, new Set([5]), new Set([6]));
const ids = (rows) => rows.map((r) => r.index);
test("メディアだけのレスはリンクから外し、混在時はどちらでも表示する", () => {
  assert.equal(select(), items);
  assert.deepEqual(ids(select("メディア")), [1, 2, 4, 8]);
  assert.deepEqual(ids(select("リンク")), [3, 4]);
  assert.deepEqual(ids(select("リンク", "メディア")), [1, 2, 3, 4, 8]);
});
test("自分と返信は自分のレスへの参照だけを対象にし、検索語でさらに絞れる", () => {
  assert.deepEqual(ids(select("自分")), [5]);
  assert.deepEqual(ids(select("返信")), [6]);
  assert.deepEqual(ids(select("自分", "返信", "メディア").filter((r) => r.body.includes("猫"))), [1, 5, 6]);
});

test("Xの投稿と板・スレッドURLはリンク、Xの画像と動画の直リンクはメディア", () => {
  const rows = [
    "https://x.com/example/status/123",
    "https://example.test/news/",
    "https://example.test/test/read.cgi/news/1760000010/",
    "https://pbs.twimg.com/media/example.jpg",
    "https://video.twimg.com/tweet_video/example.mp4",
  ].map((body, index) => ({ body, index }));
  assert.deepEqual(ids(filterThreadResponses(rows, ["リンク"], new Set(), new Set())), [0, 1, 2]);
  assert.deepEqual(ids(filterThreadResponses(rows, ["メディア"], new Set(), new Set())), [3, 4]);
});

test("同じレスのリンク判定を再利用し、更新で別の本文になれば判定し直す", () => {
  let reads = 0;
  const row = {
    index: 1,
    get body() {
      reads++;
      return "https://example.test/news/";
    },
  };
  const empty = new Set();
  const find = (post, filters) => filterThreadResponses([post], filters, empty, empty);
  assert.equal(find(row, ["リンク"]).length, 1);
  assert.equal(find(row, ["リンク", "返信"]).length, 1);
  assert.equal(reads, 1);
  assert.equal(find({ index: 1, body: "https://example.test/image.png" }, ["リンク"]).length, 0);
});

test("DATのヒントあり・なしで混在URL、スキーム省略、URLに見える地の文の判定が一致する", () => {
  const rows = [
    ["https://example.test/test.jpg", 2],
    ["https://example.test/test.jpg x.com/test/status/123", 2],
    ["https://example.test/ https://example.test/test.mp4", 1],
    ["ttps://example.test/a.jpg https://example.test/b.png", 2],
    ["x.com/test/status/123", 0],
    ["ftp://example.test/ http:// ", 0],
    ["https://example.test/news/", 0],
    ["https://youtu.be/abcdefghijk", 1],
  ].map(([body, mediaLayoutHint], index) => ({ index, body, bodyHasUrlScheme: true, mediaLayoutHint }));
  const empty = new Set();
  for (const [filters, expected] of [
    [["リンク"], [1, 2, 4, 6]],
    [["メディア"], [0, 1, 2, 3, 7]],
    [
      ["メディア", "リンク"],
      [0, 1, 2, 3, 4, 6, 7],
    ],
  ]) {
    for (const posts of [rows, rows.map(({ body, index }) => ({ body, index }))])
      assert.deepEqual(ids(filterThreadResponses(posts, filters, empty, empty)), expected);
  }
});
