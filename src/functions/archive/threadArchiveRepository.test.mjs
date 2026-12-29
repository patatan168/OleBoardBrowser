/** アーカイブの並行更新と、保存途中の障害からの再操作を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 永続索引とDAT本文を別々に記録し、書き込み・削除の障害を再現する。 */
function createArchiveFixture(initialIndex = null) {
  let index = initialIndex;
  let nextIndexError = null;
  let nextRemoveError = null;
  const files = new Map();
  const { createThreadArchiveRepository } = loadProjectModule(
    new URL("./threadArchiveRepository.ts", import.meta.url),
    {
      "@react-native-async-storage/async-storage": {
        getItem: async () => index,
        setItem: async (_key, value) => {
          if (nextIndexError) {
            const error = nextIndexError;
            nextIndexError = null;
            throw error;
          }
          index = value;
        },
        removeItem: async () => {
          index = null;
        },
      },
    },
  );
  const repository = createThreadArchiveRepository({
    async write(id, text) {
      files.set(id, text);
    },
    async read(id) {
      return files.get(id);
    },
    async remove(id) {
      if (nextRemoveError) {
        const error = nextRemoveError;
        nextRemoveError = null;
        throw error;
      }
      files.delete(id);
    },
    missingMessage: "DATが見つかりません",
  });
  return {
    ...repository,
    files,
    getStoredIndex: () => index,
    rejectNextIndexWrite() {
      nextIndexError = Error("索引を保存できません");
    },
    rejectNextDatRemoval() {
      nextRemoveError = Error("DATを削除できません");
    },
  };
}

const entry = (id) => ({
  id,
  title: id,
  originalFileName: `${id}.dat`,
  responseCount: 1,
  byteLength: 2,
  importedAt: 0,
  encoding: "UTF-8",
});

test("索引の破損時はDAT本文と索引のどちらも変更しない", async () => {
  const brokenIndex = "{";
  const archive = createArchiveFixture(brokenIndex);
  const existing = entry("existing");
  archive.files.set(existing.id, "元の本文");
  await assert.rejects(archive.loadArchiveEntries(), /保存データを読み込めません/u);
  await assert.rejects(
    archive.saveArchiveContent({ entry: existing, datText: "上書き" }),
    /保存データを読み込めません/u,
  );
  await assert.rejects(archive.renameArchiveEntry(existing.id, "新しい名前"), /保存データを読み込めません/u);
  await assert.rejects(archive.deleteArchiveEntry(existing.id), /保存データを読み込めません/u);
  assert.equal(archive.getStoredIndex(), brokenIndex);
  assert.equal((await archive.loadArchiveContent(existing)).datText, "元の本文");
});

test("同時保存、名前変更、削除を受け付けた順に適用し、読込は確定済みの索引を返す", async () => {
  const archive = createArchiveFixture();
  const first = entry("first");
  const second = entry("second");
  const [, , , , entries] = await Promise.all([
    archive.saveArchiveContent({ entry: first, datText: "本文1" }),
    archive.saveArchiveContent({ entry: second, datText: "本文2" }),
    archive.renameArchiveEntry(first.id, "変更済み"),
    archive.deleteArchiveEntry(second.id),
    archive.loadArchiveEntries(),
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(entries)), [{ ...first, title: "変更済み" }]);
  assert.equal((await archive.loadArchiveContent(entries[0])).datText, "本文1");
  await assert.rejects(archive.loadArchiveContent(second), /DATが見つかりません/u);
});

test("索引の失敗時に新規DATを除去し、既存DATの上書き失敗時には以前の本文を復元する", async () => {
  const archive = createArchiveFixture();
  const original = entry("existing");
  const newEntry = entry("new");
  await archive.saveArchiveContent({ entry: original, datText: "元の本文" });
  archive.rejectNextIndexWrite();
  await assert.rejects(archive.saveArchiveContent({ entry: newEntry, datText: "新規" }), /索引/u);
  assert.equal(archive.files.has(newEntry.id), false);

  archive.rejectNextIndexWrite();
  const overwritten = { ...original, title: "更新" };
  await assert.rejects(archive.saveArchiveContent({ entry: overwritten, datText: "上書き" }), /索引/u);
  assert.deepEqual(JSON.parse(JSON.stringify(await archive.loadArchiveEntries())), [original]);
  assert.equal((await archive.loadArchiveContent(original)).datText, "元の本文");
  await archive.saveArchiveContent({ entry: overwritten, datText: "再保存" });
  assert.deepEqual(JSON.parse(JSON.stringify(await archive.loadArchiveEntries())), [overwritten]);
});

test("DAT削除に失敗した場合は索引を復元し、次回読み込みで残った本文を開ける", async () => {
  const archive = createArchiveFixture();
  const existing = entry("existing");
  await archive.saveArchiveContent({ entry: existing, datText: "元の本文" });
  archive.rejectNextDatRemoval();
  const deletion = archive.deleteArchiveEntry(existing.id);
  const nextLoad = archive.loadArchiveEntries();
  await assert.rejects(deletion, /DATを削除できません/u);
  const [retained] = await nextLoad;
  assert.equal(retained?.id, existing.id);
  assert.equal((await archive.loadArchiveContent(retained)).datText, "元の本文");

  assert.equal((await archive.deleteArchiveEntry(existing.id)).length, 0);
  assert.equal(archive.getStoredIndex(), null);
  assert.equal(archive.files.has(existing.id), false);
});

test("アーカイブの不正なIDは索引復元・保存・読込・削除のすべてで除外する", async () => {
  for (const id of ["../outside", "a/b", "a\\b", "%2F", "", "x".repeat(129)]) {
    const bad = entry(id);
    const archive = createArchiveFixture(JSON.stringify([bad, entry("archive-123-abc")]));
    archive.files.set(id, "変更禁止");
    assert.deepEqual(
      Array.from(await archive.loadArchiveEntries(), (item) => item.id),
      ["archive-123-abc"],
    );
    await assert.rejects(archive.saveArchiveContent({ entry: bad, datText: "上書き" }), /ID/);
    await assert.rejects(archive.loadArchiveContent(bad), /ID/);
    await assert.rejects(archive.deleteArchiveEntry(id), /ID/);
    await assert.rejects(archive.renameArchiveEntry(id, "新しい名前"), /ID/);
    assert.equal(archive.files.get(id), "変更禁止");
  }
});
