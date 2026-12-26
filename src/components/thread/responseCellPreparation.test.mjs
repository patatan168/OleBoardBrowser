import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { getResponseCellMountCost, mayRenderResponseBodyInChunks, mayRenderResponseMedia } = loadProjectModule(
  new URL("./responseCellPreparation.ts", import.meta.url),
  { "react-native": { Platform: { OS: "android" } } },
);
const text = { body: "返信", bodyHasUrlScheme: false, bodyLayoutHint: 2, mediaLayoutHint: 0 };
const image = { ...text, body: "https://img.example.invalid/photo.png", bodyHasUrlScheme: true, mediaLayoutHint: 2 };

test("引用元だけに画像があるセルでも先読み・優先表示・画面外での解放対象にする", () => {
  const combined = { ...text, treeRepost: image };
  assert.equal(mayRenderResponseMedia(combined), true);
  assert.equal(mayRenderResponseMedia({ ...image, treeRepost: text }), true);
  assert.equal(mayRenderResponseMedia({ ...text, treeRepost: text }), false);
  assert.equal(mayRenderResponseMedia(text), false);
  assert.equal(mayRenderResponseMedia({ ...text, treeRepost: { ...text, bodyHasUrlScheme: undefined } }), true);
  assert.equal(getResponseCellMountCost(combined), getResponseCellMountCost(text) + getResponseCellMountCost(image));
});

test("Xの投稿リンクだけなら画像の準備を省き、YouTube・添付画像・未解析のURLは残す", () => {
  const post = { ...text, body: "https://x.com/example/status/123", bodyHasUrlScheme: true };
  const youtube = { ...post, body: "https://youtu.be/abcdefghijk", mediaLayoutHint: 1 };
  assert.equal(mayRenderResponseMedia(post), false);
  assert.equal(mayRenderResponseMedia({ ...post, treeRepost: post }), false);
  assert.equal(mayRenderResponseMedia({ ...post, mediaLayoutHint: undefined }), true);
  assert.equal(mayRenderResponseMedia(youtube), true);
  assert.equal(mayRenderResponseMedia({ ...post, treeRepost: youtube }), true);
  assert.equal(mayRenderResponseMedia({ ...post, treeRepost: image }), true);
});

test("Androidでは引用元か新着のどちらかが長文ならセルを段階描画の対象にする", () => {
  const long = { ...image, bodyLayoutHint: Array(12).fill(16) };
  assert.equal(mayRenderResponseBodyInChunks({ ...text, treeRepost: long }), true);
  assert.equal(mayRenderResponseBodyInChunks({ ...long, treeRepost: text }), true);
  assert.equal(mayRenderResponseBodyInChunks({ ...text, treeRepost: image }), false);
});
