/** ポップアップが実際の深さに関わらず、返信ツリーの表示段を使うことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  estimatePopupRowHeight,
  exceedsPopupViewport,
  getPopupBodyWidth,
  getPopupInitialRowHeight,
  getPopupTreeIndent,
  popupLayoutKey,
} from "./popupTreeLayout.ts";

test("10段より深い返信では表示段に対応する字下げ幅を使う", () => {
  const rows = [
    { index: 1, treeDepth: 0, treeIndentLevel: 0 },
    { index: 10, treeDepth: 9, treeIndentLevel: 9 },
    { index: 11, treeDepth: 10, treeIndentLevel: 10 },
    { index: 61, treeDepth: 12, treeIndentLevel: 10 },
  ];
  assert.deepEqual(rows.map(getPopupTreeIndent), [0, 72, 80, 80]);
});

test("Androidは左右端を独立に丸めて、10段目でも本文を1px広く見積もらない", () => {
  assert.equal(getPopupBodyWidth(360, 0, 2), 336);
  assert.equal(getPopupBodyWidth(360, 80, 2), 256);
  assert.equal(getPopupBodyWidth(1080 / 2.625, 80, 2.625), (1054 - 247) / 2.625);
  for (const width of [0, 100, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(getPopupBodyWidth(width, 80, 2.625), undefined);
  }
});

test("ポップアップの計測条件は本文を処理せずに比較し、整形や名前の変更を区別する", () => {
  const props = { responseBodyStyle: { fontSize: 16 }, getResponseDisplay: assert.fail };
  const key = popupLayoutKey(320, props);
  assert.equal(popupLayoutKey(320, { ...props }), key);
  assert.notEqual(popupLayoutKey(400, props), key);
  for (const field of ["getResponseDisplay", "getResponseAlias", "getResponseDisplayName"]) {
    assert.notEqual(popupLayoutKey(320, { ...props, [field]: () => "" }), key);
  }
});

test("短文の初期行高と幅補正後の見積もりを揃え、本文の改行と文字設定を反映する", () => {
  for (const [header, line, margin] of [
    [20, 23, 4],
    [24, 32, 8],
  ]) {
    const initial = getPopupInitialRowHeight(header, line, margin);
    const estimate = (body) => estimatePopupRowHeight({ body }, 360, header, 15, line, margin);
    assert.equal(initial, 20 + header + 15 + margin + line);
    assert.equal(estimate("短文"), initial);
    assert.equal(estimate("一行目\n二行目\n三行目"), initial + 2 * line);
  }
});

test("少数でも一画面を超えるツリーを本文の再解析なしで検出する", () => {
  const style = { fontSize: 15, lineHeight: 23, marginTop: 4 };
  const row = {
    get body() {
      throw new Error("本文を読まない");
    },
  };
  assert.equal(exceedsPopupViewport(Array(8).fill(row), 680, 360, 20, style), false);
  assert.equal(exceedsPopupViewport(Array(12).fill(row), 680, 360, 20, style), true);
  const multiline = { body: "", bodyLayoutHint: Array(20).fill(200) };
  assert.equal(exceedsPopupViewport([multiline, multiline], 680, 360, 20, style), true);
  assert.equal(exceedsPopupViewport([multiline], 680, 360, 20, style), false);
});
