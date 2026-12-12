import assert from "node:assert/strict";
import test from "node:test";
import { RESPONSE_BODY_RENDER_CHUNK_MAX_LINES, splitResponseBodyIntoRenderChunks } from "./responseBodyRenderChunks.ts";

test("博物館スレ相当の長文を1フレーム分の小さな行ブロックへ分割する", () => {
  const body = Array.from({ length: 86 }, (_, index) => `引用本文 ${index + 1}`).join("\n");
  const chunks = splitResponseBodyIntoRenderChunks(body);

  assert.equal(chunks.join("\n"), body);
  assert.equal(chunks.length, 11);
  assert.ok(chunks.every((chunk) => chunk.split("\n").length <= RESPONSE_BODY_RENDER_CHUNK_MAX_LINES));
});

test("空行を含む本文も分割後の表示文字列を変えない", () => {
  const body = "先頭\n\n本文\n\n\n末尾";
  const chunks = splitResponseBodyIntoRenderChunks(body, 2, 480);
  assert.deepEqual(chunks, ["先頭\n", "本文\n", "\n末尾"]);
  assert.equal(chunks.join("\n"), body);
});

test("短い本文は単一ブロックのまま維持する", () => {
  assert.deepEqual(splitResponseBodyIntoRenderChunks("短い本文\nです"), ["短い本文\nです"]);
});
