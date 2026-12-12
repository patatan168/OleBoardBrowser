/** 実画面のイベントから保存を呼び、失敗と閉じ直しの結果反映を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { historyModalFixture } from "../../../scripts/helpers/historyModalFixture.mjs";

const a = {
  id: "a",
  url: "https://example.invalid/a.png",
  title: "A",
  body: "body",
  mediaKind: "image",
  serviceId: "test",
  retentionUnknown: true,
};
const b = { ...a, id: "b", url: "https://example.invalid/b.png", title: "B" };

test("投稿から開いたメモ帳の通常タップは本文だけを渡して一覧を閉じる", async () => {
  const entry = { ...a, body: "本文\n二行目", threadTitle: "保存元のスレッド" };
  const inserted = [];
  const copied = [];
  const f = historyModalFixture("memo", { loadResponseMemos: async () => [entry] }, {}, {}, async (value) => {
    copied.push(value);
    return true;
  });
  f.props.onSelectBody = (body) => inserted.push(body);
  f.render();
  await f.flush();
  const row = f.list().renderItem({ item: entry, index: 0 });
  row.props.children[0].props.onPress();
  assert.deepEqual(inserted, [entry.body]);
  assert.deepEqual(copied, []);
  assert.equal(f.props.visible, false);
});

for (const kind of ["upload", "memo"]) {
  test(`${kind}: タイトル保存失敗時の入力保持と再試行を実画面で確認`, async () => {
    let fail = true;
    const storage =
      kind === "upload"
        ? {
            loadUploadHistory: async () => [a, b],
            updateUploadHistoryTitle: async () => {
              if (fail) throw Error("write");
              return [{ ...a, title: "edited" }, b];
            },
          }
        : {
            loadResponseMemos: async () => [a, b],
            updateResponseMemo: async () => {
              if (fail) throw Error("write");
              return [{ ...a, title: "edited" }, b];
            },
          };
    const f = historyModalFixture(kind, storage);
    f.render();
    await f.flush();
    const action = f.action(a);
    if (kind === "upload") action.onEditTitle();
    else action.onEdit();
    const label = kind === "upload" ? "アップロード履歴のタイトル" : "メモの検索用タイトル";
    f.input(label).props.onChangeText("edited");
    f.button("保存").props.onPress();
    await f.flush();
    assert.equal(f.input(label).props.value, "edited");
    fail = false;
    f.button("保存").props.onPress();
    await f.flush();
    assert.equal(f.list().data[0].title, "edited");
  });
  test(`${kind}: 削除失敗は一覧を維持し、再試行成功では対象だけ除去`, async () => {
    let fail = true;
    const remove = async () => {
      if (fail) throw Error("delete");
      return [b];
    };
    const storage =
      kind === "upload"
        ? { loadUploadHistory: async () => [a, b], removeUploadHistoryEntries: remove }
        : { loadResponseMemos: async () => [a, b], removeResponseMemos: remove };
    const f = historyModalFixture(kind, storage);
    f.render();
    await f.flush();
    const removeTarget = () => {
      f.action(a).onDelete();
      if (kind === "upload") f.button("削除").props.onPress();
      else
        f.alerts
          .at(-1)[2]
          .find((x) => x.text === "削除")
          .onPress();
    };
    removeTarget();
    await f.flush();
    assert.equal(f.list().data.length, 2);
    fail = false;
    removeTarget();
    await f.flush();
    assert.equal(f.list().data.length, 1);
    assert.equal(f.list().data[0].title, "B");
  });
}
test("保存済みメモの本文を編集し、キャンセルと再試行を実画面で確認", async () => {
  let calls = 0;
  const f = historyModalFixture("memo", {
    loadResponseMemos: async () => [a, b],
    updateResponseMemo: async (id, body, title) => {
      assert.equal(id, a.id);
      assert.equal(body, "修正した本文\n2行目");
      assert.equal(title, a.title);
      if (++calls === 1) throw Error("write");
      return [{ ...a, body, title }, b];
    },
  });
  f.render();
  await f.flush();
  const bodyInput = () => f.input("メモの本文").props;
  f.action(a).onEdit();
  assert.equal(bodyInput().value, a.body);
  assert.equal(f.input("メモの検索用タイトル").props.value, a.title);
  bodyInput().onChangeText("   ");
  assert.equal(f.button("保存").props.disabled, true);
  f.button("キャンセル").props.onPress();
  assert.equal(f.list().data[0].body, a.body);
  f.action(a).onEdit();
  assert.equal(bodyInput().value, a.body);
  bodyInput().onChangeText("修正した本文\n2行目");
  f.button("保存").props.onPress();
  await f.flush();
  assert.equal(bodyInput().value, "修正した本文\n2行目");
  assert.equal(f.list().data[0].body, a.body);
  f.button("保存").props.onPress();
  await f.flush();
  assert.equal(f.list().data[0].body, "修正した本文\n2行目");
  assert.equal(calls, 2);
});
for (const next of [a, b]) {
  test(`メモのコピーが遅れて完了しても開き直した操作メニューを閉じない (${next.id})`, async () => {
    let finishCopy;
    const copy = () => new Promise((resolve) => (finishCopy = resolve));
    const f = historyModalFixture("memo", { loadResponseMemos: async () => [a, b] }, {}, {}, copy);
    f.render();
    await f.flush();
    const first = f.action(a);
    first.onCopyWithMetadata();
    first.onClose();
    f.render();
    f.action(next);
    finishCopy(true);
    await f.flush();
    assert.equal(f.find((node) => node.type === "ResponseMemoActionMenu").props.entry?.id, next.id);
  });
}

test("メモのクリップボード書き込みが成立しなければエラーを表示し、同じメニューから再試行できる", async () => {
  let success = false;
  const f = historyModalFixture("memo", { loadResponseMemos: async () => [a] }, {}, {}, async () => success);
  f.render();
  await f.flush();
  const menu = () => f.find((node) => node.type === "ResponseMemoActionMenu").props;
  f.action(a).onCopyWithMetadata();
  await f.flush();
  assert.equal(menu().entry?.id, a.id);
  assert.equal(menu().copyError, "メモをコピーできませんでした");
  success = true;
  menu().onCopyWithMetadata();
  await f.flush();
  assert.equal(menu().entry, null);
  assert.equal(menu().copyError, undefined);
  assert.equal(f.find((node) => node.type === "TransientErrorBadge").props.tone, "neutral");
});

test("アップロード履歴のURLがクリップボードに入らなければ成功を通知しない", async () => {
  const copied = [];
  const f = historyModalFixture("upload", { loadUploadHistory: async () => [a] }, {}, {}, async (text) => {
    copied.push(text);
    return false;
  });
  f.render();
  await f.flush();
  f.action(a).onUseUrl();
  await f.flush();
  assert.deepEqual(copied, [a.url]);
  assert.equal(f.find((node) => node.type === "TransientErrorBadge").props.tone, "error");
});

test("メモ追加失敗は入力を保持し、閉じて再表示した後の古い成功を反映しない", async () => {
  let reject, resolve;
  const f = historyModalFixture("memo", {
    loadResponseMemos: async () => [b],
    saveManualResponseMemo: () =>
      new Promise((a, b) => {
        resolve = a;
        reject = b;
      }),
  });
  f.render();
  await f.flush();
  f.input("任意のメモを追加").props.onPress();
  f.input("追加するメモの本文").props.onChangeText("body");
  f.button("追加").props.onPress();
  reject(Error("save"));
  await f.flush();
  assert.equal(f.input("追加するメモの本文").props.value, "body");
  f.button("追加").props.onPress();
  f.props.visible = false;
  f.render();
  f.props.visible = true;
  f.render();
  await f.flush();
  resolve([a, b]);
  await f.flush();
  assert.equal(f.list().data.length, 1);
});
test("一部のリモート削除失敗では失敗した履歴を残す", async () => {
  let removed;
  const f = historyModalFixture(
    "upload",
    {
      loadUploadHistory: async () => [a, b],
      removeUploadHistoryEntries: async (urls) => {
        removed = urls;
        return [a];
      },
    },
    {
      canDeleteUploadedImage: () => true,
      deleteUploadedImage: async (entry) => {
        if (entry.url === a.url) throw Error("remote");
      },
    },
  );
  f.render();
  await f.flush();
  f.input("削除する履歴を選択").props.onPress();
  f.button("全選択").props.onPress();
  f.input("選択したアップロード履歴2件を削除").props.onPress();
  f.button("削除").props.onPress();
  await f.flush();
  assert.deepEqual([...removed], [b.url]);
  assert.equal(f.list().data[0].url, a.url);
});
for (const kind of ["upload", "memo"]) {
  test(`${kind}: 初回読み込みが追加後の一覧を上書きしない`, async () => {
    let loaded;
    const load = () =>
      new Promise((resolve) => {
        loaded = resolve;
      });
    const f = historyModalFixture(
      kind,
      kind === "upload"
        ? { loadUploadHistory: load }
        : { loadResponseMemos: load, saveManualResponseMemo: async () => [b] },
    );
    f.render();
    if (kind === "upload") {
      f.input("画像URLをアップロード履歴へ追加").props.onPress();
      f.find((n) => n.type === "UploadHistoryImportDialog").props.onImported([b]);
    } else {
      f.input("任意のメモを追加").props.onPress();
      f.input("追加するメモの本文").props.onChangeText("new");
      f.button("追加").props.onPress();
      await f.flush();
    }
    loaded([]);
    await f.flush();
    assert.equal(f.list().data[0].title, "B");
  });
}
test("メモの古い削除確認は閉じ直した後に保存APIを呼ばない", async () => {
  let calls = 0;
  const f = historyModalFixture("memo", {
    loadResponseMemos: async () => [a],
    removeResponseMemos: async () => {
      calls++;
      return [];
    },
  });
  f.render();
  await f.flush();
  f.action(a).onDelete();
  const confirmation = f.alerts.at(-1);
  f.props.visible = false;
  f.render();
  f.props.visible = true;
  f.render();
  await f.flush();
  confirmation[2].find((x) => x.text === "削除").onPress();
  await f.flush();
  assert.equal(calls, 0);
  assert.equal(f.list().data.length, 1);
});
test("メモの削除確認をAndroidの戻る操作で閉じても次の削除を受け付ける", async () => {
  const f = historyModalFixture("memo", { loadResponseMemos: async () => [a] });
  f.render();
  await f.flush();
  f.action(a).onDelete();
  f.alerts.at(-1)[3].onDismiss();
  await f.flush();
  f.action(a).onDelete();
  assert.equal(f.alerts.length, 2);
});

test("アップロード履歴は削除確認を開いた対象だけリモート削除の可否を調べる", async () => {
  const checked = [];
  const f = historyModalFixture(
    "upload",
    { loadUploadHistory: async () => [a, b] },
    {
      canDeleteUploadedImage: (entry) => {
        checked.push(entry.url);
        return false;
      },
    },
  );
  f.render();
  await f.flush();
  const action = f.action(b);
  assert.deepEqual(checked, []);
  action.onDelete();
  f.button("削除");
  assert.deepEqual(checked, [b.url]);
});
