/** 容量の既定値、保存値の検証、起動中の上限を固定する契約を確認する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createSharedInitialization } from "../common/sharedInitialization.ts";

const policy = JSON.parse(readFileSync(new URL("../../constants/mediaCachePolicy.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(Object.entries(policy.caches).map(([key, spec]) => [key, spec.defaultMb]));
const limitsModule = () =>
  loadTypeScriptModule(new URL("./mediaCacheLimits.ts", import.meta.url), {
    "@/constants/mediaCachePolicy.json": policy,
  });

test("画像300・動画600・原本400・動画サムネイル64MBを初期値にする", () => {
  assert.deepEqual(defaults, { imageMb: 300, videoMb: 600, animatedOriginalMb: 400, videoThumbnailMb: 64 });
  const api = limitsModule();
  assert.deepEqual({ ...api.normalizeMediaCacheLimits(null) }, defaults);
  assert.deepEqual({ ...api.normalizeMediaCacheLimits({ imageMb: 250 }) }, { ...defaults, imageMb: 250 });
});

test("不正値を既定値へ戻し、3種類の最低200MBと動画サムネイル64MB固定を守る", () => {
  const api = limitsModule();
  assert.deepEqual(
    {
      ...api.normalizeMediaCacheLimits({
        imageMb: -4,
        videoMb: 99999,
        animatedOriginalMb: 10.8,
        videoThumbnailMb: "64",
      }),
    },
    { imageMb: 200, videoMb: 8192, animatedOriginalMb: 200, videoThumbnailMb: 64 },
  );
  for (const invalid of [NaN, Infinity, undefined]) {
    assert.equal(api.normalizeMediaCacheLimits({ imageMb: invalid }).imageMb, 300);
  }
  assert.equal(api.normalizeMediaCacheLimits({ videoMb: 199 }).videoMb, 200);
  assert.equal(api.normalizeMediaCacheLimits({ animatedOriginalMb: 200.5 }).animatedOriginalMb, 201);
  assert.equal(api.normalizeMediaCacheLimits({ videoThumbnailMb: 0 }).videoThumbnailMb, 64);
});

test("ストレージの読み込み・保存に失敗した場合は成功扱いにしない", async () => {
  const failure = new Error("disk failure");
  const api = loadTypeScriptModule(new URL("./mediaCacheSettings.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => {
        throw failure;
      },
      setItem: async () => {
        throw failure;
      },
    },
    "@/functions/media/mediaCacheLimits": limitsModule(),
  });
  await assert.rejects(api.loadMediaCacheLimits(), failure);
  await assert.rejects(api.saveMediaCacheLimits(defaults), failure);
});

test("iOSの容量を保存・再読込でき、破損データは既定値を採用する", async () => {
  let stored = null;
  const api = loadTypeScriptModule(new URL("./mediaCacheSettings.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => stored,
      setItem: async (_key, value) => {
        stored = value;
      },
    },
    "@/functions/media/mediaCacheLimits": limitsModule(),
  });
  assert.equal((await api.loadMediaCacheLimits()).imageMb, 300);
  await api.saveMediaCacheLimits({ ...defaults, imageMb: 275, videoMb: 850 });
  assert.equal((await api.loadMediaCacheLimits()).imageMb, 275);
  assert.equal((await api.loadMediaCacheLimits()).videoMb, 850);
  stored = "{";
  assert.equal((await api.loadMediaCacheLimits()).imageMb, 300);
});

test("AndroidではGlide起動時に読めるネイティブ設定へ4種類を保存する", async () => {
  let stored = defaults;
  const api = loadTypeScriptModule(new URL("./mediaCacheSettings.android.ts", import.meta.url), {
    "expo-modules-core": {
      requireNativeModule: () => ({
        getLimitsAsync: async () => stored,
        setLimitsAsync: async (value) => {
          stored = value;
        },
      }),
    },
    "@/functions/media/mediaCacheLimits": limitsModule(),
  });
  await api.saveMediaCacheLimits({ ...defaults, imageMb: 300, videoThumbnailMb: 32 });
  assert.deepEqual({ ...(await api.loadMediaCacheLimits()) }, { ...defaults, imageMb: 300, videoThumbnailMb: 64 });
});

test("保存後も起動中の上限は変えず、新しいプロセスで再読込する", async () => {
  let saved = { ...defaults, imageMb: 250, animatedOriginalMb: 240 };
  let reads = 0;
  const dependencies = {
    "@/functions/common/sharedInitialization": { createSharedInitialization },
    "@/functions/media/mediaCacheLimits": limitsModule(),
    "@/functions/media/mediaCacheSettings": {
      loadMediaCacheLimits: async () => {
        reads += 1;
        return saved;
      },
    },
  };
  const current = loadTypeScriptModule(new URL("./mediaCacheRuntime.ts", import.meta.url), dependencies);
  await Promise.all([current.loadActiveMediaCacheLimits(), current.loadActiveMediaCacheLimits()]);
  saved = { ...defaults, imageMb: 1024 };
  assert.equal((await current.loadActiveMediaCacheLimits()).imageMb, 250);
  assert.equal(current.getActiveMediaCacheLimits().animatedOriginalMb, 240);
  assert.equal(reads, 1);
  const restarted = loadTypeScriptModule(new URL("./mediaCacheRuntime.ts", import.meta.url), dependencies);
  assert.equal((await restarted.loadActiveMediaCacheLimits()).imageMb, 1024);
});

test("容量の初回読み込み失敗を共有した後、再試行の成功値だけを保持する", async () => {
  let attempts = 0;
  const api = loadTypeScriptModule(new URL("./mediaCacheRuntime.ts", import.meta.url), {
    "@/functions/common/sharedInitialization": { createSharedInitialization },
    "@/functions/media/mediaCacheLimits": limitsModule(),
    "@/functions/media/mediaCacheSettings": {
      async loadMediaCacheLimits() {
        if (++attempts === 1) throw Error("offline");
        return { ...defaults, imageMb: 250 };
      },
    },
  });
  const first = api.loadActiveMediaCacheLimits();
  assert.equal(first, api.loadActiveMediaCacheLimits());
  await assert.rejects(first, /offline/);
  assert.equal((await api.loadActiveMediaCacheLimits()).imageMb, 250);
  assert.equal((await api.loadActiveMediaCacheLimits()).imageMb, 250);
  assert.equal(attempts, 2);
});
