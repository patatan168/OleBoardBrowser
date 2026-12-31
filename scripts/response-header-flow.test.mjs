/** ヘッダー部品を実行し、件数のまとまり・操作・高さ通知を保持することを検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { Fragment, createElement as h } from "react";
import ts from "typescript";
import { useViewHeightMeasurement } from "../src/components/thread/useViewHeightMeasurement.ts";
import { getResponseHeaderBlockGap } from "../src/functions/thread/responseHeaderFlow.ts";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../src/components/thread/ResponseHeaderFlow.tsx", import.meta.url), "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const flatten = (styles) => Object.assign({}, ...[styles].flat(Infinity).filter(Boolean));
const exports = {};
vm.runInNewContext(output, {
  exports,
  require(name) {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { View: "View", Text: "Text", StyleSheet: { create: (s) => s, flatten } };
    if (name === "@/functions/thread/responseHeaderFlow") return { getResponseHeaderBlockGap };
    if (name === "./ConfiguredLongPressText") return { ConfiguredLongPressText: "ConfiguredLongPressText" };
    if (name === "./useViewHeightMeasurement") return { useViewHeightMeasurement };
    throw new Error(name);
  },
});

test("条件付きFragmentを展開しても、識別子と件数や時刻の内部を分割しない", () => {
  const flow = exports.ResponseHeaderFlow({
    textStyle: { fontSize: 12 },
    children: [
      12,
      "(3)",
      h(Fragment, null, " ", h("Text", null, "名前")),
      false,
      h(Fragment, null, h("Text", null, "(ﾜｯﾁｮｲ 1234-abcd) 1/3")),
      "2026/11/17(火) 12:34:56.78",
      h("Text", null, "ID:abcdefgh 1/3"),
    ],
  });
  const blocks = flow.props.children;
  assert.deepEqual(
    Array.from(blocks, (b) => b.props.children),
    ["12(3)", "名前", "(ﾜｯﾁｮｲ 1234-abcd) 1/3", "2026/11/17(火) 12:34:56.78", "ID:abcdefgh 1/3"],
  );
  assert.equal(flatten(flow.props.style).flexWrap, "wrap");
  assert.equal(flatten(flow.props.style).columnGap, 3);
  for (const block of blocks) {
    assert.equal(flatten(block.props.style).maxWidth, "100%");
    assert.equal(flatten(block.props.style).flexShrink, 0);
  }
});

test("リンクの操作を保持し、通常ブロックの長押しと全体の自然高通知を引き継ぐ", () => {
  let height;
  const onHeightChange = (value) => {
    height = value;
  };
  const onPress = () => {};
  const onLongPress = () => {};
  const onIdentityPress = () => {};
  const identity = h("ConfiguredLongPressText", { onPress: onIdentityPress, style: { color: "blue" } }, "ID:abc 1/3");
  const flow = exports.ResponseHeaderFlow({
    textStyle: { fontSize: 20, lineHeight: 28, color: "gray" },
    onHeightChange,
    onPress,
    onLongPress,
    children: [identity, "日時", h("ConfiguredLongPressText", { onPress: undefined }, "名無し")],
  });
  flow.props.onLayout({ nativeEvent: { layout: { height: 32 } } });
  assert.equal(height, 32);
  assert.equal(flow.props.children[0].props.onPress, onIdentityPress);
  assert.equal(flow.props.children[1].props.onPress, onPress);
  assert.equal(flow.props.children[1].props.onLongPress, onLongPress);
  assert.equal(flow.props.children[2].props.onPress, onPress);
  assert.equal(flatten(flow.props.children[0].props.style).color, "blue");
  assert.equal(flatten(flow.props.children[1].props.style).lineHeight, 28);
});

test("番号と次の名前を同じ行から描画し、安価と名前のタップ先を個別に保持する", () => {
  const replies = () => {};
  const names = () => {};
  const flow = exports.ResponseHeaderFlow({
    keepNumberWithNext: true,
    textStyle: { fontSize: 16 },
    children: [
      h("Text", { onPress: replies }, "123(2)"),
      h("ConfiguredLongPressText", { onPress: names }, "長い名前".repeat(32)),
      "日時",
    ],
  });
  const [group, rest] = flow.props.children.props.children;
  const [number, name] = group.props.children;
  assert.equal(flatten(group.props.style).flexDirection, "row");
  assert.equal(flatten(group.props.style).columnGap, 4);
  assert.equal(flatten(number.props.style).flexShrink, 0);
  assert.equal(flatten(name.props.style).flexShrink, 1);
  assert.equal(number.props.onPress, replies);
  assert.equal(name.props.onPress, names);
  assert.equal(rest[0].props.children, "日時");
});

test("Androidの行で長押しを扱うときも識別子と返信のタップ、読み上げを維持する", () => {
  const onPress = () => {};
  const onLongPress = () => {};
  const children = [
    h("ConfiguredLongPressText", { accessibilityLabel: "レス 5", onLongPress }, "5"),
    h("Text", { onPress }, "ID:abc"),
    h("Text", null, "日時"),
  ];
  const props = { parentHandlesLongPress: true, onLongPress, children };
  const [number, identity, date] = exports.ResponseHeaderFlow(props).props.children;
  assert.equal(number.type, "Text");
  assert.equal(number.props.accessibilityLabel, "レス 5");
  assert.equal(date.type, "Text");
  assert.equal(identity.props.onPress, onPress);
  assert.equal(identity.props.onLongPress, onLongPress);
  const replies = exports.ResponseHeaderFlow({ ...props, onPress });
  assert.equal(replies.props.children[0].props.onPress, onPress);
  assert.equal(replies.props.children[2].props.onLongPress, onLongPress);
});

test("番号・ID・件数の文字列は結合し、検索強調と別名の要素は維持する", () => {
  const highlight = h("Text", { style: { backgroundColor: "yellow" } }, "demo");
  const flow = exports.ResponseHeaderFlow({
    parentHandlesLongPress: true,
    children: [
      h("Text", null, "", 111, "(3)"),
      h("ConfiguredLongPressText", { onPress() {} }, "ID:", "demo", " 1/3"),
      h("Text", null, "ID:", highlight, " 1/3"),
      h("Text", null, null, "名無し"),
    ],
  });
  const [number, id, highlighted, name] = flow.props.children;
  assert.equal(number.props.children, "111(3)");
  assert.equal(id.props.children, "ID:demo 1/3");
  assert.equal(highlighted.props.children[1], highlight);
  assert.equal(name.props.children, "名無し");
});

test("通常レスの空欄を飛ばしても名前と番号のグループ、親の操作と文字間隔を維持する", () => {
  const onPress = () => {};
  const onLongPress = () => {};
  const flow = exports.ResponseHeaderFlow({
    keepNumberWithNext: true,
    headerFontSize: 16,
    onPress,
    onLongPress,
    children: [
      h("ConfiguredLongPressText", null, "1"),
      null,
      h("ConfiguredLongPressText", null, "名前"),
      false,
      h("Text", null, "日付"),
    ],
  });
  const [group, rest] = flow.props.children.props.children;
  assert.equal(flatten(flow.props.style).columnGap, 4);
  assert.equal(group.props.children[1].props.children, "名前");
  assert.equal(group.props.children[0].props.onPress, onPress);
  assert.equal(group.props.children[1].props.onLongPress, onLongPress);
  assert.equal(rest[0].props.children, "日付");
});

test("一覧用の項目も番号と名前をまとめ、ID独自のタップと親の長押しを維持する", () => {
  const onPress = () => {};
  const onLongPress = () => {};
  const onIdentity = () => {};
  const highlight = h("Text", { style: { backgroundColor: "yellow" } }, "ID:abc");
  const fields = [
    { slot: "number", accessibilityLabel: "レス 2", children: "2" },
    { slot: "name", children: "名前" },
    { slot: "date", children: "日時" },
    { slot: "id", children: highlight, nestedLongPress: false, onPress: onIdentity, accessibilityRole: "button" },
  ];
  const props = { fields, keepNumberWithNext: true, parentHandlesLongPress: true, onLongPress };
  const [group, rest] = exports.ResponseHeaderFlow(props).props.children.props.children;
  const [number, name] = group.props.children;
  assert.equal(number.type, "Text");
  assert.equal(number.props.accessibilityLabel, "レス 2");
  assert.equal(flatten(name.props.style).flexShrink, 1);
  assert.equal(rest[0].type, "Text");
  assert.equal(rest[1].props.onPress, onIdentity);
  assert.equal(rest[1].props.onLongPress, onLongPress);
  assert.equal(rest[1].props.children, highlight);
  assert.equal(rest[1].props.slot, undefined);
  const [, linked] = exports.ResponseHeaderFlow({ ...props, onPress }).props.children.props.children;
  assert.equal(linked[0].props.onPress, onPress);
  assert.equal(linked[1].props.onPress, onIdentity);
});
