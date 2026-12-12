import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  getMediaBlankTargetWidth,
  getMediaPreviewWindow,
  hasMediaPreviewViewportChanged,
} from "./mediaThumbnailLayout.ts";

test("単一画像の右側だけを横スクロール外のレス操作面にする", () => {
  assert.equal(getMediaBlankTargetWidth(800, 1, 520, 8), 272);
});

test("サムネイルが表示幅を超える場合は画像上へ操作面を重ねない", () => {
  assert.equal(getMediaBlankTargetWidth(800, 2, 520, 8), 0);
  assert.equal(getMediaBlankTargetWidth(800, 0, 520, 8), 0);
});

test("未確定または不正な寸法を安全な幅へ収める", () => {
  assert.equal(getMediaBlankTargetWidth(Number.NaN, 1, 520, 8), 0);
  assert.equal(getMediaBlankTargetWidth(800, 1, Number.NaN, -8), 800);
});

test("20枚の先頭・途中・末尾で、見える画像と先読みだけに範囲を絞る", () => {
  assert.deepEqual(getMediaPreviewWindow(0, 400, 20, 200, 10), { start: 0, end: 3 });
  assert.deepEqual(getMediaPreviewWindow(5, 400, 20, 200, 10), { start: 4, end: 8 });
  assert.deepEqual(getMediaPreviewWindow(20, 400, 20, 200, 10), { start: 17, end: 19 });
  assert.deepEqual(getMediaPreviewWindow(0, 400, 2, 200, 10), { start: 0, end: 1 });
});

test("画面幅からレス内の表示幅に変わっても、画像範囲と余白が同じなら描画を要求しない", () => {
  assert.equal(hasMediaPreviewViewportChanged(390, 350, 0, 3, 200, 10), false);
  assert.equal(hasMediaPreviewViewportChanged(390, 350, 0, 1, 200, 10), true);
  assert.equal(hasMediaPreviewViewportChanged(420, 421, 3, 10, 200, 10), true);
  assert.equal(hasMediaPreviewViewportChanged(410, 410, 3, 10, 200, 10), false);
});

/** 本番のloadPreview式を実行し、範囲解除が縦の解放・注意画像・背面停止を上書きしないことを検証する。 */
async function loadPreviewDecision() {
  const source = await readFile(new URL("../../components/thread/MediaThumbnailList.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("media.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && node.name.getText(ast) === "loadPreview")
      expression = node.initializer.expression.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(expression);
  return (overrides = {}) =>
    vm.runInNewContext(expression, {
      releasePreviews: false,
      hidden: false,
      mediaIndex: 0,
      mediaPreviewWindow: { start: 0, end: 2 },
      media: { previewType: "video", previewUrl: "video" },
      cachedPreviewUrls: new Set(),
      suspendPreviews: false,
      viewerVisible: false,
      anyViewerVisible: false,
      keepReadyPreview: false,
      ...overrides,
    });
}

test("横と縦の先読み範囲を外れた画像は表示済みでも解放する", async () => {
  const load = await loadPreviewDecision();
  assert.equal(load(), true);
  assert.equal(load({ mediaIndex: 99, keepReadyPreview: true }), false);
  for (const previewType of ["image", "video"]) {
    assert.equal(
      load({
        releasePreviews: true,
        keepReadyPreview: true,
        media: { previewType, previewUrl: "cached" },
        cachedPreviewUrls: new Set(["cached"]),
      }),
      false,
    );
  }
  assert.equal(load({ hidden: true }), false);
  assert.equal(load({ suspendPreviews: true }), false);
  assert.equal(load({ anyViewerVisible: true }), false);
  assert.equal(load({ suspendPreviews: true, keepReadyPreview: true }), true);
});
