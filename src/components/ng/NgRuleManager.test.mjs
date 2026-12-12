/** 閉じたNG画面の大量ルール処理を省き、再表示時は最新の設定を反映する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** ネイティブ境界だけを置換し、表示切替の前後でフック状態と実際の生成要素を観測する。 */
function fixture(importNgRulesFile) {
  const view = componentFixture();
  const { NgRuleManager } = loadProjectModule(new URL("./NgRuleManager.tsx", import.meta.url), {
    react: view.react,
    "react/jsx-runtime": view.jsx,
    "react-native": {
      Platform: { OS: "android", select: (values) => values.android ?? values.default },
      Modal: "Modal",
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Switch: "Switch",
      Text: "Text",
      TextInput: "TextInput",
      View: "View",
      StyleSheet: { create: (styles) => styles, hairlineWidth: 0.5 },
    },
    "@/components/common/BoardPicker": { BoardPicker: "BoardPicker" },
    "@/components/common/OuterThemedSafeAreaView": { OuterThemedSafeAreaView: "SafeArea" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/functions/ng/ngRuleTransfer": { importNgRulesFile },
    "@/global.css": {},
    "@react-native-async-storage/async-storage": {},
  });
  const props = {
    visible: false,
    rules: [],
    boards: [],
    boardUrl: null,
    seed: null,
    onSave: async () => {},
    onClose: () => {},
  };
  return { ...view, render: (changes) => view.render(NgRuleManager, { ...props, ...changes }) };
}

test("NGのインポートは、ファイル選択中に一覧が替わっても合成に使った編集元を保存へ渡す", async () => {
  const file = Promise.withResolvers();
  const attemptedSave = Promise.withResolvers();
  const f = fixture(() => file.promise);
  const rule = (id, pattern) => ({
    id,
    pattern,
    createdAt: 1,
    field: "body",
    patternKind: "text",
    scope: "global",
    boardUrl: null,
    enabled: true,
    displayMode: "hide",
    chain: false,
  });
  const displayed = [rule("initial", "表示中")];
  const props = {
    visible: true,
    rules: displayed,
    onSave: async (next, expected) => attemptedSave.resolve({ next, expected }),
  };
  const started = f.render(props);
  const importButton = f.nodes(started).find((node) => node.props.label === "インポート");
  assert.ok(importButton);
  importButton.props.onPress();
  f.render({ ...props, rules: [rule("restored", "復元後")] });
  file.resolve(JSON.stringify({ format: "ole-board-browser-ng-rules", version: 1, rules: [rule("imported", "取込")] }));
  const { next, expected } = await attemptedSave.promise;
  assert.equal(expected, displayed);
  assert.deepEqual(
    Array.from(next, ({ pattern }) => pattern),
    ["表示中", "取込"],
  );
});

test("非表示中の5000件は走査も要素生成もせず、表示を切り替えても最新のルールを使う", () => {
  const f = fixture();
  const inaccessible = new Proxy(new Array(5000), {
    get(target, key, receiver) {
      if (key !== "length") throw new Error(`hidden collection read: ${String(key)}`);
      return Reflect.get(target, key, receiver);
    },
  });
  assert.equal(f.render({ rules: inaccessible, boards: inaccessible }), null);
  const rule = (id, pattern, createdAt) => ({
    id,
    pattern,
    createdAt,
    field: "body",
    patternKind: "text",
    scope: "global",
    boardUrl: null,
    enabled: true,
    displayMode: "hide",
    chain: false,
  });
  const rules = [rule("old", "以前の条件", 1), rule("new", "更新した条件", 2)];
  const labels = (tree) =>
    f
      .nodes(tree)
      .filter((node) => node.type === "Text")
      .flatMap((node) => node.props.children)
      .filter((value) => typeof value === "string");
  const opened = labels(f.render({ visible: true, rules }));
  assert.ok(opened.includes("以前の条件"));
  assert.ok(opened.includes("更新した条件"));
  assert.ok(opened.indexOf("更新した条件") < opened.indexOf("以前の条件"));
  assert.equal(f.render({ rules: inaccessible, boards: inaccessible }), null);
  const reopened = labels(f.render({ visible: true, rules: [rule("latest", "再表示した条件", 3)] }));
  assert.ok(reopened.includes("再表示した条件"));
  assert.ok(!reopened.includes("以前の条件"));
});
