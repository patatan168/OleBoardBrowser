/** 可変高行の自然高計測と配置完了を分離し、板行の軽い経路を維持する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { componentFixture } from "./helpers/componentFixture.mjs";

const source = readFileSync(new URL("../src/components/home/HomeVirtualizedCell.tsx", import.meta.url), "utf8");
function load(platform = "android", supported = true) {
  const fixture = componentFixture();
  const microtasks = [];
  const jsx = (type, props) => ({ type, props });
  const modules = {
    react: { ...fixture.react, useLayoutEffect: fixture.react.useEffect, memo: (fn) => fn, Fragment: "Fragment" },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { Platform: { OS: platform }, StyleSheet: { create: (value) => value } },
    "@/components/thread/NativeThreadScrollPlaceholder": { supportsNativeScrollCorrection: supported },
    "@/components/thread/StabilizedItemContainer": { StabilizedItemContainer: "Stabilized" },
  };
  const exports = {};
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(output, {
    exports,
    require: (name) => modules[name] ?? {},
    queueMicrotask: (run) => microtasks.push(run),
  });
  return (data) => {
    const tree = fixture.render(exports.HomeVirtualizedCell, data);
    for (const run of microtasks.splice(0)) run();
    return tree;
  };
}
function props(stabilizeItemHeight = false) {
  const measured = [],
    placed = [];
  return {
    measured,
    placed,
    data: {
      acknowledgeItemLayout: (index) => placed.push(index),
      correctionDebt: 30,
      expectedHeight: 90,
      index: 5,
      item: { key: "thread" },
      layoutOffset: 1000,
      onItemLayout: (...value) => measured.push(value),
      renderItem: (item, cell) => ({ type: "row", props: { item, cell } }),
      renderModelId: 7,
      stableMountHeight: undefined,
      stabilizeItemHeight,
    },
  };
}

test("可変高のスレッド行は自然高を計測しても配置済みにせず、外寸一致の通知で確定する", () => {
  const t = props(true);
  const tree = load()(t.data);
  assert.equal(tree.type, "Stabilized");
  assert.equal(tree.props.expectedHeight, 90);
  assert.equal(tree.props.top, 1000);
  assert.equal(tree.props.correctionDebt, 30);
  const cell = tree.props.children.props.children.props.cell;
  assert.equal(cell.onLayout, undefined, "内側の行へ重複した計測通知を付けない");
  assert.equal(cell.style.position, "relative");
  tree.props.onLayout({ nativeEvent: { layout: { height: 180 } } });
  assert.deepEqual(t.measured[0].slice(0, 3), ["thread", 5, 7]);
  assert.equal(t.measured[0][3].nativeEvent.layout.height, 180);
  assert.equal(t.placed.length, 0);
  tree.props.onPlacementLayout();
  assert.deepEqual(t.placed, [5]);
});

test("板・非対応バイナリ・iOSは従来の直接計測と座標補正を維持する", () => {
  for (const [platform, supported, stabilized] of [
    ["android", true, false],
    ["android", false, true],
    ["ios", true, true],
  ]) {
    const t = props(stabilized),
      row = load(platform, supported)(t.data),
      cell = row.props.cell;
    cell.onLayout({ nativeEvent: { layout: { height: 52 } } });
    assert.equal(t.measured.length, 1);
    assert.deepEqual(t.placed, [5]);
    if (platform === "android") assert.equal(cell.style[2].transform[0].translateY, 970);
    else assert.equal(cell.style[1].top, 970);
  }
});

test("絞り込みでモデルが変わっても同じ行のReactキーを保つ", () => {
  for (const stabilized of [false, true]) {
    const Cell = load();
    const t = props(stabilized);
    const before = Cell(t.data);
    const after = Cell({ ...t.data, index: 0, renderModelId: 8, layoutOffset: 0 });
    const cell = (tree) => (stabilized ? tree.props.children.props.children.props.cell : tree.props.cell);
    assert.equal(cell(after).key, cell(before).key);
  }
});

test("再利用した板行はonLayoutが再発しなくても新しいモデルへ実測と配置を通知する", () => {
  const Cell = load();
  const t = props();
  const before = Cell(t.data);
  before.props.cell.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 52 } } });
  Cell({ ...t.data, index: 0, renderModelId: 8, layoutOffset: 0 });
  assert.deepEqual(t.measured.at(-1).slice(0, 3), ["thread", 0, 8]);
  assert.equal(t.measured.at(-1)[3].nativeEvent.layout.height, 52);
  assert.deepEqual(t.placed, [5, 0]);
});
