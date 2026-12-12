/** WebのSSRと初回復元を一致させ、回転の購読とnativeの既存経路を維持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** 通知・解除を含む外部ストア境界を記録し、実フックへ渡す。 */
function loadWebHook() {
  let size = { width: 1280, height: 900, scale: 2, fontScale: 1 };
  let listener;
  let removed = 0;
  let store;
  const module = loadTypeScriptModule(new URL("./useWindowDimensions.web.ts", import.meta.url), {
    react: {
      useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {
        store = { subscribe, getSnapshot, getServerSnapshot };
        return getServerSnapshot();
      },
    },
    "react-native": {
      Dimensions: {
        get(key) {
          assert.equal(key, "window");
          return size;
        },
        addEventListener(event, callback) {
          assert.equal(event, "change");
          listener = callback;
          return { remove: () => removed++ };
        },
      },
    },
  });
  return {
    module,
    get store() {
      return store;
    },
    rotate() {
      size = { ...size, width: 900, height: 1280 };
      listener({ window: size });
    },
    get removed() {
      return removed;
    },
  };
}

test("WebはSSRとhydrationに同じ安定した初期値を渡し、以後は実寸を返す", () => {
  const fixture = loadWebHook();
  const initial = fixture.module.useWindowDimensions();
  assert.deepEqual({ ...initial }, { width: 0, height: 0, scale: 1, fontScale: 1 });
  assert.equal(initial, fixture.store.getServerSnapshot());
  assert.equal(fixture.store.getSnapshot().width, 1280);
  assert.equal(fixture.store.getSnapshot(), fixture.store.getSnapshot());
});

test("回転は現在値を通知し、unmount時はDimensionsの購読を解除する", () => {
  const fixture = loadWebHook();
  fixture.module.useWindowDimensions();
  const values = [];
  const unsubscribe = fixture.store.subscribe(() => values.push(fixture.store.getSnapshot()));
  fixture.rotate();
  assert.deepEqual(
    values.map(({ width, height }) => [width, height]),
    [[900, 1280]],
  );
  unsubscribe();
  assert.equal(fixture.removed, 1);
});

test("nativeはReact Native標準フックをそのまま使う", () => {
  const original = () => ({ width: 412, height: 915, scale: 2, fontScale: 1 });
  const { useWindowDimensions } = loadTypeScriptModule(new URL("./useWindowDimensions.ts", import.meta.url), {
    "react-native": { useWindowDimensions: original },
  });
  assert.equal(useWindowDimensions, original);
});
