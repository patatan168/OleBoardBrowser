/** Androidの動画プレビューで、保存済みJPEGと新規生成の開始順を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const coldUrl = "https://example.test/cold.mp4";
const savedUrl = "https://example.test/saved.mp4";

/** OSとタイマーを置き換え、実際の表示コンポーネントと共有キャッシュを呼び出す。 */
function createFixture(readSavedImage, nextDecode, status = "readyToPlay") {
  const effects = [];
  const timers = [];
  const decoderStarts = [];
  const diskReads = [];
  const listeners = new Set();
  const sources = new Set();
  const frames = [];
  const times = [];
  const writes = new Map();
  const releasedPlayers = [];
  const decode = Promise.withResolvers();
  const jsx = (type, props) => ({ type, props });
  let currentStates;
  const disk = {
    async readVideoThumbnailDiskCache(key) {
      diskReads.push(key);
      return key === savedUrl ? readSavedImage() : null;
    },
    invalidateVideoThumbnailDiskCache() {},
    writeVideoThumbnailDiskCache: async (key, frame) => {
      writes.set(key, frame);
    },
    hasVideoThumbnailDiskCache: (key) => writes.has(key),
  };
  const memory = loadProjectModule(new URL("../../functions/media/videoThumbnailMemory.ts", import.meta.url), {
    "@/functions/media/videoThumbnailDiskCache": disk,
  });
  const { VideoThumbnailPreview } = loadProjectModule(
    new URL("./VideoThumbnailPreview.tsx", import.meta.url),
    {
      expo: {},
      "expo-image": { Image: "Image" },
      "expo-video": {
        createVideoPlayer(source) {
          const result = decoderStarts.length === 0 ? decode : (nextDecode ?? decode);
          decoderStarts.push(source);
          return {
            status,
            addListener(event, handle) {
              const handlers = event === "sourceLoad" ? sources : listeners;
              handlers.add(handle);
              return { remove: () => handlers.delete(handle) };
            },
            duration: 10,
            generateThumbnailsAsync(request) {
              times.push(request);
              frames.push(source);
              return result.promise;
            },
            release() {
              releasedPlayers.push(source);
            },
          };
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
      "react-native": {
        Text: "Text",
        Platform: { OS: "android" },
        StyleSheet: { create: (styles) => styles },
        View: "View",
      },
      "@/functions/media/mediaPreviewCache": { configureMediaPreviewCache: async () => {} },
      "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url },
      "@/functions/media/videoSource": { createVideoThumbnailSource: (url) => url },
      "@/functions/media/videoThumbnailDiskCache": disk,
      "@/functions/media/videoThumbnailMemory": memory,
    },
    {
      performance: { now: () => 0 },
      setTimeout(run, delay) {
        const timer = { run, delay };
        timers.push(timer);
        return timer;
      },
      clearTimeout(timer) {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      },
    },
  );

  /** 表示入口をマウントし、コンポーネントが取得した画像参照と解除処理を返す。 */
  function mount(url, sampleVideo = false) {
    const states = [];
    currentStates = states;
    const { type, props } = VideoThumbnailPreview({ url, sampleVideo, width: 200, height: 130 }).props.children;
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

  return {
    frames,
    times,
    writes,
    releasedPlayers,
    sources,
    listeners,
    mount,
    timers,
    decoderStarts,
    diskReads,
    decode,
    invalidate: memory.invalidateVideoThumbnail,
  };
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

test("動画が410を返したら一覧の再表示でデコーダーを起動しない", async () => {
  const fixture = createFixture();
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  fixture.decode.reject(new Error("Response code: 410"));
  await setImmediate();
  first.unmount();
  fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift()?.run();
  await setImmediate();
  assert.deepEqual(fixture.decoderStarts, [coldUrl]);
});

test("動画再生側の503で生成待ちを終了し、遅れて届いた画像を解放する", async () => {
  const fixture = createFixture();
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  assert.equal(fixture.listeners.size, 1);
  for (const listener of fixture.listeners) listener({ error: { message: "Source error Response code: 503" } });
  await setImmediate();
  assert.equal(first.states.at(-1), true);
  assert.equal(fixture.listeners.size, 0);
  let released = 0;
  fixture.decode.resolve([
    {
      release() {
        released++;
      },
    },
  ]);
  await setImmediate();
  assert.equal(released, 1);
});

test("再表示後に旧プレイヤーから届いた503で新しい取得を止めない", async () => {
  const next = Promise.withResolvers();
  const fixture = createFixture(undefined, next);
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  first.unmount();
  const current = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  for (const listener of fixture.listeners) listener({ error: { message: "Response code: 503" } });
  await setImmediate();
  assert.deepEqual(fixture.decoderStarts, [coldUrl, coldUrl]);
  const thumbnail = { release() {} };
  next.resolve([thumbnail]);
  let released = 0;
  fixture.decode.resolve([
    {
      release() {
        released++;
      },
    },
  ]);
  await setImmediate();
  assert.equal(current.states.at(-1).thumbnail, thumbnail);
  assert.equal(released, 1);
  current.unmount();
});

test("403の通知でフレーム生成を開始せず失敗し、再表示しても自動再取得しない", async () => {
  const fixture = createFixture(undefined, undefined, "loading");
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  for (const listener of fixture.listeners)
    listener({
      status: "error",
      error: { message: "A playback exception has occurred: Source error Response code: 403" },
    });
  await setImmediate();
  assert.deepEqual(fixture.frames, []);
  assert.equal(fixture.sources.size, 0);
  assert.equal(first.states.at(-1), true);
  assert.equal(fixture.listeners.size, 0);
  first.unmount();
  const again = fixture.mount(coldUrl);
  await setImmediate();
  assert.equal(again.states.at(-1), true);
  assert.equal(fixture.timers.length, 0);
  assert.deepEqual(fixture.decoderStarts, [coldUrl]);
  fixture.decode.resolve([]);
  again.unmount();
});

test("HTTP番号が通知されない再生エラーでも待機を打ち切る", async () => {
  const fixture = createFixture();
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  for (const listener of fixture.listeners) listener({ status: "error", error: { message: "Source error" } });
  await setImmediate();
  assert.equal(first.states.at(-1), true);
  assert.equal(fixture.listeners.size, 0);
  fixture.decode.resolve([]);
  first.unmount();
});

test("Androidは動画トラックの取得後に一度だけフレームを抽出する", async () => {
  const fixture = createFixture(undefined, undefined, "loading");
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  assert.deepEqual(fixture.frames, []);
  for (const listener of fixture.sources) listener({ availableVideoTracks: [{}] });
  await setImmediate();
  assert.equal(fixture.timers.length, 0);
  assert.deepEqual(fixture.frames, [coldUrl]);
  const thumbnail = { release() {} };
  fixture.decode.resolve([thumbnail]);
  await setImmediate();
  assert.equal(first.states.at(-1).thumbnail, thumbnail);
  first.unmount();
});

test("Androidで無応答が5秒続いたらフレーム抽出を開始せず失敗する", async () => {
  const fixture = createFixture(undefined, undefined, "loading");
  const first = fixture.mount(coldUrl);
  await setImmediate();
  fixture.timers.shift().run();
  await setImmediate();
  const timeout = fixture.timers.shift();
  assert.equal(timeout.delay, 5000);
  timeout.run();
  await setImmediate();
  assert.deepEqual(fixture.frames, []);
  assert.equal(first.states.at(-1), true);
  assert.equal(fixture.sources.size, 0);
  assert.equal(fixture.listeners.size, 0);
  first.unmount();
});

test("共有動画の最後の表示を閉じたら5秒を待たず次の動画を開始する", async () => {
  const fixture = createFixture(undefined, undefined, "loading");
  const first = fixture.mount(coldUrl);
  const shared = fixture.mount(coldUrl);
  const nextUrl = "https://example.test/next.mp4";
  const next = fixture.mount(nextUrl);
  await setImmediate();
  fixture.timers.shift().run();
  fixture.timers.shift().run();
  await setImmediate();
  assert.deepEqual(fixture.decoderStarts, [coldUrl]);
  first.unmount();
  await setImmediate();
  assert.deepEqual(fixture.releasedPlayers, []);
  shared.unmount();
  await setImmediate();
  assert.deepEqual(fixture.releasedPlayers, [coldUrl]);
  assert.deepEqual(fixture.decoderStarts, [coldUrl, nextUrl]);
  assert.deepEqual(
    fixture.timers.map(({ delay }) => delay),
    [5000],
  );
  assert.equal(fixture.sources.size, 1);
  assert.equal(fixture.listeners.size, 1);
  next.unmount();
  await setImmediate();
  assert.deepEqual(fixture.releasedPlayers, [coldUrl, nextUrl]);
  assert.equal(fixture.sources.size, 0);
  assert.equal(fixture.listeners.size, 0);
  assert.deepEqual(fixture.timers, []);
  assert.deepEqual(fixture.frames, []);
});

test("フィルター有効時は同じプレイヤーで3場面を取得し、中盤・後半を保存後に解放する", async () => {
  const f = createFixture();
  const released = [];
  const images = [0, 1, 2].map((i) => ({ release: () => released.push(i) }));
  f.mount(coldUrl, true);
  await setImmediate();
  f.timers.shift().run();
  await setImmediate();
  assert.deepEqual(Array.from(f.times[0]), [0.25, 5, 8.5]);
  f.decode.resolve(images);
  await setImmediate();
  assert.deepEqual(released, [1, 2]);
  assert.equal(f.writes.size, 3);
  assert.equal(f.writes.get(coldUrl), images[0]);
  assert.equal(f.writes.get(`safety-v1:late:${coldUrl}`), images[2]);
  f.mount(coldUrl, true);
  await setImmediate();
  assert.deepEqual(f.decoderStarts, [coldUrl]);
});
