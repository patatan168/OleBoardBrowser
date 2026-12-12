/** ポップアップが実際の深さに関わらず、返信ツリーの表示段を使うことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createPopupTreeRows } from "./popupTreeLayout.ts";

test("10段より深い返信では表示段に対応する字下げ幅を使う", () => {
  const rows = createPopupTreeRows([
    { index: 1, treeDepth: 0, treeIndentLevel: 0 },
    { index: 10, treeDepth: 9, treeIndentLevel: 9 },
    { index: 11, treeDepth: 10, treeIndentLevel: 10 },
    { index: 61, treeDepth: 12, treeIndentLevel: 10 },
  ]);
  assert.deepEqual(
    rows.map((row) => row.indent),
    [0, 72, 80, 80],
  );
});
