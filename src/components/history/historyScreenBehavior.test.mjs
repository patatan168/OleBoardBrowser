/** 検索・期間判定を実装のまま実行し、画面操作から削除対象まで確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { historyModalFixture } from "../../../scripts/helpers/historyModalFixture.mjs";

const entries = ["猫", "犬"].map((title, i) => ({
  id: String(i),
  url: `https://example.invalid/${i}.png`,
  title,
  body: `${title}の記録`,
  fileName: `${i}.png`,
  mediaKind: "image",
  serviceId: "unknown",
  retentionUnknown: true,
  sourceType: "manual",
  savedAt: new Date(2026, 8, 15 + i, 12).getTime(),
  uploadedAt: new Date(2026, 8, 15 + i, 12).getTime(),
  threadTitle: "",
  boardName: "",
  responseHeader: "",
  responseUrl: "",
  threadUrl: "",
}));
const labels = (kind) =>
  kind === "upload"
    ? {
        search: "アップロード履歴を検索",
        select: "削除する履歴を選択",
        remove: (n) => `選択したアップロード履歴${n}件を削除`,
      }
    : { search: "メモ帳を検索", select: "削除するメモを選択", remove: (n) => `選択したメモ${n}件を削除` };

/** 保存境界だけを置換し、削除APIへ渡された識別子も記録する。 */
async function setup(kind) {
  let removed;
  const remove = async (keys) => {
    removed = [...keys];
    return entries.filter((e) => !keys.includes(kind === "upload" ? e.url : e.id));
  };
  const f = historyModalFixture(
    kind,
    kind === "upload"
      ? {
          loadUploadHistory: async () => entries,
          removeUploadHistoryEntries: remove,
        }
      : { loadResponseMemos: async () => entries, removeResponseMemos: remove },
  );
  f.render();
  await f.flush();
  return { f, ui: labels(kind), removed: () => removed };
}
/** 画面ごとの確認ダイアログから削除を確定する。 */
function confirm(f, kind) {
  if (kind === "upload") f.button("削除").props.onPress();
  else
    f.alerts
      .at(-1)[2]
      .find((b) => b.text === "削除")
      .onPress();
}
for (const kind of ["upload", "memo"]) {
  test(`${kind}: 検索結果の全選択で一致した項目だけを削除する`, async () => {
    const { f, ui, removed } = await setup(kind);
    f.input(ui.search).props.onChangeText("猫");
    assert.deepEqual(
      f.list().data.map((e) => e.id),
      ["0"],
    );
    f.input(ui.select).props.onPress();
    f.button("全選択").props.onPress();
    f.input(ui.remove(1)).props.onPress();
    confirm(f, kind);
    await f.flush();
    assert.deepEqual(removed(), [kind === "upload" ? entries[0].url : "0"]);
    assert.equal(f.nodes().find((n) => n.type === "FlatList")?.props.data.length ?? 0, 0);
    f.input(ui.search).props.onChangeText("");
    assert.deepEqual(
      f.list().data.map((e) => e.id),
      ["1"],
    );
  });
}
for (const kind of ["upload", "memo"]) {
  test(`${kind}: 検索結果の全選択解除は検索外の選択を保持する`, async () => {
    const { f, ui, removed } = await setup(kind);
    f.input(ui.select).props.onPress();
    f.button("全選択").props.onPress();
    f.input(ui.search).props.onChangeText("猫");
    f.button("全選択解除").props.onPress();
    f.input(ui.remove(1)).props.onPress();
    confirm(f, kind);
    await f.flush();
    assert.deepEqual(removed(), [kind === "upload" ? entries[1].url : "1"]);
    assert.deepEqual(
      f.list().data.map((e) => e.id),
      ["0"],
    );
  });
  test(`${kind}: 指定期間内だけを選択し、削除APIへ対象を渡す`, async () => {
    const { f, ui, removed } = await setup(kind);
    f.input(ui.select).props.onPress();
    f.button("期間指定").props.onPress();
    const fields = () => f.find((n) => n.type === "UploadHistoryDateRangeFields").props;
    fields().onFromChange("2026-09-15");
    fields().onToChange("2026-09-15");
    f.button("選択").props.onPress();
    f.input(ui.remove(1)).props.onPress();
    confirm(f, kind);
    await f.flush();
    assert.deepEqual(removed(), [kind === "upload" ? entries[0].url : "0"]);
    assert.deepEqual(
      f.list().data.map((e) => e.id),
      ["1"],
    );
  });
  test(`${kind}: 不正期間では入力と既存選択を保持し、保存APIを呼ばない`, async () => {
    const { f, ui, removed } = await setup(kind);
    f.input(ui.select).props.onPress();
    f.button("全選択").props.onPress();
    f.button("期間指定").props.onPress();
    const fields = () => f.find((n) => n.type === "UploadHistoryDateRangeFields").props;
    fields().onFromChange("2026-09-16");
    fields().onToChange("2026-09-15");
    f.button("選択").props.onPress();
    assert.equal(fields().from, "2026-09-16");
    assert.equal(f.find((n) => n.type === "TransientErrorBadge").props.tone, "error");
    f.button("キャンセル").props.onPress();
    assert.equal(f.input(ui.remove(2)).props.disabled, false);
    assert.equal(removed(), undefined);
  });
}
test("upload: AND・OR切替が画面の検索結果へ反映される", async () => {
  const { f, ui } = await setup("upload");
  f.input(ui.search).props.onChangeText("猫 犬");
  assert.equal(
    f.nodes().some((n) => n.type === "FlatList"),
    false,
  );
  f.find((n) => n.type === "SearchOrModeToggle").props.onChange(true);
  assert.deepEqual(
    f.list().data.map((e) => e.id),
    ["0", "1"],
  );
  f.find((n) => n.type === "SearchOrModeToggle").props.onChange(false);
  assert.equal(
    f.nodes().some((n) => n.type === "FlatList"),
    false,
  );
});
test("upload: お気に入りの保存と再適用で検索語とOR条件を復元する", async () => {
  let saved;
  const f = historyModalFixture(
    "upload",
    { loadUploadHistory: async () => entries },
    {},
    {
      setUploadHistoryFavoriteSearch: async (search, enabled) => {
        saved = { ...search, enabled };
        return [search];
      },
    },
  );
  f.render();
  await f.flush();
  f.input(labels("upload").search).props.onChangeText("  猫 犬  ");
  f.find((n) => n.type === "SearchOrModeToggle").props.onChange(true);
  f.find((n) => n.type === "SearchBookmarkButton").props.onPress();
  await f.flush();
  assert.deepEqual(saved, { query: "猫 犬", orMode: true, regexMode: false, enabled: true });
  assert.equal(f.find((n) => n.type === "SearchBookmarkButton").props.active, true);
  f.input(labels("upload").search).props.onChangeText("別の検索");
  f.find((n) => n.type === "SearchOrModeToggle").props.onChange(false);
  const list = f.find((n) => n.type === "FavoriteResponseSearchList").props;
  list.onSelect(list.favorites[0]);
  assert.equal(f.input(labels("upload").search).props.value, "猫 犬");
  assert.equal(f.find((n) => n.type === "SearchOrModeToggle").props.enabled, true);
  assert.deepEqual(
    f.list().data.map((e) => e.id),
    ["0", "1"],
  );
});
test("upload: タイトル保存が検索と画像ビューへ反映される", async () => {
  let saved;
  const f = historyModalFixture("upload", {
    loadUploadHistory: async () => entries,
    updateUploadHistoryTitle: async (url, title) => {
      saved = { url, title };
      return entries.map((e) => (e.url === url ? { ...e, title } : e));
    },
  });
  f.render();
  await f.flush();
  f.action(entries[0]).onEditTitle();
  f.input("アップロード履歴のタイトル").props.onChangeText("夏の思い出");
  f.button("保存").props.onPress();
  await f.flush();
  assert.deepEqual(saved, { url: entries[0].url, title: "夏の思い出" });
  f.input(labels("upload").search).props.onChangeText("夏 思い出");
  assert.deepEqual(
    f.list().data.map((e) => e.id),
    ["0"],
  );
  f.action(f.list().data[0]).onView();
  const viewer = f.find((n) => n.type === "MediaViewerModal").props;
  assert.equal(viewer.mediaItems[viewer.initialIndex].url, entries[0].url);
  assert.equal(viewer.mediaItems[viewer.initialIndex].displayName, "夏の思い出");
});
