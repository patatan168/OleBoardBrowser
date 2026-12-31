/** OS境界を差し替え、回転指定・連続変更・失敗後の再操作を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

function createApi(os = "android", supports = async () => true, lockAsync = async () => {}) {
  return loadTypeScriptModule(new URL("./screenOrientation.ts", import.meta.url), {
    "../common/serialTaskQueue.ts": { createSerialTaskQueue },
    "react-native": { Platform: { OS: os } },
    "expo-screen-orientation": {
      OrientationLock: { PORTRAIT_UP: 1, LANDSCAPE: 2, DEFAULT: 3 },
      supportsOrientationLockAsync: supports,
      lockAsync,
    },
  });
}

test("連続変更はOSの完了を待ち、重複適用を除いて最後の向きへ到達する", async () => {
  const events = [];
  const api = createApi(
    "android",
    async () => true,
    async (lock) => {
      events.push(`start:${lock}`);
      await new Promise((resolve) => setImmediate(resolve));
      events.push(`end:${lock}`);
    },
  );
  await Promise.all(["portrait", "landscape", "landscape", "automatic", "portrait"].map(api.applyScreenOrientation));
  assert.deepEqual(events, ["start:1", "end:1", "start:2", "end:2", "start:3", "end:3", "start:1", "end:1"]);
});

test("対応確認とOS適用の失敗は呼出元へ返し、後続の再操作を妨げない", async () => {
  let supported = false;
  let fail = true;
  const api = createApi(
    "ios",
    async () => supported,
    async () => {
      if (fail) throw Error("OS error");
    },
  );
  await assert.rejects(api.applyScreenOrientation("landscape"), /利用できません/);
  supported = true;
  await assert.rejects(api.applyScreenOrientation("landscape"), /OS error/);
  fail = false;
  await api.applyScreenOrientation("landscape");
});

test("WebではOSの向きを変更しない", async () => {
  const api = createApi("web", async () => {
    throw Error("must not call");
  });
  await api.applyScreenOrientation("landscape");
});

test("ビューアーはテーマの固定を一時解除し、最後の閉じる操作で最新の設定に戻す", async () => {
  const locks = [];
  const api = createApi(
    "android",
    async () => true,
    async (lock) => locks.push(lock),
  );
  await api.applyScreenOrientation("portrait");
  const closeImage = api.temporarilyAllowViewerRotation();
  const closeVideo = api.temporarilyAllowViewerRotation();
  await api.applyScreenOrientation("landscape");
  closeImage();
  closeImage();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(locks, [1, 3]);
  closeVideo();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(locks, [1, 3, 2]);
});

test("OS適用に失敗したテーマの向きを、すぐ後に閉じたビューアーが再適用しない", async () => {
  const locks = [];
  const api = createApi(
    "android",
    async () => true,
    async (lock) => {
      locks.push(lock);
      if (lock === 2) throw Error("OS error");
    },
  );
  await api.applyScreenOrientation("portrait");
  const failure = assert.rejects(api.applyScreenOrientation("landscape"), /OS error/);
  api.temporarilyAllowViewerRotation()();
  await failure;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(locks, [1, 2, 3, 1]);
});

test("自動回転中も未対応の固定向きを保存候補にしない", async () => {
  const locks = [];
  const api = createApi(
    "android",
    async (lock) => lock !== 2,
    async (lock) => locks.push(lock),
  );
  await api.applyScreenOrientation("portrait");
  const release = api.temporarilyAllowViewerRotation();
  await assert.rejects(api.applyScreenOrientation("landscape"), /利用できません/);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(locks, [1, 3, 1]);
});
