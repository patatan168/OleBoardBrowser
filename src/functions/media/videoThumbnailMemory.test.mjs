/** 動画サムネイルの参照寿命を実装モジュールで検証し、ネイティブ画像の二重解放と保持漏れを防ぐ。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** ネイティブ画像とディスク境界だけを置換し、各参照のrelease回数を観測する。 */
function fixture(disk = {}) {
  const memory = loadTypeScriptModule(
    new URL("./videoThumbnailMemory.ts", import.meta.url),
    {
      "@/functions/media/videoThumbnailDiskCache": {
        hasVideoThumbnailDiskCache: () => false,
        invalidateVideoThumbnailDiskCache: () => {},
        writeVideoThumbnailDiskCache: async () => {},
        ...disk,
      },
    },
    { URL },
  );
  const images = [];
  const remember = (key) => {
    const image = {
      releases: 0,
      release() {
        this.releases += 1;
      },
    };
    images.push(image);
    const generation = memory.beginVideoThumbnailGeneration(key);
    assert.equal(memory.rememberVideoThumbnail(key, image, generation), true);
    memory.finishVideoThumbnailGeneration(key, generation);
    return image;
  };
  return { memory, images, remember };
}
test("1000枚を順次生成しても未使用の画像は直近24枚だけ保持する", () => {
  const { memory, images, remember } = fixture();
  for (let i = 0; i < 1000; i++) remember(`video-${i}`);
  assert.equal(images.filter((image) => image.releases === 0).length, 24);
  assert.equal(images.filter((image) => image.releases === 1).length, 976);
  memory.releaseVideoThumbnailRuntimeMemory();
  assert.ok(images.every((image) => image.releases === 1));
});
test("使用中の画像は上限超過でも保持し、最後の利用者が離れると上限へ戻る", () => {
  const { memory, images, remember } = fixture();
  const handles = [];
  for (let i = 0; i < 30; i++) {
    remember(`video-${i}`);
    handles.push(memory.acquireVideoThumbnail(`video-${i}`));
  }
  assert.ok(images.every((image) => image.releases === 0));
  for (const handle of handles) {
    handle.release();
    handle.release();
  }
  assert.equal(images.filter((image) => image.releases === 0).length, 24);
  memory.clearVideoThumbnailMemoryCache();
  assert.ok(images.every((image) => image.releases === 1));
});
test("バックグラウンド解放後も表示中の2参照は最後まで有効で二重解放しない", () => {
  const { memory, remember } = fixture();
  const image = remember("video");
  const a = memory.acquireVideoThumbnail("video"),
    b = memory.acquireVideoThumbnail("video");
  memory.releaseVideoThumbnailRuntimeMemory();
  assert.equal(memory.acquireVideoThumbnail("video"), null);
  assert.equal(image.releases, 0);
  a.release();
  assert.equal(image.releases, 0);
  b.release();
  b.release();
  assert.equal(image.releases, 1);
});
test("同じURLの置換は使用中の旧画像を利用終了まで残し、新画像を解放しない", () => {
  const { memory, remember } = fixture();
  const old = remember("video");
  const handle = memory.acquireVideoThumbnail("video");
  const current = remember("video");
  assert.equal(old.releases, 0);
  handle.release();
  assert.equal(old.releases, 1);
  assert.equal(current.releases, 0);
  memory.clearVideoThumbnailMemoryCache();
  assert.equal(current.releases, 1);
});
test("明示削除前の生成結果を再登録せず、URLごとの無効化は別動画へ波及しない", () => {
  const { memory } = fixture();
  const a = memory.beginVideoThumbnailGeneration("https://example.invalid/a.mp4");
  const b = memory.beginVideoThumbnailGeneration("https://example.invalid/b.mp4");
  memory.invalidateVideoThumbnail("https://example.invalid/a.mp4?ole_preview_reload=1");
  const image = { release() {} };
  assert.equal(memory.rememberVideoThumbnail("https://example.invalid/a.mp4", image, a), false);
  assert.equal(memory.rememberVideoThumbnail("https://example.invalid/b.mp4", image, b), true);
  memory.clearVideoThumbnailMemoryCache();
  assert.equal(memory.rememberVideoThumbnail("https://example.invalid/b.mp4", image, b), false);
});
for (const fail of [false, true]) {
  test(`ディスク保存${fail ? "失敗" : "完了"}後に保存中の画像参照を解放する`, async () => {
    let finish;
    const { memory, remember } = fixture({
      writeVideoThumbnailDiskCache: () =>
        new Promise((resolve, reject) => {
          finish = () => (fail ? reject(Error("disk")) : resolve());
        }),
    });
    const image = remember("video");
    memory.persistVideoThumbnail("video");
    memory.releaseVideoThumbnailRuntimeMemory();
    assert.equal(image.releases, 0);
    finish();
    await memory.waitForVideoThumbnailDiskWrites();
    assert.equal(image.releases, 1);
    await memory.waitForVideoThumbnailDiskWrites();
    assert.equal(image.releases, 1);
  });
}

test("無効化前の生成が遅れて終了しても次の生成を失効させず、終了後は再利用しない", () => {
  const { memory } = fixture();
  const key = "https://example.invalid/video.mp4";
  const old = memory.beginVideoThumbnailGeneration(key);
  memory.invalidateVideoThumbnail(key);
  assert.equal(memory.isVideoThumbnailMemoryGenerationCurrent(key, old), false);
  const next = memory.beginVideoThumbnailGeneration(key);
  memory.finishVideoThumbnailGeneration(key, old);
  assert.equal(memory.isVideoThumbnailMemoryGenerationCurrent(key, next), true);
  memory.finishVideoThumbnailGeneration(key, next);
  assert.equal(memory.isVideoThumbnailMemoryGenerationCurrent(key, next), false);
});
