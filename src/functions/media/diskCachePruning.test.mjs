/** 容量整理が保護対象・削除失敗を扱い、ファイル情報を重複取得しないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { pruneDiskCacheDirectory, pruneDiskCacheEntries } = loadTypeScriptModule(
  new URL("./diskCachePruning.ts", import.meta.url),
);

function file(uri, bytes, time, failure = false) {
  const calls = { size: 0, time: 0, deleted: 0 };
  return {
    calls,
    uri,
    get size() {
      calls.size++;
      return bytes;
    },
    get modificationTime() {
      calls.time++;
      return time;
    },
    delete() {
      if (failure) throw new Error("busy");
      calls.deleted++;
    },
  };
}

test("ディレクトリ全体が上限内なら、ファイルごとのサイズ取得と削除を行わない", () => {
  const directory = {
    info: () => ({ exists: true, size: 50, files: ["a", "b"] }),
    list: () => {
      throw new Error("上限内で個別列挙してはいけない");
    },
  };
  pruneDiskCacheDirectory(directory, { maximumBytes: 50, maximumEntries: 2 }, () => true);
});

test("容量・件数超過、集計不能時は従来の保護・削除規則で整理する", () => {
  const snapshots = [
    { exists: true, size: 121, files: ["old", "current"] },
    { exists: true, size: 1, files: ["old", "current", "temporary.part"] },
    { exists: true },
    { exists: false },
    { exists: true, size: NaN, files: [] },
    { exists: true, size: Infinity, files: [] },
    { exists: true, size: -1, files: [] },
    { exists: true, size: 0 },
    null,
  ];
  for (const snapshot of snapshots) {
    const old = file("old", 70, 1);
    const current = file("current", 60, 2);
    const temporary = { uri: "temporary.part", ignored: true };
    const directory = {
      info: () => {
        if (snapshot === null) throw new Error("metadata unavailable");
        return snapshot;
      },
      list: () => [old, current, temporary],
    };
    pruneDiskCacheDirectory(
      directory,
      { maximumBytes: 100, maximumEntries: 2, protectedUri: "current" },
      (entry) => !entry.ignored,
    );
    assert.equal(old.calls.deleted, 1);
    assert.equal(current.calls.deleted, 0);
  }
});

test("範囲内では時刻取得と並べ替えをせず、サイズは1回だけ取得する", () => {
  const entries = [file("a", 20, 1), file("b", 30, 2)];
  const result = pruneDiskCacheEntries(entries, { maximumBytes: 100, maximumEntries: 3 });
  assert.equal(result.remainingBytes, 50);
  for (const entry of entries) assert.deepEqual(entry.calls, { size: 1, time: 0, deleted: 0 });
});

test("件数と容量を満たすまで古い順に削除し、表示中の原本は保護する", () => {
  const entries = [file("current", 80, 0), file("old", 40, 1), file("new", 30, 2)];
  const result = pruneDiskCacheEntries(entries, { maximumBytes: 100, maximumEntries: 2, protectedUri: "current" });
  assert.equal(result.remainingBytes, 80);
  assert.equal(result.removedEntries, 2);
  assert.equal(entries[0].calls.deleted, 0);
  for (const entry of entries) {
    assert.equal(entry.calls.size, 1);
    assert.equal(entry.calls.time, 1);
  }
});

test("削除失敗したファイルを減算せず、削除可能な次のファイルを整理する", () => {
  const entries = [file("busy", 60, 1, true), file("old", 60, 2), file("current", 20, 3)];
  const result = pruneDiskCacheEntries(entries, { maximumBytes: 80, maximumEntries: 2, protectedUri: "current" });
  assert.equal(result.remainingBytes, 80);
  assert.equal(result.remainingEntries, 2);
  assert.equal(result.removedEntries, 1);
});
