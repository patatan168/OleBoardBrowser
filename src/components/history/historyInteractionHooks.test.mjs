/** 履歴の編集・選択を再描画と遅延保存で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createHistoryOperationScope } from "./historyOperationScope.ts";

function hook(name) {
  const slots = [];
  let cursor = 0;
  const effects = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) {
        const cell = { value: typeof initial === "function" ? initial() : initial };
        cell.set = (v) => {
          cell.value = typeof v === "function" ? v(cell.value) : v;
        };
        slots[i] = cell;
      }
      return [slots[i].value, slots[i].set];
    },
    useRef(initial) {
      const index = cursor++;
      slots[index] ??= { current: initial };
      return slots[index];
    },
    useCallback: (fn) => fn,
    useEffect: (fn) => effects.push(fn),
  };
  const renderHook = loadTypeScriptModule(new URL(`./${name}.ts`, import.meta.url), { react })[name];
  return (...args) => {
    cursor = 0;
    const result = renderHook(...args);
    effects.splice(0).forEach((fn) => {
      fn();
    });
    return result;
  };
}
function editor() {
  const render = hook("useHistoryTitleEditor"),
    scope = createHistoryOperationScope();
  scope.setVisible(true);
  const saved = [],
    success = [],
    errors = [];
  let resolve,
    reject,
    calls = 0;
  const props = {
    visible: true,
    entries: [{ id: "a" }, { id: "b" }],
    getKey: (e) => e.id,
    scope,
    save: () => {
      calls++;
      return new Promise((a, b) => {
        resolve = a;
        reject = b;
      });
    },
    onSaved: (v) => saved.push(v),
    onSuccess: (v) => success.push(v),
    onError: () => errors.push("error"),
  };
  return {
    props,
    scope,
    saved,
    success,
    errors,
    render: () => render(props),
    finish: (v) => resolve(v),
    fail: () => reject(Error("save")),
    calls: () => calls,
  };
}
test("タイトルは保存失敗時に入力を残し、再試行成功で閉じる", async () => {
  const f = editor();
  f.render().openTitleEditor({ id: "a" }, "before");
  f.render().setTitleDraft("edited");
  let work = f.render().saveTitle();
  assert.equal(f.render().savingTitle, true);
  f.fail();
  await work;
  assert.equal(f.render().titleDraft, "edited");
  assert.equal(f.render().savingTitle, false);
  assert.deepEqual(f.errors, ["error"]);
  work = f.render().saveTitle();
  f.finish([{ id: "a", title: "edited" }]);
  await work;
  assert.equal(f.render().titleEditEntry, null);
  assert.deepEqual(f.success, ["edited"]);
});
test("同一フレームの保存連打は一度だけ実行し、保存中の閉じる操作を抑止する", async () => {
  const f = editor();
  f.render().openTitleEditor({ id: "a" }, "draft");
  const api = f.render();
  const first = api.saveTitle();
  await api.saveTitle();
  api.closeTitleEditor();
  assert.equal(f.calls(), 1);
  assert.equal(f.render().savingTitle, true);
  f.finish([{ id: "a" }]);
  await first;
});
test("閉じて再表示した画面の編集状態を古い保存完了で上書きしない", async () => {
  const f = editor();
  f.render().openTitleEditor({ id: "a" }, "old");
  const first = f.render().saveTitle();
  f.scope.setVisible(false);
  f.props.visible = false;
  f.render();
  f.scope.setVisible(true);
  f.props.visible = true;
  f.render().openTitleEditor({ id: "b" }, "new");
  f.finish([{ id: "a" }]);
  await first;
  assert.equal(f.render().titleDraft, "new");
  assert.deepEqual(f.saved, []);
  assert.deepEqual(f.success, []);
});
test("編集対象が消えたら閉じ、保存途中の対象消失でも古い完了を適用しない", async () => {
  const f = editor();
  f.render().openTitleEditor({ id: "a" }, "draft");
  const first = f.render().saveTitle();
  f.props.entries = [{ id: "b" }];
  f.render();
  assert.equal(f.render().titleEditEntry, null);
  f.finish([{ id: "a" }]);
  await first;
  assert.deepEqual(f.saved, []);
});
test("保存先で対象が消えていた場合は成功通知せず、現存する一覧だけを反映する", async () => {
  const f = editor();
  f.render().openTitleEditor({ id: "a" }, "draft");
  const work = f.render().saveTitle();
  f.finish([{ id: "b" }]);
  await work;
  assert.deepEqual(f.success, []);
  assert.deepEqual(f.errors, ["error"]);
  assert.deepEqual(f.saved, [[{ id: "b" }]]);
});
test("検索結果の全選択解除は検索外の選択を保持し、削除済みIDだけを除く", () => {
  const render = hook("useHistorySelection");
  const api = render(true, ["a", "b"], ["a"]);
  api.setSelectionMode(true);
  api.toggleSelection("b");
  api.toggleSelectAllFiltered();
  const selected = render(true, ["a", "b"], ["a"]);
  assert.deepEqual([...selected.selectedKeys].sort(), ["a", "b"]);
  assert.equal(selected.allFilteredSelected, true);
  assert.equal(render(true, ["a", "b"], []).allFilteredSelected, false);
  api.toggleSelectAllFiltered();
  const cleared = render(true, ["a", "b"], ["a"]);
  assert.deepEqual([...cleared.selectedKeys], ["b"]);
  assert.equal(cleared.allFilteredSelected, false);
  render(true, ["a"], ["a"]);
  assert.equal(render(true, ["a"], ["a"]).selectedKeys.size, 0);
});
test("閉じて再表示すると選択と期間入力を初期化する", () => {
  const render = hook("useHistorySelection");
  const api = render(true, ["a"], ["a"]);
  api.setSelectionMode(true);
  api.toggleSelection("a");
  api.setPeriodFrom("2026-09-15");
  api.setPeriodVisible(true);
  render(false, ["a"], ["a"]);
  const reopened = render(true, ["a"], ["a"]);
  assert.equal(reopened.selectionMode, false);
  assert.equal(reopened.periodVisible, false);
  assert.equal(reopened.periodFrom, "");
  assert.equal(reopened.selectedKeys.size, 0);
});
