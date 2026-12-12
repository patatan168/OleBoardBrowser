/** URL追加ダイアログの二重送信防止と、閉じた後の結果通知抑止を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function fixture() {
  const cleanups = [],
    imports = [],
    notifications = [],
    busy = [];
  let finish;
  const jsx = (type, props) => ({ type, props });
  const { UploadHistoryImportDialog } = loadTypeScriptModule(
    new URL("./UploadHistoryImportDialog.tsx", import.meta.url),
    {
      "@/components/common/usePopupLayout": loadTypeScriptModule(
        new URL("../common/usePopupLayout.ts", import.meta.url),
        { "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width: 400, height: 800 }) } },
      ),
      react: {
        useState: (value) => [value, () => {}],
        useRef: (value) => ({ current: value }),
        useEffect: (effect) => cleanups.push(effect()),
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-native": {
        ActivityIndicator: "ActivityIndicator",
        Pressable: "Pressable",
        Text: "Text",
        TextInput: "TextInput",
        View: "View",
      },
      "@/functions/upload/uploadHistory": {
        importUploadHistoryUrl: (...args) => {
          imports.push(args);
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
      "./uploadHistoryStyles": { uploadHistoryStyles: {} },
    },
  );
  const tree = UploadHistoryImportDialog({
    isDark: false,
    importing: false,
    onBusyChange: (value) => busy.push(value),
    onClose() {},
    onImported: (value) => notifications.push(value),
    onError: (value) => notifications.push(value),
  });
  const nodes = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    nodes.push(node);
    for (const child of [node.props?.children].flat()) visit(child);
  }
  visit(tree);
  const submit = nodes.find((node) => node.props?.accessibilityLabel === "追加する画像のタイトル").props
    .onSubmitEditing;
  return {
    submit,
    imports,
    notifications,
    busy,
    close: () =>
      cleanups.forEach((fn) => {
        fn();
      }),
    finish: (value) => finish(value),
  };
}

test("連打で2件の保存を開始しない", async () => {
  const f = fixture();
  f.submit();
  f.submit();
  assert.equal(f.imports.length, 1);
  f.finish(["saved"]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.notifications, [["saved"]]);
  assert.deepEqual(f.busy, [true, false]);
});

test("保存中に閉じたダイアログから新しい画面へ結果を送らない", async () => {
  const f = fixture();
  f.submit();
  f.close();
  f.finish(["saved"]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.notifications, []);
  assert.deepEqual(f.busy, [true, false]);
});
