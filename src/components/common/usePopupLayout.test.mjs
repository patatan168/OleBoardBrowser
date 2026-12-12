/** 回転時に横画面の余白だけを縮め、縦画面へ戻すと既存指定へ戻ることを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("レス一覧・操作メニュー・投稿で同じ横画面余白を使い、回転で解除する", () => {
  let size = { width: 412, height: 915 };
  const { usePopupLayout, getPopupVerticalMargin } = loadProjectModule(
    new URL("./usePopupLayout.ts", import.meta.url),
    {
      "react-native": { useWindowDimensions: () => size },
    },
  );
  for (const portraitMargin of [12, 24, 64]) {
    assert.equal(getPopupVerticalMargin(size.width, size.height, portraitMargin), portraitMargin);
  }
  assert.equal(usePopupLayout().overlayStyle, undefined);
  size = { width: 915, height: 412 };
  for (const portraitMargin of [12, 24, 64]) {
    assert.equal(getPopupVerticalMargin(size.width, size.height, portraitMargin), 4);
  }
  assert.equal(usePopupLayout().overlayStyle.paddingVertical, 4);
  assert.equal(usePopupLayout().panelStyle.maxHeight, "100%");
  size = { width: 412, height: 915 };
  assert.equal(usePopupLayout().panelStyle, undefined);
  assert.equal(getPopupVerticalMargin(600, 600, 64), 64);
});
