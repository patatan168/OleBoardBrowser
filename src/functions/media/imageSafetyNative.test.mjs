import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as cache from "./imageCacheSource.ts";

/** ファイル取得とネイティブ推論を置き換え、渡したフレームを記録する。 */
function createInspector(run = () => "ok", prepare, release, inspectForDisplay) {
  const paths = [];
  const timers = new Map();
  const files = new Map([
    ["v", "file:///first.jpg"],
    ["mid", "file:///mid.jpg"],
    ["late", "file:///late.jpg"],
  ]);
  const api = loadTypeScriptModule(
    new URL("./imageSafetyNative.ts", import.meta.url),
    {
      expo: {
        requireOptionalNativeModule: () => ({
          prepare,
          release,
          inspectForDisplay,
          inspect: (items) => {
            paths.push(Array.from(items));
            return run();
          },
        }),
      },
      "expo-image": { Image: { getCachePathAsync: (key) => files.get(key) } },
      "./imageCacheSource": cache,
      "./mediaRequestUrl": { getMediaRequestUrl: (u) => u },
      "./videoThumbnailDiskCache": { videoFrameUri: (key) => files.get(key) },
      "./videoThumbnailMemory": {
        getVideoThumbnailCacheKey: (k) => k,
        videoSampleKeys: () => ["mid", "late"],
        waitForVideoThumbnailDiskWrites: async () => {},
      },
    },
    {
      setTimeout(fn, delay) {
        const id = Symbol();
        timers.set(id, { fn, delay });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    },
  );
  return {
    timers,
    paths,
    files,
    release: api.releaseImageSafety,
    prepare: api.prepareImageSafety,
    inspect: api.inspectThumbnail,
  };
}

test("表示用の優先順位を静止画と動画に渡し、旧版では全判定に戻す", async () => {
  const { signal } = new AbortController();
  const { inspect } = createInspector(undefined, undefined, undefined, (paths, gore) => [paths.length, gore]);
  assert.deepEqual(await inspect("v", "v", signal, false, true), [1, true]);
  assert.deepEqual(await inspect("v", "v", signal, true, false), [3, false]);
  assert.equal(await inspect("v", "v", signal), "ok");
  assert.equal(await createInspector().inspect("v", "v", signal, false, true), "ok");
});

test("動画の判定は3枚を時系列順に送り、一部がないときは安全扱いしない", async () => {
  const { paths, files, inspect } = createInspector();
  const controller = new AbortController();
  assert.equal(await inspect("v", "v", controller.signal, true), "ok");
  files.delete("mid");
  assert.equal(await inspect("v", "v", controller.signal, true), null);
  assert.deepEqual(paths, [["/first.jpg", "/mid.jpg", "/late.jpg"]]);
});

test("アニメの修復済み原本キーを保持し、静止画しかない場合や中止時は推論しない", async () => {
  const { paths, files, inspect } = createInspector();
  const controller = new AbortController();
  const original = "animation#repaired";
  const source = { cacheKey: cache.getAnimatedImageThumbnailCacheKey(original) };
  files.set(source.cacheKey, "/first.png");
  assert.equal(await inspect(source, "animation", controller.signal), null);
  files.set(original, "/full.gif");
  assert.equal(await inspect(source, "animation", controller.signal), "ok");
  controller.abort();
  assert.equal(await inspect(source, "animation", controller.signal), null);
  assert.deepEqual(paths, [["/full.gif"]]);
});

test("複数の画像が表示されてもモデル準備は一度だけ行い、失敗時は再試行する", async () => {
  let calls = 0;
  const { prepare } = createInspector(undefined, async () => {
    if (++calls === 1) throw new Error();
  });
  prepare();
  prepare();
  assert.equal(calls, 1);
  await Promise.resolve();
  prepare();
  await Promise.resolve();
  prepare();
  assert.equal(calls, 2);
});

test("先読みは次の1件までで、失敗後も中止分を飛ばし同じ画像を再判定する", async () => {
  const pending = [];
  const { paths, inspect } = createInspector(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  const { signal } = new AbortController();
  const canceled = new AbortController();
  const first = inspect("v", "v", signal);
  const second = inspect("mid", "mid", signal);
  const third = inspect("late", "late", canceled.signal);
  const fourth = inspect("v", "v", signal);
  await new Promise(setImmediate);
  assert.deepEqual(paths, [["/first.jpg"], ["/mid.jpg"]]);
  canceled.abort();
  pending[0].reject(new Error());
  assert.equal(await first, null);
  assert.equal(await third, null);
  await new Promise(setImmediate);
  assert.deepEqual(paths[2], ["/first.jpg"]);
  pending[1].resolve("second");
  pending[2].resolve("fourth");
  assert.deepEqual(await Promise.all([second, fourth]), ["second", "fourth"]);
});

test("初期化中の解放をまとめ、完了してから次のセッションを作る", async () => {
  const events = [];
  let finish;
  const { prepare, release } = createInspector(
    undefined,
    async () => {
      events.push("prepare");
      await new Promise((resolve) => {
        finish = resolve;
      });
    },
    async () => {
      events.push("release");
    },
  );
  prepare();
  release();
  release();
  prepare();
  assert.deepEqual(events, ["prepare"]);
  finish();
  await new Promise(setImmediate);
  assert.deepEqual(events, ["prepare", "release", "prepare"]);
  finish();
});

test("判定中・待機中の処理を終えてから解放し、次回は解放完了後に判定する", async () => {
  const pending = [];
  let finish;
  const { inspect, release, paths } = createInspector(
    () => new Promise((resolve) => pending.push(resolve)),
    undefined,
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { signal } = new AbortController();
  const jobs = ["v", "mid", "late"].map((key) => inspect(key, key, signal));
  release();
  await new Promise(setImmediate);
  pending[0]("a");
  pending[1]("b");
  await new Promise(setImmediate);
  assert.equal(finish, undefined);
  pending[2]("c");
  assert.deepEqual(await Promise.all(jobs), ["a", "b", "c"]);
  await new Promise(setImmediate);
  const next = inspect("v", "v", signal);
  await new Promise(setImmediate);
  assert.equal(paths.length, 3);
  finish();
  await new Promise(setImmediate);
  pending[3]("d");
  assert.equal(await next, "d");
});

test("準備後と最後の判定後だけ解放を予約し、次の判定中は解除する", async () => {
  let loads = 0;
  let releases = 0;
  let finish;
  const { timers, prepare, inspect, release } = createInspector(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    async () => {
      loads++;
    },
    async () => {
      releases++;
    },
  );
  prepare();
  prepare();
  assert.equal(loads, 1);
  assert.equal(timers.size, 1);
  const [initial] = timers.keys();
  const pending = inspect("v", "v", new AbortController().signal);
  prepare();
  assert.equal(timers.size, 0);
  await new Promise(setImmediate);
  finish("done");
  assert.equal(await pending, "done");
  assert.equal(timers.has(initial), false);
  assert.equal(timers.size, 1);
  const [timer] = timers.values();
  assert.equal(timer.delay, 30_000);
  timer.fn();
  await new Promise(setImmediate);
  assert.equal(releases, 1);
  assert.equal(timers.size, 0);
  prepare();
  assert.equal(loads, 2);
  release();
  assert.equal(timers.size, 0);
  await new Promise(setImmediate);
  assert.equal(releases, 2);
});

test("画像取得に失敗し準備だけで終わってもモデルを解放する", async () => {
  let released = false;
  const { timers, prepare } = createInspector(
    undefined,
    async () => {},
    async () => {
      released = true;
    },
  );
  prepare();
  const [timer] = timers.values();
  timer.fn();
  await new Promise(setImmediate);
  assert.equal(released, true);
});
