/** 大量セルの文字生成を軽量化しても、入れ子の長押し取消と検索条件を保持する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

/** Textとタイマーを置き換えて、実コンポーネントのイベント列を実行する。 */
async function loadLongPressText() {
  const source = await readFile(
    new URL("../src/components/thread/ConfiguredLongPressText.tsx", import.meta.url),
    "utf8",
  );
  const timers = new Map();
  const effects = [];
  const ancestor = { value: null, Provider: "provider" };
  let nextTimer = 0;
  const context = {
    exports: {},
    setTimeout: (callback) => {
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
    clearTimeout: (id) => timers.delete(id),
    require: (name) => {
      if (name === "react")
        return {
          createContext: () => ancestor,
          useContext: (context) => context.value,
          useRef: (value) => ({ current: value }),
          useCallback: (callback) => callback,
          useEffect: (effect) => effects.push(effect()),
        };
      if (name === "react/jsx-runtime") return { jsx: (type, props) => ({ type, props }) };
      if (name === "react-native") return { Text: "text", Platform: { OS: "android" } };
      if (name.endsWith("ThreadInteractionTimingContext")) return { useThreadActionLongPressDelay: () => 200 };
      if (name.endsWith("ThreadCompetingGestureContext"))
        return {
          useLongPressGesturePreemption: () => ({
            beginPreemption() {},
            cancelPreemption() {},
            commitPreemption() {},
          }),
        };
      throw new Error(name);
    },
  };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    context,
  );
  return { Text: context.exports.ConfiguredLongPressText, timers, ancestor, effects };
}

test("末端TextはProviderを作らず、親の待機を取り消して自身の長押しだけを成立させる", async () => {
  const { Text, timers, ancestor } = await loadLongPressText();
  const calls = [];
  const event = {
    persist() {},
    stopPropagation() {
      calls.push("stop");
    },
  };
  const parent = Text({ onLongPress: () => calls.push("parent") });
  assert.equal(parent.type, "provider");
  parent.props.children.props.onPressIn(event);
  const staleParentCallback = [...timers.values()][0];
  ancestor.value = parent.props.value;
  const leaf = Text({
    nestedLongPress: false,
    children: "ID:example",
    onLongPress: () => calls.push("leaf"),
    onPress: () => calls.push("tap"),
  });
  assert.equal(leaf.type, "text");
  assert.equal(leaf.props.children, "ID:example");
  assert.equal(leaf.props.nestedLongPress, undefined);
  leaf.props.onPressIn(event);
  assert.equal(timers.size, 1);
  staleParentCallback();
  [...timers.values()][0]();
  leaf.props.onPress(event);
  assert.deepEqual(calls, ["leaf", "stop"]);
});

test("末端Textでも短押し・キャンセル・離脱時のタイマー破棄を維持する", async () => {
  const { Text, timers, effects } = await loadLongPressText();
  const calls = [];
  const event = { persist() {}, stopPropagation() {} };
  const leaf = Text({
    nestedLongPress: false,
    onLongPress: () => calls.push("long"),
    onPress: () => calls.push("tap"),
  });
  for (const cancel of [leaf.props.onPressOut, leaf.props.onTouchCancel, leaf.props.onResponderTerminate, effects[0]]) {
    leaf.props.onPressIn(event);
    const staleCallback = [...timers.values()][0];
    cancel(event);
    staleCallback();
    assert.equal(timers.size, 0);
  }
  leaf.props.onPressIn(event);
  leaf.props.onPressOut(event);
  leaf.props.onPress(event);
  assert.deepEqual(calls, ["tap"]);
});

test("検索なしは文字列を直接返し、検索ありは全条件を既存の強調表示へ渡す", async () => {
  const source = await readFile(new URL("../src/components/common/SearchHighlightedText.tsx", import.meta.url), "utf8");
  const ast = ts.createSourceFile("highlight.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const helper = ast.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "renderSearchHighlightedText",
  );
  assert.ok(helper);
  const render = vm.runInNewContext(
    ts.transpileModule(`${helper.getText(ast).replace(/^export /, "")}\nrenderSearchHighlightedText;`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText,
    { React: { createElement: (type, props) => ({ type, props }) }, SearchHighlightedText: "highlight" },
  );
  const props = { text: "日本語 ID:test", query: "  ", backgroundColor: "red", orMode: true, regexMode: true };
  assert.equal(render(props), props.text);
  const searching = { ...props, query: "ID:.*" };
  const result = render(searching);
  assert.equal(result.type, "highlight");
  assert.deepEqual({ ...result.props }, searching);
});

test("次の接触中に前回のタイマーが届いても、現在の長押しと次の短押しを取り違えない", async () => {
  const { Text, timers } = await loadLongPressText();
  const calls = [];
  const text = Text({
    nestedLongPress: false,
    onLongPress: (event) => calls.push(event.id),
    onPress: () => calls.push("tap"),
  });
  const event = { persist() {}, stopPropagation() {} };
  text.props.onPressIn({ ...event, id: 1 });
  const stale = [...timers.values()][0];
  text.props.onPressOut(event);
  text.props.onPressIn({ ...event, id: 2 });
  stale();
  assert.deepEqual(calls, []);
  [...timers.values()][0]();
  text.props.onPressOut(event);
  text.props.onPress(event);
  assert.deepEqual(calls, [2]);
  text.props.onPressIn({ ...event, id: 3 });
  text.props.onPressOut(event);
  text.props.onPress(event);
  assert.deepEqual(calls, [2, "tap"]);
});
