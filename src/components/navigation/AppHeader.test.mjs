/** 横画面の全ヘッダー操作に、広い押下領域と既存の押下処理を確保する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as phraseLayout from "../../functions/common/phraseLayout.ts";

const jsx = (type, props) => ({ type, props });
function renderHeader(width, height, calls, buttonHeight = 48, onOpenCategories, options = {}) {
  const { AppHeader } = loadTypeScriptModule(new URL("./AppHeader.tsx", import.meta.url), {
    react: {
      useCallback: (fn) => fn,
      useLayoutEffect() {},
      useRef: (current) => ({ current }),
      useState: (initial) =>
        typeof initial === "object"
          ? [
              options.measurement ?? initial,
              (update) => {
                options.measurement = update(options.measurement ?? initial);
              },
            ]
          : [initial, () => {}],
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "@/components/common/DecorativeSvg": { DecorativeSvg: "DecorativeSvg" },
    "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width, height }) },
    "react-native": {
      Animated: { Value: class {}, Text: "Text" },
      Platform: { OS: "android" },
      Pressable: "Pressable",
      Text: "Text",
      View: "View",
      StyleSheet: { create: (styles) => styles },
    },
    "react-native-svg": {},
    "@/components/theme/AppThemeProvider": {
      useAppTheme: () => ({ isDark: false, palette: {} }),
      useAppThemeSettings: () => ({ settings: { landscapeHeaderButtonHeight: buttonHeight } }),
    },
    "@/functions/settings/themeSettings": {},
    "@/functions/common/phraseLayout": phraseLayout,
  });
  return AppHeader({
    title: "長いスレッドタイトルを表示する検証",
    onBack: () => calls.push("back"),
    onOpenMenu: () => calls.push("menu"),
    onToggleSearch: () => calls.push("search"),
    onOpenCategories,
    isThreadTitle: options.isThreadTitle,
    onOpenActions: () => calls.push("actions"),
  });
}
function flatten(style) {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}
test("横画面の4操作はすべて48以上の幅・高さを持ち、ヘッダーの高さを増やさない", () => {
  const calls = [];
  const landscape = renderHeader(900, 412, calls);
  const portrait = renderHeader(412, 900, []);
  assert.equal(flatten(landscape.props.style).height, flatten(portrait.props.style).height);
  const buttons = landscape.props.children.flat(Infinity).filter((node) => node?.type === "Pressable");
  assert.equal(buttons.length, 4);
  for (const button of buttons) {
    const box = flatten(button.props.style);
    assert.ok(box.width >= 48, button.props.accessibilityLabel);
    assert.ok(box.height >= 48, button.props.accessibilityLabel);
    button.props.onPress();
  }
  assert.deepEqual(calls, ["menu", "back", "search", "actions"]);
});

test("横画面だけ上部ボタンの高さを変更し、大きい設定でもヘッダーに収める", () => {
  for (const height of [36, 64, 96]) {
    const landscape = renderHeader(900, 412, [], height);
    const portrait = renderHeader(412, 900, [], height);
    const buttons = landscape.props.children.flat(Infinity).filter((node) => node?.type === "Pressable");
    for (const button of buttons) {
      assert.equal(flatten(button.props.style).height, height);
      assert.ok(flatten(landscape.props.style).height >= height + 10);
    }
    assert.equal(flatten(portrait.props.style).height, 58);
    assert.equal(flatten(portrait.props.children[0].props.style).height, 44);
  }
});

test("カテゴリ移動を指定したヘッダーだけ検索の左に操作を追加する", () => {
  const calls = [];
  const header = renderHeader(390, 844, calls, 48, () => calls.push("category"));
  const buttons = header.props.children.flat(Infinity).filter((node) => node?.type === "Pressable");
  const search = buttons.findIndex((node) => node.props.accessibilityLabel === "検索を開く");
  assert.equal(buttons[search - 1].props.accessibilityLabel, "カテゴリへ移動");
  buttons[search - 1].props.onPress();
  assert.deepEqual(calls, ["category"]);
});

/** 同じ計測結果を保持してタイトル領域を再描画する。 */
function renderTitleArea(options) {
  return renderHeader(360, 800, [], 48, undefined, options).props.children.find(
    (child) => child?.type === "View" && child.props.children?.flat().some((c) => c?.props?.onTextLayout),
  );
}

test("全タイトルで末尾1〜2文字の折り返しを縮め、同じ2行でも3文字に増えたら戻す", () => {
  for (const isThreadTitle of [true, false]) {
    const options = { isThreadTitle };
    const titleNodes = () => renderTitleArea(options).props.children.flat();
    for (const tail of ["覧", "一覧", "板一覧"]) {
      const [base, compact, small] = titleNodes();
      base.props.onTextLayout({
        nativeEvent: {
          lines: [
            { text: "タイトル", y: 0, height: 25 },
            { text: tail, y: 25, height: 25 },
          ],
        },
      });
      compact.props.onTextLayout({ nativeEvent: { lines: [{ text: "タイトル", y: 0, height: 22 }] } });
      small.props.onTextLayout({ nativeEvent: { lines: [{ text: "タイトル", y: 0, height: 18 }] } });
      const shown = titleNodes().at(-1);
      const fit = tail.length <= 2;
      assert.equal(shown.props.numberOfLines, fit ? 1 : 3);
      assert.equal(flatten(shown.props.style).fontSize, (fit ? 14.4 : 18) - Number(isThreadTitle));
    }
  }
});

test("Androidの掲示板名と板名はフォントの上下余白を含めて測り、最終行が収まる高さで表示する", () => {
  for (const isThreadTitle of [true, false]) {
    const options = { isThreadTitle };
    const area = renderTitleArea(options);
    assert.equal(flatten(area.props.style).alignSelf, "stretch");
    const nodes = area.props.children.flat();
    for (const node of nodes) {
      const style = flatten(node.props.style);
      assert.equal(style.includeFontPadding, true);
      assert.equal(style.lineHeight, undefined);
    }
    for (const [i, height] of (isThreadTitle ? [26, 22, 19, 19] : [26, 22, 19]).entries()) {
      const lines = [0, 1, 2].map((n) => ({ text: "掲示板", y: n * height, height }));
      nodes[i].props.onTextLayout({ nativeEvent: { lines } });
    }
    assert.equal(renderTitleArea(options).props.children.flat().at(-1).props.numberOfLines, 2);
  }
});

test("スレッド名は従来の12で収まる場合は維持し、収まらない場合だけ11で再計測した行数を使う", () => {
  const options = { isThreadTitle: true };
  const nodes = () => renderTitleArea(options).props.children.flat();
  const measure = (index, height, count) =>
    nodes()[index].props.onTextLayout({
      nativeEvent: { lines: Array.from({ length: count }, (_, i) => ({ text: "ニュース", height, y: i * height })) },
    });
  measure(0, 24, 5);
  measure(1, 20, 4);
  measure(2, 18, 3);
  measure(3, 17, 3);
  assert.equal(flatten(nodes().at(-1).props.style).fontSize, 12);
  measure(2, 18, 4);
  assert.equal(flatten(nodes().at(-1).props.style).fontSize, 11);
  assert.equal(nodes().at(-1).props.numberOfLines, 3);
  assert.equal(flatten(nodes()[3].props.style).fontSize, 11);
  assert.equal(renderTitleArea({ isThreadTitle: false }).props.children.flat().length, 4);
});

test("スレッド名だけ表示と計測の両方で単語の改行制御を外す", () => {
  const original = "長いスレッドタイトルを表示する検証";
  for (const isThreadTitle of [true, false]) {
    const nodes = renderTitleArea({ isThreadTitle }).props.children.flat();
    const expected = isThreadTitle ? original : phraseLayout.formatPhraseTitle(original);
    for (const node of nodes) assert.equal(node.props.children, expected);
  }
});
