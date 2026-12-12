/** Androidの動画プレビューで、保存済みJPEGと新規生成の開始順を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const coldUrl = "https://example.test/cold.mp4";
const savedUrl = "https://example.test/saved.mp4";

/** OSとタイマーを置き換え、実際の表示コンポーネントと共有キャッシュを呼び出す。 */
function createFixture(readSavedImage) {
  const effects = [];
  const timers = [];
  const decoderStarts = [];
  const diskReads = [];
  const decode = Promise.withResolvers();
  const jsx = (type, props) => ({ type, props });
  let currentStates;
  const disk = {
    async readVideoThumbnailDiskCache(key) {
      diskReads.push(key);
      return key === savedUrl ? readSavedImage() : null;
    },
    invalidateVideoThumbnailDiskCache() {},
    writeVideoThumbnailDiskCache: async () => {},
  };
  const memory = loadProjectModule(new URL("../../functions/media/videoThumbnailMemory.ts", import.meta.url), {
    "@/functions/media/videoThumbnailDiskCache": disk,
  });
  const { VideoThumbnailPreview } = loadProjectModule(
    new URL("./VideoThumbnailPreview.tsx", import.meta.url),
    {
      "expo-image": { Image: "Image" },
      "expo-video": {
        createVideoPlayer(source) {
          decoderStarts.push(source);
          return { generateThumbnailsAsync: () => decode.promise, release() {} };
        },
      },
      react: {
        useEffect: (fn) => effects.push(fn),
        useMemo: (fn) => fn(),
        useState(initial) {
          const states = currentStates;
          return [initial, (value) => states.push(value)];
        },
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-native": { Platform: { OS: "android" }, StyleSheet: { create: (styles) => styles }, View: "View" },
      "@/functions/media/mediaPreviewCache": { configureMediaPreviewCache: async () => {} },
      "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url },
      "@/functions/media/videoSource": { createVideoThumbnailSource: (url) => url },
      "@/functions/media/videoThumbnailDiskCache": disk,
      "@/functions/media/videoThumbnailMemory": memory,
    },
    {
      performance: { now: () => 0 },
      setTimeout: (run, delay) => timers.push({ run, delay }),
    },
  );

  /** 表示入口をマウントし、コンポーネントが取得した画像参照と解除処理を返す。 */
  function mount(url) {
    const states = [];
    currentStates = states;
    const { type, props } = VideoThumbnailPreview({ url, width: 200, height: 130 }).props.children;
    type(props);
    const cleanup = effects
      .splice(0)
      .map((effect) => effect())
      .filter(Boolean);
    return {
      states,
      unmount() {
        for (const dispose of cleanup) dispose();
      },
    };
  }

  return { mount, timers, decoderStarts, diskReads, decode, invalidate: memory.invalidateVideoThumbnail };
}

test("生成中の動画があっても保存済みJPEGを待機なしで表示へ渡し、重複する読み込みを共有する", async () => {
  const saved = { release() {} };
  const fixture = createFixture(() => saved);
  fixture.mount(coldUrl);
  await setImmediate();
  assert.deepEqual(
    fixture.timers.map(({ delay }) => delay),
    [120],
  );
  fixture.timers.shift().run();
  await setImmediate();
  assert.deepEqual(fixture.decoderStarts, [coldUrl]);

  const first = fixture.mount(savedUrl);
  const second = fixture.mount(savedUrl);
  await setImmediate();
  assert.deepEqual(fixture.diskReads, [coldUrl, savedUrl]);
  assert.equal(fixture.timers.length, 0);
  assert.equal(first.states.at(-1).thumbnail, saved);
  assert.equal(second.states.at(-1).thumbnail, saved);
  assert.deepEqual(fixture.decoderStarts, [coldUrl]);
  fixture.decode.resolve([{ release() {} }]);
  await setImmediate();
});

test("保存済みJPEGが読めなければ、新規生成の猶予中に通過したセルを破棄できる", async () => {
  const fixture = createFixture(() => {
    throw new Error("JPEGを読み込めません");
  });
  const preview = fixture.mount(savedUrl);
  await setImmediate();
  assert.deepEqual(fixture.diskReads, [savedUrl]);
  assert.deepEqual(
    fixture.timers.map(({ delay }) => delay),
    [120],
  );
  preview.unmount();
  fixture.timers.shift().run();
  await setImmediate();
  assert.deepEqual(fixture.decoderStarts, []);
});

test("無効化後のプレビューが、まだ使用中の旧ジョブを再利用しない", async () => {
  const oldDecode = Promise.withResolvers();
  const fresh = { release() {} };
  let reads = 0;
  let releases = 0;
  const fixture = createFixture(() => (++reads === 1 ? oldDecode.promise : fresh));
  const old = fixture.mount(savedUrl);
  fixture.invalidate(savedUrl);
  const next = fixture.mount(`${savedUrl}?ole_preview_reload=1`);
  await setImmediate();
  assert.equal(next.states.at(-1).thumbnail, fresh);
  oldDecode.resolve({
    release: () => {
      releases += 1;
    },
  });
  await setImmediate();
  assert.equal(releases, 1);
  old.unmount();
  next.unmount();
});
