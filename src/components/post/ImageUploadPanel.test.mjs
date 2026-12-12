/** 画面の選択・貼付イベントからアップロードし、部分成功と後始末を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture({ count = 3, failAt = -1, failHistory = false, beforeUpload = async () => {} } = {}) {
  const f = componentFixture();
  const calls = [],
    inserted = [],
    saved = [],
    deleted = [],
    changes = [];
  let actions,
    pickerCalls = 0,
    finish,
    pickerOptions;
  let picker = async () => ({
    canceled: false,
    assets: Array.from({ length: count }, (_, i) => ({ uri: `file:///synthetic-${i}.png`, fileName: `${i}.png` })),
  });
  let completed = new Promise((resolve) => {
    finish = resolve;
  });
  const react = {
    ...f.react,
    useLayoutEffect: f.react.useEffect,
    forwardRef: (component) => (props) => component(props, {}),
    useImperativeHandle: (_ref, create) => {
      actions = create();
    },
  };
  const upload = async (input) => {
    calls.push(input);
    if (calls.length - 1 === failAt) throw Error("synthetic upload failure");
    await beforeUpload(input);
    return { url: `https://example.test/${input.fileName}`, serviceId: "catbox", failedServices: [] };
  };
  const { ImageUploadPanel } = loadProjectModule(
    new URL("./ImageUploadPanel.tsx", import.meta.url),
    {
      react,
      "react/jsx-runtime": f.jsx,
      "react-native": {
        View: "View",
        Text: "Text",
        Pressable: "Pressable",
        StyleSheet: { create: (s) => s },
        Keyboard: { dismiss() {} },
      },
      "expo-file-system/legacy": {
        deleteAsync: async (uri) => {
          deleted.push(uri);
        },
      },
      "expo-image-picker": {
        VideoExportPreset: { Passthrough: "passthrough" },
        launchImageLibraryAsync: async (options) => {
          pickerCalls++;
          pickerOptions = options;
          return picker();
        },
      },
      "@/components/post/UploadHistoryModal": { UploadHistoryModal: "UploadHistoryModal" },
      "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
      "@/functions/upload/uploadHistory": {
        recordUploads: async (entries) => {
          if (failHistory) throw Error("history failure");
          saved.push(entries);
        },
      },
      "@/functions/upload/uploadImage": { uploadImage: upload, uploadVideo: upload },
      "@react-native-async-storage/async-storage": {},
      "@/functions/upload/uploadCredentialStorage": {},
    },
    { Error },
  );
  const props = {
    visible: true,
    formKey: {},
    settings: { service: "auto" },
    mediaSettings: {},
    onInsertUrls: (urls) => inserted.push(Array.from(urls)),
    onUploadingChange: (active, kind) => {
      changes.push([active, kind]);
      if (!active) finish();
    },
  };
  return {
    props,
    calls,
    inserted,
    saved,
    deleted,
    changes,
    render: () => f.nodes(f.render(ImageUploadPanel, props)),
    get actions() {
      return actions;
    },
    get pickerCalls() {
      return pickerCalls;
    },
    get pickerOptions() {
      return pickerOptions;
    },
    get completed() {
      return completed;
    },
    next() {
      completed = new Promise((resolve) => {
        finish = resolve;
      });
    },
    setPicker(run) {
      picker = run;
    },
  };
}
test("複数画像の途中失敗後も選択順に続け、成功分だけを本文と履歴へ渡す", async () => {
  const f = fixture({ failAt: 1 });
  f.render();
  f.actions.selectAndUpload();
  await f.completed;
  assert.deepEqual(
    f.calls.map((input) => input.fileName),
    ["0.png", "1.png", "2.png"],
  );
  assert.deepEqual(f.inserted, [["https://example.test/0.png", "https://example.test/2.png"]]);
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].length, 2);
  assert.equal(f.pickerOptions.allowsMultipleSelection, true);
  assert.equal(f.pickerOptions.orderedSelection, true);
  assert.equal(f.pickerOptions.selectionLimit, 20);
  assert.ok(
    f
      .render()
      .some((node) => node.type === "Text" && node.props.children === "2/3件をアップロードしました。1件は失敗しました"),
  );
});

test("投稿先が変わった後に旧ファイル選択を完了しても外部送信しない", async () => {
  const f = fixture();
  let finishPicker;
  f.setPicker(
    () =>
      new Promise((resolve) => {
        finishPicker = resolve;
      }),
  );
  f.render();
  f.actions.selectAndUpload();
  f.props.formKey = {};
  f.render();
  finishPicker({ canceled: false, assets: [{ uri: "file:///old.png", fileName: "old.png" }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.inserted, []);
});

test("旧画面の送信済み画像は履歴に残し、後続の送信・本文挿入・進捗反映を止める", async () => {
  let finishFirst;
  const f = fixture({
    beforeUpload: (input) =>
      input.fileName === "0.png"
        ? new Promise((resolve) => {
            finishFirst = resolve;
          })
        : Promise.resolve(),
  });
  f.render();
  f.actions.selectAndUpload();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.length, 1);
  f.props.formKey = {};
  f.render();
  let finishNext;
  f.setPicker(
    () =>
      new Promise((resolve) => {
        finishNext = resolve;
      }),
  );
  f.actions.selectAndUploadVideo();
  assert.equal(f.pickerCalls, 2);
  finishFirst();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.length, 1);
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0][0].url, "https://example.test/0.png");
  assert.deepEqual(f.inserted, []);
  assert.deepEqual(f.changes, [
    [true, "image"],
    [true, "video"],
  ]);
  finishNext({ canceled: true });
  await f.completed;
});
test("21枚の選択を外部へ送信せず拒否し、再操作できる状態へ戻す", async () => {
  const f = fixture({ count: 21 });
  f.render();
  f.actions.selectAndUpload();
  await f.completed;
  assert.equal(f.calls.length, 0);
  assert.equal(f.inserted.length, 0);
  assert.deepEqual(f.changes, [
    [true, "image"],
    [false, "image"],
  ]);
});
test("選択中の画像・動画の連打は選択画面とアップロードを重複起動しない", async () => {
  const f = fixture();
  let release;
  f.setPicker(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  f.render();
  f.actions.selectAndUpload();
  f.actions.selectAndUpload();
  f.actions.selectAndUploadVideo();
  assert.equal(f.pickerCalls, 1);
  release({ canceled: true });
  await f.completed;
  assert.equal(f.calls.length, 0);
  f.next();
  f.setPicker(async () => ({ canceled: false, assets: [{ uri: "file:///video.mp4", fileName: "video.mp4" }] }));
  f.actions.selectAndUploadVideo();
  await f.completed;
  assert.equal(f.pickerCalls, 2);
  assert.equal(f.pickerOptions.allowsMultipleSelection, false);
  assert.deepEqual(Array.from(f.pickerOptions.mediaTypes), ["videos"]);
  assert.equal(f.calls.length, 1);
});
test("履歴保存が失敗しても送信済みURLを失わず、別の失敗として表示する", async () => {
  const f = fixture({ count: 1, failHistory: true });
  f.render();
  f.actions.selectAndUpload();
  await f.completed;
  assert.equal(f.inserted[0][0], "https://example.test/0.png");
  assert.ok(f.render().some((node) => node.props.children === "アップロードしましたが、履歴を保存できませんでした"));
});
for (const failAt of [-1, 0]) {
  test(`貼付画像は送信${failAt < 0 ? "成功" : "失敗"}後に一時ファイルを削除する`, async () => {
    const f = fixture({ failAt });
    f.render();
    f.actions.uploadPastedImage({ uri: "file:///pasted.png", fileName: "pasted.png" });
    await f.completed;
    assert.deepEqual(f.deleted, ["file:///pasted.png"]);
    assert.equal(f.inserted.length, failAt < 0 ? 1 : 0);
  });
}
