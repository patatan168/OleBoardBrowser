import assert from "node:assert/strict";
import test from "node:test";
import { createHomeListPreview, encodeHomeListGeometry } from "./homeListPreview.ts";

test("Androidの一覧はカテゴリ・板・スレッドを同じ順序で渡し、長すぎるタイトルも行を詰めない", () => {
  const rows = [
    ["category", "カテゴリ", "", "", "", false, false, false],
    ["board", "板", "", "", "", true, false, true],
    ["thread", "あ".repeat(513), "", "", "", false, false, false],
    ["thread", "タイトル", "勢い 42", "100 レス", "新着 +3", true, true, false],
  ];
  const preview = createHomeListPreview(rows, (row) => row);
  assert.equal(preview.layout, "home");
  assert.deepEqual(preview.rows, [rows[0], rows[1], null, rows[3]]);
});

test("空の一覧や上限を超える一覧では全行のプレビューを作らない", () => {
  assert.equal(createHomeListPreview([], assert.fail), undefined);
  assert.equal(createHomeListPreview(Array(2001).fill("板"), assert.fail), undefined);
});

test("表示順の世代と実測高、未反映のスクロール補正を同じ配置データに含める", () => {
  assert.deepEqual(JSON.parse(encodeHomeListGeometry(2, [35, 52.5, 90], -3.5)), {
    key: 2,
    count: 3,
    debt: -3.5,
    changes: [0, 35, 1, 52.5, 2, 90],
  });
  assert.deepEqual(JSON.parse(encodeHomeListGeometry(3, [90, 52.5], 0)), {
    key: 3,
    count: 2,
    debt: 0,
    changes: [0, 90, 1, 52.5],
  });
});
