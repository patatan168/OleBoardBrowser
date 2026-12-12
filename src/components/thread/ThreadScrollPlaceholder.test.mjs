/** 仮表示の実モジュールを動かし、非表示中のネイティブ属性更新と再表示の追従を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as geometry from "../../functions/thread/scrollPlaceholderGeometry.ts";

/** SharedValueの同値抑止と依存通知を再現し、スタイル送信回数を数える。 */
function createFixture() {
  let collecting = null;
  const values = [];
  const styles = [];
  let lineCalculations = 0;
  function shared(initial) {
    let value = initial;
    const listeners = new Set();
    const result = {
      get value() {
        collecting?.add(listeners);
        return value;
      },
      set value(next) {
        if (value === next) return;
        value = next;
        for (const listener of [...listeners]) listener();
      },
    };
    values.push(result);
    return result;
  }
  function observe(compute, commit) {
    const dependencies = new Set();
    const previous = collecting;
    collecting = dependencies;
    const initial = compute();
    collecting = previous;
    commit(initial);
    for (const listeners of dependencies) listeners.add(() => commit(compute()));
  }
  const jsx = (type, props) => ({ type, props });
  const { ThreadScrollPlaceholder } = loadTypeScriptModule(new URL("./ThreadScrollPlaceholder.tsx", import.meta.url), {
    react: { memo: (fn) => fn, useMemo: (fn) => fn(), useLayoutEffect: (fn) => fn() },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { View: "View", StyleSheet: { create: (styles) => styles } },
    "react-native-reanimated": {
      default: { View: "AnimatedView" },
      useSharedValue: shared,
      useDerivedValue(compute) {
        const result = shared(undefined);
        observe(compute, (value) => {
          result.value = value;
        });
        return result;
      },
      useAnimatedStyle(compute) {
        const result = { updates: 0, value: null };
        styles.push(result);
        observe(compute, (value) => {
          result.value = value;
          result.updates++;
        });
        return result;
      },
    },
    "@/components/theme/AppThemeProvider": {
      useAppTheme: () => ({ backgroundImageVisible: false, palette: { surface: "#000", secondaryText: "#fff" } }),
      useAppThemeSurfaceSettings: () => ({ responseSurfaceOpacity: 1 }),
    },
    "@/functions/settings/themeSettings": { withColorOpacity: (color) => color },
    "@/functions/thread/scrollPlaceholderGeometry": {
      ...geometry,
      resolveScrollPlaceholderLine(...args) {
        lineCalculations++;
        return geometry.resolveScrollPlaceholderLine(...args);
      },
    },
  });
  function render(node) {
    if (!node) return;
    if (Array.isArray(node)) return node.forEach(render);
    if (typeof node.type === "function") return render(node.type(node.props));
    render(node.props?.children);
  }
  const offset = shared(0);
  render(
    ThreadScrollPlaceholder({
      coverage: { contentEnd: 10000, ranges: [{ start: 0, end: 3000 }] },
      nativeOffset: offset,
      viewportHeight: 600,
    }),
  );
  const reset = () => {
    lineCalculations = 0;
    for (const style of styles) style.updates = 0;
  };
  const updates = () => styles.reduce((sum, style) => sum + style.updates, 0);
  const visibleLines = () => styles.filter((style) => style.value.opacity > 0);
  return { offset, coverage: values[1], reset, updates, visibleLines, lineCalculations: () => lineCalculations };
}

test("本文が画面を覆う間はスクロールしても仮表示の属性を送信しない", () => {
  const fixture = createFixture();
  fixture.reset();
  for (const offset of [20, 120, 700, 1000, 0]) fixture.offset.value = offset;
  assert.equal(fixture.updates(), 0);
  assert.equal(fixture.lineCalculations(), 0, "非表示中は線ごとの位置計算も起動しない");
});

test("JSの再描画なしで未描画区間へ進むと表示し、同じ区間内でも指に追従する", () => {
  const fixture = createFixture();
  fixture.offset.value = 5000;
  assert.ok(fixture.visibleLines().length > 0);
  const position = fixture.visibleLines()[0].value.transform[0].translateY;
  fixture.reset();
  fixture.offset.value = 5010;
  assert.equal(fixture.updates(), 4, "表示中も線の本数に比例した属性更新を行わない");
  assert.equal(fixture.visibleLines()[0].value.transform[0].translateY, position - 10);
  fixture.offset.value = 0;
  assert.equal(fixture.visibleLines().length, 0);
  fixture.reset();
  fixture.offset.value = 40;
  assert.equal(fixture.updates(), 0);
});

test("描画完了のcoverage反映で仮表示が消え、本文末尾より先には表示しない", () => {
  const fixture = createFixture();
  fixture.offset.value = 5000;
  assert.ok(fixture.visibleLines().length > 0);
  fixture.coverage.value = { contentEnd: 10000, ranges: [{ start: 0, end: 10000 }] };
  assert.equal(fixture.visibleLines().length, 0);
  fixture.reset();
  for (const offset of [5010, 5200, 10010, 10020]) fixture.offset.value = offset;
  assert.equal(fixture.updates(), 0);
});
