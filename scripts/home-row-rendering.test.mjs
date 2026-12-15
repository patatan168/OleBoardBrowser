/** 実際の一覧行を実行し、座標更新時の文字要素再利用と表示条件の更新を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as boardLayout from "../src/functions/board/boardVirtualizedList.ts";

const source = readFileSync(new URL("../src/components/home/HomeBoardLists.tsx", import.meta.url), "utf8");

/** Reactの依存比較だけ再現し、行本体とイベント経路は本番コードを実行する。 */
function createRenderer(name) {
  const slots = [];
  let cursor = 0;
  let textElements = 0;
  const react = {
    memo: (component) => component,
    useMemo(calculate, deps) {
      const index = cursor++;
      if (!slots[index]?.deps.every((value, i) => Object.is(value, deps[i]))) {
        slots[index] = { deps, value: calculate() };
      }
      return slots[index].value;
    },
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
  };
  const jsx = (type, props) => {
    if (type === "Text") textElements++;
    return { type, props };
  };
  const modules = {
    "@/functions/board/boardVirtualizedList": boardLayout,
    "@/functions/thread/threadFavorites": { FAVORITE_COLORS: { 1: "#a855d4", 5: "#e33939" } },
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "react-native": {
      Platform: { OS: "android" },
      Pressable: "Pressable",
      Text: "Text",
      View: "View",
      StyleSheet: { create: (x) => x },
    },
    "@/components/common/SearchHighlightedText": {
      renderSearchHighlightedText: ({ text, query }) => `${text}:${query}`,
    },
    "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
    "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {} } },
    "@/functions/settings/themeSettings": { VISITED_SURFACE_COLORS: {} },
  };
  const { outputText } = ts.transpileModule(`${source}\nexport { BoardRow, Row };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (name) => modules[name] ?? {}, setTimeout: (run) => run() });
  return {
    render(props) {
      cursor = 0;
      return exports[name](props);
    },
    get textElements() {
      return textElements;
    },
  };
}

for (const name of ["BoardRow", "Row"]) {
  test(`${name}: 座標・配置通知の変更では文字要素を再生成せず、操作先と表示変更を反映する`, () => {
    const renderer = createRenderer(name);
    const props = {
      board: { name: "board", url: "https://example.com/board/" },
      label: "thread",
      metric: "勢い 12",
      detail: "100 レス",
      favorite: false,
      visited: false,
      rowTheme: { isDark: false, searchHighlightColor: "yellow" },
      searchQuery: "",
      searchOrMode: false,
      onPress: () => {},
      onLongPress: () => {},
      onLayout: () => {},
      cellStyle: { top: 0 },
    };
    const initial = renderer.render(props);
    const initialCount = renderer.textElements;
    let pressed = 0;
    let laidOut = 0;
    const moved = renderer.render({
      ...props,
      cellStyle: { top: 200 },
      onPress: () => pressed++,
      onLayout: () => laidOut++,
    });
    assert.equal(moved.props.children, initial.props.children);
    assert.equal(renderer.textElements, initialCount);
    for (let offset = 1; offset <= 100; offset++) {
      const positioned = renderer.render({ ...props, cellStyle: { top: offset * 10 }, onLayout: () => {} });
      assert.equal(positioned.props.children, initial.props.children);
    }
    assert.equal(renderer.textElements, initialCount, "100回の位置更新でも文字要素を追加生成しない");
    moved.props.onPress();
    moved.props.onLayout();
    assert.equal(pressed, 1);
    assert.equal(laidOut, 1);
    if (name === "Row") {
      // 座標の更新で再利用する行も、星だけ変わったら左端の色を更新する。
      const marker = (rating) =>
        renderer.render({ ...props, rating }).props.children.props.children.at(-1).props.children[0];
      assert.equal(marker(1).props.style[1].backgroundColor, "#a855d4");
      assert.equal(marker(5).props.style[1].backgroundColor, "#e33939");
      assert.equal(marker(0), undefined);
    }
    for (const change of [
      { searchQuery: "query" },
      { visited: true },
      { rowTheme: { ...props.rowTheme, isDark: true } },
      name === "BoardRow" ? { favorite: true } : { badge: "新着 +1" },
      name === "BoardRow" ? { board: { ...props.board, name: "updated" } } : { label: "updated" },
    ]) {
      assert.notEqual(renderer.render({ ...props, ...change }).props.children, initial.props.children);
    }
  });
}
