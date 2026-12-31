/** 返信先ごとの並びと字下げで、スクロール・メディア座標・ジャンプ先を保持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createResponseIdentityIndex } from "../../functions/thread/responseIdentity.ts";

for (const initialScrollToEnd of [false, true]) {
  test(
    initialScrollToEnd
      ? "自分のレス一覧を実測コンテンツの一番下から開く"
      : "返信先順で字下げを表示し、元レスの絶対座標で初期移動・ジャンプする",
    () => {
      const f = componentFixture(),
        refs = [],
        layouts = [],
        scrolls = [],
        jumps = [],
        gestures = [],
        frames = [];
      const useRef = f.react.useRef;
      let initialMediaPosition;
      class MediaVisibility {
        constructor(count, initialIndex) {
          initialMediaPosition = [count, initialIndex];
        }
        setItemCount() {}
        dispose() {}
        getRowLayout(index) {
          const layout = layouts.findLast(([position]) => position === index);
          return layout && { y: layout[1], height: layout[2] };
        }
        setRowLayout(...args) {
          layouts.push(args);
        }
        setViewportHeight() {}
        setScrollOffset() {}
        resumeUpdates() {}
      }
      const children = Object.fromEntries(
        [
          ["@/components/common/SearchHighlightedText", "SearchHighlightedText"],
          ["./DonguriBadge", "DonguriBadge"],
          ["./ResponseAliasMarker", "ResponseAliasMarker"],
          ["./AsciiArtText", "AsciiArtText"],
          ["./ResponseLongPressSurface", "ResponseLongPressSurface"],
          ["./ConfiguredLongPressText", "ConfiguredLongPressText"],
          ["./PopupResponseMedia", "PopupResponseMedia"],
          ["./PopupResponseSeparator", "PopupResponseSeparator"],
          ["./RenderBody", "ResponseBody"],
        ].map(([path, name]) => [path, { [name]: name }]),
      );
      const { Popup } = loadProjectModule(
        new URL("./Popup.tsx", import.meta.url),
        {
          ...children,
          "../global.css": {},
          "@/global.css": {},
          react: {
            ...f.react,
            useLayoutEffect: f.react.useEffect,
            memo: (component) => component,
            useRef: (initial) => {
              const ref = useRef(initial);
              refs.push(ref);
              return ref;
            },
          },
          "react/jsx-runtime": { ...f.jsx, jsx: (type, props, key) => ({ type, props, key }) },
          "./usePopupInitialPosition": { usePopupInitialPosition: () => true },
          "./ThreadVirtualizedList": { ThreadVirtualizedList: "ThreadVirtualizedList" },
          "react-native": new Proxy(
            {
              StyleSheet: { create: (styles) => styles, hairlineWidth: 1 },
              Platform: { OS: "android", select: (choices) => choices.android ?? choices.default },
              PixelRatio: { get: () => 2.625 },
              useWindowDimensions: () => ({ width: 400, height: 800 }),
            },
            { get: (target, key) => target[key] ?? key },
          ),
          "react-native-gesture-handler": { GestureHandlerRootView: "GestureHandlerRootView" },
          "react-native-safe-area-context": {
            SafeAreaView: "SafeAreaView",
            useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
          },
          "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
          "./ResponseFlickGestureSurface": {
            ResponseHeaderFlickBackground: "ResponseHeaderFlickBackground",
            ResponseFlickGestureSurface: "ResponseFlickGestureSurface",
          },
          "./ResponseHeaderFlow": { ResponseHeaderFlow: "ResponseHeaderFlow" },
          "./ResponseJumpButton": { ResponseJumpButton: "ResponseJumpButton", RESPONSE_JUMP_BUTTON_WIDTH: 20 },
          "./useResponseLongPressFlick": {
            useResponseLongPressFlick: () => ({
              begin: (item) => gestures.push(item.index),
              move: () => gestures.push("move"),
              finish: () => gestures.push("end"),
              cancel: () => gestures.push("cancel"),
            }),
          },
          "./PopupMediaVisibility": {
            usePopupMediaVisibility: (count, index) => f.react.useState(() => new MediaVisibility(count, index))[0],
          },
        },
        {
          requestAnimationFrame: (fn) => {
            frames.push(fn);
            return frames.length;
          },
          cancelAnimationFrame() {},
        },
      );
      const items = [
        [1, []],
        [2, [1]],
        [3, [2]],
        [4, [1]],
        [10, []],
      ].map(([index, anchorTargets]) => ({
        index,
        anchorTargets,
        name: "検証名",
        body: `本文${index}`,
        date: "2026/01/01",
        id: "TEST",
        hash: String(index),
        wacchoi: "",
        secondaryId: "",
        donguri: "",
      }));
      const responseAnchorTargetIndexes = new Map(items.map((item) => [item.index, item.anchorTargets]));
      const props = {
        items,
        targets: [1, 10],
        sourceResponseNumber: 4,
        initialScrollToEnd,
        position: { x: 100, y: 100 },
        mediaSettings: {},
        responseBodyStyle: { fontSize: 16 },
        responseHeaderFontSize: 12,
        responseHeaderLineHeight: 20,
        getResponseDisplay: (item) => ({ body: item.body, hidden: false, asciiArtEnabled: false }),
        getResponseAlias: () => null,
        getResponseDisplayName: () => "検証名",
        getMediaLinks: () => [],
        getBodyTokens: (item) => [{ type: "text", text: item.body }],
        warningCounts: new Map(),
        revealedWarningMediaUrls: new Set(),
        ownPostIndexes: new Set(),
        replyToOwnPostIndexes: new Set(),
        responseReferenceCounts: new Map(),
        responseAnchorTargetIndexes,
        responseIdentityIndex: createResponseIdentityIndex(items),
        onClose() {},
        onJumpToResponse: (index) => jumps.push(index),
      };
      const popup = f.nodes(f.render(Popup, props));
      const panel = popup.find((node) => typeof node.type === "function");
      assert.equal(panel.props.focusedResponseNumber, initialScrollToEnd ? 10 : 4);
      const dialog = popup.find((node) => node.props.accessibilityViewIsModal);
      assert.notEqual(Object.assign({}, ...dialog.props.style).opacity, 0);
      const getPanel = (targets) =>
        f
          .nodes(f.render(Popup, { ...props, targets, sourceResponseNumber: 2 }))
          .find((node) => node.type === panel.type);
      const nextPanel = getPanel([2, 4, 10]);
      assert.equal(nextPanel.props.focusedResponseNumber, initialScrollToEnd ? 10 : 2);
      assert.equal(nextPanel.props.tree, panel.props.tree);
      assert.equal(nextPanel.key, panel.key, "同じ表示列で安価先が変わってもパネルを再作成しない");
      assert.notEqual(getPanel([2]).key, panel.key, "別の表示列では配置情報をリセットする");
      if (initialScrollToEnd) {
        const withReplies = getPanel([1]);
        assert.equal(withReplies.props.tree.at(-1).index, 4);
        assert.equal(withReplies.props.initialIndex, 0);
        assert.equal(withReplies.props.initialScrollToEnd, false);
        assert.equal(withReplies.props.highlightedTargetResponseNumbers.has(4), false, "返信を自分の投稿扱いにしない");
      }
      const measured = f
        .nodes(f.render(panel.type, panel.props))
        .find((node) => node.type?.name === "MeasuredPopupList");
      refs.length = 0;
      const nodes = f.nodes(f.render(measured.type, measured.props));
      const scroll = nodes.find((node) => node.type === "ScrollView");
      const content = scroll.props.children;
      const rows = content.props.children;
      assert.deepEqual(initialMediaPosition, [5, initialScrollToEnd ? 4 : 3]);
      refs[0].current = { scrollTo: (value) => scrolls.push(value) };
      if (!initialScrollToEnd) {
        rows[1].props.onLayout({ nativeEvent: { layout: { y: 90, height: 60 } } }, 1, 2);
        scroll.props.onLayout({ nativeEvent: { layout: { height: 100 } } });
        content.props.onLayout({ nativeEvent: { layout: { height: 400 } } });
        f.render(measured.type, { ...measured.props, focusedResponseNumber: 2, initialIndex: 1 });
        while (frames.length) frames.shift()();
        assert.equal(scrolls.at(-1).y, 70, "再計測なしで安価の参照元に移動する");
        f.render(measured.type, measured.props);
        layouts.length = 0;
      }
      const renderedRows = Array.from(rows, (row) => {
        const element = f.render(row.type, row.props);
        return element.type?.name === "ResponseTreeIndent" ? f.render(element.type, element.props) : element;
      });
      renderedRows[3].props.onLayout({ nativeEvent: { layout: { y: 200, height: 80 } } });
      scroll.props.onLayout({ nativeEvent: { layout: { height: 100 } } });
      content.props.onLayout({ nativeEvent: { layout: { height: 400 } } });
      while (frames.length) frames.shift()();
      assert.deepEqual(layouts, [[3, 200, 80]]);
      assert.equal(scrolls.at(-1).y, initialScrollToEnd ? 300 : 190);
      if (initialScrollToEnd) {
        content.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
        while (frames.length) frames.shift()();
        assert.equal(scrolls.at(-1).y, 500);
        const observed = (y) => scroll.props.onScroll({ nativeEvent: { contentOffset: { y } } });
        const count = scrolls.length;
        observed(300);
        observed(320);
        while (frames.length) frames.shift()();
        assert.equal(scrolls.length, count + 1, "古い寸法で移動が止まったら再試行する");
        assert.equal(scrolls.at(-1).y, 500);
        observed(320);
        while (frames.length) frames.shift()();
        assert.equal(scrolls.length, count + 1, "同じ命令を繰り返さない");
        observed(500);
        observed(320);
        observed(500);
        while (frames.length) frames.shift()();
        assert.equal(scrolls.length, count + 1, "到達済みなら予約を取り消す");
        observed(320);
        scroll.props.onScrollBeginDrag();
        observed(100);
        content.props.onLayout({ nativeEvent: { layout: { height: 800 } } });
        while (frames.length) frames.shift()();
        assert.equal(scrolls.at(-1).y, 500);
        assert.equal(scrolls.length, count + 1, "ドラッグが補正予約に優先する");
      }
      if (!initialScrollToEnd) {
        const before = scrolls.length;
        for (const y of [225, 240, 260]) renderedRows[3].props.onLayout({ nativeEvent: { layout: { y, height: 80 } } });
        while (frames.length) frames.shift()();
        assert.equal(scrolls.length, before + 1);
        assert.equal(scrolls.at(-1).y, 250);
        renderedRows[3].props.onLayout({ nativeEvent: { layout: { y: 310, height: 160 } } });
        scroll.props.onScrollBeginDrag();
        while (frames.length) frames.shift()();
        assert.equal(scrolls.length, before + 1, "ドラッグ前の予約で戻さない");
      }
      const style = (row) => Object.assign({}, ...row.props.style.flat(Infinity).filter(Boolean));
      assert.deepEqual(
        renderedRows.map((row) => row.props.style.paddingLeft ?? 0),
        [0, 8, 16, 8, 0],
      );
      assert.ok(!f.nodes(renderedRows).some((node) => node.type === "PopupResponseMedia"));
      const gutters = renderedRows.flatMap((row) =>
        f.nodes(row).filter((node) => node.type === "ResponseFlickGestureSurface"),
      );
      assert.deepEqual(
        gutters.map((node) => node.props.style.width),
        [8, 16, 8],
      );
      const target = gutters[1].props;
      assert.equal(target.style.top, 0);
      assert.equal(target.style.bottom, 0);
      assert.equal(target.onPress, undefined);
      target.onLongPressStart({});
      target.onLongPressMove({});
      target.onLongPressEnd({});
      target.onLongPressStart({});
      target.onLongPressCancel();
      assert.deepEqual(gestures, [3, "move", "end", 3, "cancel"]);
      const focusedHeader = f.nodes(renderedRows[3]).find((node) => node.type?.name === "PopupResponseHeader");
      assert.equal(focusedHeader.props.item.index, 4);
      const header = f.nodes(f.render(focusedHeader.type, focusedHeader.props));
      const parent = header.find((node) => node.props.accessibilityLabel === "返信先 レス 1");
      assert.equal(parent.props.children.join(""), "↳ 1");
      assert.equal(style(parent).backgroundColor, undefined, "別の枝に移った行も返信先番号だけを表示する");
      header.find((node) => node.type === "ResponseJumpButton").props.onPress();
      assert.deepEqual(jumps, [4]);
      const many = Array.from({ length: 2000 }, (_, i) => ({ ...items[0], index: i + 1, anchorTargets: i ? [1] : [] }));
      const largePanel = f
        .nodes(
          f.render(Popup, {
            ...props,
            targets: [1, 74],
            sourceResponseNumber: 1301,
            items: many,
            responseAnchorTargetIndexes: new Map(many.map((row) => [row.index, row.anchorTargets])),
          }),
        )
        .find((node) => typeof node.type === "function");
      const largeNodes = f.nodes(f.render(largePanel.type, largePanel.props));
      const virtual = largeNodes.find((node) => node.type?.name === "VirtualPopupTree");
      assert.equal(virtual.props.initialIndex, initialScrollToEnd ? 73 : 1300);
      assert.equal(virtual.props.initialScrollToEnd, false, "最終投稿の後に続く返信まで送らない");
      assert.equal(virtual.props.tree.length, 2000);
      const hint = { ...items[0], bodyLayoutHint: 18000, body: "" };
      const estimate = virtual.props.getPreparedItemHeight;
      assert.ok(estimate(hint) > virtual.props.estimatedHeight);
      assert.ok(estimate({ ...hint, treeIndentLevel: 10 }) > estimate(hint));
      assert.ok(!largeNodes.some((node) => node.props.item));
      const row = virtual.props.renderRow(virtual.props.tree[1300], 1300, () => {});
      assert.equal(row.props.indent, 8);
      assert.equal(row.props.sourceResponseNumber, 1301);
      assert.equal(virtual.props.renderRow(virtual.props.tree[0], 0, () => {}).props.sourceResponseNumber, undefined);
    },
  );
}
