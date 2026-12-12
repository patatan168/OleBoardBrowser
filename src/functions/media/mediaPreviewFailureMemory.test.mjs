import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import {
  clearMediaPreviewFailures,
  forgetMediaPreviewFailure,
  hasMediaPreviewFailure,
  rememberMediaPreviewFailure,
} from "./mediaPreviewFailureMemory.ts";

test.beforeEach(() => clearMediaPreviewFailures());

test("エラー画像を再生成しても失敗状態を維持し、明示再取得時だけ解除する", () => {
  const url = "https://example.com/deleted.jpg";
  rememberMediaPreviewFailure(url);
  assert.equal(hasMediaPreviewFailure(url), true);
  assert.equal(hasMediaPreviewFailure(url), true);

  forgetMediaPreviewFailure(url);
  assert.equal(hasMediaPreviewFailure(url), false);
});

test("大量のエラーURLは上限を超えた古い項目から破棄する", () => {
  for (let index = 0; index < 2_049; index += 1) {
    rememberMediaPreviewFailure(`https://example.com/${index}.jpg`);
  }
  assert.equal(hasMediaPreviewFailure("https://example.com/0.jpg"), false);
  assert.equal(hasMediaPreviewFailure("https://example.com/1.jpg"), true);
  assert.equal(hasMediaPreviewFailure("https://example.com/2048.jpg"), true);
});

test("Imgurのアルバムと画像は60秒間の再取得を抑え、再表示時に失敗状態を解除する", () => {
  let now = 0;
  const failures = loadTypeScriptModule(
    new URL("./mediaPreviewFailureMemory.ts", import.meta.url),
    {},
    { URL, Date: { now: () => now } },
  );
  const imgurUrls = [
    "https://imgur.com/a/abcde",
    "https://i.imgur.com/abcde.jpg",
    "https://m.imgur.com/a/abcde",
    "https://www.imgur.com/a/abcde",
  ];
  const otherUrls = ["https://example.com/deleted.jpg", "https://imgur.com.example.com/a/abcde"];
  for (const url of [...imgurUrls, ...otherUrls]) failures.rememberMediaPreviewFailure(url);

  now = 59_999;
  assert.ok(imgurUrls.every(failures.hasMediaPreviewFailure));
  now = 60_000;
  assert.ok(imgurUrls.every((url) => !failures.hasMediaPreviewFailure(url)));
  assert.ok(otherUrls.every(failures.hasMediaPreviewFailure));

  failures.rememberMediaPreviewFailure(imgurUrls[0]);
  assert.equal(failures.hasMediaPreviewFailure(imgurUrls[0]), true);
  failures.forgetMediaPreviewFailure(imgurUrls[0]);
  assert.equal(failures.hasMediaPreviewFailure(imgurUrls[0]), false);
});
