import assert from "node:assert/strict";
import test from "node:test";
import { hasNewBoardThreads, normalizeBoardUpdateSoundSettings } from "./boardUpdateSoundPolicy.ts";

const url = "https://example.test/board/";
const threads = (...keys) => keys.map((key) => ({ key, responseCount: 10 }));

test("未取得や別の板を新着と誤認せず、取得済みの空の板には新着を通知する", () => {
  assert.equal(hasNewBoardThreads(null, url, threads("1")), false);
  assert.equal(hasNewBoardThreads({ boardUrl: `${url}other/`, threads: [] }, url, threads("1")), false);
  assert.equal(hasNewBoardThreads({ boardUrl: url.slice(0, -1), threads: [] }, url, threads("1")), true);
});

test("レス増加・順序変更・削除だけでは鳴らず、同じ件数でも新しいIDなら鳴る", () => {
  const before = { boardUrl: url, threads: threads("1", "2") };
  for (const next of [
    threads("2", "1"),
    threads("1"),
    [],
    [
      { key: "1", responseCount: 999 },
      { key: "2", responseCount: 20 },
    ],
  ]) {
    assert.equal(hasNewBoardThreads(before, url, next), false);
  }
  assert.equal(hasNewBoardThreads(before, url, threads("1", "3")), true);
  assert.equal(hasNewBoardThreads(before, url, threads("1", "2", "3", "4")), true);
});

test("設定はデフォルトOFFで、不正値や外部ファイル参照は復元しない", () => {
  for (const value of [null, {}, "on", { enabled: "true" }, { enabled: 1 }]) {
    assert.deepEqual(normalizeBoardUpdateSoundSettings(value), { enabled: false, customSound: null });
  }
  assert.deepEqual(
    normalizeBoardUpdateSoundSettings({ enabled: true, customSound: { id: "../file.mp3", name: "music" } }),
    { enabled: true, customSound: null },
  );
  const selected = { enabled: true, customSound: { id: "sound-123-abc.mp3", name: "好きな音楽.mp3" } };
  assert.deepEqual(normalizeBoardUpdateSoundSettings(selected), selected);
});
