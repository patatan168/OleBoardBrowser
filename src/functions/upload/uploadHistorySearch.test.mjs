import assert from "node:assert/strict";
import test from "node:test";
import { filterUploadHistoryEntries } from "./uploadHistorySearch.ts";
import { getUploadHistoryDisplayTitle, normalizeUploadHistoryTitle } from "./uploadHistoryTitle.ts";

const entries = [
  {
    id: "cat",
    url: "https://files.catbox.moe/Animation.GIF",
    serviceId: "catbox",
    fileName: "猫 アニメ.gif",
    uploadedAt: 2,
    mediaKind: "image",
  },
  {
    id: "external",
    url: "https://example.com/movie.mp4",
    serviceId: "unknown",
    fileName: "",
    uploadedAt: 1,
    mediaKind: "video",
    retentionUnknown: true,
  },
];

test("空の検索語では元のアップロード履歴を返す", () => {
  assert.equal(filterUploadHistoryEntries(entries, "　 "), entries);
});

test("ファイル名とURLを全角半角・大文字小文字を無視して検索する", () => {
  assert.deepEqual(filterUploadHistoryEntries(entries, "猫 ＧＩＦ"), [entries[0]]);
});

test("サービス表示名とメディア種別を空白区切りのAND条件で検索する", () => {
  assert.deepEqual(filterUploadHistoryEntries(entries, "外部 動画"), [entries[1]]);
  assert.deepEqual(filterUploadHistoryEntries(entries, "catbox 動画"), []);
});

test("OR検索では空白区切りのいずれかの語へ一致する", () => {
  assert.deepEqual(filterUploadHistoryEntries(entries, "catbox 動画", true), entries);
  assert.deepEqual(filterUploadHistoryEntries(entries, "catbox 動画", false), []);
});

test("任意タイトルを整形し、未設定時は元ファイル名へ戻す", () => {
  assert.equal(normalizeUploadHistoryTitle("  猫\n アニメ  "), "猫 アニメ");
  assert.equal(normalizeUploadHistoryTitle("\n\t"), undefined);
  assert.equal(getUploadHistoryDisplayTitle({ ...entries[0], title: "お気に入り" }), "お気に入り");
  assert.equal(getUploadHistoryDisplayTitle(entries[0]), "猫 アニメ.gif");
});

test("編集したタイトルもアップロード履歴の検索対象になる", () => {
  const titledEntry = { ...entries[0], title: "夏の思い出" };
  assert.deepEqual(filterUploadHistoryEntries([titledEntry], "夏 思い出"), [titledEntry]);
});
