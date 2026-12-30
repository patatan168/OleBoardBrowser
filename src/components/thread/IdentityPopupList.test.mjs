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
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": { FlatList: "FlatList" },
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
    mediaVisibility: { onViewableItemsChanged() {}, onVisibleRangeChanged() {} },
    renderItem: (info) => {
      rows.push(info);
      return { type: "row", props: {} };
    },
  };
  const node = f.render(IdentityPopupList, props);
  return {
    node,
    rows,
    flush: () => {
      while (frames.length) frames.shift()();
    },
  };
}
test("25・26は一緒に描画し、全高が変わる間は26に合わせてドラッグで解除する", () => {
  const { node, rows, flush } = fixture([{ index: 25 }, { index: 26 }], 1),
    calls = [];
  assert.equal(node.type, "FlatList");
  assert.equal(node.props.initialScrollIndex, undefined);
  assert.equal(node.props.initialNumToRender, 8);
  assert.equal(node.props.removeClippedSubviews, false);
  node.props.ref.current = { scrollToIndex: (args) => calls.push({ ...args }) };
  node.props.onLayout();
  flush();
  assert.equal(calls.length, 0);
  node.props.renderItem({ item: { index: 26 }, index: 1 });
  rows[0].onItemLayout();
  flush();
  assert.deepEqual(calls, [{ index: 1, animated: false, viewPosition: 0 }]);
  node.props.onContentSizeChange(300, 500);
  node.props.onContentSizeChange(300, 520);
  flush();
  assert.equal(calls.length, 2);
  node.props.onContentSizeChange(300, 520);
  flush();
  assert.equal(calls.length, 2);
  node.props.onScrollBeginDrag();
  node.props.onContentSizeChange(300, 600);
  flush();
  assert.equal(calls.length, 2);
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
