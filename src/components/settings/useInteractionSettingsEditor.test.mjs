/** 操作設定画面の連続編集と保存失敗の扱いを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function Editor({ settings, onSave, useInteractionSettingsEditor }) {
  return useInteractionSettingsEditor(settings, onSave);
}

function fixture() {
  const ui = componentFixture();
  const { useInteractionSettingsEditor } = loadTypeScriptModule(
    new URL("./useInteractionSettingsEditor.ts", import.meta.url),
    { react: ui.react },
    { Error },
  );
  const saves = [];
  const save = (settings) => {
    const request = Promise.withResolvers();
    saves.push({ ...request, settings });
    return request.promise;
  };
  return {
    render: (settings, onSave = save) => ui.render(Editor, { settings, onSave, useInteractionSettingsEditor }),
    saves,
  };
}

test("再描画前の連続編集を合成し、先行する失敗は表示しない", async () => {
  const { render, saves } = fixture();
  const initial = { size: 10, padding: 2 };
  const editor = render(initial);
  const first = editor.update({ size: 14 });
  const second = editor.update((current) => ({ padding: current.size / 2 }));
  assert.deepEqual({ ...saves[1].settings }, { size: 14, padding: 7 });
  saves[0].reject(new Error("先行"));
  saves[1].resolve();
  await Promise.all([first, second]);
  assert.equal(render(initial).error, null);
});

test("同期的な保存エラーも画面内に表示する", () => {
  const { render } = fixture();
  const initial = { size: 10 };
  render(initial, () => {
    throw new Error("保存エラー");
  }).update({ size: 12 });
  assert.equal(render(initial).error, "保存エラー");
});

test("親が保存済み設定に戻したあとも、最新操作のエラーを表示する", async () => {
  const { render, saves } = fixture();
  const initial = { size: 10 };
  const update = render(initial).update({ size: 14 });
  render(saves[0].settings);
  render(initial);
  saves[0].reject(new Error("最新"));
  await update;
  const editor = render(initial);
  assert.equal(editor.displaySettings, initial);
  assert.equal(editor.error, "最新");
});
