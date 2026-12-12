/** ソース一覧の読込失敗と、古い編集による全置換を保存境界で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as parser from "../common/parseStoredSettingsJson.ts";
import * as serial from "../common/serialTaskQueue.ts";
import { createSnapshotSettingsQueue } from "../common/snapshotSettingsQueue.ts";

const a = { id: "a", name: "A", menuUrl: "https://example.invalid/a/" };
const b = { id: "b", name: "B", menuUrl: "https://example.invalid/b/" };
const plain = (v) => JSON.parse(JSON.stringify(v));
function fixture() {
  const data = { raw: JSON.stringify([a]), failRead: false, failAfterWrite: false, writes: [], shown: [] };
  const api = loadTypeScriptModule(new URL("./sourceStorage.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => {
        if (data.failRead) throw Error("read");
        return data.raw;
      },
      setItem: async (_, v) => {
        data.raw = v;
        data.writes.push(v);
        if (data.failAfterWrite) throw Error("after write");
      },
    },
    "../common/parseStoredSettingsJson.ts": parser,
    "../common/serialTaskQueue.ts": serial,
  });
  const queue = createSnapshotSettingsQueue([], api.loadSources, api.saveSources, (v) => data.shown.push(plain(v)));
  return { api, data, queue };
}
for (const raw of ["", "{", "{}", "null", "[null]", "[{}]", '[{"id":1,"name":"a","menuUrl":"b"}]'])
  test(`壊れたソース ${raw} は未保存扱いにしない`, async () => {
    const f = fixture();
    f.data.raw = raw;
    await assert.rejects(f.queue.reload());
    await assert.rejects(f.queue.update([b], []));
    assert.equal(f.data.raw, raw);
    assert.equal(f.data.writes.length, 0);
  });
test("未保存の端末では最初のソースを登録できる", async () => {
  const f = fixture();
  f.data.raw = null;
  await f.queue.reload();
  await f.queue.update([b], []);
  assert.deepEqual(JSON.parse(f.data.raw), [b]);
});
test("読込失敗中は保存せず、復旧時も既存一覧を表示して再操作を求める", async () => {
  const f = fixture();
  f.data.failRead = true;
  await assert.rejects(f.queue.reload());
  await assert.rejects(f.queue.update([b], []));
  assert.equal(f.data.writes.length, 0);
  f.data.failRead = false;
  await assert.rejects(f.queue.update([b], []));
  assert.deepEqual(f.data.shown.at(-1), [a]);
  assert.equal(f.data.writes.length, 0);
  await f.queue.update([a, b], [a]);
  assert.deepEqual(JSON.parse(f.data.raw), [a, b]);
});
test("同じ表示から連打した保存の二件目を拒否する", async () => {
  const f = fixture();
  await f.queue.reload();
  const first = f.queue.update([a, b], [a]);
  await assert.rejects(f.queue.update([], [a]), /保存中/);
  await first;
  assert.deepEqual(JSON.parse(f.data.raw), [a, b]);
});
test("復元後に古い画面から保存しても復元値を消さない", async () => {
  const f = fixture();
  await f.queue.reload();
  await f.api.saveSources([b]);
  f.queue.replace([b]);
  await assert.rejects(f.queue.update([], [a]), /変更/);
  assert.deepEqual(JSON.parse(f.data.raw), [b]);
  assert.deepEqual(f.data.shown.at(-1), [b]);
});
test("書込後の失敗は実値を読み直してから次の操作を受け付ける", async () => {
  const f = fixture();
  await f.queue.reload();
  f.data.failAfterWrite = true;
  await assert.rejects(f.queue.update([a, b], [a]));
  assert.deepEqual(f.data.shown.at(-1), [a, b]);
  f.data.failAfterWrite = false;
  await f.queue.update([b], [a, b]);
  assert.deepEqual(JSON.parse(f.data.raw), [b]);
});
