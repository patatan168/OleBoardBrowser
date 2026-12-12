/** 未計測の遠いレスへの初期移動と、手動操作後の追従停止を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture(index) {
  const f = componentFixture(),
    frames = [];
  const { useIdentityPopupInitialScroll } = loadProjectModule(
    new URL("./useIdentityPopupInitialScroll.ts", import.meta.url),
    { react: f.react },
    {
      requestAnimationFrame: (fn) => {
        frames.push(fn);
        return frames.length;
      },
      cancelAnimationFrame() {},
    },
  );
  const hook = f.render(() => useIdentityPopupInitialScroll(index));
  return {
    hook,
    flush: () => {
      while (frames.length) frames.shift()();
    },
  };
}
test("計測済みのタップ元を先頭へ合わせ、初回移動後は追従しない", () => {
  const { hook, flush } = fixture(12),
    calls = [];
  hook.listRef.current = { scrollToIndex: (args) => calls.push({ ...args }) };
  hook.onTargetLayout();
  flush();
  hook.scheduleAlign();
  flush();
  assert.deepEqual(calls, [{ index: 12, animated: false, viewPosition: 0 }]);
});
test("初回範囲の未計測レスは平均高で移動せず、セル計測後に一度だけ合わせる", () => {
  const { hook, flush } = fixture(80),
    offsets = [],
    calls = [];
  let measured = false;
  hook.listRef.current = {
    scrollToIndex: (args) => {
      calls.push({ ...args });
      if (!measured) hook.onScrollToIndexFailed({ index: 80, highestMeasuredFrameIndex: 7, averageItemLength: 100 });
    },
    scrollToOffset: (args) => offsets.push({ ...args }),
  };
  hook.scheduleAlign();
  flush();
  assert.equal(calls.length, 0, "後続セルが測れていてもタップ元自身の実測を待つ");
  hook.onTargetLayout();
  flush();
  assert.deepEqual(offsets, [], "長い26の高さから短い25の位置を推定しない");
  measured = true;
  hook.scheduleAlign();
  flush();
  hook.scheduleAlign();
  flush();
  assert.equal(calls.length, 2);
  assert.equal(calls.at(-1).index, 80);
});
test("手動ドラッグ後は予約済みの初期移動も止め、先頭なら移動しない", () => {
  for (const index of [0, 12]) {
    const { hook, flush } = fixture(index),
      calls = [];
    hook.listRef.current = { scrollToIndex: (args) => calls.push({ ...args }) };
    hook.onTargetLayout();
    hook.cancel();
    flush();
    assert.deepEqual(calls, []);
  }
});
