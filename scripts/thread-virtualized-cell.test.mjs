/** セルの内容更新を落とさず、座標・配置通知だけの更新で本文準備を繰り返さない。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/components/thread/ThreadVirtualizedCell.tsx", import.meta.url), "utf8");

/** 実コンポーネントを、依存配列と浅いprops比較を保った小さなhook環境で実行する。 */
function loadCell() {
  const slots = [];
  let cursor = 0;
  const memoize = (factory, deps) => {
    const index = cursor++;
    const previous = slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i])))
      slots[index] = { value: factory(), deps };
    return slots[index].value;
  };
  const react = {
    useMemo: memoize,
    useCallback: (fn, deps) => memoize(() => fn, deps),
    memo: (component) => {
      let previousProps, previousResult;
      return (props) => {
        if (previousProps && Object.keys(props).every((key) => Object.is(props[key], previousProps[key])))
          return previousResult;
        cursor = 0;
        previousProps = props;
        previousResult = component(props);
        return previousResult;
      };
    },
  };
  const context = {
    exports: {},
    require: (name) => {
      if (name === "react") return react;
      if (name === "react/jsx-runtime") return { jsx: (type, props) => ({ type, props }) };
      if (name === "@/components/media/MediaPreviewPriorityContext") return { MediaPreviewPriorityContext: "priority" };
      return { StabilizedItemContainer: "container" };
    },
  };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    context,
  );
  return context.exports.ThreadVirtualizedCell;
}

test("他セルの配置通知と座標補正では本文を再生成せず、本文・メディア状態・描画設定の変更は反映する", () => {
  const Cell = loadCell();
  const rendered = [];
  const measured = [];
  const ready = [];
  const contentReady = [];
  let props = {
    item: { body: "first" },
    index: 5,
    itemKey: "first",
    layoutCacheKey: "first-width",
    contentActive: true,
    mediaActive: true,
    renderItem: (info) => {
      rendered.push(info);
      return info.item.body;
    },
    onItemLayout: (...args) => measured.push(args),
    onItemContentReady: (...args) => contentReady.push(args),
    onItemLaidOut: (index) => ready.push(index),
    top: 100,
    correctionDebt: 0,
    expectedHeight: 80,
    animatePosition: false,
  };
  const first = Cell(props);
  assert.equal(Cell({ ...props }), first, "他セルからの通知では同じコンテナを保持する");
  props = { ...props, top: 120, correctionDebt: 10 };
  const shifted = Cell(props);
  assert.equal(shifted.props.top, 120);
  assert.equal(shifted.props.correctionDebt, 10);
  assert.equal(rendered.length, 1, "位置だけの補正は本文の準備を繰り返さない");
  assert.equal(shifted.props.onLayout, first.props.onLayout);
  props = { ...props, mediaActive: false };
  Cell(props);
  assert.equal(rendered.length, 1);
  props = { ...props, contentActive: false };
  Cell(props);
  assert.equal(rendered.at(-1).contentActive, false);
  props = { ...props, item: { body: "updated" }, index: 6, itemKey: "next", layoutCacheKey: "next-width" };
  const updated = Cell(props);
  assert.equal(updated.props.children, "updated");
  const event = { nativeEvent: { layout: { height: 90 } } };
  updated.props.onLayout(event);
  assert.deepEqual(measured[0], ["next", "next-width", event]);
  first.props.onLayout(event);
  assert.deepEqual(measured[1], ["first", "first-width", event], "遅れて届いた実測には描画時のキーを送る");
  rendered.at(-1).onContentReady();
  assert.deepEqual(contentReady, [["next", "next-width"]]);
  assert.deepEqual(ready, [], "本文測定だけでは外寸の配置完了を通知しない");
  updated.props.onPlacementLayout();
  assert.deepEqual(ready, [6]);
  props = { ...props, renderItem: () => "new settings" };
  assert.equal(Cell(props).props.children, "new settings");
});

test("セルの位置を補正しても画像の購読先と長文を維持し、並べ替えたら新しい行を渡す", () => {
  const Cell = loadCell();
  const mediaPriorities = {};
  let renders = 0;
  const props = {
    item: { body: "長文".repeat(2000) },
    index: 3,
    mediaPriorities,
    mediaActive: true,
    contentActive: true,
    renderItem: ({ item }) => {
      renders++;
      return item.body;
    },
  };
  const first = Cell(props).props.children;
  assert.equal(first.type, "priority");
  assert.equal(first.props.value.priorities, mediaPriorities);
  assert.equal(first.props.value.index, 3);
  const inactive = Cell({ ...props, mediaActive: false, deferStartingMediaPreviews: true }).props.children;
  assert.equal(inactive.props.value.active, false);
  assert.equal(inactive.props.value.deferred, true);
  assert.equal(renders, 1);
  const restored = Cell(props).props.children;
  assert.equal(Cell({ ...props, top: 100 }).props.children.props.value, restored.props.value);
  assert.equal(renders, 1);
  assert.equal(Cell({ ...props, index: 5 }).props.children.props.value.index, 5);
});
