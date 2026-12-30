/** 仮想一覧は実測一覧用の更新を予約せず、可視行とその前後だけを有効にする。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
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

test("重なる範囲・遠距離の移動・件数縮小で許可が変わる行だけに一度ずつ通知する", () => {
  const { PopupMediaVisibilityController } = loadProjectModule(new URL("./PopupMediaVisibility.ts", import.meta.url), {
    react: {},
  });
  const media = new PopupMediaVisibilityController(4000, 0);
  const changes = [];
  for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 2000, 3999])
    media.subscribe(index, () => changes.push([index, media.isActive(index)]));
  for (const [first, last] of [
    [1, 5],
    [2, 6],
    [4, 4],
    [1, 5],
    [3999, 3999],
    [0, 1],
  ]) {
    const indexes = [0, 1, 2, 3, 4, 5, 6, 7, 2000, 3999];
    const previous = indexes.map((i) => media.isActive(i));
    media.onVisibleRangeChanged(first, last);
    const expected = indexes.filter((i, k) => previous[k] !== media.isActive(i)).map((i) => [i, media.isActive(i)]);
    assert.deepEqual(
      changes.splice(0).sort(([a], [b]) => a - b),
      expected,
    );
  }
  media.setItemCount(0);
  assert.deepEqual(changes, [
    [0, false],
    [1, false],
    [2, false],
  ]);
  media.dispose();
});

test("解放前の購読解除が同じ行の新しい購読を消さない", () => {
  const { PopupMediaVisibilityController } = loadProjectModule(new URL("./PopupMediaVisibility.ts", import.meta.url), {
    react: {},
  });
  const media = new PopupMediaVisibilityController(20, 0);
  const release = media.subscribe(0, assert.fail);
  media.dispose();
  let calls = 0;
  media.subscribe(0, () => calls++);
  release();
  media.onVisibleRangeChanged(10, 12);
  assert.equal(calls, 1);
  media.dispose();
});

/** 同じフックを保持したまま項目数を変更するテスト用パネル。 */
function Panel({ usePopupMediaVisibility, count }) {
  return usePopupMediaVisibility(count, 4);
}

test("同じパネルの件数変更は購読を維持し、閉じると予約した実測更新を取り消す", () => {
  const f = componentFixture();
  const frames = new Map();
  const { usePopupMediaVisibility } = loadProjectModule(
    new URL("./PopupMediaVisibility.ts", import.meta.url),
    { react: f.react },
    {
      requestAnimationFrame(fn) {
        frames.set(1, fn);
        return 1;
      },
      cancelAnimationFrame(id) {
        frames.delete(id);
      },
    },
  );
  const media = f.render(Panel, { usePopupMediaVisibility, count: 10 });
  let calls = 0;
  media.subscribe(4, () => calls++);
  media.setRowLayout(0, 0, 100);
  assert.equal(f.render(Panel, { usePopupMediaVisibility, count: 2 }), media);
  assert.equal(calls, 1);
  assert.equal(frames.size, 1);
  f.render(() => null);
  assert.equal(frames.size, 0);
  media.onVisibleRangeChanged(0, 0);
  assert.equal(calls, 1);
});
