/** アーカイブ画面を閉じた後は、古い読込・削除確認から操作が進まないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 実際の一覧行と操作ボタンを描画し、非同期境界だけを任意の順序で完了させる。 */
function fixture(archive, confirmDeletion = async () => true) {
  const f = componentFixture();
  const entry = {
    id: "test-archive",
    title: "検証アーカイブ",
    responseCount: 1,
    importedAt: 0,
    byteLength: 80,
    encoding: "UTF-8",
  };
  const opened = [];
  const native = Object.fromEntries(
    ["ActivityIndicator", "FlatList", "Modal", "Pressable", "Text", "TextInput", "View"].map((name) => [name, name]),
  );
  const { ArchiveManagerModal } = loadProjectModule(
    new URL("./ArchiveManagerModal.tsx", import.meta.url),
    {
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": { ...native, StyleSheet: { create: (value) => value } },
      "@/components/common/confirmDeletion": { confirmDeletion },
      "@/components/common/DeferredActivityIndicator": { DeferredActivityIndicator: "Spinner" },
      "@/components/common/OuterThemedSafeAreaView": { OuterThemedSafeAreaView: "SafeArea" },
      "@/components/common/TransientErrorBadge": { TransientErrorBadge: "ErrorBadge" },
      "@/components/common/usePopupLayout": { usePopupLayout: () => ({}) },
      "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
      "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
      "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {} } },
      "@/constants/theme": { LINK_COLORS: {} },
      "@/functions/archive/threadArchive": { loadArchiveEntries: async () => [entry], ...archive },
    },
    { Error },
  );
  const props = {
    visible: true,
    restoring: false,
    onClose: () => {
      props.visible = false;
    },
    onOpenThread: (content) => opened.push(content),
  };
  const render = () => f.nodes(f.render(ArchiveManagerModal, props));
  const settle = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    render();
  };
  const row = () =>
    f.nodes(
      render()
        .find((node) => node.type === "FlatList")
        .props.renderItem({ item: entry }),
    );
  return { entry, opened, props, render, settle, row };
}

test("本文読込中の連打を抑え、アーカイブ画面を閉じた後は遷移しない", async () => {
  let resolveContent;
  let reads = 0;
  const f = fixture({
    loadArchiveContent: () => {
      reads++;
      return new Promise((resolve) => {
        resolveContent = resolve;
      });
    },
  });
  f.render();
  await f.settle();
  const open = f.row().find((node) => node.type === "Pressable").props.onPress;
  open();
  open();
  f.props.visible = false;
  f.render();
  f.props.visible = true;
  f.render();
  resolveContent({ entry: f.entry, datText: "検証本文" });
  await f.settle();
  assert.equal(reads, 1);
  assert.deepEqual(f.opened, []);
});

test("削除確認中にアーカイブ画面を閉じたら、遅れて同意が届いても削除しない", async () => {
  let resolveConfirm;
  let deletes = 0;
  const f = fixture(
    {
      deleteArchiveEntry: async () => {
        deletes++;
        return [];
      },
    },
    () =>
      new Promise((resolve) => {
        resolveConfirm = resolve;
      }),
  );
  f.render();
  await f.settle();
  f.row()
    .find((node) => node.props.accessibilityLabel === "検証アーカイブを削除")
    .props.onPress();
  f.props.visible = false;
  f.render();
  resolveConfirm(true);
  await f.settle();
  assert.equal(deletes, 0);
});

test("DAT一覧はスレッドから戻る時だけスライドを省く", () => {
  const f = fixture({});
  const animation = () => f.render().find((node) => node.type === "Modal").props.animationType;
  assert.equal(animation(), "slide");
  f.props.visible = false;
  f.render();
  f.props.restoring = true;
  f.props.visible = true;
  assert.equal(animation(), "none");
});

/** 表示文言から操作ボタンを選ぶ。 */
function button(f, label) {
  return f
    .render()
    .find(
      (node) =>
        node.type === "Pressable" && [node.props.children].flat().some((child) => child?.props?.children === label),
    ).props;
}

test("一覧の再描画では全件のIDを調べず、選択分の出力時だけ表示順に抽出する", async () => {
  let reads = 0;
  const entries = Array.from({ length: 4000 }, (_, i) => ({
    get id() {
      reads++;
      return i === 50 ? "test-archive" : String(i);
    },
  }));
  const exported = [];
  const f = fixture({
    loadArchiveEntries: async () => entries,
    exportThreadArchives: async (targets) => {
      exported.push(...targets);
      return "downloaded";
    },
  });
  f.render();
  await f.settle();
  button(f, "選択してDAT出力").onPress();
  assert.equal(button(f, "選択分を出力").disabled, true);
  f.row()
    .find((node) => node.props.accessibilityRole === "checkbox")
    .props.onPress();
  const submit = button(f, "選択分を出力");
  assert.equal(submit.disabled, false);
  assert.equal(reads, 0);
  submit.onPress();
  await f.settle();
  assert.equal(reads, entries.length);
  assert.deepEqual(exported, [entries[50]]);
  assert.equal(button(f, "選択してDAT出力").disabled, false);
});

test("閲覧中は一覧の描画を止め、戻ったら保存済みの一覧を先に表示して最新の索引に差し替える", async () => {
  const previous = [{ id: "old" }];
  const next = [{ id: "new" }];
  let loads = 0;
  const f = fixture({ loadArchiveEntries: async () => (++loads === 1 ? previous : next) });
  f.render();
  await f.settle();
  f.props.visible = false;
  assert.deepEqual(f.render(), []);
  f.props.visible = true;
  f.props.restoring = true;
  const data = () => f.render().find((n) => n.type === "FlatList").props.data;
  assert.equal(data(), previous);
  assert.equal(
    f.render().some((n) => n.type === "ActivityIndicator"),
    false,
  );
  await f.settle();
  assert.equal(data(), next);
});

test("閉じる前に開始した削除の遅い完了が再表示後の一覧を上書きしない", async () => {
  let finish;
  const f = fixture({
    deleteArchiveEntry: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  f.render();
  await f.settle();
  f.row()
    .find((node) => node.props.accessibilityLabel === "検証アーカイブを削除")
    .props.onPress();
  await f.settle();
  f.props.visible = false;
  f.render();
  f.props.visible = true;
  f.render();
  await f.settle();
  finish([]);
  await f.settle();
  assert.deepEqual(f.render().find((n) => n.type === "FlatList").props.data, [f.entry]);
});
