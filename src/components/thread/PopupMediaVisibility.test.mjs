/** 仮想一覧は実測一覧用の更新を予約せず、可視行とその前後だけを有効にする。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("仮想一覧の件数変更はフレームを予約せず、行の購読を更新する", () => {
  const { PopupMediaVisibilityController } = loadProjectModule(new URL("./PopupMediaVisibility.ts", import.meta.url), {
    react: {},
  });
  const media = new PopupMediaVisibilityController(4000, 2000);
  let calls = 0;
  const unsubscribe = media.subscribe(2000, () => calls++);
  media.setItemCount(4100);
  media.onViewableItemsChanged({ viewableItems: [{ index: 30 }, { index: 29 }] });
  assert.equal(calls, 1);
  assert.ok(media.isActive(28) && media.isActive(31));
  assert.ok(!media.isActive(27) && !media.isActive(32));
  media.onVisibleRangeChanged(4097, 4099);
  assert.ok(media.isActive(4096) && media.isActive(4099));
  assert.ok(!media.isActive(31) && !media.isActive(4100));
  media.onVisibleRangeChanged(0, -1);
  assert.ok(media.isActive(4099));
  unsubscribe();
  media.dispose();
});

test("短いツリーは初期移動後に実測範囲を更新し、閉じると次の更新を取り消す", () => {
  let frame = null;
  const { PopupMediaVisibilityController } = loadProjectModule(
    new URL("./PopupMediaVisibility.ts", import.meta.url),
    { react: {} },
    {
      requestAnimationFrame: (callback) => {
        frame = callback;
        return 17;
      },
      cancelAnimationFrame: (id) => {
        assert.equal(id, 17);
        frame = null;
      },
    },
  );
  const media = new PopupMediaVisibilityController(16, 0, true);
  for (let index = 0; index < 16; index++) media.setRowLayout(index, index * 100, 100);
  media.setViewportHeight(100);
  media.setScrollOffset(1000);
  assert.equal(frame, null);
  media.resumeUpdates();
  frame();
  frame = null;
  media.setScrollOffset(1000);
  media.setViewportHeight(100);
  media.setRowLayout(10, 1000, 100);
  assert.equal(frame, null);
  assert.ok(media.isActive(8) && media.isActive(12));
  assert.ok(!media.isActive(7) && !media.isActive(13));
  media.setScrollOffset(0);
  assert.ok(frame);
  media.dispose();
  assert.equal(frame, null);
});
