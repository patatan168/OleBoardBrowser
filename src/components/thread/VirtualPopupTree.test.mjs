/** 大きなツリーの初回描画を参照元周辺に限定し、実測後の整列を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

for (const end of [false, true]) {
  test(`大規模ツリーは中央寄せを二重発行せず末尾だけ到達確認する end=${end}`, () => {
    const f = componentFixture();
    const { VirtualPopupTree } = loadProjectModule(new URL("./VirtualPopupTree.tsx", import.meta.url), {
      react: { ...f.react, useLayoutEffect: f.react.useEffect },
      "react/jsx-runtime": f.jsx,
      "./ThreadVirtualizedList": { ThreadVirtualizedList: "List" },
    });
    const tree = Array.from({ length: 2000 }, (_, index) => ({ index: index + 1, body: "本文", hash: String(index) }));
    const calls = [],
      rows = [];
    const initialIndex = end ? 1999 : 1300;
    const list = f.render(VirtualPopupTree, {
      tree,
      initialIndex,
      initialScrollToEnd: end,
      viewportHeight: 600,
      interactionEnabled: true,
      renderRow: (...args) => rows.push(args),
      layoutKey: "key",
      estimatedHeight: 120,
      mediaVisibility: {},
    });
    assert.equal(list.type, "List");
    assert.equal(list.props.persistentScrollbar, true);
    assert.equal(list.props.mayRenderItemBodyInChunks(), false);
    assert.equal(list.props.initialScrollIndex, initialIndex);
    assert.equal(list.props.estimatedItemHeight, 120);
    assert.equal(list.props.initialScrollAlignment, end ? "end" : "center");
    assert.equal(rows.length, 0);
    const ready = () => {};
    list.props.renderItem({ item: tree[initialIndex], index: initialIndex, onContentReady: ready });
    assert.deepEqual(rows, [[tree[initialIndex], initialIndex, ready]]);
    list.props.ref.current = {
      getLayout: assert.fail,
      scrollToEnd: (owner) => calls.push(owner),
      scrollToIndex: (args) => calls.push({ ...args }),
    };
    list.props.onLoad();
    list.props.onScrollBeginDrag();
    list.props.onLoad();
    assert.deepEqual(calls, end ? ["initial-restore"] : []);
  });
}

test("参照元の強調色だけが変わる行は実測高を共有し、字下げと表示設定が違えば分ける", () => {
  const f = componentFixture();
  const { VirtualPopupTree } = loadProjectModule(new URL("./VirtualPopupTree.tsx", import.meta.url), {
    react: { ...f.react, useLayoutEffect: f.react.useEffect },
    "react/jsx-runtime": f.jsx,
    "./ThreadVirtualizedList": { ThreadVirtualizedList: "List" },
  });
  const key = (sourceResponseNumber, layoutKey, treeIndentLevel = 2, index = 5) =>
    f
      .render(VirtualPopupTree, { mediaVisibility: {}, sourceResponseNumber, layoutKey })
      .props.getItemLayoutCacheKey({ hash: "item", index, treeIndentLevel });
  const original = key(1, "normal");
  assert.equal(key(2, "normal"), original);
  assert.equal(key(5, "normal"), original);
  assert.notEqual(key(1, "normal", 3), original);
  assert.notEqual(key(1, "normal", 2, 6), original, "同文の別レスから高さや本文配置状態を流用しない");
  assert.notEqual(key(1, "wide"), original);
  for (let i = 0; i < 12; i++) key(1, String(i));
  assert.notEqual(key(1, "new"), original);
});

test("先頭のレスを開く場合は初回表示後のスクロールを重複発行しない", () => {
  const f = componentFixture();
  const { VirtualPopupTree } = loadProjectModule(new URL("./VirtualPopupTree.tsx", import.meta.url), {
    react: { ...f.react, useLayoutEffect: f.react.useEffect },
    "react/jsx-runtime": f.jsx,
    "./ThreadVirtualizedList": { ThreadVirtualizedList: "List" },
  });
  const props = { initialIndex: 0, initialScrollToEnd: false, mediaVisibility: {}, getPreparedItemHeight: () => 250 };
  const list = f.render(VirtualPopupTree, props);
  assert.equal(list.props.getPreparedItemHeight, props.getPreparedItemHeight);
  list.props.ref.current = { getLayout: assert.fail, scrollToIndex: assert.fail };
  list.props.onLoad();
});

test("同じツリーで安価をたどり、手動スクロール後に戻っても先頭へ移動できる", () => {
  const f = componentFixture();
  const { VirtualPopupTree } = loadProjectModule(new URL("./VirtualPopupTree.tsx", import.meta.url), {
    react: { ...f.react, useLayoutEffect: f.react.useEffect },
    "react/jsx-runtime": f.jsx,
    "./ThreadVirtualizedList": { ThreadVirtualizedList: "List" },
  });
  const render = (initialIndex) =>
    f.render(VirtualPopupTree, { initialIndex, initialScrollToEnd: false, viewportHeight: 600, mediaVisibility: {} });
  const first = render(0);
  first.props.ref.current = { getLayout: assert.fail, scrollToIndex: assert.fail };
  first.props.onLoad();
  const next = render(25);
  assert.equal(next.props.initialScrollIndex, 25);
  next.props.onScrollBeginDrag();
  assert.equal(render(25).props.initialScrollIndex, 25);
  assert.equal(render(0).props.initialScrollIndex, 0);
});
