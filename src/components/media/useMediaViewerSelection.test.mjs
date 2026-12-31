/** アルバム取得中の連打、閉じる、レス差替え、アンマウントを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** React境界だけを置換し、各レンダーでHookの状態とEffectを実行する。 */
function fixture() {
  const slots = [],
    effects = [],
    requests = [];
  let cursor = 0;
  let links = [{ url: "first" }, { url: "second" }];
  let width = 120;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: initial };
      return [
        slots[index].value,
        (value) => {
          slots[index].value = value;
        },
      ];
    },
    useRef(current) {
      const index = cursor++;
      slots[index] ??= { current };
      return slots[index];
    },
    useCallback(callback, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { value: callback, deps };
      return slots[index].value;
    },
    useLayoutEffect(callback, deps) {
      const index = cursor++;
      if (same(slots[index]?.deps, deps)) return;
      const previous = slots[index];
      slots[index] = { deps };
      effects.push(() => {
        previous?.cleanup?.();
        slots[index].cleanup = callback();
      });
    },
  };
  const { useMediaViewerSelection: executeHook } = loadTypeScriptModule(
    new URL("./useMediaViewerSelection.ts", import.meta.url),
    {
      react,
      "@/functions/media/mediaViewerItems": {
        resolveMediaViewerItems: (mediaItems, initialIndex) =>
          new Promise((resolve, reject) => {
            requests.push({ resolve: () => resolve({ mediaItems, initialIndex }), reject });
          }),
      },
    },
  );
  return {
    requests,
    get links() {
      return links;
    },
    render(nextLinks = links, nextWidth = width) {
      links = nextLinks;
      width = nextWidth;
      cursor = 0;
      const result = executeHook(links, width);
      for (const effect of effects.splice(0)) effect();
      return result;
    },
    unmount() {
      for (const slot of slots) slot.cleanup?.();
    },
  };
}

test("最後にタップした画像だけを開き、遅れて完了した取得で上書きしない", async () => {
  const f = fixture();
  const first = f.render().open(f.links, 0);
  const second = f.render().open(f.links, 1);
  assert.equal(f.render().openingUrl, "second");
  f.requests[1].resolve();
  await second;
  f.requests[0].resolve();
  await first;
  assert.equal(f.render().selection.initialIndex, 1);
  assert.equal(f.render().openingUrl, null);
});

for (const action of ["close", "replace", "resize", "unmount"]) {
  test(`取得中の${action}後はビューアーを再表示しない`, async () => {
    const f = fixture();
    const pending = f.render().open(f.links, 0);
    if (action === "close") f.render().close();
    if (action === "replace") f.render([{ url: "new" }]);
    if (action === "resize") f.render(f.links, 180);
    if (action === "unmount") f.unmount();
    f.requests[0].resolve();
    await pending;
    assert.equal(f.render().selection, null);
  });
}

test("取得例外を表示して待機状態を解除し、再タップで開ける", async () => {
  const f = fixture();
  const failed = f.render().open(f.links, 0);
  f.requests[0].reject(new Error("network"));
  await failed;
  assert.equal(f.render().openingUrl, null);
  assert.match(f.render().error, /取得できません/);
  const retry = f.render().open(f.links, 0);
  f.requests[1].resolve();
  await retry;
  assert.equal(f.render().error, null);
  assert.equal(f.render().selection.initialIndex, 0);
});

test("開いたビューアーは回転による幅変更で保持し、レスの差し替えでは閉じる", async () => {
  const f = fixture();
  const pending = f.render().open(f.links, 1);
  f.requests[0].resolve();
  await pending;
  const opened = f.render().selection;
  assert.equal(opened.initialIndex, 1);
  f.render(f.links, 180);
  assert.equal(f.render().selection, opened);
  f.render([{ url: "new" }]);
  assert.equal(f.render().selection, null);
});
