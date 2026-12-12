/** 保存処理を実行し、連打・部分失敗・取消・一覧切替時の状態を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** 一覧を受け取り、実際の一括保存Hookの状態を返す。 */
function Download({ useMediaBatchDownload, links, settings }) {
  return useMediaBatchDownload(links, settings);
}

/** 実際のHookに任意の保存処理をつなぎ、一覧を差し替えて進捗を確認する。 */
function fixture(saveMediaBatch, loadImgurAlbumPreviewUrl = async () => null) {
  const ui = componentFixture();
  const { useMediaBatchDownload } = loadTypeScriptModule(new URL("./useMediaBatchDownload.ts", import.meta.url), {
    react: { ...ui.react, useLayoutEffect: ui.react.useEffect },
    "@/functions/media/imgurAlbum": { loadImgurAlbumPreviewUrl },
    "@/functions/media/saveMedia": { saveMediaBatch },
  });
  const settings = { saveMediaImmediately: true, saveDirectoryUri: "directory" };
  const defaultLinks = [];
  const render = (links = defaultLinks) => ui.render(Download, { useMediaBatchDownload, links, settings });
  return { actions: render(), render };
}

const image = { url: "image", previewUrl: "image", type: "image" };

test("連打しても保存は1回だけ開始し、完了後に次の操作を許可する", async () => {
  let release;
  let count = 0;
  const f = fixture(async () => {
    count++;
    await new Promise((resolve) => {
      release = resolve;
    });
    return { saved: 1, failed: 0, opened: 0 };
  });
  const first = f.actions.downloadImages([image]);
  await f.actions.downloadImages([image]);
  assert.equal(count, 1);
  assert.equal(f.render().batchSaving, true);
  release();
  await first;
  assert.equal(f.render().batchSaving, false);
  assert.equal(f.render().batchCompletedCount, 1);
  assert.equal(f.render().batchMessage, "1件保存しました");
});

test("アルバムの解決失敗は他画像の保存を妨げず、失敗件数に含める", async () => {
  const f = fixture(async (items, options, progress) => {
    assert.equal(items.length, 1);
    assert.equal(options.directoryUri, "directory");
    progress(1);
    return { saved: 1, failed: 0, opened: 0 };
  });
  await f.actions.downloadImages([{ ...image, previewResolver: "imgurAlbum" }, image]);
  assert.equal(f.render().batchCompletedCount, 2);
  assert.equal(f.render().batchMessage, "1件保存しました。1件は保存できませんでした");
});

test("保存先選択を取り消すと成功表示を出さず、選択画面を保ったまま再操作できる", async () => {
  const f = fixture(async () => ({ cancelled: true }));
  f.actions.setBatchSelectionVisible(true);
  await f.actions.downloadImages([image]);
  assert.equal(f.render().batchSaving, false);
  assert.equal(f.render().batchMessage, null);
  assert.equal(f.render().batchSelectionVisible, true);
});

test("保存処理が失敗してもロックを解除し、次の保存を実行できる", async () => {
  let count = 0;
  const f = fixture(async () => {
    count++;
    if (count === 1) throw new Error("storage");
    return { saved: 1, failed: 0, opened: 0 };
  });
  await f.actions.downloadImages([image]);
  assert.equal(f.render().batchSaving, false);
  assert.equal(f.render().batchMessage, "画像を保存できませんでした");
  await f.actions.downloadImages([image]);
  assert.equal(count, 2);
  assert.equal(f.render().batchMessage, "1件保存しました");
});

test("旧一覧の保存が完了するまで同じ画像を二重保存せず、旧進捗を新しい一覧に表示しない", async () => {
  const requests = [];
  const { render } = fixture((_items, _settings, progress) => {
    const request = Promise.withResolvers();
    requests.push({ progress, ...request });
    return request.promise;
  });
  const first = [{ url: "first" }];
  const next = [...first, { url: "next" }];
  const saving = render(first).downloadImages(first);
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(render(first).batchSaving, true);
  assert.equal(render(next).batchSaving, false);

  requests[0].progress(1);
  assert.equal(render(next).batchCompletedCount, 0);
  assert.equal(render(next).batchBusy, true);
  await render(next).downloadImages(next);
  assert.equal(requests.length, 1);
  assert.equal(render(next).batchCompletedCount, 0);
  requests[0].resolve({ saved: 1, opened: 0, failed: 0 });
  await saving;
  assert.equal(render(next).batchMessage, null);
  assert.equal(render(next).batchBusy, false);

  const retry = render(next).downloadImages(next);
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  requests[1].resolve({ saved: 2, opened: 0, failed: 0 });
  await retry;
  assert.equal(render(next).batchCompletedCount, 2);
  assert.equal(render(next).batchMessage, "2件保存しました");
});
