/** 少数一覧の前後同時計測と、大きな一覧の高さ補正への接続を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture(items, initialIndex, initialRowHeight) {
  const f = componentFixture(),
    frames = [],
    rows = [];
  const { IdentityPopupList } = loadProjectModule(
    new URL("./IdentityPopupList.tsx", import.meta.url),
    {
      react: { ...f.react, useLayoutEffect: f.react.useEffect },
      "react/jsx-runtime": f.jsx,
      "react-native": {
        ScrollView: "ScrollView",
        View: "View",
        Platform: { OS: "android" },
        StyleSheet: { create: (x) => x },
      },
      "./usePopupInitialPosition": { usePopupInitialPosition: () => true },
      "./ThreadVirtualizedList": { ThreadVirtualizedList: "ThreadVirtualizedList" },
    },
    {
      requestAnimationFrame: (fn) => {
        frames.push(fn);
        return frames.length;
      },
      cancelAnimationFrame() {},
    },
  );
  const props = {
    items,
    initialIndex,
    initialRowHeight,
    viewportHeight: 600,
    scrollEnabled: true,
    estimatedItemHeight: () => 120,
    getItemLayoutCacheKey: (item) => item.hash,
    mediaVisibility: {
      layouts: new Map(),
      getRowLayout(i) {
        return this.layouts.get(i);
      },
      setRowLayout(i, y, height) {
        this.layouts.set(i, { y, height });
      },
      setViewportHeight() {},
      setScrollOffset() {},
      resumeUpdates() {},
      onVisibleRangeChanged() {},
    },
    renderItem: (info) => {
      rows.push(info);
      return { type: "row", props: {} };
    },
  };
  const node = f.render(IdentityPopupList, props);
  return {
    node,
    render: () => f.render(node.type, node.props),
    rows,
    flush: () => {
      while (frames.length) frames.shift()();
    },
  };
}
test("25と26の実測を待ち、26の座標が全高を変えずに動いても追従する", () => {
  const { render, rows, flush } = fixture([{ index: 25 }, { index: 26 }], 1);
  const calls = [];
  const list = render();
  assert.equal(list.type, "ScrollView");
  list.props.ref.current = { scrollTo: ({ y }) => calls.push(y) };
  const event = (y, height) => ({ nativeEvent: { layout: { y, height } } });
  list.props.onLayout(event(0, 200));
  list.props.children.props.onLayout(event(0, 600));
  rows[0].onItemLayout(event(0, 150), 0, 25);
  flush();
  assert.deepEqual(calls, [], "先行行の平均高では移動しない");
  rows[1].onItemLayout(event(150, 450), 1, 26);
  flush();
  assert.deepEqual(calls, [150]);
  rows[1].onItemLayout(event(260, 340), 1, 26);
  flush();
  assert.deepEqual(calls, [150, 260]);
  list.props.children.props.onLayout(event(0, 350));
  flush();
  assert.deepEqual(calls, [150, 260, 150], "下端を越えない");
  rows[1].onItemLayout(event(90, 260), 1, 26);
  list.props.onScrollBeginDrag();
  list.props.children.props.onLayout(event(0, 680));
  flush();
  assert.deepEqual(calls, [150, 260, 150], "手動操作後は遅れて届いた計測で戻さない");
});
test("20件の12番は通常レスと同じ高さ補正一覧で直接開き、本文配置済みを通知する", () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ index: i + 1, hash: String(i) }));
  const { node, rows } = fixture(items, 11);
  assert.equal(node.type, "ThreadVirtualizedList");
  assert.equal(node.props.persistentScrollbar, true);
  assert.equal(node.props.mayRenderItemBodyInChunks(), false);
  assert.equal(node.props.initialScrollIndex, 11);
  assert.equal(node.props.initialScrollAlignment, "start");
  assert.equal(node.props.initialViewportHeight, 600);
  let ready = 0;
  node.props.renderItem({ item: items[11], index: 11, onContentReady: () => ready++ });
  assert.equal(rows[0].index, 11);
  rows[0].onItemLayout();
  assert.equal(ready, 1);
});

test("Androidの投稿者一覧は全件分の個別推定を避け、可視行の推定だけを渡す", () => {
  const items = Array.from({ length: 4000 }, (_, i) => ({ index: i + 1 }));
  const { node } = fixture(items, 1900, 100);
  assert.equal(node.props.estimatedItemHeight, 100);
  assert.equal(node.props.getPreparedItemHeight(items[1900]), 120);
  const fallback = fixture(items, 1900).node;
  assert.equal(fallback.props.estimatedItemHeight(items[1900]), 120);
  assert.equal(fallback.props.getPreparedItemHeight, undefined);
});
