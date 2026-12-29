import assert from "node:assert/strict";
import test from "node:test";
import {
  createCompleteDatPreview,
  createInitialDatPreview,
  createInlineInitialDatPreview,
  resolveInitialDatPreviewResponseCount,
} from "./threadInitialDatPreview.ts";

test("初期表示位置の少し先までを先行解析する", () => {
  assert.equal(resolveInitialDatPreviewResponseCount(undefined, null), 64);
  assert.equal(resolveInitialDatPreviewResponseCount(104, null), 112);
  assert.equal(
    resolveInitialDatPreviewResponseCount(undefined, {
      responseNumber: 200,
      firstVisibleResponseNumber: 180,
      offsetWithinResponse: 0,
      offsetIsResponseRelative: true,
      readBoundaryViewportOffset: null,
      scrollOffset: 0,
      viewportWidth: 360,
      atEnd: false,
      responseCount: 300,
    }),
    188,
  );
});

test("指定レスで終わる完全なDAT接頭辞だけを返す", () => {
  assert.equal(createInitialDatPreview("1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n", 2), "1\n2\n");
  assert.equal(createInitialDatPreview("1\n2\n", 2), null);
  assert.equal(createInitialDatPreview("1\n2", 2), null);
});

test("保存位置まででDATの4分の1を超える場合は全文解析を優先する", () => {
  assert.equal(createInitialDatPreview("1111\n2222\n3\n4\n5\n6\n7\n8\n", 2), null);
});

test("受信プレビューは文字数上限内の完全な行だけを先行解析へ渡す", () => {
  const line = `i.imgur.com/photo.jpg ${"長".repeat(4095 - "i.imgur.com/photo.jpg ".length)}\n`;
  assert.deepEqual(createInlineInitialDatPreview(line.repeat(64)), { datText: line.repeat(4), shortened: true });
  assert.deepEqual(createInlineInitialDatPreview("1\n".repeat(256)), { datText: "1\n".repeat(64), shortened: false });
  assert.equal(createInlineInitialDatPreview(`${"長".repeat(16384)}\n短文\n`), null);
  assert.deepEqual(createInlineInitialDatPreview("完全な行\n未受信"), {
    datText: "完全な行\n",
    shortened: false,
  });
  assert.equal(createInlineInitialDatPreview(`${"長".repeat(4095)}\n`.repeat(64)), null);
});

test("一括受信の長文は文字数上限の完全な行までを表示し、短いDATと先頭行の途中では分割しない", () => {
  const line = `${"長".repeat(4095)}\n`;
  assert.equal(createCompleteDatPreview(line.repeat(16)), line.repeat(4));
  assert.equal(createCompleteDatPreview(line.repeat(15)), null);
  assert.equal(createCompleteDatPreview(`${"長".repeat(16384)}\n${line.repeat(16)}`), null);
});
