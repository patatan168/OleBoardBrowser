import assert from "node:assert/strict";
import test from "node:test";
import { createImportedUploadHistoryEntry, inferUploadHistoryService } from "./uploadHistoryImport.ts";

test("既知の配信ホストを履歴用サービスへ分類する", () => {
  assert.equal(inferUploadHistoryService(new URL("https://files.catbox.moe/example.png")), "catbox");
  assert.equal(inferUploadHistoryService(new URL("https://litter.catbox.moe/example.png")), "litterbox");
  assert.equal(inferUploadHistoryService(new URL("https://i.gyazo.com/example.png")), "gyazo");
  assert.equal(inferUploadHistoryService(new URL("https://i.ibb.co/example/image.png")), "imgbb");
  assert.equal(inferUploadHistoryService(new URL("https://files.uguu.se/example.png")), "uguu");
  assert.equal(inferUploadHistoryService(new URL("https://example.com/image.png")), "unknown");
});

test("外部画像URLは期限不明の履歴として正規化する", () => {
  assert.deepEqual(createImportedUploadHistoryEntry(" https://example.com/a%20b.gif#preview ", 1234), {
    fileName: "a b.gif",
    id: "import:https://example.com/a%20b.gif",
    mediaKind: "image",
    retentionUnknown: true,
    serviceId: "unknown",
    uploadedAt: 1234,
    url: "https://example.com/a%20b.gif",
  });
});

test("画像URL追加時の任意タイトルを整形して履歴へ保存する", () => {
  assert.equal(
    createImportedUploadHistoryEntry("https://example.com/image.png", 1234, "  夏\nの画像  ").title,
    "夏 の画像",
  );
  assert.equal(createImportedUploadHistoryEntry("https://example.com/image.png", 1234, "   ").title, undefined);
});

test("HTTPS以外と認証情報付きURLはインポートしない", () => {
  for (const url of ["not-url", "http://example.com/a.png", "https://user:pass@example.com/a.png"]) {
    assert.throws(() => createImportedUploadHistoryEntry(url), /画像URL|HTTPS/);
  }
});
