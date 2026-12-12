/** 多数の閲覧位置更新後に、不要なURL管理情報が残らないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { findResponseRestoreIndex } from "./responsePosition.ts";

const position = {
  responseNumber: 1,
  firstVisibleResponseNumber: 1,
  offsetWithinResponse: 0,
  offsetIsResponseRelative: true,
  readBoundaryViewportOffset: null,
  scrollOffset: null,
  viewportWidth: null,
  viewMode: "normal",
  atEnd: false,
  responseCount: 10,
};
/** モジュールが持つMapだけを観測し、端末ストレージの容量とは区別する。 */
function fixture(storage = {}) {
  const maps = [];
  class ObservedMap extends Map {
    constructor(...args) {
      super(...args);
      maps.push(this);
    }
  }
  const module = loadTypeScriptModule(
    new URL("./threadReadPosition.ts", import.meta.url),
    {
      "../common/serialTaskQueue.ts": { createSerialTaskQueue },
      "./responsePosition.ts": { findResponseRestoreIndex },
      "@react-native-async-storage/async-storage": {
        __esModule: true,
        default: {
          getItem: async () => null,
          setItem: async () => {},
          removeItem: async () => {},
          getAllKeys: async () => [],
          multiRemove: async () => {},
          ...storage,
        },
      },
    },
    { Map: ObservedMap },
  );
  return { module, maps };
}
test("1万スレッドの閲覧位置を保存しても、完了後のURL管理は32件以内に収まる", async () => {
  const { module, maps } = fixture();
  for (let i = 0; i < 10_000; i++) await module.saveThreadReadPosition(`https://example.invalid/${i}`, position);
  for (const map of maps) assert.ok(map.size <= 32, `完了後も${map.size}件のURLを保持しています`);
});
test("遅い読込中の保存を優先し、読込完了後に競合管理のURLを残さない", async () => {
  let resolve;
  const { module, maps } = fixture({
    getItem: () =>
      new Promise((done) => {
        resolve = done;
      }),
  });
  const pending = module.loadThreadReadPosition("thread");
  await new Promise(setImmediate);
  const newer = { responseNumber: 9 };
  await module.saveThreadReadPosition("thread", newer);
  resolve(JSON.stringify({ responseNumber: 1 }));
  assert.equal(await pending, newer);
  assert.equal(await module.loadThreadReadPosition("thread"), newer);
  await module.clearThreadReadPositions();
  assert.ok(
    maps.every((map) => map.size === 0),
    "全削除後も管理情報が残っています",
  );
});
test("読込失敗でも処理中の管理情報を解放し、次の読込を受け付ける", async () => {
  let fail = true;
  const { module, maps } = fixture({
    getItem: async () => {
      if (fail) throw Error("read");
      return null;
    },
  });
  await assert.rejects(module.loadThreadReadPosition("thread"), /read/);
  assert.ok(maps.every((map) => map.size === 0));
  fail = false;
  assert.equal(await module.loadThreadReadPosition("thread"), null);
});

test("全件削除後の再読込は、削除前に発行した端末読込の完了を待たない", async () => {
  const oldStorageRead = Promise.withResolvers();
  const started = Promise.withResolvers();
  let reads = 0;
  const { module } = fixture({
    getItem: async () => {
      if (++reads > 1) return null;
      started.resolve();
      return oldStorageRead.promise;
    },
  });
  const oldRead = module.loadThreadReadPosition("thread");
  await started.promise;
  await module.clearThreadReadPositions();
  const freshRead = module.loadThreadReadPosition("thread");
  const immediate = new Promise((resolve) => setImmediate(() => resolve("古い端末読込を待機中")));
  const freshResult = await Promise.race([freshRead, immediate]);
  oldStorageRead.resolve(JSON.stringify(position));
  assert.equal(await oldRead, null);
  assert.equal(freshResult, null);
  assert.equal(reads, 2);
});
